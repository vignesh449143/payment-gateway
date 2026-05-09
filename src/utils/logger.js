// src/utils/logger.js

const pino = require('pino');

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  formatters: {
    level: (label) => ({ level: label }),
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});

module.exports = {
  info: (msg, data = {}) => logger.info(data, msg),
  warn: (msg, data = {}) => logger.warn(data, msg),
  error: (msg, data = {}) => logger.error(data, msg),
  debug: (msg, data = {}) => logger.debug(data, msg),
  
  child: (bindings) => {
    const child = logger.child(bindings);
    return {
      info: (msg, data = {}) => child.info(data, msg),
      warn: (msg, data = {}) => child.warn(data, msg),
      error: (msg, data = {}) => child.error(data, msg),
      debug: (msg, data = {}) => child.debug(data, msg),
    };
  },
};
