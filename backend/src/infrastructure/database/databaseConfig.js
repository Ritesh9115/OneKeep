// =========================================================================
// ONE KEEP — PostgreSQL Database Configuration & TLS Pool Hardening
// Resolves provider-specific TLS verification, prevents node-postgres parameter
// overwriting, enforces strict connection pool bounds, and manages connection budgets.
// =========================================================================

const fs = require('fs');
const path = require('path');
const tls = require('tls');
const { logger } = require('../logger/logger');

/**
 * Recognized database provider types
 */
const DATABASE_PROVIDERS = {
  LOCAL: 'LOCAL',
  SUPABASE_DIRECT: 'SUPABASE_DIRECT',
  SUPABASE_SHARED_POOLER: 'SUPABASE_SHARED_POOLER',
  SUPABASE_POOLER: 'SUPABASE_POOLER',
  AWS_RDS: 'AWS_RDS',
  AWS_RDS_PROXY: 'AWS_RDS_PROXY',
  CUSTOM_REMOTE: 'CUSTOM_REMOTE',
  UNKNOWN: 'UNKNOWN',
};

/**
 * Bounds and defaults for connection pooling
 */
const POOL_BOUNDS = {
  MIN_POOL_MIN: 0,
  DEFAULT_API_POOL_MIN: 1,
  DEFAULT_WORKER_POOL_MIN: 0,

  MIN_POOL_MAX: 1,
  MAX_POOL_MAX: 50,
  DEFAULT_LOCAL_MAX: 10,
  DEFAULT_REMOTE_MAX: 10,
  DEFAULT_SESSION_POOLER_MAX: 5,
  DEFAULT_POOLER_MAX: 15,
  DEFAULT_WORKER_MAX: 3,

  MIN_IDLE_TIMEOUT_MS: 1000,
  MAX_IDLE_TIMEOUT_MS: 300000, // 5 minutes
  DEFAULT_API_IDLE_TIMEOUT_MS: 30000,
  DEFAULT_WORKER_IDLE_TIMEOUT_MS: 10000,

  MIN_CONN_TIMEOUT_MS: 1000,
  MAX_CONN_TIMEOUT_MS: 60000, // 60 seconds
  DEFAULT_API_CONN_TIMEOUT_MS: 10000,
  DEFAULT_WORKER_CONN_TIMEOUT_MS: 5000,
};

/**
 * Detect database provider architecture from parsed hostname and port
 * 
 * @param {string} hostname
 * @param {number|string} [port]
 * @returns {string} Provider type key
 */
function detectDatabaseProvider(hostname, port = 5432) {
  if (!hostname || typeof hostname !== 'string') {
    return DATABASE_PROVIDERS.UNKNOWN;
  }

  const host = hostname.toLowerCase().trim();
  const portNum = parseInt(port, 10);

  // Local / loopback addresses
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.test')
  ) {
    return DATABASE_PROVIDERS.LOCAL;
  }

  // Supabase Pooler (Transaction Mode :6543 vs Session Mode :5432)
  if (host.endsWith('.pooler.supabase.com')) {
    if (portNum === 6543) {
      return DATABASE_PROVIDERS.SUPABASE_SHARED_POOLER;
    }
    return DATABASE_PROVIDERS.SUPABASE_POOLER;
  }

  // Supabase Direct
  if (host.endsWith('.supabase.co')) {
    return DATABASE_PROVIDERS.SUPABASE_DIRECT;
  }

  // AWS RDS Proxy
  if (/\.proxy-[a-z0-9]+\.[a-z0-9-]+\.rds\.amazonaws\.com$/i.test(host)) {
    return DATABASE_PROVIDERS.AWS_RDS_PROXY;
  }

  // AWS RDS Direct
  if (host.endsWith('.rds.amazonaws.com')) {
    return DATABASE_PROVIDERS.AWS_RDS;
  }

  return DATABASE_PROVIDERS.CUSTOM_REMOTE;
}

