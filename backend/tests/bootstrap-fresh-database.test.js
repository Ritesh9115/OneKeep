// =========================================================================
// WYNKIE — Hardened Fresh Staging Database Bootstrap Safety Tests
// Verifies strict staging-only isolation, confirmation guards, sanitized
// logging, no default .env fallback, and fresh-database read-only checks.
// Never connects to any remote database.
// =========================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  loadStagingEnvFile,
  validateBootstrapEnvironment,
  assertFreshDatabaseState,
  runBootstrap,
} = require('../scripts/bootstrap-fresh-database');

function createValidBootstrapEnv(overrides = {}) {
  return {
    NODE_ENV: 'staging',
    EXPECTED_STAGING_SUPABASE_REF: 'stagingtokyo123',
    CONFIRM_STAGING_SUPABASE_REF: 'stagingtokyo123',
    ALLOW_FRESH_STAGING_BOOTSTRAP: 'true',
    DATABASE_URL:
      'postgresql://postgres.stagingtokyo123:SuperSecretStagingPass@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres?sslmode=require',
    DIRECT_URL:
      'postgresql://postgres.stagingtokyo123:SuperSecretStagingPass@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres?sslmode=require',
    SUPABASE_URL: 'https://stagingtokyo123.supabase.co',
    SUPABASE_ANON_KEY: 'staging-anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'staging-service-role-key',
    REDIS_URL: 'rediss://default:stagingredispass@staging-redis.upstash.io:6379',
    REDIS_KEY_PREFIX: 'wynkie:staging:',
    CLOUDINARY_UPLOAD_FOLDER: 'wynkie-staging',
    CASHFREE_ENV: 'sandbox',
    DEMO_MODE: 'false',
    CORS_ALLOWED_ORIGINS: 'https://staging.shop.wynkie.in,http://localhost:5173',
    ...overrides,
  };
}

function createFakePgClient({ tables = [], roleExists = false } = {}) {
  const executedSql = [];
  let connected = false;
  let ended = false;

  return {
    executedSql,
    get connected() {
      return connected;
    },
    get ended() {
      return ended;
    },
    async connect() {
      connected = true;
    },
    async end() {
      ended = true;
    },
    async query(sql) {
      const normalized = String(sql).trim();
      executedSql.push(normalized);
      if (normalized.includes('FROM information_schema.tables')) {
        return { rows: tables.map((name) => ({ table_name: name })) };
      }
      if (normalized.includes('FROM pg_roles')) {
        return { rows: roleExists ? [{ '?column?': 1 }] : [] };
      }
      return { rows: [] };
    },
  };
}

