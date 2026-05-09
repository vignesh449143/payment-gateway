// src/server.js

const app = require('./app');
const config = require('./config');
const logger = require('./utils/logger');
const RetryWorker = require('./workers/retryWorker');

const retryWorker = new RetryWorker();

const server = app.listen(config.port, () => {
  logger.info('Server started', { port: config.port });
  retryWorker.start();
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down');
  retryWorker.stop();
  server.close(() => {
    logger.info('Server closed');
    process.exit(0);
  });
});