/**
 * Sanitize PostgreSQL connection string by stripping conflicting SSL parameters
 * that node-postgres (pg-connection-string) would otherwise use to overwrite
 * custom explicit SSL configurations.
 * 
 * @param {string} connectionString
 * @returns {{ sanitizedUrl: string, extractedSslMode: string|null, hostname: string, port: string, pathname: string }}
 */
function sanitizeConnectionString(connectionString) {
  if (!connectionString || typeof connectionString !== 'string') {
    throw new Error('[DatabaseConfig] Connection string must be a non-empty string');
  }

  try {
    const url = new URL(connectionString);
    const extractedSslMode = url.searchParams.get('sslmode') || url.searchParams.get('ssl');

    // Strip parameters that trigger pg ConnectionParameters override
    const sslParamsToDelete = [
      'sslmode',
      'ssl',
      'sslrootcert',
      'sslcert',
      'sslkey',
      'sslpassword',
      'sslcrl',
    ];
    for (const param of sslParamsToDelete) {
      url.searchParams.delete(param);
    }

    return {
      sanitizedUrl: url.toString(),
      extractedSslMode,
      hostname: url.hostname,
      port: url.port || '5432',
      pathname: url.pathname,
    };
  } catch (err) {
    // Fallback if not a standard URL string
    logger.warn(`[DatabaseConfig] Could not parse connection string as standard URL: ${err.message}`);
    const cleaned = connectionString.replace(/([?&])(sslmode|ssl|sslrootcert)=[^&]*/gi, '');
    return {
      sanitizedUrl: cleaned,
      extractedSslMode: null,
      hostname: 'unknown',
      port: '5432',
      pathname: '',
    };
  }
}

/**
 * Validate that a string has valid PEM certificate delimiters
 * 
 * @param {string} pem
 * @returns {boolean}
 */
function isValidPem(pem) {
  if (!pem || typeof pem !== 'string') return false;
  return pem.includes('-----BEGIN CERTIFICATE-----') && pem.includes('-----END CERTIFICATE-----');
}

/**
 * Resolve authenticated and hardened TLS/SSL configuration
 * 
 * @param {Object} [options]
 * @param {string} [options.connectionString]
 * @param {string} [options.env]
 * @param {string} [options.sslMode]
 * @param {string} [options.sslCa]
 * @param {string} [options.sslCaPath]
 * @param {boolean|string} [options.rejectUnauthorized]
 * @param {boolean} [options.strictCa]
 * @returns {Object|false} SSL configuration object for pg.Pool, or false for local unencrypted
 */
