// =========================================================================
// ONE KEEP — HTTP Server Entrypoint
// Initializes HTTP listener with graceful teardown and process signal handling
// =========================================================================

const { app } = require('./app');
const config = require('./config/env');
const { logger } = require('./infrastructure/logger/logger');
const { redisManager } = require('./infrastructure/cache/redis.client');
const { prewarmJwks } = require('./infrastructure/auth/supabaseAuth');
const { getPrismaClient, warmUpDatabase, disconnectPrisma } = require('./infrastructure/prisma/client');

let server = null;
let startupPromise = null;

async function startServer(port = config.port, options = {}) {
  if (server && server.listening) {
    return server;
  }
  if (startupPromise) {
    return startupPromise;
  }

  startupPromise = (async () => {
    // Validate configuration before initializing pools or binding socket
    config.validateEnv();

    const prismaClient = options.prisma || getPrismaClient();
    const warmupFn = options.warmUpDatabase || warmUpDatabase;
    // Warm every dependency the first session refresh needs. Only the database is required to start.
    await Promise.all([
      warmupFn(prismaClient, options.warmupOptions || {}),
      ...(config.isTest ? [] : [redisManager.waitUntilReady(3000), prewarmJwks()]),
    ]);

    const httpApp = options.app || app;
    return await new Promise((resolve, reject) => {
      let listeningServer = null;
      listeningServer = httpApp.listen(port, () => {
        queueMicrotask(() => {
          server = listeningServer;
          logger.info(`ONE KEEP Server listening on port ${port}`, {
            port,
            environment: config.env,
            safeConfig: config.getSafeSummary(),
          });
          resolve(listeningServer);
        });
      });
      if (listeningServer && typeof listeningServer.once === 'function') {
        listeningServer.once('error', reject);
      }
    });
  })().finally(() => {
    startupPromise = null;
  });

  return startupPromise;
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
  startServer().catch(async (err) => {
    logger.error('Server startup failed before readiness', {
      error: err?.message || String(err),
    });
    await disconnectPrisma();
    process.exit(1);
  });
}

module.exports = {
  startServer,
  gracefulShutdown,
};

