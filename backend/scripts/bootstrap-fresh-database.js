// =========================================================================
// ONE KEEP — Fresh Supabase Database Bootstrap Script (Hardened for Staging)
// Initializes required extensions, least-privilege role, and helper functions.
// Strictly isolated to fresh staging databases: never loads default .env,
// validates staging guards + explicit confirmations, and verifies DB emptiness.
// =========================================================================

const fs = require('fs');
const path = require('path');
const tls = require('tls');
const { Client } = require('pg');
const dotenv = require('dotenv');
const {
  validateStagingIsolation,
  KNOWN_PRODUCTION_PROJECT_REFS,
} = require('../src/config/stagingGuards');

const STAGING_ENV_PATH = path.resolve(__dirname, '../.env.staging');
const SUPABASE_ROOT_CA_PATH = path.resolve(__dirname, '../src/infrastructure/database/certs/supabase-root-2021-ca.pem');

function stripConflictingSslParams(connectionString) {
  const url = new URL(connectionString);
  for (const param of ['sslmode', 'ssl', 'sslrootcert', 'sslcert', 'sslkey', 'sslpassword', 'sslcrl']) {
    url.searchParams.delete(param);
  }
  return url.toString();
}

function buildStagingSslConfig({ hostname, env }) {
  const rejectUnauthorized = env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false';
  const sslConfig = { rejectUnauthorized };
  if (fs.existsSync(SUPABASE_ROOT_CA_PATH)) {
    sslConfig.ca = fs.readFileSync(SUPABASE_ROOT_CA_PATH, 'utf8').trim();
  }
  if (hostname && hostname !== 'localhost' && hostname !== '127.0.0.1' && hostname !== '::1') {
    sslConfig.servername = hostname;
    sslConfig.checkServerIdentity = (host, cert) => tls.checkServerIdentity(host, cert);
  }
  return sslConfig;
}

const KNOWN_PRODUCTION_HOSTNAMES = [
  'api.wynkie.in',
  'shop.wynkie.in',
  'vendor.wynkie.in',
  'admin.wynkie.in',
  'delivery.wynkie.in',
  'great-octopus-186508.upstash.io',
  'great-octopus-186508',
];

const KNOWN_PRODUCTION_REDIS_MARKERS = [
  'great-octopus-186508',
  'wynkie:prod:',
  'prod:',
];

const EXTENSION_MANAGED_PUBLIC_TABLES = new Set(['spatial_ref_sys']);

/**
 * Explicitly loads environment variables ONLY from backend/.env.staging when present.
 * Never falls back to root .env or backend/.env.
 */
