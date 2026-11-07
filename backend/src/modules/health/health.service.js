// =========================================================================
// ONE KEEP — Health & Readiness Domain Service
// Computes process metrics and checks downstream database availability
// Separates minimal public status from privileged infrastructure diagnostics
// =========================================================================

const { pingDatabase } = require('../../infrastructure/prisma/client');
const config = require('../../config/env');
const packageJson = require('../../../package.json');

/**
 * Strips hostnames, IP addresses, ports, and credentials from database errors
 * 
 * @param {string} err
 * @returns {string}
 */
function sanitizeDbError(err) {
  if (!err || typeof err !== 'string') return 'Database operation failed';
  // Strip connection URLs, hostnames, and IP addresses
  let sanitized = err.replace(/(?:postgresql|postgres):\/\/[^\s]+/gi, '[REDACTED_DB_URL]');
  sanitized = sanitized.replace(/(?:db\.[a-z0-9]+\.supabase\.co|localhost|127\.0\.0\.1)(?::\d+)?/gi, '[REDACTED_HOST]');
  return sanitized;
}

class HealthService {
  /**
   * @param {import('@prisma/client').PrismaClient} [prisma]
   */
  constructor(prisma = null) {
    this.prisma = prisma;
  }

  /**
   * Minimal public liveness status (zero diagnostic or process leakage)
   */
  getPublicLiveness() {
    return {
      status: 'UP',
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Detailed liveness metrics for authorized infrastructure monitoring
   */
  getDetailedLiveness() {
    const memory = process.memoryUsage();
    return {
      status: 'UP',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      pid: process.pid,
      environment: config.env,
      version: packageJson.version,
      memory: {
        rssMb: Math.round(memory.rss / (1024 * 1024)),
        heapUsedMb: Math.round(memory.heapUsed / (1024 * 1024)),
        heapTotalMb: Math.round(memory.heapTotal / (1024 * 1024)),
      },
    };
  }

  /**
   * Check live database connection ping
   */
  async checkDatabase() {
    return pingDatabase(this.prisma || undefined);
  }

  /**
   * Minimal public readiness status (200 READY or 503 UNHEALTHY)
   * 
   * @param {boolean} isReady
   */
  getPublicReadiness(isReady) {
    return {
      status: isReady ? 'READY' : 'UNHEALTHY',
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Detailed readiness report for authorized internal monitoring
   * 
   * @param {boolean} isReady
   * @param {{ ok: boolean, latencyMs: number, error?: string }} dbPing
   */
  getDetailedReadiness(isReady, dbPing) {
    const detailed = this.getDetailedLiveness();
    return {
      status: isReady ? 'READY' : 'UNHEALTHY',
      timestamp: detailed.timestamp,
      environment: detailed.environment,
      uptimeSeconds: detailed.uptimeSeconds,
      version: detailed.version,
      checks: {
        database: {
          status: dbPing.ok ? 'CONNECTED' : 'DISCONNECTED',
          latencyMs: dbPing.latencyMs,
          ...(dbPing.error ? { error: sanitizeDbError(dbPing.error) } : {}),
        },
      },
    };
  }
}

module.exports = HealthService;
