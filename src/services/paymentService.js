// src/services/paymentService.js

const { v4: uuidv4 } = require('uuid');
const db = require('../db/pool');
const paymentRepository = require('../repositories/paymentRepository');
const idempotencyService = require('./idempotencyService');
const retryService = require('./retryService');
const gatewaySimulator = require('./gatewaySimulator');
const config = require('../config');
const logger = require('../utils/logger');

class PaymentService {
  /**
   * Initiates a new payment or returns a cached result for idempotent requests.
   */
  async initiatePayment(request, idempotencyKey) {
    const requestHash = idempotencyService.hashRequest(request);
    const paymentLog = logger.child({ idempotencyKey });

    return db.transaction(async (client) => {
      // Check idempotency
      const idempotencyResult = await idempotencyService.checkAndSet(
        idempotencyKey,
        requestHash,
        client
      );

      if (idempotencyResult.cached) {
        paymentLog.info('Returning cached response');
        return idempotencyResult.response;
      }

      if (idempotencyResult.inProgress) {
        // Request is being processed; fetch current state
        const payment = await paymentRepository.findById(
          idempotencyResult.paymentId,
          client
        );
        return this._formatResponse(payment);
      }

      // Create new payment
      const payment = await paymentRepository.create({
        idempotencyKey,
        amount: request.amount,
        currency: request.currency,
        metadata: request.metadata,
        maxRetries: config.retry.maxAttempts,
      }, client);

      await idempotencyService.linkPayment(idempotencyKey, payment.id, client);

      await paymentRepository.logEvent(
        payment.id,
        'CREATED',
        null,
        'pending',
        { amount: payment.amount, currency: payment.currency },
        client
      );

      paymentLog.info('Payment created', { paymentId: payment.id });

      return this._formatResponse(payment);
    });
  }

  /**
   * Processes a payment by calling the gateway.
   * Uses row-level locking to prevent concurrent processing.
   */
  async processPayment(paymentId) {
    const lockerId = uuidv4();
    const paymentLog = logger.child({ paymentId, lockerId });

    return db.transaction(async (client) => {
      // Acquire lock with FOR UPDATE
      const payment = await paymentRepository.acquireLock(
        paymentId,
        lockerId,
        config.lock.durationMs,
        client
      );

      if (!payment) {
        paymentLog.debug('Could not acquire lock; payment may be processed elsewhere');
        return null;
      }

      if (payment.status === 'success' || payment.status === 'failed') {
        paymentLog.debug('Payment already in terminal state', { status: payment.status });
        await paymentRepository.releaseLock(paymentId, lockerId, client);
        return this._formatResponse(payment);
      }

      // Update to processing
      await paymentRepository.updateStatus(paymentId, 'processing', {}, client);
      await paymentRepository.logEvent(
        paymentId,
        'PROCESSING_STARTED',
        payment.status,
        'processing',
        { attempt: payment.retryCount + 1 },
        client
      );

      paymentLog.info('Processing started', { attempt: payment.retryCount + 1 });

      return { payment, lockerId, client };
    }).then(async (result) => {
      if (!result || !result.payment) {
        return result;
      }

      const { payment, lockerId } = result;
      
      try {
        // Call gateway (outside transaction to avoid long-held locks)
        const gatewayResult = await gatewaySimulator.processPayment(payment);

        // Update to success
        return db.transaction(async (client) => {
          const updated = await paymentRepository.updateStatus(
            paymentId,
            'success',
            { 
              gatewayRef: gatewayResult.gatewayRef,
              nextRetryAt: null,
            },
            client
          );

          await paymentRepository.logEvent(
            paymentId,
            'PAYMENT_SUCCESS',
            'processing',
            'success',
            { gatewayRef: gatewayResult.gatewayRef },
            client
          );

          await paymentRepository.releaseLock(paymentId, lockerId, client);

          // Cache response for idempotency
          const response = this._formatResponse(updated);
          await idempotencyService.saveResponse(payment.idempotencyKey, response, client);

          paymentLog.info('Payment succeeded', { gatewayRef: gatewayResult.gatewayRef });

          return response;
        });
      } catch (error) {
        return this._handleProcessingError(payment, lockerId, error);
      }
    });
  }

