'use strict';
require('dotenv').config({ quiet: true });
const http = require('node:http');
const { loadEnvironment } = require('./config/environment');
const { createLogger } = require('./utils/logger');
const { createApp } = require('./app');
const { createDatabasePool } = require('./database/pool');
const { createSessionStore, storeReady, clearStore, closeStore } = require('./session/store');
const { startAssessmentScheduler } = require('./services/assessment-scheduler');

async function start() {
  const config = loadEnvironment();
  const logger = createLogger(config.LOG_LEVEL);
  let appHandler = null;
  const server = http.createServer((req, res) => {
    if (appHandler) return appHandler(req, res);
    res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '5' });
    res.end('Application is starting');
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 20000;
  server.keepAliveTimeout = 5000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.PORT, '0.0.0.0', resolve);
  });
  logger.info({ port: config.PORT, environment: config.NODE_ENV }, 'Quick Quiz listener ready');

  let pool;
  let store;
  let stopAssessmentScheduler = async () => {};
  try {
    pool = await createDatabasePool(config);
    const sessionSetup = createSessionStore(config);
    const sessionMiddleware = sessionSetup.middleware;
    store = sessionSetup.store;
    await storeReady(store);
    appHandler = createApp({ config, logger, pool, sessionMiddleware });
    startAssessmentScheduler(pool, logger)
      .then((stop) => { stopAssessmentScheduler = stop; })
      .catch((error) => logger.error({ err: error }, 'Assessment scheduler failed to start'));
  } catch (error) {
    server.close();
    if (store) {
      try { await closeStore(store); } catch (cleanupError) { logger.error({ err: cleanupError }, 'Could not close session store after startup failure'); }
    }
    if (pool) {
      try { await pool.end(); } catch (cleanupError) { logger.error({ err: cleanupError }, 'Could not close database pool after startup failure'); }
    }
    throw error;
  }
  logger.info({ port: config.PORT, environment: config.NODE_ENV }, 'Quick Quiz listening');

  let shuttingDown = false;
  const shutdown = async (signal, fatal = false) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger[fatal ? 'fatal' : 'info']({ signal }, 'Shutting down');
    const force = setTimeout(() => { logger.error('Shutdown timed out'); process.exit(1); }, 10000);
    force.unref();
    server.close(async (err) => {
      clearTimeout(force);
      if (err) logger.error({ err }, 'HTTP server close failed');
      await stopAssessmentScheduler();
      try { await clearStore(store); } catch (cleanupError) { logger.error({ err: cleanupError }, 'Could not clear sessions on shutdown'); }
      try { await closeStore(store); } catch (cleanupError) { logger.error({ err: cleanupError }, 'Could not close session store'); }
      try { await pool.end(); } catch (cleanupError) { logger.error({ err: cleanupError }, 'Could not close database pool'); }
      process.exit(fatal || err ? 1 : 0);
    });
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('uncaughtException', (err) => { logger.fatal({ err }, 'Uncaught exception'); shutdown('uncaughtException', true); });
  process.once('unhandledRejection', (err) => { logger.fatal({ err }, 'Unhandled rejection'); shutdown('unhandledRejection', true); });
  return { server };
}

start().catch((err) => { console.error('Application startup failed:', err.message); process.exitCode = 1; });
module.exports = { start };