describe('WYNKIE Hardened Fresh Staging Bootstrap Guards', () => {
  it('rejects production Supabase URL or production project reference', () => {
    assert.throws(
      () =>
        validateBootstrapEnvironment(
          createValidBootstrapEnv({
            SUPABASE_URL: 'https://urzdpqitwtliccgjrufh.supabase.co',
          })
        ),
      /forbidden production project reference|does not match EXPECTED_STAGING_SUPABASE_REF/i
    );

    assert.throws(
      () =>
        validateBootstrapEnvironment(
          createValidBootstrapEnv({
            DATABASE_URL:
              'postgresql://postgres.urzdpqitwtliccgjrufh:secret@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres',
          })
        ),
      /forbidden production project reference/i
    );
  });

  it('rejects production Redis prefix and production Redis hostname configuration', () => {
    assert.throws(
      () =>
        validateBootstrapEnvironment(
          createValidBootstrapEnv({
            REDIS_KEY_PREFIX: 'wynkie:prod:',
          })
        ),
      /REDIS_KEY_PREFIX cannot use production prefix/i
    );

    assert.throws(
      () =>
        validateBootstrapEnvironment(
          createValidBootstrapEnv({
            REDIS_URL: 'rediss://default:secret@great-octopus-186508.upstash.io:6379',
          })
        ),
      /forbidden production/i
    );
  });

  it('rejects missing or placeholder EXPECTED_STAGING_SUPABASE_REF', () => {
    assert.throws(
      () =>
        validateBootstrapEnvironment(
          createValidBootstrapEnv({
            EXPECTED_STAGING_SUPABASE_REF: '',
          })
        ),
      /EXPECTED_STAGING_SUPABASE_REF is required/i
    );

    assert.throws(
      () =>
        validateBootstrapEnvironment(
          createValidBootstrapEnv({
            EXPECTED_STAGING_SUPABASE_REF: '[YOUR_STAGING_SUPABASE_REF]',
            CONFIRM_STAGING_SUPABASE_REF: '[YOUR_STAGING_SUPABASE_REF]',
          })
        ),
      /EXPECTED_STAGING_SUPABASE_REF/i
    );
  });

  it('rejects missing or incorrect CONFIRM_STAGING_SUPABASE_REF', () => {
    assert.throws(
      () =>
        validateBootstrapEnvironment(
          createValidBootstrapEnv({
            CONFIRM_STAGING_SUPABASE_REF: '',
          })
        ),
      /CONFIRM_STAGING_SUPABASE_REF must match EXPECTED_STAGING_SUPABASE_REF/i
    );

    assert.throws(
      () =>
        validateBootstrapEnvironment(
          createValidBootstrapEnv({
            CONFIRM_STAGING_SUPABASE_REF: 'wrongstagingref',
          })
        ),
      /CONFIRM_STAGING_SUPABASE_REF must match EXPECTED_STAGING_SUPABASE_REF/i
    );
  });

  it('rejects missing or non-true ALLOW_FRESH_STAGING_BOOTSTRAP confirmation', () => {
    assert.throws(
      () =>
        validateBootstrapEnvironment(
          createValidBootstrapEnv({
            ALLOW_FRESH_STAGING_BOOTSTRAP: undefined,
          })
        ),
      /ALLOW_FRESH_STAGING_BOOTSTRAP=true/i
    );

    assert.throws(
      () =>
        validateBootstrapEnvironment(
          createValidBootstrapEnv({
            ALLOW_FRESH_STAGING_BOOTSTRAP: 'false',
          })
        ),
      /ALLOW_FRESH_STAGING_BOOTSTRAP=true/i
    );
  });

  it('rejects non-staging NODE_ENV values', () => {
    for (const envMode of ['production', 'development', 'test', '']) {
      assert.throws(
        () =>
          validateBootstrapEnvironment(
            createValidBootstrapEnv({
              NODE_ENV: envMode,
            })
          ),
        /NODE_ENV must strictly equal 'staging'/i
      );
    }
  });

  it('rejects DATABASE_URL whose host or pooler username does not match EXPECTED_STAGING_SUPABASE_REF', () => {
    assert.throws(
      () =>
        validateBootstrapEnvironment(
          createValidBootstrapEnv({
            DATABASE_URL:
              'postgresql://postgres.otherref999:secret@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres',
          })
        ),
      /does not match EXPECTED_STAGING_SUPABASE_REF/i
    );
  });

  it('never falls back to default .env and rejects non-.env.staging filenames', () => {
    const targetEnv = {};
    const missingResult = loadStagingEnvFile({
      envFilePath: path.join(os.tmpdir(), `nonexistent-${Date.now()}`, '.env.staging'),
      targetEnv,
    });
    assert.equal(missingResult.loaded, false);
    assert.deepEqual(targetEnv, {});

    assert.throws(
      () =>
        loadStagingEnvFile({
          envFilePath: path.resolve(__dirname, '../.env'),
          targetEnv: {},
        }),
      /Only \.env\.staging is permitted/i
    );
  });

  it('valid isolated staging configuration passes and preserves existing SQL + sanitized output', async () => {
    const env = createValidBootstrapEnv();
    const validation = validateBootstrapEnvironment(env);
    assert.equal(validation.expectedRef, 'stagingtokyo123');
    assert.equal(validation.sanitizedTarget.host, 'aws-0-ap-northeast-1.pooler.supabase.com');
    assert.equal(validation.sanitizedTarget.port, '5432');
    assert.equal(validation.sanitizedTarget.database, 'postgres');
    assert.equal(validation.sanitizedTarget.user, 'postgres.stagingtokyo123');
    assert.ok(!JSON.stringify(validation.sanitizedTarget).includes('SuperSecretStagingPass'));

    // Fresh DB (even with PostGIS pre-created spatial_ref_sys) passes and applies bootstrap SQL
    const fakeClient = createFakePgClient({ tables: ['spatial_ref_sys'], roleExists: false });
    const res = await runBootstrap({
      env,
      skipEnvFile: true,
      clientFactory: () => fakeClient,
    });

    assert.equal(res.success, true);
    assert.equal(fakeClient.connected, true);
    assert.equal(fakeClient.ended, true);
    assert.ok(fakeClient.executedSql.some((s) => s.includes('CREATE EXTENSION IF NOT EXISTS "postgis"')));
    assert.ok(fakeClient.executedSql.some((s) => s.includes('CREATE ROLE onekeep_app')));
    assert.ok(fakeClient.executedSql.some((s) => s.includes('CREATE OR REPLACE FUNCTION public.current_app_user_id()')));
  });

  it('rejects already initialized database containing _prisma_migrations or existing application tables before running SQL', async () => {
    const env = createValidBootstrapEnv();

    // 1. Existing _prisma_migrations table
    const migratedClient = createFakePgClient({ tables: ['_prisma_migrations', 'spatial_ref_sys'] });
    await assert.rejects(
      () =>
        runBootstrap({
          env,
          skipEnvFile: true,
          clientFactory: () => migratedClient,
        }),
      /existing Prisma _prisma_migrations table detected/i
    );
    assert.equal(migratedClient.executedSql.length, 1, 'Must abort after read-only table check without running DDL');
    assert.equal(migratedClient.ended, true);

    // 2. Existing application tables without _prisma_migrations
    const appTablesClient = createFakePgClient({ tables: ['users', 'vendors'] });
    await assert.rejects(
      () => assertFreshDatabaseState(appTablesClient),
      /found 2 existing table\(s\) in schema 'public' \(users, vendors\)/i
    );
  });

  it('CLI entrypoint never falls back to loading default .env when invoked unconfigured', () => {
    const { execFileSync } = require('child_process');
    const scriptPath = path.resolve(__dirname, '../scripts/bootstrap-fresh-database.js');
    let caught = null;
    try {
      execFileSync('node', [scriptPath], {
        cwd: path.resolve(__dirname, '../..'),
        env: { PATH: process.env.PATH },
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err) {
      caught = err;
    }

    assert.ok(caught, 'Unconfigured CLI run must abort with non-zero status');
    assert.equal(caught.status, 1);
    const stderr = String(caught.stderr || '');
    assert.ok(!stderr.includes('from .env'), 'Must NEVER load default .env');
    assert.match(stderr, /NODE_ENV must strictly equal 'staging' \(received: 'unset'\)/);
  });
});
