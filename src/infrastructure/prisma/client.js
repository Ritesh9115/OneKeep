// =========================================================================
// ONE KEEP — Prisma Client Singleton & Database Adapter
// Manages single database client lifecycle with graceful teardown and health pings
// =========================================================================

const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { logger } = require('../logger/logger');
const config = require('../../config/env');

let prismaInstance = null;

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
 * @returns {PrismaClient}
 */
function getPrismaClient() {
  if (!prismaInstance) {
    const opts = {
      log: config.isDevelopment ? ['warn', 'error'] : ['error'],
    };

    const connectionString = process.env.DATABASE_URL || config.databaseUrl;
    if (connectionString) {
      const isRemoteDb = connectionString.includes('supabase.co') || connectionString.includes('rds.amazonaws.com');
      const poolConfig = {
        connectionString,
        max: parseInt(process.env.DB_POOL_MAX || (isRemoteDb ? '10' : '20'), 10),
        idleTimeoutMillis: parseInt(process.env.DB_POOL_IDLE_TIMEOUT_MS || '30000', 10),
        connectionTimeoutMillis: parseInt(process.env.DB_POOL_CONN_TIMEOUT_MS || '10000', 10),
      };
      if (isRemoteDb && !connectionString.includes('sslmode=disable')) {
        poolConfig.ssl = { rejectUnauthorized: false };
      }
      opts.adapter = new PrismaPg(poolConfig);
    }

    prismaInstance = new PrismaClient(opts);
    logger.info('Initialized Prisma Client singleton');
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
 * Gracefully disconnect Prisma Client
 */
async function disconnectPrisma() {
  if (prismaInstance) {
    try {
      await prismaInstance.$disconnect();
      logger.info('Disconnected Prisma Client successfully');
    } catch (err) {
      logger.error('Error disconnecting Prisma Client', { error: err.message });
    } finally {
      prismaInstance = null;
    }
  }
}

const exportsObject = {
  getPrismaClient,
  setPrismaClient,
  pingDatabase,
  disconnectPrisma,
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