function loadStagingEnvFile({
  envFilePath = STAGING_ENV_PATH,
  targetEnv = process.env,
} = {}) {
  const resolvedPath = path.resolve(envFilePath);
  const basename = path.basename(resolvedPath);
  if (basename !== '.env.staging') {
    throw new Error(`[BootstrapGuard] Refusing non-staging env file '${basename}'. Only .env.staging is permitted.`);
  }

  if (!fs.existsSync(resolvedPath)) {
    return { loaded: false, path: resolvedPath };
  }

  const parsed = dotenv.parse(fs.readFileSync(resolvedPath, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    if (targetEnv[key] === undefined || targetEnv[key] === '') {
      targetEnv[key] = value;
    }
  }
  return { loaded: true, path: resolvedPath };
}

/**
 * Produces strictly sanitized connection metadata without credentials or full URIs.
 */
function formatSanitizedTarget({ parsedDb, expectedRef }) {
  const rawUser = decodeURIComponent(parsedDb.username || 'postgres');
  const maskedUser = rawUser.includes('.')
    ? `postgres.${rawUser.split('.').slice(1).join('.')}`
    : rawUser;

  return {
    host: parsedDb.hostname,
    port: parsedDb.port || '5432',
    database: (parsedDb.pathname || '/postgres').replace(/^\//, '') || 'postgres',
    user: maskedUser,
    expectedStagingRef: expectedRef,
  };
}

function assertNoProductionIdentifiers(env) {
  const fieldsToScan = [
    'DATABASE_URL',
    'DIRECT_URL',
    'SUPABASE_URL',
    'SUPABASE_ISSUER',
    'REDIS_URL',
    'REDIS_KEY_PREFIX',
    'EXPECTED_STAGING_SUPABASE_REF',
    'CONFIRM_STAGING_SUPABASE_REF',
  ];

  for (const field of fieldsToScan) {
    const val = String(env[field] || '').trim();
    if (!val) continue;
    const lower = val.toLowerCase();

    for (const prodRef of KNOWN_PRODUCTION_PROJECT_REFS) {
      if (lower.includes(prodRef.toLowerCase())) {
        throw new Error(`[BootstrapGuard] ${field} contains forbidden production project reference '${prodRef}'.`);
      }
    }

    for (const prodHost of KNOWN_PRODUCTION_HOSTNAMES) {
      if (lower.includes(prodHost.toLowerCase())) {
        throw new Error(`[BootstrapGuard] ${field} contains forbidden production hostname/identifier '${prodHost}'.`);
      }
    }
  }

  const redisUrl = String(env.REDIS_URL || '').trim();
  if (redisUrl) {
    const redisLower = redisUrl.toLowerCase();
    for (const marker of KNOWN_PRODUCTION_REDIS_MARKERS) {
      if (redisLower.includes(marker)) {
        throw new Error(`[BootstrapGuard] REDIS_URL contains forbidden production Redis identifier '${marker}'.`);
      }
    }
    if (!redisLower.startsWith('redis://') && !redisLower.startsWith('rediss://')) {
      throw new Error('[BootstrapGuard] REDIS_URL must use TCP redis:// or rediss:// scheme in staging.');
    }
  }
}

/**
 * Validates staging mode, shared staging isolation guards, explicit confirmation
 * variables, and database hostname/project reference alignment before connecting.
 */
function validateBootstrapEnvironment(env = process.env) {
  const nodeEnv = String(env.NODE_ENV || '').trim();
  if (nodeEnv !== 'staging') {
    throw new Error(`[BootstrapGuard] NODE_ENV must strictly equal 'staging' (received: '${nodeEnv || 'unset'}').`);
  }

  // Invoke shared staging isolation checks (Supabase, Redis prefix, Cloudinary, Cashfree, DEMO_MODE, CORS)
  validateStagingIsolation(env);

  // Enforce mandatory explicit staging reference (optional in runtime guard, mandatory for bootstrap)
  const expectedRef = String(env.EXPECTED_STAGING_SUPABASE_REF || '').trim().toLowerCase();
  if (!expectedRef || expectedRef.includes('[') || expectedRef.includes('your_')) {
    throw new Error('[BootstrapGuard] EXPECTED_STAGING_SUPABASE_REF is required and must be a real staging project ref.');
  }

  // Scan all DB/Supabase/Redis inputs for production refs, hosts, and Redis identifiers
  assertNoProductionIdentifiers(env);

  // Explicit dual operator confirmation
  const allowConfirm = String(env.ALLOW_FRESH_STAGING_BOOTSTRAP || '').trim();
  if (allowConfirm !== 'true') {
    throw new Error('[BootstrapGuard] Explicit confirmation required: set ALLOW_FRESH_STAGING_BOOTSTRAP=true.');
  }

  const confirmRef = String(env.CONFIRM_STAGING_SUPABASE_REF || '').trim().toLowerCase();
  if (!confirmRef || confirmRef !== expectedRef) {
    throw new Error(
      `[BootstrapGuard] CONFIRM_STAGING_SUPABASE_REF must match EXPECTED_STAGING_SUPABASE_REF ('${expectedRef}').`
    );
  }

  // Parse and validate DATABASE_URL identity without ever printing credentials
  const rawDbUrl = String(env.DATABASE_URL || '').trim();
  let parsedDb;
  try {
    parsedDb = new URL(rawDbUrl);
  } catch {
    throw new Error('[BootstrapGuard] DATABASE_URL is not a valid PostgreSQL connection URL.');
  }

  if (parsedDb.protocol !== 'postgresql:' && parsedDb.protocol !== 'postgres:') {
    throw new Error('[BootstrapGuard] DATABASE_URL must use postgresql:// or postgres:// protocol.');
  }

  const hostname = (parsedDb.hostname || '').toLowerCase();
  const decodedUser = decodeURIComponent(parsedDb.username || '').toLowerCase();

  // Verify database hostname / pooler project identity against EXPECTED_STAGING_SUPABASE_REF
  let identityMatched = false;
  if (hostname.endsWith('.supabase.co')) {
    identityMatched = hostname === `db.${expectedRef}.supabase.co` || hostname.startsWith(`${expectedRef}.`);
  } else if (hostname.endsWith('.pooler.supabase.com')) {
    identityMatched = decodedUser === expectedRef || decodedUser.endsWith(`.${expectedRef}`);
  } else {
    identityMatched = hostname.includes(expectedRef) || decodedUser.includes(expectedRef);
  }

  if (!identityMatched) {
    throw new Error(
      `[BootstrapGuard] DATABASE_URL host/user identity ('${hostname}') does not match EXPECTED_STAGING_SUPABASE_REF '${expectedRef}'.`
    );
  }

  const sanitizedTarget = formatSanitizedTarget({ parsedDb, expectedRef });
  const sanitizedUrl = stripConflictingSslParams(rawDbUrl);
  const sslConfig = buildStagingSslConfig({ hostname, env });

  return {
    expectedRef,
    sanitizedUrl,
    sanitizedTarget,
    sslConfig,
  };
}

/**
 * Performs read-only inspection of schema tables and migration history.
 * Aborts immediately if any Prisma migration table or application tables already exist.
 */
async function assertFreshDatabaseState(client) {
  const res = await client.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
    ORDER BY table_name;
  `);

  const tables = (res?.rows || [])
    .map((r) => r.table_name)
    .filter((name) => name && !EXTENSION_MANAGED_PUBLIC_TABLES.has(name));

  if (tables.includes('_prisma_migrations')) {
    throw new Error(
      '[BootstrapGuard] Database is NOT fresh: existing Prisma _prisma_migrations table detected. Aborting bootstrap.'
    );
  }

  if (tables.length > 0) {
    const sample = tables.slice(0, 10).join(', ');
    throw new Error(
      `[BootstrapGuard] Database is NOT fresh: found ${tables.length} existing table(s) in schema 'public' (${sample}). Aborting bootstrap.`
    );
  }

  return { isFresh: true, nonSystemTables: 0 };
}

/**
 * Applies required PostgreSQL extensions, restricted runtime role, and RLS helper functions.
 * Preserves exact SQL behavior from original bootstrap script.
 */
async function applyFreshBootstrapSql(client) {
  console.log('1. Enabling required PostgreSQL extensions...');
  await client.query(`
    CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
    CREATE EXTENSION IF NOT EXISTS "pgcrypto";
    CREATE EXTENSION IF NOT EXISTS "postgis";
    CREATE EXTENSION IF NOT EXISTS "vector";
    CREATE EXTENSION IF NOT EXISTS "pg_trgm";
  `);
  console.log('Extensions verified (uuid-ossp, pgcrypto, postgis, vector, pg_trgm).');

  console.log('2. Provisioning runtime application role (onekeep_app)...');
  const roleCheck = await client.query(
    `SELECT 1 FROM pg_roles WHERE rolname = 'onekeep_app'`
  );
  if (roleCheck.rows.length === 0) {
    await client.query(`
      CREATE ROLE onekeep_app NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
    `);
    console.log('Created role onekeep_app.');
  } else {
    console.log('Role onekeep_app already exists.');
  }

  await client.query(`GRANT onekeep_app TO postgres;`);
  await client.query(`GRANT USAGE ON SCHEMA public TO onekeep_app;`);
  await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO onekeep_app;`);
  await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO onekeep_app;`);
  await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO onekeep_app;`);

  console.log('3. Creating transaction-local tenant context helper functions...');
  await client.query(`
    CREATE OR REPLACE FUNCTION public.current_app_user_id()
    RETURNS uuid AS $$
    BEGIN
      RETURN NULLIF(current_setting('app.current_user_id', true), '')::uuid;
    EXCEPTION WHEN OTHERS THEN
      RETURN NULL;
    END;
    $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;

    CREATE OR REPLACE FUNCTION public.current_app_vendor_id()
    RETURNS uuid AS $$
    BEGIN
      RETURN NULLIF(current_setting('app.current_vendor_id', true), '')::uuid;
    EXCEPTION WHEN OTHERS THEN
      RETURN NULL;
    END;
    $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;

    CREATE OR REPLACE FUNCTION public.current_app_branch_id()
    RETURNS uuid AS $$
    BEGIN
      RETURN NULLIF(current_setting('app.current_branch_id', true), '')::uuid;
    EXCEPTION WHEN OTHERS THEN
      RETURN NULL;
    END;
    $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;

    CREATE OR REPLACE FUNCTION public.current_app_user_role()
    RETURNS text AS $$
    BEGIN
      RETURN NULLIF(current_setting('app.current_user_role', true), '');
    END;
    $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;

    CREATE OR REPLACE FUNCTION public.current_app_district_code()
    RETURNS text AS $$
    BEGIN
      RETURN NULLIF(current_setting('app.current_district_code', true), '');
    END;
    $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;
  `);

  await client.query(`
    REVOKE ALL ON FUNCTION public.current_app_user_id() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO onekeep_app, postgres;

    REVOKE ALL ON FUNCTION public.current_app_vendor_id() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.current_app_vendor_id() TO onekeep_app, postgres;

    REVOKE ALL ON FUNCTION public.current_app_branch_id() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.current_app_branch_id() TO onekeep_app, postgres;

    REVOKE ALL ON FUNCTION public.current_app_user_role() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.current_app_user_role() TO onekeep_app, postgres;

    REVOKE ALL ON FUNCTION public.current_app_district_code() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.current_app_district_code() TO onekeep_app, postgres;
  `);
}

