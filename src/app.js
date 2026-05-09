const express = require('express');

const paymentRoutes = require('./routes/payments');

const errorHandler = require('./middleware/errorHandler');
const rateLimiter = require('./middleware/rateLimiter');

const logger = require('./utils/logger');

const swaggerUi = require('swagger-ui-express');
const swaggerSpec = require('./docs/swagger');
const cors = require('cors');
const app = express();
const helmet = require('helmet');

app.use(helmet());

/**
 * Global rate limiter
 */
app.use(rateLimiter);

app.use(cors());

/**
 * Request logging
 */
app.use((req, res, next) => {
  const start = Date.now();

  res.on('finish', () => {
    logger.info('Request completed', {
      method: req.method,
      path: req.path,
      status: res.statusCode,
      duration: Date.now() - start,
    });
  });

  next();
});

app.use(express.json());

/**
 * Swagger Docs
 */
app.use(
  '/api-docs',
  swaggerUi.serve,
  swaggerUi.setup(swaggerSpec)
);

/**
 * Routes
 */
app.use('/payments', paymentRoutes);

/**
 * Health check
 */
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
  });
});

/**
 * Error handling
 */
app.use(errorHandler);

module.exports = app;