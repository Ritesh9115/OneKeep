// =========================================================================
// WYNKIE — Staging Environment Isolation & Startup Guards
// Validates physical and logical isolation from production resources
// Fails fast before connection pools, listeners, or workers can initialize.
// =========================================================================

const KNOWN_PRODUCTION_PROJECT_REFS = [
  'wvsytgquphupjitscwoe', // Historic/dev/prod pooler ref
  'urzdpqitwtliccgjrufh', // Live production Supabase project ref
];

const KNOWN_PRODUCTION_REDIS_PREFIXES = [
  'wynkie:prod:',
  'prod:',
];

const KNOWN_PRODUCTION_STORAGE_FOLDERS = [
  'wynkie-prod',
  'prod',
];

class StagingIsolationError extends Error {
  constructor(message, violationCode) {
    super(`[StagingIsolationGuard] ${message}`);
    this.name = 'StagingIsolationError';
    this.violationCode = violationCode || 'ISOLATION_VIOLATION';
  }
}

/**
 * Validates that staging environment variables are strictly isolated from production.
 * Throws StagingIsolationError on any ambiguity or connection to production assets.
 * 
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @returns {{ valid: boolean, stagingRef?: string }}
 */
function validateStagingIsolation(env = process.env) {
  const violations = [];

  const databaseUrl = env.DATABASE_URL || '';
  const directUrl = env.DIRECT_URL || '';
  const supabaseUrl = env.SUPABASE_URL || env.SUPABASE_ISSUER || '';
  const expectedRef = (env.EXPECTED_STAGING_SUPABASE_REF || '').trim().toLowerCase();
  const redisPrefix = env.REDIS_KEY_PREFIX || '';
  const cloudinaryFolder = env.CLOUDINARY_UPLOAD_FOLDER || '';
  const cashfreeEnv = (env.CASHFREE_ENV || '').toLowerCase().trim();
  const corsOrigins = env.CORS_ALLOWED_ORIGINS || env.ALLOWED_ORIGINS || '';

  // 1. Mandatory variables in staging
  const mandatory = [
    { key: 'DATABASE_URL', val: databaseUrl },
    { key: 'SUPABASE_URL', val: supabaseUrl },
    { key: 'SUPABASE_ANON_KEY', val: env.SUPABASE_ANON_KEY },
    { key: 'SUPABASE_SERVICE_ROLE_KEY', val: env.SUPABASE_SERVICE_ROLE_KEY },
    { key: 'REDIS_KEY_PREFIX', val: redisPrefix },
    { key: 'CLOUDINARY_UPLOAD_FOLDER', val: cloudinaryFolder },
    { key: 'CASHFREE_ENV', val: cashfreeEnv },
  ];

  for (const m of mandatory) {
    if (!m.val || typeof m.val !== 'string' || m.val.trim() === '') {
      violations.push(`Missing mandatory staging variable: ${m.key}`);
    }
  }

  // 2. Reject known production Supabase project references in DATABASE_URL / DIRECT_URL
  for (const prodRef of KNOWN_PRODUCTION_PROJECT_REFS) {
    if (databaseUrl.toLowerCase().includes(prodRef)) {
      violations.push(`DATABASE_URL contains forbidden production project reference: '${prodRef}'`);
    }
    if (directUrl.toLowerCase().includes(prodRef)) {
      violations.push(`DIRECT_URL contains forbidden production project reference: '${prodRef}'`);
    }
    if (supabaseUrl.toLowerCase().includes(prodRef)) {
      violations.push(`SUPABASE_URL contains forbidden production project reference: '${prodRef}'`);
    }
  }

  // 3. Expected Staging Project Ref verification (if specified)
  if (expectedRef) {
    if (!supabaseUrl.toLowerCase().includes(expectedRef)) {
      violations.push(`SUPABASE_URL does not match EXPECTED_STAGING_SUPABASE_REF '${expectedRef}'`);
    }
    if (!databaseUrl.toLowerCase().includes(expectedRef)) {
      violations.push(`DATABASE_URL does not match EXPECTED_STAGING_SUPABASE_REF '${expectedRef}'`);
    }
  }

  // 4. Redis Key Prefix Isolation
  if (redisPrefix) {
    for (const prodPrefix of KNOWN_PRODUCTION_REDIS_PREFIXES) {
      if (redisPrefix.startsWith(prodPrefix)) {
        violations.push(`REDIS_KEY_PREFIX cannot use production prefix '${redisPrefix}'`);
      }
    }
    if (!redisPrefix.startsWith('wynkie:staging:') && !redisPrefix.startsWith('staging:')) {
      violations.push(`REDIS_KEY_PREFIX must start with 'wynkie:staging:' or 'staging:' (received: '${redisPrefix}')`);
    }
  }

  // 5. Cloudinary Storage Folder Isolation
  if (cloudinaryFolder) {
    for (const prodFolder of KNOWN_PRODUCTION_STORAGE_FOLDERS) {
      if (cloudinaryFolder === prodFolder) {
        violations.push(`CLOUDINARY_UPLOAD_FOLDER cannot target production folder '${cloudinaryFolder}'`);
      }
    }
    if (cloudinaryFolder !== 'wynkie-staging' && !cloudinaryFolder.startsWith('wynkie-staging/')) {
      violations.push(`CLOUDINARY_UPLOAD_FOLDER must be 'wynkie-staging' or subfolder in staging (received: '${cloudinaryFolder}')`);
    }
  }

  // 6. Payment Gateway Sandbox Isolation
  if (cashfreeEnv && cashfreeEnv !== 'sandbox' && cashfreeEnv !== 'test') {
    violations.push(`CASHFREE_ENV must be 'sandbox' or 'test' in staging (received: '${cashfreeEnv}')`);
  }

  // 7. DEMO_MODE prohibited in staging
  if (env.DEMO_MODE === 'true') {
    violations.push('DEMO_MODE is strictly prohibited in staging runtime');
  }

  // 8. CORS Origins verification
  if (corsOrigins) {
    const originList = corsOrigins.split(',').map((o) => o.trim());
    const hasStagingOrigin = originList.some(
      (o) => o.includes('staging.shop.wynkie.in') || o.includes('localhost') || o.includes('127.0.0.1')
    );
    if (!hasStagingOrigin && originList.includes('https://shop.wynkie.in')) {
      violations.push('CORS_ALLOWED_ORIGINS in staging targets production origin without staging frontend');
    }
  }

  if (violations.length > 0) {
    throw new StagingIsolationError(
      `Staging startup halted due to isolation violation(s):\n  - ${violations.join('\n  - ')}`,
      'STAGING_ISOLATION_FAILURE'
    );
  }

  return {
    valid: true,
    stagingRef: expectedRef || undefined,
  };
}

module.exports = {
  validateStagingIsolation,
  StagingIsolationError,
  KNOWN_PRODUCTION_PROJECT_REFS,
  KNOWN_PRODUCTION_REDIS_PREFIXES,
  KNOWN_PRODUCTION_STORAGE_FOLDERS,
};
