// =========================================================================
// ONE KEEP — Prisma Client Singleton & Database Adapter
// Manages single database client lifecycle with hardened TLS, connection pooling,
// graceful teardown, and health pings
// =========================================================================

const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { logger } = require('../logger/logger');
const config = require('../../config/env');
const { resolvePoolConfig } = require('../database/databaseConfig');

let prismaInstance = null;
let currentPoolConfig = null;

/**
 * Manually set or override the PrismaClient instance (e.g. for testing with mocks)
 * 
 * @param {PrismaClient|Object} client
 */
function setPrismaClient(client) {
  prismaInstance = client;
}

/**
 * Returns the singleton instance of PrismaClient
 * 
 * @param {Object} [options]
 * @param {boolean} [options.isWorker] - Whether this client is used by a background worker
 * @param {boolean} [options.forceNew] - Force creation of a new instance (useful for tests)
 * @returns {PrismaClient}
 */
function getPrismaClient(options = {}) {
  if (config.env === 'staging') {
    config.validateEnv();
  }

  if (!prismaInstance || options.forceNew) {
    const opts = {
      log: config.isDevelopment ? ['warn', 'error'] : ['error'],
    };

    const connectionString = process.env.DATABASE_URL || config.databaseUrl || 'postgresql://postgres:postgres@localhost:5432/postgres';
    if (connectionString) {
      const poolConfig = resolvePoolConfig({
        connectionString,
        isWorker: options.isWorker,
      });

      currentPoolConfig = poolConfig;
      opts.adapter = new PrismaPg(poolConfig);

      logger.info('Configured PostgreSQL connection pool with hardened TLS', {
        provider: poolConfig.provider,
        maxConnections: poolConfig.max,
        idleTimeoutMs: poolConfig.idleTimeoutMillis,
        connTimeoutMs: poolConfig.connectionTimeoutMillis,
        tlsEnabled: Boolean(poolConfig.ssl),
        rejectUnauthorized: poolConfig.ssl ? poolConfig.ssl.rejectUnauthorized : false,
        isWorker: poolConfig.isWorker,
      });
    }

    const client = new PrismaClient(opts);
    prismaInstance = client;
    logger.info('Initialized Prisma Client singleton');
    return client;
  }
  return prismaInstance;
}

/**
 * Perform a database connectivity health check
 * 
 * @param {PrismaClient} [prisma]
 * @returns {Promise<{ ok: boolean, latencyMs: number, error?: string }>}
 */
async function pingDatabase(prisma = getPrismaClient()) {
  const start = Date.now();
  try {
    // Run minimal raw query
    await prisma.$queryRaw`SELECT 1 as ping`;
    const latencyMs = Date.now() - start;
    return { ok: true, latencyMs };
  } catch (err) {
    const latencyMs = Date.now() - start;
    logger.error('Database health ping failed', { error: err.message, latencyMs });
    return { ok: false, latencyMs, error: err.message };
  }
}

/**
 * Gracefully disconnect Prisma Client and drain the connection pool
 */
async function disconnectPrisma() {
  if (prismaInstance) {
    try {
      if (typeof prismaInstance.$disconnect === 'function') {
        await prismaInstance.$disconnect();
      }
      logger.info('Disconnected Prisma Client successfully');
    } catch (err) {
      logger.error('Error disconnecting Prisma Client', { error: err.message });
    } finally {
      prismaInstance = null;
      currentPoolConfig = null;
    }
  } else {
    currentPoolConfig = null;
  }
}

/**
 * Get current active pool configuration (read-only inspection for metrics and tests)
 */
function getCurrentPoolConfig() {
  return currentPoolConfig ? { ...currentPoolConfig } : null;
}

const exportsObject = {
  getPrismaClient,
  setPrismaClient,
  pingDatabase,
  disconnectPrisma,
  getCurrentPoolConfig,
  get prisma() {
    return getPrismaClient();
  },
};

// Proxy to allow direct usage as either `const { getPrismaClient } = require(...)`
// or `const prisma = require(...)` where `prisma.user`, `prisma.$queryRaw`, etc. work seamlessly
module.exports = new Proxy(exportsObject, {
  get(target, prop, receiver) {
    if (prop in target) {
      return Reflect.get(target, prop, receiver);
    }
    const client = getPrismaClient();
    const val = client[prop];
    if (typeof val === 'function') {
      return val.bind(client);
    }
    return val;
  },
});
