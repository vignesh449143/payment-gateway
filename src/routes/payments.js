// src/routes/payments.js

const express = require('express');
const paymentService = require('../services/paymentService');
const logger = require('../utils/logger');

const router = express.Router();

/**
 * POST /payments
 * Initiates a new payment. Requires Idempotency-Key header.
 */

/**
 * @swagger
 * /payments:
 *   post:
 *     summary: Create payment
 *     tags:
 *       - Payments
 *
 *     requestBody:
 *       required: true
 *
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *
 *             properties:
 *               amount:
 *                 type: number
 *
 *               currency:
 *                 type: string
 *
 *     responses:
 *       200:
 *         description: Payment created successfully
 */
router.post('/', async (req, res, next) => {
  try {
    const idempotencyKey = req.headers['idempotency-key'];
    
    if (!idempotencyKey) {
      return res.status(400).json({
        error: 'Missing Idempotency-Key header',
        code: 'MISSING_IDEMPOTENCY_KEY',
      });
    }

    const { amount, currency, metadata } = req.body;

    // Basic validation
    if (!amount || typeof amount !== 'number' || amount <= 0) {
      return res.status(400).json({
        error: 'Invalid amount',
        code: 'INVALID_AMOUNT',
      });
    }

    if (!currency || typeof currency !== 'string' || currency.length !== 3) {
      return res.status(400).json({
        error: 'Invalid currency',
        code: 'INVALID_CURRENCY',
      });
    }

    const payment = await paymentService.initiatePayment(
      { amount, currency, metadata },
      idempotencyKey
    );

    // Trigger async processing (fire-and-forget)
    setImmediate(() => {
      paymentService.processPayment(payment.id).catch(err => {
        logger.error('Async processing error', { 
          paymentId: payment.id, 
          error: err.message 
        });
      });
    });

    res.status(201).json(payment);
  } catch (error) {
    if (error.code === 'IDEMPOTENCY_CONFLICT') {
      return res.status(422).json({
        error: error.message,
        code: error.code,
      });
    }
    next(error);
  }
});

/**
 * GET /payments/:id
 * Retrieves payment status.
 */
router.get('/:id', async (req, res, next) => {
  try {
    const payment = await paymentService.getPaymentStatus(req.params.id);
    
    if (!payment) {
      return res.status(404).json({
        error: 'Payment not found',
        code: 'NOT_FOUND',
      });
    }

    res.json(payment);
  } catch (error) {
    next(error);
  }
});

/**
 * POST /webhooks/gateway
 * Handles callbacks from the payment gateway.
 */
router.post('/webhooks/gateway', async (req, res, next) => {
  try {
    const { paymentId, gatewayRef, status, timestamp } = req.body;

    if (!paymentId || !status) {
      return res.status(400).json({
        error: 'Invalid webhook payload',
        code: 'INVALID_PAYLOAD',
      });
    }

    const result = await paymentService.handleWebhook({
      paymentId,
      gatewayRef,
      status,
      timestamp,
    });

    res.json(result);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
