'use strict';
const pino = require('pino');
function createLogger(level = 'info') {
  return pino({ level, redact: { paths: ['req.headers.authorization', 'req.headers.cookie'], censor: '[REDACTED]' } });
}
module.exports = { createLogger };