  async _handleProcessingError(payment, lockerId, error) {
    const paymentLog = logger.child({ paymentId: payment.id });

    return db.transaction(async (client) => {
      const shouldRetry = retryService.shouldRetry(payment, error);

      if (shouldRetry) {
        const nextRetry = retryService.calculateNextRetry(payment.retryCount);
        
        await paymentRepository.updateStatus(
          payment.id,
          'pending',
          {
            retryCount: payment.retryCount + 1,
            nextRetryAt: nextRetry,
            errorMessage: error.message,
          },
          client
        );

        await paymentRepository.logEvent(
          payment.id,
          'RETRY_SCHEDULED',
          'processing',
          'pending',
          { 
            error: error.message,
            errorCode: error.code,
            nextRetryAt: nextRetry,
            attemptNumber: payment.retryCount + 1,
          },
          client
        );

        paymentLog.warn('Payment failed, retry scheduled', {
          error: error.message,
          nextRetryAt: nextRetry,
        });
      } else {
        await paymentRepository.updateStatus(
          payment.id,
          'failed',
          {
            errorMessage: error.message,
            nextRetryAt: null,
          },
          client
        );

        await paymentRepository.logEvent(
          payment.id,
          'PAYMENT_FAILED',
          'processing',
          'failed',
          { 
            error: error.message,
            errorCode: error.code,
            finalAttempt: payment.retryCount + 1,
          },
          client
        );

        // Cache failure response
        const response = this._formatResponse({
          ...payment,
          status: 'failed',
          errorMessage: error.message,
        });
        await idempotencyService.saveResponse(payment.idempotencyKey, response, client);

        paymentLog.error('Payment failed permanently', { error: error.message });
      }

      await paymentRepository.releaseLock(payment.id, lockerId, client);

      return this._formatResponse(
        await paymentRepository.findById(payment.id, client)
      );
    });
  }

  /**
   * Handles webhook callbacks from the gateway.
   * Must be idempotent and handle out-of-order delivery.
   */
  async handleWebhook(webhookData) {
    const { paymentId, gatewayRef, status, timestamp } = webhookData;
    const paymentLog = logger.child({ paymentId, webhookStatus: status });

    return db.transaction(async (client) => {
      const payment = await paymentRepository.findById(paymentId, client);

      if (!payment) {
        paymentLog.warn('Webhook for unknown payment');
        return { processed: false, reason: 'Payment not found' };
      }

      // Idempotency: ignore duplicate webhooks
      if (payment.gatewayRef === gatewayRef && payment.status === status) {
        paymentLog.debug('Duplicate webhook ignored');
        return { processed: false, reason: 'Duplicate webhook' };
      }

      // Handle state transitions
      const validTransitions = {
        pending: ['processing', 'success', 'failed'],
        processing: ['success', 'failed'],
        success: [], // Terminal
        failed: [],  // Terminal
      };

      if (!validTransitions[payment.status]?.includes(status)) {
        paymentLog.warn('Invalid state transition', {
          currentStatus: payment.status,
          webhookStatus: status,
        });
        
        // Log conflicting webhook but don't change state
        await paymentRepository.logEvent(
          paymentId,
          'WEBHOOK_CONFLICT',
          payment.status,
          payment.status,
          { webhookStatus: status, gatewayRef, ignored: true },
          client
        );
        
        return { processed: false, reason: 'Invalid state transition' };
      }

      // Apply webhook update
      await paymentRepository.updateStatus(
        paymentId,
        status,
        {
          gatewayRef,
          nextRetryAt: null,
        },
        client
      );

      await paymentRepository.logEvent(
        paymentId,
        'WEBHOOK_PROCESSED',
        payment.status,
        status,
        { gatewayRef, webhookTimestamp: timestamp },
        client
      );

      paymentLog.info('Webhook processed', { newStatus: status });

      return { processed: true, newStatus: status };
    });
  }

  async getPaymentStatus(paymentId) {
    const payment = await paymentRepository.findById(paymentId);
    if (!payment) {
      return null;
    }
    return this._formatResponse(payment);
  }

  _formatResponse(payment) {
    return {
      id: payment.id,
      status: payment.status,
      amount: payment.amount,
      currency: payment.currency,
      gatewayRef: payment.gatewayRef,
      errorMessage: payment.errorMessage,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
      completedAt: payment.completedAt,
    };
  }
}

module.exports = new PaymentService();
