// tests/integration/concurrency.test.js

const request = require('supertest');
const { v4: uuidv4 } = require('uuid');
const app = require('../../src/app');
const db = require('../../src/db/pool');

describe('Concurrency Control', () => {
  beforeEach(async () => {
    await db.query('DELETE FROM payment_events');
    await db.query('DELETE FROM idempotency_keys');
    await db.query('DELETE FROM payments');
  });

  it('should prevent parallel processing of same payment', async () => {
    const idempotencyKey = uuidv4();
    
    // Create payment
    const createResponse = await request(app)
      .post('/payments')
      .set('Idempotency-Key', idempotencyKey)
      .send({ amount: 100, currency: 'USD' });

    const paymentId = createResponse.body.id;

    // Simulate concurrent processing attempts
    const paymentService = require('../../src/services/paymentService');
    
    const results = await Promise.all([
      paymentService.processPayment(paymentId),
      paymentService.processPayment(paymentId),
      paymentService.processPayment(paymentId),
    ]);

    // Only one should have actually processed (others return null from lock failure)
    const processed = results.filter(r => r !== null);
    expect(processed.length).toBeLessThanOrEqual(1);

    // Check events - should not have duplicate PROCESSING_STARTED
    const events = await db.query(
      `SELECT * FROM payment_events 
       WHERE payment_id = $1 AND event_type = 'PROCESSING_STARTED'`,
      [paymentId]
    );
    
    expect(events.rows.length).toBeLessThanOrEqual(1);
  });

  it('should handle concurrent requests with same idempotency key', async () => {
    const idempotencyKey = uuidv4();
    const payload = { amount: 100, currency: 'USD' };

    // Fire multiple concurrent requests
    const responses = await Promise.all(
      Array(5).fill(null).map(() =>
        request(app)
          .post('/payments')
          .set('Idempotency-Key', idempotencyKey)
          .send(payload)
      )
    );

    // All should succeed with same payment ID
    const paymentIds = responses.map(r => r.body.id).filter(Boolean);
    expect(new Set(paymentIds).size).toBe(1);

    // Should only have one payment in DB
    const payments = await db.query(
      'SELECT * FROM payments WHERE idempotency_key = $1',
      [idempotencyKey]
    );
    expect(payments.rows.length).toBe(1);
  });
});
