// src/repositories/paymentRepository.js

const db = require('../db/pool');
const logger = require('../utils/logger');

class PaymentRepository {
  async create(payment, client = db) {
    const query = `
      INSERT INTO payments (idempotency_key, amount, currency, metadata, max_retries)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `;
    const values = [
      payment.idempotencyKey,
      payment.amount,
      payment.currency,
      JSON.stringify(payment.metadata || {}),
      payment.maxRetries || 3,
    ];
    
    const result = await client.query(query, values);
    return this._mapRow(result.rows[0]);
  }

  async findById(id, client = db) {
    const result = await client.query(
      'SELECT * FROM payments WHERE id = $1',
      [id]
    );
    return result.rows[0] ? this._mapRow(result.rows[0]) : null;
  }

  async findByIdempotencyKey(key, client = db) {
    const result = await client.query(
      'SELECT * FROM payments WHERE idempotency_key = $1',
      [key]
    );
    return result.rows[0] ? this._mapRow(result.rows[0]) : null;
  }

  /**
   * Acquires a row-level lock using SELECT FOR UPDATE with SKIP LOCKED.
   * Returns null if the row is already locked by another process.
   */
  async acquireLock(paymentId, lockerId, durationMs, client) {
    const lockUntil = new Date(Date.now() + durationMs);
    
    const result = await client.query(
      `UPDATE payments 
       SET locked_until = $1, locked_by = $2, updated_at = NOW()
       WHERE id = $3 
         AND (locked_until IS NULL OR locked_until < NOW())
         AND status NOT IN ('success', 'failed')
       RETURNING *`,
      [lockUntil, lockerId, paymentId]
    );
    
    if (result.rows.length === 0) {
      return null; // Could not acquire lock
    }
    
    return this._mapRow(result.rows[0]);
  }

  async releaseLock(paymentId, lockerId, client = db) {
    await client.query(
      `UPDATE payments 
       SET locked_until = NULL, locked_by = NULL, updated_at = NOW()
       WHERE id = $1 AND locked_by = $2`,
      [paymentId, lockerId]
    );
  }

  async updateStatus(paymentId, status, updates = {}, client = db) {
    const setClauses = ['status = $2', 'updated_at = NOW()'];
    const values = [paymentId, status];
    let paramIndex = 3;

    if (updates.gatewayRef !== undefined) {
      setClauses.push(`gateway_ref = $${paramIndex++}`);
      values.push(updates.gatewayRef);
    }
    if (updates.errorMessage !== undefined) {
      setClauses.push(`error_message = $${paramIndex++}`);
      values.push(updates.errorMessage);
    }
    if (updates.retryCount !== undefined) {
      setClauses.push(`retry_count = $${paramIndex++}`);
      values.push(updates.retryCount);
    }
    if (updates.nextRetryAt !== undefined) {
      setClauses.push(`next_retry_at = $${paramIndex++}`);
      values.push(updates.nextRetryAt);
    }
    if (status === 'success' || status === 'failed') {
      setClauses.push(`completed_at = NOW()`);
    }

    const query = `
      UPDATE payments SET ${setClauses.join(', ')}
      WHERE id = $1
      RETURNING *
    `;
    
    const result = await client.query(query, values);
    return result.rows[0] ? this._mapRow(result.rows[0]) : null;
  }

  async findPendingRetries(limit = 10, client = db) {
    const result = await client.query(
      `SELECT * FROM payments 
       WHERE status = 'pending' 
         AND next_retry_at IS NOT NULL 
         AND next_retry_at <= NOW()
         AND (locked_until IS NULL OR locked_until < NOW())
         AND retry_count < max_retries
       ORDER BY next_retry_at ASC
       LIMIT $1`,
      [limit]
    );
    return result.rows.map(this._mapRow);
  }

  async logEvent(paymentId, eventType, fromStatus, toStatus, details = {}, client = db) {
    await client.query(
      `INSERT INTO payment_events (payment_id, event_type, from_status, to_status, details)
       VALUES ($1, $2, $3, $4, $5)`,
      [paymentId, eventType, fromStatus, toStatus, JSON.stringify(details)]
    );
  }

  _mapRow(row) {
    return {
      id: row.id,
      idempotencyKey: row.idempotency_key,
      amount: parseFloat(row.amount),
      currency: row.currency,
      status: row.status,
      gatewayRef: row.gateway_ref,
      retryCount: row.retry_count,
      maxRetries: row.max_retries,
      nextRetryAt: row.next_retry_at,
      lockedUntil: row.locked_until,
      lockedBy: row.locked_by,
      metadata: row.metadata,
      errorMessage: row.error_message,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      completedAt: row.completed_at,
    };
  }
}

module.exports = new PaymentRepository();