async function runBootstrap({
  env = process.env,
  envFilePath = STAGING_ENV_PATH,
  skipEnvFile = false,
  clientFactory = null,
} = {}) {
  if (!skipEnvFile) {
    loadStagingEnvFile({ envFilePath, targetEnv: env });
  }

  const { sanitizedUrl, sanitizedTarget, sslConfig } = validateBootstrapEnvironment(env);
  console.log('Validated isolated staging bootstrap target:', sanitizedTarget);

  const client = clientFactory
    ? clientFactory({ connectionString: sanitizedUrl, ssl: sslConfig, sanitizedTarget })
    : new Client({
        connectionString: sanitizedUrl,
        ssl: sslConfig || { rejectUnauthorized: true },
      });

  try {
    await client.connect();
    console.log('Connected to PostgreSQL target:', `${sanitizedTarget.host}:${sanitizedTarget.port}/${sanitizedTarget.database}`);

    await assertFreshDatabaseState(client);
    console.log('0. Verified database is fresh (zero existing application tables or migration history).');

    await applyFreshBootstrapSql(client);
    console.log('Database bootstrap completed successfully!');
    return { success: true, target: sanitizedTarget };
  } finally {
    await client.end().catch(() => {});
  }
}

async function main() {
  try {
    await runBootstrap();
  } catch (err) {
    // Print sanitized error message without leaking env or connection string
    console.error('Bootstrap aborted:', err.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  STAGING_ENV_PATH,
  loadStagingEnvFile,
  formatSanitizedTarget,
  assertNoProductionIdentifiers,
  validateBootstrapEnvironment,
  assertFreshDatabaseState,
  applyFreshBootstrapSql,
  runBootstrap,
};
