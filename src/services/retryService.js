// src/services/retryService.js

const config = require('../config');

class RetryService {
  constructor() {
    this.baseDelayMs = config.retry.baseDelayMs;
    this.maxDelayMs = config.retry.maxDelayMs;
    this.jitterFactor = config.retry.jitterFactor;
  }

  /**
   * Calculates the next retry time using exponential backoff with jitter.
   * Formula: min(maxDelay, baseDelay * 2^attempt) + random jitter
   */
  calculateNextRetry(attemptNumber) {
    const exponentialDelay = this.baseDelayMs * Math.pow(2, attemptNumber);
    const cappedDelay = Math.min(exponentialDelay, this.maxDelayMs);
    
    // Add jitter: ±20% of the delay
    const jitter = cappedDelay * this.jitterFactor * (Math.random() * 2 - 1);
    const finalDelay = Math.max(0, cappedDelay + jitter);
    
    return new Date(Date.now() + finalDelay);
  }

  shouldRetry(payment, error) {
    // Check if we've exceeded max retries
    if (payment.retryCount >= payment.maxRetries) {
      return false;
    }

    // Only retry if the error is marked as retryable
    if (error && error.retryable === false) {
      return false;
    }

    // Don't retry terminal states
    if (payment.status === 'success' || payment.status === 'failed') {
      return false;
    }

    return true;
  }
}

module.exports = new RetryService();
