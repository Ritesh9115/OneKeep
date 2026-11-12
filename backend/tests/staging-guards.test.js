// =========================================================================
// WYNKIE — Staging Isolation & Security Guard Tests
// Verifies fail-closed behavior on accidental production asset connection in staging
// =========================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  validateStagingIsolation,
  StagingIsolationError,
  KNOWN_PRODUCTION_PROJECT_REFS,
} = require('../src/config/stagingGuards');

function createValidStagingEnv(overrides = {}) {
  return {
    NODE_ENV: 'staging',
    DATABASE_URL: 'postgresql://postgres.wynkie_staging_db:SecureStagingPass123@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres',
    DIRECT_URL: 'postgresql://postgres:SecureStagingPass123@db.wynkie_staging_db.supabase.co:5432/postgres',
    SUPABASE_URL: 'https://wynkie_staging_db.supabase.co',
    SUPABASE_ANON_KEY: 'staging-anon-key-mock-valid-jwt',
    SUPABASE_SERVICE_ROLE_KEY: 'staging-service-role-key-mock-valid-jwt',
    REDIS_KEY_PREFIX: 'wynkie:staging:',
    CLOUDINARY_UPLOAD_FOLDER: 'wynkie-staging',
    CASHFREE_ENV: 'sandbox',
    CORS_ALLOWED_ORIGINS: 'https://staging.shop.wynkie.in,http://localhost:5173',
    ...overrides,
  };
}

