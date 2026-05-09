// tests/unit/retryService.test.js

const retryService = require('../../src/services/retryService');

describe('RetryService', () => {
  describe('calculateNextRetry', () => {
    it('should use exponential backoff', () => {
      const baseDelay = 1000;
      
      // Mock config temporarily
      retryService.baseDelayMs = baseDelay;
      retryService.maxDelayMs = 30000;
      retryService.jitterFactor = 0;

      const delay0 = retryService.calculateNextRetry(0);
      const delay1 = retryService.calculateNextRetry(1);
      const delay2 = retryService.calculateNextRetry(2);

      // Without jitter, delays should double each attempt
      expect(delay0.getTime() - Date.now()).toBeCloseTo(1000, -2);
      expect(delay1.getTime() - Date.now()).toBeCloseTo(2000, -2);
      expect(delay2.getTime() - Date.now()).toBeCloseTo(4000, -2);
    });

    it('should cap delay at maxDelayMs', () => {
      retryService.baseDelayMs = 1000;
      retryService.maxDelayMs = 5000;
      retryService.jitterFactor = 0;

      const delay10 = retryService.calculateNextRetry(10); // Would be 1024000ms
      
      expect(delay10.getTime() - Date.now()).toBeLessThanOrEqual(5000);
    });
  });

  describe('shouldRetry', () => {
    it('should return false when max retries exceeded', () => {
      const payment = { retryCount: 3, maxRetries: 3, status: 'pending' };
      expect(retryService.shouldRetry(payment, { retryable: true })).toBe(false);
    });

    it('should return false for non-retryable errors', () => {
      const payment = { retryCount: 0, maxRetries: 3, status: 'pending' };
      expect(retryService.shouldRetry(payment, { retryable: false })).toBe(false);
    });

    it('should return true for retryable errors within limit', () => {
      const payment = { retryCount: 1, maxRetries: 3, status: 'pending' };
      expect(retryService.shouldRetry(payment, { retryable: true })).toBe(true);
    });

    it('should return false for terminal states', () => {
      const payment = { retryCount: 0, maxRetries: 3, status: 'success' };
      expect(retryService.shouldRetry(payment, { retryable: true })).toBe(false);
    });
  });
});
