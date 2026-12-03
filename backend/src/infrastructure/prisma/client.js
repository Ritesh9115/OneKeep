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
const { instrumentDriverAdapterFactory } = require('../../middleware/timing/serverTiming');

let prismaInstance = null;
let currentPoolConfig = null;
let activeWarmupPromise = null;
let warmupState = {
  completed: false,
  ok: false,
  latencyMs: null,
  lastAttemptAt: null,
  error: null,
};

function resetWarmupState() {
  activeWarmupPromise = null;
  warmupState = {
    completed: false,
    ok: false,
    latencyMs: null,
    lastAttemptAt: null,
    error: null,
  };
}

function redactConnectionStrings(message) {
  if (!message || typeof message !== 'string') return 'Database warm-up failed';
  return message.replace(/(?:postgresql|postgres):\/\/[^\s]+/gi, '[REDACTED_DB_URL]');
}

/**
 * Manually set or override the PrismaClient instance (e.g. for testing with mocks)
 * 
 * @param {PrismaClient|Object} client
 */
function setPrismaClient(client) {
  prismaInstance = client;
  resetWarmupState();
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
      opts.adapter = instrumentDriverAdapterFactory(new PrismaPg(poolConfig));

      logger.info('Configured PostgreSQL connection pool with hardened TLS', {
        provider: poolConfig.provider,
        minConnections: poolConfig.min,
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
 * Execute a single-flight awaited PostgreSQL warm-up query (`SELECT 1 AS ok`)
 * using the shared PrismaClient so the underlying pg.Pool opens and retains a
 * live TCP/TLS connection before traffic readiness is reported.
 *
 * @param {PrismaClient} [prismaOrOptions]
 * @param {Object} [maybeOptions]
 * @returns {Promise<{ ok: boolean, latencyMs: number }>}
 */
async function warmUpDatabase(prismaOrOptions = null, maybeOptions = {}) {
  const isOptionsObj =
    prismaOrOptions &&
    typeof prismaOrOptions === 'object' &&
    typeof prismaOrOptions.$queryRaw !== 'function' &&
    !('prisma' in prismaOrOptions);
  const options = isOptionsObj ? prismaOrOptions : maybeOptions || {};
  const client =
    (!isOptionsObj && prismaOrOptions) ||
    options.prisma ||
    getPrismaClient();

  if (activeWarmupPromise) {
    return activeWarmupPromise;
  }

  const maxAttempts = Math.max(1, parseInt(options.maxAttempts ?? 2, 10) || 2);
  const retryDelayMs = Math.max(0, parseInt(options.retryDelayMs ?? 500, 10) || 0);

  activeWarmupPromise = (async () => {
    const start = Date.now();
    let lastError = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const rows = await client.$queryRaw`SELECT 1 AS ok`;
        const firstRow = Array.isArray(rows) ? rows[0] : rows;
        const okValue =
          firstRow && typeof firstRow === 'object'
            ? firstRow.ok ?? firstRow.ping ?? Object.values(firstRow)[0]
            : firstRow;

        if (Number(okValue) !== 1) {
          throw new Error('Unexpected warm-up query response: SELECT 1 AS ok did not return 1');
        }

        const latencyMs = Date.now() - start;
        warmupState = {
          completed: true,
          ok: true,
          latencyMs,
          lastAttemptAt: new Date().toISOString(),
          error: null,
        };
        logger.info('PostgreSQL connection pool warmed up successfully', {
          latencyMs,
          attempt,
        });
        return { ok: true, latencyMs };
      } catch (err) {
        lastError = err;
        const safeErr = redactConnectionStrings(err?.message);
        logger.warn('PostgreSQL warm-up query attempt failed', {
          attempt,
          maxAttempts,
          error: safeErr,
        });

        if (attempt < maxAttempts && retryDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
        }
      }
    }

    const latencyMs = Date.now() - start;
    const safeErrorMsg = redactConnectionStrings(lastError?.message);
    warmupState = {
      completed: true,
      ok: false,
      latencyMs,
      lastAttemptAt: new Date().toISOString(),
      error: safeErrorMsg,
    };
    throw new Error(`PostgreSQL warm-up failed after ${maxAttempts} attempt(s): ${safeErrorMsg}`);
  })().finally(() => {
    activeWarmupPromise = null;
  });

  return activeWarmupPromise;
}

function getDatabaseWarmupState() {
  return { ...warmupState };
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
  resetWarmupState();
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
  warmUpDatabase,
  getDatabaseWarmupState,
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
