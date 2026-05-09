// src/services/idempotencyService.js

const crypto = require('crypto');
const db = require('../db/pool');
const logger = require('../utils/logger');

class IdempotencyService {
  /**
   * Generates a hash of the request body to detect conflicting requests
   * using the same idempotency key but different payloads.
   */
  hashRequest(body) {
    const normalized = JSON.stringify(body, Object.keys(body).sort());
    return crypto.createHash('sha256').update(normalized).digest('hex');
  }

  async checkAndSet(key, requestHash, client) {
    // Try to find existing key
    const existing = await client.query(
      'SELECT * FROM idempotency_keys WHERE key = $1',
      [key]
    );

    if (existing.rows.length > 0) {
      const record = existing.rows[0];
      
      // Check for request mismatch (different payload, same key)
      if (record.request_hash !== requestHash) {
        const error = new Error('Idempotency key reused with different request body');
        error.code = 'IDEMPOTENCY_CONFLICT';
        throw error;
      }

      // Return cached response if available
      if (record.response) {
        return { cached: true, response: record.response, paymentId: record.payment_id };
      }

      // Request is still processing
      return { cached: false, inProgress: true, paymentId: record.payment_id };
    }

    // Create new idempotency record
    await client.query(
      `INSERT INTO idempotency_keys (key, request_hash, payment_id)
       VALUES ($1, $2, NULL)`,
      [key, requestHash]
    );

    return { cached: false, inProgress: false };
  }

  async linkPayment(key, paymentId, client = db) {
    await client.query(
      'UPDATE idempotency_keys SET payment_id = $1 WHERE key = $2',
      [paymentId, key]
    );
  }

  async saveResponse(key, response, client = db) {
    await client.query(
      'UPDATE idempotency_keys SET response = $1 WHERE key = $2',
      [JSON.stringify(response), key]
    );
  }

  async cleanup() {
    const result = await db.query(
      'DELETE FROM idempotency_keys WHERE expires_at < NOW()'
    );
    logger.info('Cleaned up expired idempotency keys', { count: result.rowCount });
  }
}

module.exports = new IdempotencyService();