describe('WYNKIE Staging Isolation Guards', () => {
  it('passes cleanly with fully isolated staging environment configuration', () => {
    const env = createValidStagingEnv();
    const result = validateStagingIsolation(env);
    assert.equal(result.valid, true);
  });

  it('verifies against EXPECTED_STAGING_SUPABASE_REF when configured', () => {
    const env = createValidStagingEnv({
      EXPECTED_STAGING_SUPABASE_REF: 'wynkie_staging_db',
    });
    const result = validateStagingIsolation(env);
    assert.equal(result.valid, true);
    assert.equal(result.stagingRef, 'wynkie_staging_db');
  });

  it('rejects startup if EXPECTED_STAGING_SUPABASE_REF does not match DATABASE_URL', () => {
    const env = createValidStagingEnv({
      EXPECTED_STAGING_SUPABASE_REF: 'different_staging_ref',
    });
    assert.throws(
      () => validateStagingIsolation(env),
      (err) => {
        assert.ok(err instanceof StagingIsolationError);
        assert.ok(err.message.includes("does not match EXPECTED_STAGING_SUPABASE_REF 'different_staging_ref'"));
        return true;
      }
    );
  });

  for (const prodRef of KNOWN_PRODUCTION_PROJECT_REFS) {
    it(`strictly halts startup if DATABASE_URL contains known production ref: ${prodRef}`, () => {
      const env = createValidStagingEnv({
        DATABASE_URL: `postgresql://postgres.${prodRef}:secret@aws-0-ap-south-1.pooler.supabase.com:5432/postgres`,
      });
      assert.throws(
        () => validateStagingIsolation(env),
        (err) => {
          assert.ok(err instanceof StagingIsolationError);
          assert.ok(err.message.includes(`DATABASE_URL contains forbidden production project reference: '${prodRef}'`));
          return true;
        }
      );
    });

    it(`strictly halts startup if DIRECT_URL contains known production ref: ${prodRef}`, () => {
      const env = createValidStagingEnv({
        DIRECT_URL: `postgresql://postgres:secret@db.${prodRef}.supabase.co:5432/postgres`,
      });
      assert.throws(
        () => validateStagingIsolation(env),
        (err) => {
          assert.ok(err instanceof StagingIsolationError);
          assert.ok(err.message.includes(`DIRECT_URL contains forbidden production project reference: '${prodRef}'`));
          return true;
        }
      );
    });

    it(`strictly halts startup if SUPABASE_URL contains known production ref: ${prodRef}`, () => {
      const env = createValidStagingEnv({
        SUPABASE_URL: `https://${prodRef}.supabase.co`,
      });
      assert.throws(
        () => validateStagingIsolation(env),
        (err) => {
          assert.ok(err instanceof StagingIsolationError);
          assert.ok(err.message.includes(`SUPABASE_URL contains forbidden production project reference: '${prodRef}'`));
          return true;
        }
      );
    });
  }

  it('strictly halts startup if REDIS_KEY_PREFIX points to production', () => {
    const env = createValidStagingEnv({
      REDIS_KEY_PREFIX: 'wynkie:prod:',
    });
    assert.throws(
      () => validateStagingIsolation(env),
      (err) => {
        assert.ok(err instanceof StagingIsolationError);
        assert.ok(err.message.includes("REDIS_KEY_PREFIX cannot use production prefix 'wynkie:prod:'"));
        return true;
      }
    );
  });

  it('strictly halts startup if REDIS_KEY_PREFIX does not start with wynkie:staging:', () => {
    const env = createValidStagingEnv({
      REDIS_KEY_PREFIX: 'mycustomprefix:',
    });
    assert.throws(
      () => validateStagingIsolation(env),
      (err) => {
        assert.ok(err instanceof StagingIsolationError);
        assert.ok(err.message.includes("REDIS_KEY_PREFIX must start with 'wynkie:staging:'"));
        return true;
      }
    );
  });

  it('strictly halts startup if CLOUDINARY_UPLOAD_FOLDER points to production folder', () => {
    const env = createValidStagingEnv({
      CLOUDINARY_UPLOAD_FOLDER: 'wynkie-prod',
    });
    assert.throws(
      () => validateStagingIsolation(env),
      (err) => {
        assert.ok(err instanceof StagingIsolationError);
        assert.ok(err.message.includes("CLOUDINARY_UPLOAD_FOLDER cannot target production folder 'wynkie-prod'"));
        return true;
      }
    );
  });

  it('strictly halts startup if CASHFREE_ENV is configured for production', () => {
    const env = createValidStagingEnv({
      CASHFREE_ENV: 'production',
    });
    assert.throws(
      () => validateStagingIsolation(env),
      (err) => {
        assert.ok(err instanceof StagingIsolationError);
        assert.ok(err.message.includes("CASHFREE_ENV must be 'sandbox' or 'test' in staging"));
        return true;
      }
    );
  });

  it('strictly halts startup if DEMO_MODE is true in staging', () => {
    const env = createValidStagingEnv({
      DEMO_MODE: 'true',
    });
    assert.throws(
      () => validateStagingIsolation(env),
      (err) => {
        assert.ok(err instanceof StagingIsolationError);
        assert.ok(err.message.includes('DEMO_MODE is strictly prohibited in staging runtime'));
        return true;
      }
    );
  });

  it('strictly halts startup if mandatory staging credentials are missing', () => {
    const env = createValidStagingEnv({
      SUPABASE_SERVICE_ROLE_KEY: '',
    });
    assert.throws(
      () => validateStagingIsolation(env),
      (err) => {
        assert.ok(err instanceof StagingIsolationError);
        assert.ok(err.message.includes('Missing mandatory staging variable: SUPABASE_SERVICE_ROLE_KEY'));
        return true;
      }
    );
  });

  it('strictly halts startup if CORS_ALLOWED_ORIGINS only targets production frontend', () => {
    const env = createValidStagingEnv({
      CORS_ALLOWED_ORIGINS: 'https://shop.wynkie.in,https://api.wynkie.in',
    });
    assert.throws(
      () => validateStagingIsolation(env),
      (err) => {
        assert.ok(err instanceof StagingIsolationError);
        assert.ok(err.message.includes('CORS_ALLOWED_ORIGINS in staging targets production origin without staging frontend'));
        return true;
      }
    );
  });
});
