// src/services/gatewaySimulator.js

const config = require('../config');
const logger = require('../utils/logger');

class GatewaySimulator {
  constructor() {
    this.successRate = config.gateway.successRate;
    this.timeoutMs = config.gateway.timeoutMs;
  }

  /**
   * Simulates an external payment gateway with random outcomes:
   * - Success (with reference ID)
   * - Failure (with error message)
   * - Timeout
   * - Network error
   */
  async processPayment(payment) {
    const startTime = Date.now();
    const paymentLog = logger.child({ paymentId: payment.id });
    
    // Simulate random processing delay (100ms to 5s)
    const delay = Math.random() * 4900 + 100;
    
    // 10% chance of timeout
    if (Math.random() < 0.1) {
      await this._sleep(this.timeoutMs + 1000);
      const error = new Error('Gateway timeout');
      error.code = 'GATEWAY_TIMEOUT';
      error.retryable = true;
      paymentLog.warn('Gateway timeout', { duration: Date.now() - startTime });
      throw error;
    }

    // 5% chance of network error
    if (Math.random() < 0.05) {
      const error = new Error('Network error connecting to gateway');
      error.code = 'NETWORK_ERROR';
      error.retryable = true;
      paymentLog.warn('Gateway network error');
      throw error;
    }

    await this._sleep(delay);

    // Determine success/failure based on configured rate
    if (Math.random() < this.successRate) {
      const result = {
        success: true,
        gatewayRef: `GW-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        processedAt: new Date().toISOString(),
      };
      paymentLog.info('Gateway success', { 
        duration: Date.now() - startTime,
        gatewayRef: result.gatewayRef 
      });
      return result;
    }

    // Simulate various failure types
    const failures = [
      { code: 'INSUFFICIENT_FUNDS', message: 'Insufficient funds', retryable: false },
      { code: 'CARD_DECLINED', message: 'Card declined by issuer', retryable: false },
      { code: 'GATEWAY_ERROR', message: 'Gateway internal error', retryable: true },
      { code: 'RATE_LIMITED', message: 'Too many requests', retryable: true },
    ];
    
    const failure = failures[Math.floor(Math.random() * failures.length)];
    const error = new Error(failure.message);
    error.code = failure.code;
    error.retryable = failure.retryable;
    
    paymentLog.warn('Gateway failure', { 
      duration: Date.now() - startTime,
      code: failure.code 
    });
    
    throw error;
  }

  _sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = new GatewaySimulator();
