// src/workers/retryWorker.js

const paymentRepository = require('../repositories/paymentRepository');
const paymentService = require('../services/paymentService');
const logger = require('../utils/logger');

class RetryWorker {
  constructor(options = {}) {
    this.pollIntervalMs = options.pollIntervalMs || 5000;
    this.batchSize = options.batchSize || 10;
    this.running = false;
    this.timer = null;
  }

  start() {
    if (this.running) return;
    
    this.running = true;
    logger.info('Retry worker started', { 
      pollInterval: this.pollIntervalMs,
      batchSize: this.batchSize 
    });
    
    this._poll();
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    logger.info('Retry worker stopped');
  }

  async _poll() {
    if (!this.running) return;

    try {
      const payments = await paymentRepository.findPendingRetries(this.batchSize);
      
      if (payments.length > 0) {
        logger.debug('Processing retry batch', { count: payments.length });
        
        // Process retries concurrently but with some limit
        await Promise.allSettled(
          payments.map(payment => this._processRetry(payment))
        );
      }
    } catch (error) {
      logger.error('Retry worker poll error', { error: error.message });
    }

    // Schedule next poll
    this.timer = setTimeout(() => this._poll(), this.pollIntervalMs);
  }

  async _processRetry(payment) {
    const retryLog = logger.child({ 
      paymentId: payment.id, 
      retryCount: payment.retryCount 
    });

    try {
      retryLog.info('Processing retry');
      await paymentService.processPayment(payment.id);
    } catch (error) {
      retryLog.error('Retry processing error', { error: error.message });
    }
  }
}

module.exports = RetryWorker;