function resolveSslConfig(options = {}) {
  const env = options.env || process.env.NODE_ENV || 'development';
  const isProduction = env === 'production';

  const connectionString = options.connectionString || process.env.DATABASE_URL || '';
  let hostname = options.hostname;
  let port = options.port;
  let extractedSslMode = null;

  if (connectionString) {
    const parsed = sanitizeConnectionString(connectionString);
    hostname = hostname || parsed.hostname;
    port = port || parsed.port;
    extractedSslMode = parsed.extractedSslMode;
  }

  const provider = detectDatabaseProvider(hostname, port);
  const isLocal = provider === DATABASE_PROVIDERS.LOCAL;

  // Determine effective sslMode
  const sslMode = (
    options.sslMode ||
    process.env.DATABASE_SSL_MODE ||
    extractedSslMode ||
    (isLocal ? 'disable' : 'require')
  ).toLowerCase();

  // 1. Local Database Handling
  if (isLocal) {
    if (sslMode === 'disable') {
      return false;
    }
    // If explicitly requested on local, proceed with TLS configuration
  }

  // 2. Production Security Invariants
  if (isProduction && !isLocal) {
    if (sslMode === 'disable') {
      throw new Error(
        '[DatabaseConfig] DATABASE_SSL_ERROR: Unencrypted plaintext connections to remote PostgreSQL are strictly prohibited in production'
      );
    }

    if (
      options.rejectUnauthorized === false ||
      options.rejectUnauthorized === 'false' ||
      process.env.DATABASE_SSL_REJECT_UNAUTHORIZED === 'false'
    ) {
      throw new Error(
        '[DatabaseConfig] DATABASE_SSL_ERROR: TLS certificate verification (rejectUnauthorized: false) cannot be disabled in production'
      );
    }
  }

  // 3. Resolve rejectUnauthorized flag (defaults to true for all remote connections)
  let rejectUnauthorized = true;
  if (options.rejectUnauthorized !== undefined) {
    rejectUnauthorized = options.rejectUnauthorized === true || options.rejectUnauthorized === 'true';
  } else if (process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== undefined) {
    rejectUnauthorized = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED === 'true';
  }

  // 4. Resolve Trusted CA Certificate
  let caContent = null;
  const rawCa = options.sslCa || process.env.DATABASE_SSL_CA;
  const caPath = options.sslCaPath || process.env.DATABASE_SSL_CA_PATH;

  if (rawCa) {
    if (!isValidPem(rawCa)) {
      throw new Error('[DatabaseConfig] DATABASE_SSL_ERROR: Invalid PEM certificate format in DATABASE_SSL_CA');
    }
    caContent = rawCa.trim();
  } else if (caPath) {
    if (!fs.existsSync(caPath)) {
      throw new Error(`[DatabaseConfig] DATABASE_SSL_ERROR: Certificate file not found at DATABASE_SSL_CA_PATH: ${caPath}`);
    }
    const fileData = fs.readFileSync(caPath, 'utf8');
    if (!isValidPem(fileData)) {
      throw new Error(`[DatabaseConfig] DATABASE_SSL_ERROR: File at DATABASE_SSL_CA_PATH does not contain valid PEM certificate`);
    }
    caContent = fileData.trim();
  } else if (options.strictCa || process.env.DATABASE_SSL_STRICT_CA === 'true') {
    throw new Error('[DatabaseConfig] DATABASE_SSL_ERROR: Custom CA certificate is required in strict CA verification mode');
  } else if (
    provider === DATABASE_PROVIDERS.SUPABASE_DIRECT ||
    provider === DATABASE_PROVIDERS.SUPABASE_SHARED_POOLER ||
    provider === DATABASE_PROVIDERS.SUPABASE_POOLER
  ) {
    // Default to official Supabase Root 2021 CA for Supabase deployments
    const supabaseCaPath = path.join(__dirname, 'certs', 'supabase-root-2021-ca.pem');
    if (fs.existsSync(supabaseCaPath)) {
      caContent = fs.readFileSync(supabaseCaPath, 'utf8').trim();
    }
  }

  // 5. Construct Hardened SSL Options
  const sslConfig = {
    rejectUnauthorized,
  };

  if (caContent) {
    sslConfig.ca = caContent;
  }

  // Hostname verification (verify-full equivalence)
  if (hostname && !isLocal) {
    sslConfig.servername = hostname;
    sslConfig.checkServerIdentity = (host, cert) => {
      const err = tls.checkServerIdentity(host, cert);
      if (err) {
        return err;
      }
      return undefined;
    };
  }

  return sslConfig;
}

/**
 * Validate and clamp an integer within specified bounds
 * 
 * @param {any} val
 * @param {number} min
 * @param {number} max
 * @param {number} defaultVal
 * @param {string} paramName
 * @returns {number}
 */
function clampInteger(val, min, max, defaultVal, paramName) {
  if (val === undefined || val === null || val === '') {
    return defaultVal;
  }

  const parsed = parseInt(val, 10);
  if (isNaN(parsed)) {
    logger.warn(`[DatabaseConfig] Invalid integer for ${paramName}: "${val}", falling back to ${defaultVal}`);
    return defaultVal;
  }

  if (parsed < min) {
    logger.warn(`[DatabaseConfig] ${paramName} (${parsed}) is below minimum (${min}), clamping to ${min}`);
    return min;
  }

  if (parsed > max) {
    logger.warn(`[DatabaseConfig] ${paramName} (${parsed}) exceeds maximum (${max}), clamping to ${max}`);
    return max;
  }

  return parsed;
}

