// =========================================================================
// ONE KEEP — PostgreSQL TLS Verification & Connection Pool Hardening Tests
// Validates strict TLS verification, provider detection, CA handling,
// parameter sanitization to prevent node-postgres overwrites, pool bounds,
// role differentiation, connection budgeting, and Prisma graceful teardown.
// =========================================================================

const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const tls = require('tls');
const ConnectionParameters = require('pg/lib/connection-parameters');

const {
  DATABASE_PROVIDERS,
  POOL_BOUNDS,
  detectDatabaseProvider,
  sanitizeConnectionString,
  isValidPem,
  resolveSslConfig,
  resolvePoolConfig,
  calculateConnectionBudget,
} = require('../src/infrastructure/database/databaseConfig');

const {
  getPrismaClient,
  setPrismaClient,
  disconnectPrisma,
  getCurrentPoolConfig,
} = require('../src/infrastructure/prisma/client');

// Valid test PEM certificate fixture
const DUMMY_VALID_CA = `-----BEGIN CERTIFICATE-----
MIIDXTCCAkWgAwIBAgIJAL9b8V4X1Y23MA0GCSqGSIb3DQEBCwUAMEUxCzAJBgNV
BAYTAklOMQ8wDQYDVQQIDAZVVEhBUjESMBAGA1UECgwJT05FIEtFRVAxFDASBgNV
BAMMC29uZWtlZXAuZGV2MB4XDTI2MDEwMTAwMDAwMFoXDTM2MDEwMTAwMDAwMFow
RTELMAkGA1UEBhMCSU4xDzANBgNVBAgMBlVUSEFSMRIwEAYDVQQKDAlPTkUgS0VF
UDEUMBIGA1UEAwwLb25la2VlcC5kZXYwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAw
ggEKAoIBAQC7+dC4z5f5Z8y...
-----END CERTIFICATE-----`;

