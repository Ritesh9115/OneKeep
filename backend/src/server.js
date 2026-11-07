// =========================================================================
// ONE KEEP — HTTP Server Entrypoint
// Initializes HTTP listener with graceful teardown and process signal handling
// =========================================================================

const { app } = require('./app');
const config = require('./config/env');
const { logger } = require('./infrastructure/logger/logger');
const { disconnectPrisma } = require('./infrastructure/prisma/client');

let server = null;

function startServer(port = config.port) {
  // Validate configuration before binding socket
  config.validateEnv();

  server = app.listen(port, () => {
    logger.info(`ONE KEEP Server listening on port ${port}`, {
      port,
      environment: config.env,
      safeConfig: config.getSafeSummary(),
    });
  });

  return server;
}

/**
 * Handle graceful process shutdown
 * 
 * @param {string} signal
 */
async function gracefulShutdown(signal) {
  logger.info(`Received ${signal}. Initiating graceful shutdown...`);

  if (server) {
    server.close(async () => {
      logger.info('HTTP server closed. Disconnecting database clients...');
      await disconnectPrisma();
      logger.info('Teardown complete. Exiting process.');
      process.exit(0);
    });

    // Force shutdown after 10-second timeout if hanging
    setTimeout(() => {
      logger.error('Graceful shutdown timed out. Forcefully terminating process.');
      process.exit(1);
    }, 10000).unref();
  } else {
    await disconnectPrisma();
    process.exit(0);
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Promise Rejection', {
    reason: reason instanceof Error ? reason.message : reason,
    stack: reason instanceof Error ? reason.stack : undefined,
  });
});

process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception thrown', {
    error: err.message,
    stack: err.stack,
  });
  // Cleanly exit on uncaught exception to avoid undefined state
  gracefulShutdown('uncaughtException');
});

if (require.main === module) {
  startServer();
}

module.exports = {
  startServer,
  gracefulShutdown,
};