/**
 * Resolve full connection pool configuration with bounds checking and sanitized connection string
 * 
 * @param {Object} [options]
 * @param {string} [options.connectionString]
 * @param {boolean} [options.isWorker]
 * @param {string} [options.env]
 * @param {number|string} [options.poolMax]
 * @param {number|string} [options.idleTimeoutMillis]
 * @param {number|string} [options.connectionTimeoutMillis]
 * @returns {Object} Pool configuration object ready for pg.Pool / PrismaPg
 */
function resolvePoolConfig(options = {}) {
  const env = options.env || process.env.NODE_ENV || 'development';
  const connectionString = options.connectionString || process.env.DATABASE_URL || '';

  if (!connectionString) {
    throw new Error('[DatabaseConfig] Cannot resolve pool config: DATABASE_URL is missing or empty');
  }

  const { sanitizedUrl, hostname, port } = sanitizeConnectionString(connectionString);
  const provider = detectDatabaseProvider(hostname, port);
  const isWorker = Boolean(
    options.isWorker ??
    (process.env.APP_ROLE === 'worker' || process.env.IS_WORKER === 'true')
  );

  // Determine pool defaults based on role and provider
  let defaultMax = POOL_BOUNDS.DEFAULT_REMOTE_MAX;
  if (isWorker) {
    defaultMax = POOL_BOUNDS.DEFAULT_WORKER_MAX;
  } else if (provider === DATABASE_PROVIDERS.SUPABASE_SHARED_POOLER) {
    defaultMax = POOL_BOUNDS.DEFAULT_POOLER_MAX;
  } else if (provider === DATABASE_PROVIDERS.SUPABASE_POOLER) {
    defaultMax = POOL_BOUNDS.DEFAULT_SESSION_POOLER_MAX;
  } else if (provider === DATABASE_PROVIDERS.LOCAL) {
    defaultMax = POOL_BOUNDS.DEFAULT_LOCAL_MAX;
  }

  const defaultIdle = isWorker
    ? POOL_BOUNDS.DEFAULT_WORKER_IDLE_TIMEOUT_MS
    : POOL_BOUNDS.DEFAULT_API_IDLE_TIMEOUT_MS;

  const defaultConnTimeout = isWorker
    ? POOL_BOUNDS.DEFAULT_WORKER_CONN_TIMEOUT_MS
    : POOL_BOUNDS.DEFAULT_API_CONN_TIMEOUT_MS;

  // Clamp values strictly
  const max = clampInteger(
    options.poolMax ?? process.env.DB_POOL_MAX,
    POOL_BOUNDS.MIN_POOL_MAX,
    POOL_BOUNDS.MAX_POOL_MAX,
    defaultMax,
    'DB_POOL_MAX'
  );

  // Retain 1 warm connection on the primary API pool while keeping worker pools at min: 0
  const defaultMin = isWorker
    ? POOL_BOUNDS.DEFAULT_WORKER_POOL_MIN
    : Math.min(POOL_BOUNDS.DEFAULT_API_POOL_MIN, max);

  const min = clampInteger(
    options.poolMin ?? process.env.DB_POOL_MIN,
    POOL_BOUNDS.MIN_POOL_MIN,
    max,
    defaultMin,
    'DB_POOL_MIN'
  );

  const idleTimeoutMillis = clampInteger(
    options.idleTimeoutMillis ?? process.env.DB_POOL_IDLE_TIMEOUT_MS,
    POOL_BOUNDS.MIN_IDLE_TIMEOUT_MS,
    POOL_BOUNDS.MAX_IDLE_TIMEOUT_MS,
    defaultIdle,
    'DB_POOL_IDLE_TIMEOUT_MS'
  );

  const connectionTimeoutMillis = clampInteger(
    options.connectionTimeoutMillis ?? process.env.DB_POOL_CONN_TIMEOUT_MS,
    POOL_BOUNDS.MIN_CONN_TIMEOUT_MS,
    POOL_BOUNDS.MAX_CONN_TIMEOUT_MS,
    defaultConnTimeout,
    'DB_POOL_CONN_TIMEOUT_MS'
  );

  const ssl = resolveSslConfig({
    ...options,
    connectionString,
    hostname,
    port,
    env,
  });

  const poolConfig = {
    connectionString: sanitizedUrl,
    min,
    max,
    idleTimeoutMillis,
    connectionTimeoutMillis,
    provider,
    hostname,
    isWorker,
  };

  if (ssl) {
    poolConfig.ssl = ssl;
  }

  return poolConfig;
}

