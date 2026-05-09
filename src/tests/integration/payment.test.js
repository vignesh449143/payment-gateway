// tests/integration/payment.test.js

const request = require('supertest');
const { v4: uuidv4 } = require('uuid');
const app = require('../../src/app');
const db = require('../../src/db/pool');

describe('Payment API', () => {
  beforeEach(async () => {
    // Clean test data
    await db.query('DELETE FROM payment_events');
    await db.query('DELETE FROM idempotency_keys');
    await db.query('DELETE FROM payments');
  });

  afterAll(async () => {
    await db.query('DELETE FROM payment_events');
    await db.query('DELETE FROM idempotency_keys');
    await db.query('DELETE FROM payments');
  });

  describe('POST /payments', () => {
    it('should create a new payment', async () => {
      const idempotencyKey = uuidv4();
      
      const response = await request(app)
        .post('/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send({
          amount: 100.50,
          currency: 'USD',
          metadata: { orderId: '12345' },
        });

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        status: 'pending',
        amount: 100.50,
        currency: 'USD',
      });
      expect(response.body.id).toBeDefined();
    });

    it('should return same response for duplicate idempotency key', async () => {
      const idempotencyKey = uuidv4();
      const payload = {
        amount: 100.50,
        currency: 'USD',
      };

      const response1 = await request(app)
        .post('/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send(payload);

      // Wait for processing to potentially complete
      await new Promise(r => setTimeout(r, 100));

      const response2 = await request(app)
        .post('/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send(payload);

      expect(response1.body.id).toBe(response2.body.id);
    });

    it('should reject conflicting idempotency key', async () => {
      const idempotencyKey = uuidv4();

      await request(app)
        .post('/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send({ amount: 100, currency: 'USD' });

      const response = await request(app)
        .post('/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send({ amount: 200, currency: 'USD' }); // Different amount

      expect(response.status).toBe(422);
      expect(response.body.code).toBe('IDEMPOTENCY_CONFLICT');
    });

    it('should require idempotency key', async () => {
      const response = await request(app)
        .post('/payments')
        .send({ amount: 100, currency: 'USD' });

      expect(response.status).toBe(400);
      expect(response.body.code).toBe('MISSING_IDEMPOTENCY_KEY');
    });

    it('should validate amount', async () => {
      const response = await request(app)
        .post('/payments')
        .set('Idempotency-Key', uuidv4())
        .send({ amount: -100, currency: 'USD' });

      expect(response.status).toBe(400);
      expect(response.body.code).toBe('INVALID_AMOUNT');
    });
  });

  describe('GET /payments/:id', () => {
    it('should return payment status', async () => {
      const idempotencyKey = uuidv4();
      
      const createResponse = await request(app)
        .post('/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send({ amount: 100, currency: 'USD' });

      const response = await request(app)
        .get(`/payments/${createResponse.body.id}`);

      expect(response.status).toBe(200);
      expect(response.body.id).toBe(createResponse.body.id);
    });

    it('should return 404 for unknown payment', async () => {
      const response = await request(app)
        .get(`/payments/${uuidv4()}`);

      expect(response.status).toBe(404);
    });
  });

  describe('POST /payments/webhooks/gateway', () => {
    it('should process valid webhook', async () => {
      const idempotencyKey = uuidv4();
      
      const createResponse = await request(app)
        .post('/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send({ amount: 100, currency: 'USD' });

      const webhookResponse = await request(app)
        .post('/payments/webhooks/gateway')
        .send({
          paymentId: createResponse.body.id,
          gatewayRef: 'GW-12345',
          status: 'success',
          timestamp: new Date().toISOString(),
        });

      expect(webhookResponse.status).toBe(200);
      expect(webhookResponse.body.processed).toBe(true);

      // Verify status updated
      const statusResponse = await request(app)
        .get(`/payments/${createResponse.body.id}`);
      
      expect(statusResponse.body.status).toBe('success');
    });

    it('should ignore duplicate webhooks', async () => {
      const idempotencyKey = uuidv4();
      
      const createResponse = await request(app)
        .post('/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send({ amount: 100, currency: 'USD' });

      const webhookPayload = {
        paymentId: createResponse.body.id,
        gatewayRef: 'GW-12345',
        status: 'success',
        timestamp: new Date().toISOString(),
      };

      await request(app)
        .post('/payments/webhooks/gateway')
        .send(webhookPayload);

      const duplicateResponse = await request(app)
        .post('/payments/webhooks/gateway')
        .send(webhookPayload);

      expect(duplicateResponse.body.processed).toBe(false);
      expect(duplicateResponse.body.reason).toBe('Duplicate webhook');
    });
  });
});
