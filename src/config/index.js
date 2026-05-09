// src/config/index.js

module.exports = {
    port: process.env.PORT || 3000,
    
    database: {
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT, 10) || 5432,
      database: process.env.DB_NAME || 'payments',
      user: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD || 'postgres',
      max: 20,
      idleTimeoutMillis: 30000,
    },
  
    retry: {
      maxAttempts: parseInt(process.env.MAX_RETRIES, 10) || 3,
      baseDelayMs: parseInt(process.env.RETRY_BASE_DELAY, 10) || 1000,
      maxDelayMs: parseInt(process.env.RETRY_MAX_DELAY, 10) || 30000,
      jitterFactor: 0.2,
    },
  
    gateway: {
      timeoutMs: parseInt(process.env.GATEWAY_TIMEOUT, 10) || 10000,
      successRate: parseFloat(process.env.GATEWAY_SUCCESS_RATE) || 0.7,
    },
  
    lock: {
      durationMs: parseInt(process.env.LOCK_DURATION, 10) || 60000,
    },
  
    idempotency: {
      ttlHours: 24,
    },
  };
  