describe('ONE KEEP — Database TLS Verification & Connection Pool Hardening', () => {
  let tempCaFilePath = null;

  beforeEach(() => {
    // Reset any temporary files or singleton client
    disconnectPrisma();
  });

  afterEach(() => {
    if (tempCaFilePath && fs.existsSync(tempCaFilePath)) {
      try {
        fs.unlinkSync(tempCaFilePath);
      } catch (e) {
        // ignore
      }
      tempCaFilePath = null;
    }
    disconnectPrisma();
  });

  // =========================================================================
  // 1. Database Provider Architecture Detection
  // =========================================================================
  describe('1. Database Provider Architecture Detection', () => {
    test('identifies local and loopback hostnames', () => {
      assert.equal(detectDatabaseProvider('localhost'), DATABASE_PROVIDERS.LOCAL);
      assert.equal(detectDatabaseProvider('127.0.0.1'), DATABASE_PROVIDERS.LOCAL);
      assert.equal(detectDatabaseProvider('::1'), DATABASE_PROVIDERS.LOCAL);
      assert.equal(detectDatabaseProvider('0.0.0.0'), DATABASE_PROVIDERS.LOCAL);
      assert.equal(detectDatabaseProvider('postgres.local'), DATABASE_PROVIDERS.LOCAL);
      assert.equal(detectDatabaseProvider('db.internal.test'), DATABASE_PROVIDERS.LOCAL);
    });

    test('identifies Supabase Direct hostnames', () => {
      assert.equal(
        detectDatabaseProvider('db.wvsytgquphupjitscwoe.supabase.co', 5432),
        DATABASE_PROVIDERS.SUPABASE_DIRECT
      );
    });

    test('identifies Supabase Shared Pooler hostnames and ports', () => {
      assert.equal(
        detectDatabaseProvider('aws-0-ap-south-1.pooler.supabase.com', 6543),
        DATABASE_PROVIDERS.SUPABASE_SHARED_POOLER
      );
      assert.equal(
        detectDatabaseProvider('custom-name.pooler.supabase.com', 6543),
        DATABASE_PROVIDERS.SUPABASE_SHARED_POOLER
      );
    });

    test('identifies Supabase Dedicated Pooler hostnames on standard port', () => {
      assert.equal(
        detectDatabaseProvider('my-project.pooler.supabase.com', 5432),
        DATABASE_PROVIDERS.SUPABASE_POOLER
      );
      assert.equal(
        detectDatabaseProvider('aws-0-ap-south-1.pooler.supabase.com', 5432),
        DATABASE_PROVIDERS.SUPABASE_POOLER
      );
    });

    test('identifies AWS RDS instances and AWS RDS Proxy hostnames', () => {
      assert.equal(
        detectDatabaseProvider('prod-db.c123456789.ap-south-1.rds.amazonaws.com'),
        DATABASE_PROVIDERS.AWS_RDS
      );
      assert.equal(
        detectDatabaseProvider('aurora-pg.proxy-c123456789.ap-south-1.rds.amazonaws.com'),
        DATABASE_PROVIDERS.AWS_RDS_PROXY
      );
    });

    test('classifies non-matching remote hostnames as CUSTOM_REMOTE', () => {
      assert.equal(
        detectDatabaseProvider('ep-cool-fog-1234.us-east-2.aws.neon.tech'),
        DATABASE_PROVIDERS.CUSTOM_REMOTE
      );
      assert.equal(
        detectDatabaseProvider('postgres-cluster.render.com'),
        DATABASE_PROVIDERS.CUSTOM_REMOTE
      );
    });

    test('handles empty or missing hostnames gracefully', () => {
      assert.equal(detectDatabaseProvider(null), DATABASE_PROVIDERS.UNKNOWN);
      assert.equal(detectDatabaseProvider(''), DATABASE_PROVIDERS.UNKNOWN);
      assert.equal(detectDatabaseProvider(undefined), DATABASE_PROVIDERS.UNKNOWN);
    });
  });

  // =========================================================================
  // 2. Query Parameter Sanitization (Node-Postgres Overwrite Protection)
  // =========================================================================
  describe('2. Query Parameter Sanitization & pg Overwrite Protection', () => {
    test('strips sslmode and ssl query params from connection URL', () => {
      const original = 'postgresql://postgres:secret@db.supabase.co:5432/onekeep?sslmode=require&application_name=onekeep&sslrootcert=ca.pem';
      const result = sanitizeConnectionString(original);

      assert.equal(result.hostname, 'db.supabase.co');
      assert.equal(result.extractedSslMode, 'require');
      assert.ok(!result.sanitizedUrl.includes('sslmode=require'));
      assert.ok(!result.sanitizedUrl.includes('sslrootcert=ca.pem'));
      assert.ok(result.sanitizedUrl.includes('application_name=onekeep'));
    });

    test('prevents pg ConnectionParameters from overwriting explicit hardened ssl config with empty object', () => {
      const maliciousUrl = 'postgresql://postgres:secret@db.supabase.co:5432/onekeep?sslmode=require';
      
      // Vulnerable behavior: when unsanitized, pg parses ?sslmode=require and overwrites ssl with {}
      const unsanitizedCp = new ConnectionParameters({
        connectionString: maliciousUrl,
        ssl: { rejectUnauthorized: true, ca: DUMMY_VALID_CA },
      });
      assert.deepEqual(unsanitizedCp.ssl, {}); // Overwritten by pg-connection-string!

      // Hardened behavior: using sanitized connection string preserves our authoritative ssl object
      const sanitized = sanitizeConnectionString(maliciousUrl);
      const hardenedCp = new ConnectionParameters({
        connectionString: sanitized.sanitizedUrl,
        ssl: { rejectUnauthorized: true, ca: DUMMY_VALID_CA },
      });
      assert.equal(hardenedCp.ssl.rejectUnauthorized, true);
      assert.equal(hardenedCp.ssl.ca, DUMMY_VALID_CA);
    });

    test('throws on empty or non-string connection URL', () => {
      assert.throws(() => sanitizeConnectionString(''), /must be a non-empty string/);
      assert.throws(() => sanitizeConnectionString(null), /must be a non-empty string/);
    });
  });

  // =========================================================================
  // 3. TLS / SSL Hardening & Verification
  // =========================================================================
  describe('3. TLS / SSL Hardening & Verification', () => {
    test('local database returns ssl: false when sslmode is disable or unconfigured', () => {
      const ssl = resolveSslConfig({
        connectionString: 'postgresql://postgres:secret@localhost:5432/onekeep_dev',
        env: 'development',
        sslMode: 'disable',
      });
      assert.equal(ssl, false);
    });

    test('remote database defaults to rejectUnauthorized: true', () => {
      const ssl = resolveSslConfig({
        connectionString: 'postgresql://postgres:secret@db.wvsytgquphupjitscwoe.supabase.co:5432/postgres',
        env: 'development',
      });
      assert.ok(ssl);
      assert.equal(ssl.rejectUnauthorized, true);
      assert.equal(ssl.servername, 'db.wvsytgquphupjitscwoe.supabase.co');
      assert.equal(typeof ssl.checkServerIdentity, 'function');
    });

    test('strictly forbids unencrypted connections to remote database in production', () => {
      assert.throws(() => {
        resolveSslConfig({
          connectionString: 'postgresql://postgres:secret@db.wvsytgquphupjitscwoe.supabase.co:5432/postgres',
          env: 'production',
          sslMode: 'disable',
        });
      }, /Unencrypted plaintext connections to remote PostgreSQL are strictly prohibited in production/);
    });

    test('strictly forbids rejectUnauthorized: false in production', () => {
      assert.throws(() => {
        resolveSslConfig({
          connectionString: 'postgresql://postgres:secret@db.wvsytgquphupjitscwoe.supabase.co:5432/postgres',
          env: 'production',
          rejectUnauthorized: false,
        });
      }, /TLS certificate verification \(rejectUnauthorized: false\) cannot be disabled in production/);

      assert.throws(() => {
        resolveSslConfig({
          connectionString: 'postgresql://postgres:secret@db.wvsytgquphupjitscwoe.supabase.co:5432/postgres',
          env: 'production',
          rejectUnauthorized: 'false',
        });
      }, /TLS certificate verification \(rejectUnauthorized: false\) cannot be disabled in production/);
    });

    test('loads custom inline CA certificate via sslCa', () => {
      const ssl = resolveSslConfig({
        connectionString: 'postgresql://postgres:secret@db.wvsytgquphupjitscwoe.supabase.co:5432/postgres',
        env: 'production',
        sslCa: DUMMY_VALID_CA,
      });
      assert.equal(ssl.rejectUnauthorized, true);
      assert.equal(ssl.ca, DUMMY_VALID_CA.trim());
    });

    test('loads custom CA certificate from file path via sslCaPath', () => {
      tempCaFilePath = path.join(os.tmpdir(), `test-ca-${Date.now()}.pem`);
      fs.writeFileSync(tempCaFilePath, DUMMY_VALID_CA, 'utf8');

      const ssl = resolveSslConfig({
        connectionString: 'postgresql://postgres:secret@db.wvsytgquphupjitscwoe.supabase.co:5432/postgres',
        env: 'production',
        sslCaPath: tempCaFilePath,
      });
      assert.equal(ssl.rejectUnauthorized, true);
      assert.equal(ssl.ca, DUMMY_VALID_CA.trim());
    });

    test('throws error if sslCa has invalid non-PEM format', () => {
      assert.throws(() => {
        resolveSslConfig({
          connectionString: 'postgresql://postgres:secret@db.wvsytgquphupjitscwoe.supabase.co:5432/postgres',
          env: 'production',
          sslCa: 'MALFORMED_NON_PEM_STRING',
        });
      }, /Invalid PEM certificate format/);
    });

    test('throws error if sslCaPath does not exist', () => {
      assert.throws(() => {
        resolveSslConfig({
          connectionString: 'postgresql://postgres:secret@db.wvsytgquphupjitscwoe.supabase.co:5432/postgres',
          env: 'production',
          sslCaPath: '/non/existent/ca/path/certificate.pem',
        });
      }, /Certificate file not found at DATABASE_SSL_CA_PATH/);
    });

    test('fails closed in strict CA mode if no CA certificate is provided', () => {
      assert.throws(() => {
        resolveSslConfig({
          connectionString: 'postgresql://postgres:secret@db.wvsytgquphupjitscwoe.supabase.co:5432/postgres',
          env: 'production',
          strictCa: true,
        });
      }, /Custom CA certificate is required in strict CA verification mode/);
    });

    test('enforces hostname verification with verify-full equivalence', () => {
      const ssl = resolveSslConfig({
        connectionString: 'postgresql://postgres:secret@db.wvsytgquphupjitscwoe.supabase.co:5432/postgres',
        env: 'production',
      });

      const matchingCert = {
        subject: { CN: 'db.wvsytgquphupjitscwoe.supabase.co' },
        subjectaltname: 'DNS:db.wvsytgquphupjitscwoe.supabase.co, DNS:*.supabase.co',
      };

      const mismatchCert = {
        subject: { CN: 'untrusted-server.evil.com' },
        subjectaltname: 'DNS:untrusted-server.evil.com',
      };

      // Server identity passes for valid hostname
      const matchResult = ssl.checkServerIdentity('db.wvsytgquphupjitscwoe.supabase.co', matchingCert);
      assert.equal(matchResult, undefined);

      // Server identity rejects mismatched certificate hostname
      const mismatchResult = ssl.checkServerIdentity('db.wvsytgquphupjitscwoe.supabase.co', mismatchCert);
      assert.ok(mismatchResult instanceof Error);
      assert.ok(mismatchResult.message.includes('not in the cert\'s altnames'));
    });
  });

  // =========================================================================
  // 4. Connection Pool Bounds & Role Allocation
  // =========================================================================
  describe('4. Connection Pool Bounds & Role Allocation', () => {
    test('applies safe API pool defaults for remote databases', () => {
      const pool = resolvePoolConfig({
        connectionString: 'postgresql://postgres:secret@db.supabase.co:5432/postgres',
        isWorker: false,
      });

      assert.equal(pool.max, 10);
      assert.equal(pool.idleTimeoutMillis, 30000);
      assert.equal(pool.connectionTimeoutMillis, 10000);
      assert.equal(pool.isWorker, false);
      assert.ok(pool.ssl);
    });

    test('allocates higher pool max (15) for Supabase Shared Pooler (port 6543)', () => {
      const pool = resolvePoolConfig({
        connectionString: 'postgresql://postgres:secret@aws-0-ap-south-1.pooler.supabase.com:6543/postgres',
        isWorker: false,
      });

      assert.equal(pool.max, 15);
      assert.equal(pool.provider, DATABASE_PROVIDERS.SUPABASE_SHARED_POOLER);
    });

    test('caps pool max (5) for Supabase Session Pooler (port 5432) to prevent EMAXCONNSESSION', () => {
      const pool = resolvePoolConfig({
        connectionString: 'postgresql://postgres:secret@aws-0-ap-south-1.pooler.supabase.com:5432/postgres',
        isWorker: false,
      });

      assert.equal(pool.max, 5);
      assert.equal(pool.provider, DATABASE_PROVIDERS.SUPABASE_POOLER);
    });

    test('allocates reduced pool max (3) and tighter timeouts for background workers', () => {
      const pool = resolvePoolConfig({
        connectionString: 'postgresql://postgres:secret@db.supabase.co:5432/postgres',
        isWorker: true,
      });

      assert.equal(pool.max, 3);
      assert.equal(pool.idleTimeoutMillis, 10000);
      assert.equal(pool.connectionTimeoutMillis, 5000);
      assert.equal(pool.isWorker, true);
    });

    test('clamps excessively high pool max to 50', () => {
      const pool = resolvePoolConfig({
        connectionString: 'postgresql://postgres:secret@localhost:5432/onekeep',
        poolMax: 200,
      });

      assert.equal(pool.max, 50);
    });

    test('falls back to default on NaN, negative, or zero pool max', () => {
      const poolNaN = resolvePoolConfig({
        connectionString: 'postgresql://postgres:secret@localhost:5432/onekeep',
        poolMax: 'invalid_number',
      });
      assert.equal(poolNaN.max, 10);

      const poolZero = resolvePoolConfig({
        connectionString: 'postgresql://postgres:secret@localhost:5432/onekeep',
        poolMax: 0,
      });
      assert.equal(poolZero.max, 1); // Clamped to MIN_POOL_MAX (1)

      const poolNeg = resolvePoolConfig({
        connectionString: 'postgresql://postgres:secret@localhost:5432/onekeep',
        poolMax: -5,
      });
      assert.equal(poolNeg.max, 1); // Clamped to MIN_POOL_MAX (1)
    });

    test('clamps idle timeout within bounds (1000ms - 300000ms)', () => {
      const poolLow = resolvePoolConfig({
        connectionString: 'postgresql://postgres:secret@localhost:5432/onekeep',
        idleTimeoutMillis: 100,
      });
      assert.equal(poolLow.idleTimeoutMillis, 1000);

      const poolHigh = resolvePoolConfig({
        connectionString: 'postgresql://postgres:secret@localhost:5432/onekeep',
        idleTimeoutMillis: 9999999,
      });
      assert.equal(poolHigh.idleTimeoutMillis, 300000);
    });

    test('clamps connection timeout within bounds (1000ms - 60000ms)', () => {
      const poolLow = resolvePoolConfig({
        connectionString: 'postgresql://postgres:secret@localhost:5432/onekeep',
        connectionTimeoutMillis: 50,
      });
      assert.equal(poolLow.connectionTimeoutMillis, 1000);

      const poolHigh = resolvePoolConfig({
        connectionString: 'postgresql://postgres:secret@localhost:5432/onekeep',
        connectionTimeoutMillis: 120000,
      });
      assert.equal(poolHigh.connectionTimeoutMillis, 60000);
    });
  });

  // =========================================================================
  // 5. Multi-Process Connection Budget Allocation
  // =========================================================================
  describe('5. Multi-Process Connection Budget Allocation', () => {
    test('calculates safe allocation respecting Supabase Micro ceiling (60 connections)', () => {
      // 4 API replicas * 10 = 40
      // 1 Outbox worker * 3 = 3
      // 1 Reaper worker * 3 = 3
      // Total = 46 <= 60 (14 headroom)
      const budget = calculateConnectionBudget({
        apiReplicas: 4,
        apiPoolMax: 10,
        outboxWorkers: 1,
        outboxPoolMax: 3,
        reaperWorkers: 1,
        reaperPoolMax: 3,
        maxDbConnections: 60,
      });

      assert.equal(budget.isWithinBudget, true);
      assert.equal(budget.totalConsumed, 46);
      assert.equal(budget.headroom, 14);
      assert.equal(budget.breakdown.api.totalAllocated, 40);
      assert.equal(budget.breakdown.outboxWorker.totalAllocated, 3);
      assert.equal(budget.breakdown.reaperWorker.totalAllocated, 3);
      assert.ok(budget.recommendation.includes('Configuration safe'));
    });

    test('detects over-allocation and warns when exceeding connection ceiling', () => {
      // 8 API replicas * 10 = 80 > 60
      const budget = calculateConnectionBudget({
        apiReplicas: 8,
        apiPoolMax: 10,
        outboxWorkers: 1,
        outboxPoolMax: 3,
        reaperWorkers: 1,
        reaperPoolMax: 3,
        maxDbConnections: 60,
      });

      assert.equal(budget.isWithinBudget, false);
      assert.equal(budget.totalConsumed, 86);
      assert.equal(budget.headroom, -26);
      assert.ok(budget.recommendation.includes('EXCEEDS BUDGET'));
      assert.ok(budget.recommendation.includes('Reduce apiPoolMax or connect via Supabase shared pooler'));
    });
  });

  // =========================================================================
  // 6. Prisma Client Lifecycle & Graceful Teardown
  // =========================================================================
  describe('6. Prisma Client Lifecycle & Graceful Teardown', () => {
    test('initializes Prisma Client with hardened pool config and inspects current config', () => {
      const client = getPrismaClient({ forceNew: true });
      assert.ok(client);

      const activeConfig = getCurrentPoolConfig();
      assert.ok(activeConfig);
      assert.ok(activeConfig.max >= 1 && activeConfig.max <= 50);
      assert.ok(activeConfig.idleTimeoutMillis >= 1000);
      assert.ok(activeConfig.connectionTimeoutMillis >= 1000);
    });

    test('disconnectPrisma tears down singleton and resets active configuration', async () => {
      getPrismaClient({ forceNew: true });
      assert.ok(getCurrentPoolConfig() !== null);

      await disconnectPrisma();
      assert.equal(getCurrentPoolConfig(), null);
    });

    test('supports manual override via setPrismaClient for test fixtures', () => {
      const mockClient = { $queryRaw: async () => [{ ping: 1 }] };
      setPrismaClient(mockClient);

      assert.equal(getPrismaClient(), mockClient);
    });
  });
});

