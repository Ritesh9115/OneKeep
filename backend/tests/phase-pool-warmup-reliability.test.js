// =========================================================================
// WYNKIE — PostgreSQL Warm Connection Pool & Cold Transaction Reliability Tests
// Verifies:
// 1. Startup executes real `SELECT 1 AS ok` warm-up query (not just $connect())
// 2. Startup waits for warm-up resolution before reporting readiness / listening
// 3. Concurrent startup / warmUpDatabase calls coalesce into one operation
// 4. min: 1 applies to primary API pool only (workers stay at min: 0), and PrismaPg passes min through
// 5. Session Pooler max remains 5
// 6. API idleTimeoutMillis remains 30000
// 7. UserRepository.bootstrapUserFromAuth sets { maxWait: 5000 } only on itself
// 8. Other transactions retain existing options
// 9. Warm-up failure aborts startup, preserves ok: false state, and redacts DB URLs
// =========================================================================

const { describe, test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { PrismaPg } = require('@prisma/adapter-pg');

const { resolvePoolConfig } = require('../src/infrastructure/database/databaseConfig');
const {
  getPrismaClient,
  setPrismaClient,
  warmUpDatabase,
  getDatabaseWarmupState,
  disconnectPrisma,
  getCurrentPoolConfig,
} = require('../src/infrastructure/prisma/client');
const { startServer } = require('../src/server');
const UserRepository = require('../src/repositories/UserRepository');

describe('WYNKIE PostgreSQL Warm Pool & Startup Reliability', () => {
  beforeEach(async () => {
    await disconnectPrisma();
  });

  afterEach(async () => {
    await disconnectPrisma();
  });

  test('1 & 2. Startup executes real SELECT 1 AS ok query (not just $connect) and waits before listening', async () => {
    const timeline = [];
    let resolveWarmup;
    const warmupGate = new Promise((resolve) => {
      resolveWarmup = resolve;
    });

    const mockPrisma = {
      $connect: async () => {
        timeline.push('$connect');
      },
      $queryRaw: async (strings) => {
        const sql = Array.isArray(strings) ? strings.join(' ') : String(strings);
        timeline.push(`$queryRaw:${sql.trim()}`);
        await warmupGate;
        return [{ ok: 1 }];
      },
    };
    setPrismaClient(mockPrisma);

    const fakeServer = { listening: false, once() {} };
    const mockApp = {
      listen: (_port, cb) => {
        timeline.push('app.listen');
        fakeServer.listening = true;
        cb();
        return fakeServer;
      },
    };

    const serverPromise = startServer(0, {
      prisma: mockPrisma,
      app: mockApp,
      warmupOptions: { maxAttempts: 1, retryDelayMs: 0 },
    });

    // Wait a tick and verify app.listen has NOT executed yet while SELECT 1 AS ok is pending
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(timeline.includes('$queryRaw:SELECT 1 AS ok'), 'Must execute real SELECT 1 AS ok query');
    assert.ok(!timeline.includes('app.listen'), 'Must NOT bind/listen before warm-up completes');
    assert.equal(getDatabaseWarmupState().ok, false);

    resolveWarmup();
    await serverPromise;

    assert.equal(timeline.indexOf('$queryRaw:SELECT 1 AS ok') < timeline.indexOf('app.listen'), true);
    assert.equal(getDatabaseWarmupState().ok, true);
    fakeServer.listening = false;
  });

  test('3. Concurrent startup and warmUpDatabase calls coalesce into a single warm-up query', async () => {
    let queryCalls = 0;
    let releaseQuery;
    const gate = new Promise((resolve) => {
      releaseQuery = resolve;
    });

    const mockPrisma = {
      $queryRaw: async () => {
        queryCalls += 1;
        await gate;
        return [{ ok: 1 }];
      },
    };
    setPrismaClient(mockPrisma);

    let listenCalls = 0;
    const fakeServer = { listening: false, once() {} };
    const mockApp = {
      listen: (_port, cb) => {
        listenCalls += 1;
        fakeServer.listening = true;
        cb();
        return fakeServer;
      },
    };

    const p1 = startServer(0, { prisma: mockPrisma, app: mockApp, warmupOptions: { maxAttempts: 1, retryDelayMs: 0 } });
    const p2 = startServer(0, { prisma: mockPrisma, app: mockApp, warmupOptions: { maxAttempts: 1, retryDelayMs: 0 } });
    const p3 = warmUpDatabase(mockPrisma, { maxAttempts: 1, retryDelayMs: 0 });

    await new Promise((r) => setTimeout(r, 20));
    assert.equal(queryCalls, 1, 'Concurrent startup calls must share exactly 1 warm-up query');

    releaseQuery();
    const [s1, s2, w3] = await Promise.all([p1, p2, p3]);
    assert.equal(queryCalls, 1);
    assert.equal(listenCalls, 1);
    assert.equal(s1, s2);
    assert.equal(w3.ok, true);
    fakeServer.listening = false;
  });

  test('4, 5 & 6. API pool retains min: 1, max: 5, idleTimeoutMillis: 30000 while workers keep min: 0 and PrismaPg forwards min', async () => {
    const apiPool = resolvePoolConfig({
      connectionString: 'postgresql://postgres.test:secret@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres',
      isWorker: false,
    });
    assert.equal(apiPool.min, 1);
    assert.equal(apiPool.max, 5);
    assert.equal(apiPool.idleTimeoutMillis, 30000);

    const workerPool = resolvePoolConfig({
      connectionString: 'postgresql://postgres.test:secret@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres',
      isWorker: true,
    });
    assert.equal(workerPool.min, 0);
    assert.equal(workerPool.max, 3);
    assert.equal(workerPool.idleTimeoutMillis, 10000);

    // Verify APP_ROLE=worker environment keeps min: 0 automatically
    const prevRole = process.env.APP_ROLE;
    process.env.APP_ROLE = 'worker';
    try {
      const envWorkerPool = resolvePoolConfig({
        connectionString: 'postgresql://postgres.test:secret@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres',
      });
      assert.equal(envWorkerPool.isWorker, true);
      assert.equal(envWorkerPool.min, 0);
    } finally {
      if (prevRole === undefined) delete process.env.APP_ROLE;
      else process.env.APP_ROLE = prevRole;
    }

    // Verify PrismaPg passes min through to the pg.Pool created inside connect()
    const factory = new PrismaPg(apiPool);
    const queryable = await factory.connect();
    try {
      assert.equal(factory.config.min, 1);
      assert.equal(queryable.client.options.min, 1);
      assert.equal(queryable.client.options.max, 5);
      assert.equal(queryable.client.options.idleTimeoutMillis, 30000);
    } finally {
      await queryable.dispose();
    }

    // Verify singleton getPrismaClient({ isWorker: false }) vs ({ isWorker: true })
    getPrismaClient({ forceNew: true, isWorker: false });
    const activeApiConfig = getCurrentPoolConfig();
    assert.equal(activeApiConfig.min, 1);
    await disconnectPrisma();

    getPrismaClient({ forceNew: true, isWorker: true });
    const activeWorkerConfig = getCurrentPoolConfig();
    assert.equal(activeWorkerConfig.min, 0);
  });

  test('7 & 8. Auth bootstrap transaction sets maxWait: 5000 while other transactions preserve existing options', async () => {
    const authId = crypto.randomUUID();
    const seenBootstrapTxOpts = [];
    const seenOtherTxOpts = [];

    const mockTx = {
      user: {
        findUnique: async () => ({
          id: authId,
          email: 'boot@wynkie.in',
          phoneNumber: null,
          displayName: 'Boot User',
          emailVerifiedAt: new Date(),
          phoneVerifiedAt: null,
          userProfile: { id: crypto.randomUUID() },
          platformRoles: [{ id: crypto.randomUUID() }],
        }),
        update: async () => ({ id: authId }),
      },
      authIdentity: {
        findUnique: async () => ({ id: crypto.randomUUID(), userId: authId }),
        findFirst: async () => null,
        create: async () => ({}),
      },
      platformRole: { findFirst: async () => null },
      userProfile: {
        findUnique: async () => ({ id: crypto.randomUUID() }),
        create: async () => ({}),
        upsert: async () => ({}),
      },
    };

    const mockPrisma = {
      $transaction: async (fn, opts) => {
        seenBootstrapTxOpts.push(opts);
        return fn(mockTx);
      },
    };

    const userRepo = new UserRepository(mockPrisma);
    await userRepo.bootstrapUserFromAuth({
      authId,
      email: 'boot@wynkie.in',
      isEmailVerified: true,
    });

    assert.equal(seenBootstrapTxOpts.length, 1);
    assert.deepEqual(seenBootstrapTxOpts[0], { maxWait: 5000 });

    // Other repository transactions (e.g. updateUserProfile) must retain existing unmodified $transaction signature
    const profilePrisma = {
      $transaction: async (fn, opts) => {
        seenOtherTxOpts.push(opts);
        return fn({
          user: {
            findUnique: async () => ({ id: authId, userProfile: { id: 'p1', metadata: {} }, avatarMedia: null }),
            update: async () => ({ id: authId, userProfile: { id: 'p1', metadata: {} }, avatarMedia: null }),
          },
          userProfile: { upsert: async () => ({}) },
        });
      },
    };
    const otherRepo = new UserRepository(profilePrisma);
    await otherRepo.updateUserProfile(authId, { displayName: 'Updated' });
    assert.equal(seenOtherTxOpts[0], undefined);
  });

  test('9. Warm-up failure aborts startup, keeps readiness false, and redacts credentials', async () => {
    let listenCalled = false;
    const mockPrisma = {
      $queryRaw: async () => {
        throw new Error('connect failed for postgresql://postgres:TopSecret123@db.internal:5432/postgres');
      },
    };
    setPrismaClient(mockPrisma);

    const mockApp = {
      listen: () => {
        listenCalled = true;
        return { listening: true, once() {} };
      },
    };

    await assert.rejects(
      () =>
        startServer(0, {
          prisma: mockPrisma,
          app: mockApp,
          warmupOptions: { maxAttempts: 2, retryDelayMs: 5 },
        }),
      (err) => {
        assert.match(err.message, /PostgreSQL warm-up failed after 2 attempt/);
        assert.ok(!err.message.includes('TopSecret123'), 'Error must never expose DB password/URL');
        assert.ok(err.message.includes('[REDACTED_DB_URL]'));
        return true;
      }
    );

    assert.equal(listenCalled, false, 'Server must NOT bind port or report ready when warm-up fails');
    const state = getDatabaseWarmupState();
    assert.equal(state.completed, true);
    assert.equal(state.ok, false);

    // Unexpected query return value (!= 1) also fails readiness cleanly
    const badResultPrisma = {
      $queryRaw: async () => [{ ok: 0 }],
    };
    setPrismaClient(badResultPrisma);
    await assert.rejects(
      () => warmUpDatabase(badResultPrisma, { maxAttempts: 1, retryDelayMs: 0 }),
      /SELECT 1 AS ok did not return 1/
    );
    assert.equal(getDatabaseWarmupState().ok, false);
  });
});