/**
 * Calculate multi-process connection consumption and verify against database tier budget
 * 
 * @param {Object} [options]
 * @param {number} [options.apiReplicas=4]
 * @param {number} [options.apiPoolMax=10]
 * @param {number} [options.outboxWorkers=1]
 * @param {number} [options.outboxPoolMax=3]
 * @param {number} [options.reaperWorkers=1]
 * @param {number} [options.reaperPoolMax=3]
 * @param {number} [options.maxDbConnections=60]
 * @returns {Object} Connection budget calculation and health report
 */
function calculateConnectionBudget(options = {}) {
  const apiReplicas = Math.max(1, parseInt(options.apiReplicas ?? 4, 10) || 4);
  const apiPoolMax = Math.max(1, parseInt(options.apiPoolMax ?? 10, 10) || 10);
  const outboxWorkers = Math.max(0, parseInt(options.outboxWorkers ?? 1, 10));
  const outboxPoolMax = Math.max(1, parseInt(options.outboxPoolMax ?? 3, 10) || 3);
  const reaperWorkers = Math.max(0, parseInt(options.reaperWorkers ?? 1, 10));
  const reaperPoolMax = Math.max(1, parseInt(options.reaperPoolMax ?? 3, 10) || 3);
  const maxDbConnections = Math.max(1, parseInt(options.maxDbConnections ?? 60, 10) || 60);

  const apiTotal = apiReplicas * apiPoolMax;
  const outboxTotal = outboxWorkers * outboxPoolMax;
  const reaperTotal = reaperWorkers * reaperPoolMax;
  const workerTotal = outboxTotal + reaperTotal;
  const totalConsumed = apiTotal + workerTotal;
  const headroom = maxDbConnections - totalConsumed;
  const isWithinBudget = totalConsumed <= maxDbConnections;

  return {
    isWithinBudget,
    maxDbConnections,
    totalConsumed,
    headroom,
    breakdown: {
      api: {
        replicas: apiReplicas,
        poolMaxPerReplica: apiPoolMax,
        totalAllocated: apiTotal,
      },
      outboxWorker: {
        instances: outboxWorkers,
        poolMaxPerInstance: outboxPoolMax,
        totalAllocated: outboxTotal,
      },
      reaperWorker: {
        instances: reaperWorkers,
        poolMaxPerInstance: reaperPoolMax,
        totalAllocated: reaperTotal,
      },
      workersCombined: workerTotal,
    },
    recommendation: isWithinBudget
      ? `Allocated ${totalConsumed}/${maxDbConnections} connections (${headroom} headroom). Configuration safe.`
      : `EXCEEDS BUDGET: Allocated ${totalConsumed}/${maxDbConnections} connections (${Math.abs(headroom)} deficit). Reduce apiPoolMax or connect via Supabase shared pooler (port 6543).`,
  };
}

module.exports = {
  DATABASE_PROVIDERS,
  POOL_BOUNDS,
  detectDatabaseProvider,
  sanitizeConnectionString,
  isValidPem,
  resolveSslConfig,
  resolvePoolConfig,
  calculateConnectionBudget,
};
