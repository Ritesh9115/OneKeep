// =========================================================================
// ONE KEEP — Redis Distributed Caching & Rate Limiting Test Suite
// Validates cache-aside mechanics, domain invalidation, resilient fallback,
// distributed rate limiting headers, and strict architectural invariant enforcement
// =========================================================================

const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { RedisClientManager } = require('../src/infrastructure/cache/redis.client');
const { CacheService, FORBIDDEN_CACHE_PATTERNS } = require('../src/infrastructure/cache/cache.service');
const { createDistributedRateLimiter } = require('../src/middleware/rate-limit/redisRateLimiter');
const AppError = require('../src/shared/errors/AppError');

describe('Redis Distributed Cache & Rate Limiter', () => {
  let redisManager;
  let cacheService;

  beforeEach(() => {
    // Unconfigured / offline manager for reliable isolated testing
    redisManager = new RedisClientManager({ url: '' });
    cacheService = new CacheService({
      redis: redisManager,
      defaultTtl: 300,
      prefix: 'onekeep_test:',
    });
    cacheService.clearMemoryFallback();
  });

  test('RedisClientManager reports offline gracefully when unconfigured', async () => {
    assert.strictEqual(redisManager.isAvailable(), false);
    const ping = await redisManager.ping();
    assert.strictEqual(ping.ok, false);
    assert.match(ping.error, /not connected or unconfigured/);
  });

  test('CacheService set and get operate seamlessly with fallback', async () => {
    const key = 'categories:tree';
    const tree = [{ id: 'c1', name: 'Electronics' }, { id: 'c2', name: 'Apparel' }];

    const success = await cacheService.set(key, tree, 60);
    assert.strictEqual(success, true);

    const cached = await cacheService.get(key);
    assert.deepStrictEqual(cached, tree);

    await cacheService.del(key);
    const afterDel = await cacheService.get(key);
    assert.strictEqual(afterDel, null);
  });

  test('CacheService wrap implements cache-aside pattern', async () => {
    let dbCallCount = 0;
    const fetchFromDb = async () => {
      dbCallCount++;
      return { id: 'prod_101', name: 'Basmati Rice', brand: 'India Gate' };
    };

    // First call: cache miss, triggers DB fetch
    const first = await cacheService.wrap('catalog:product:101', fetchFromDb, 60);
    assert.strictEqual(first.name, 'Basmati Rice');
    assert.strictEqual(dbCallCount, 1);

    // Second call: cache hit, bypasses DB fetch
    const second = await cacheService.wrap('catalog:product:101', fetchFromDb, 60);
    assert.strictEqual(second.name, 'Basmati Rice');
    assert.strictEqual(dbCallCount, 1, 'DB call count must remain 1 due to cache hit');
  });

  test('ARCHITECTURAL INVARIANT: Caching inventory or transactional ledgers throws Error', async () => {
    for (const forbidden of FORBIDDEN_CACHE_PATTERNS) {
      const key = `branch_123:${forbidden}:summary`;

      await assert.rejects(
        async () => {
          await cacheService.set(key, { count: 100 });
        },
        (err) => {
          assert.ok(err instanceof AppError);
          assert.strictEqual(err.statusCode, 500);
          assert.match(err.message, /Architectural Invariant Violation/);
          return true;
        }
      );

      await assert.rejects(
        async () => {
          await cacheService.get(key);
        },
        (err) => {
          assert.ok(err instanceof AppError);
          assert.strictEqual(err.statusCode, 500);
          assert.match(err.message, /Architectural Invariant Violation/);
          return true;
        }
      );
    }
  });

  test('Domain invalidation helpers delete appropriate key patterns', async () => {
    await cacheService.set('categories:tree', { data: 1 });
    await cacheService.set('categories:c1', { data: 2 });
    await cacheService.set('catalog:product:p10', { data: 3 });

    // Invalidate category
    await cacheService.invalidateCategory('c1');
    assert.strictEqual(await cacheService.get('categories:tree'), null);
    assert.strictEqual(await cacheService.get('categories:c1'), null);
    assert.notStrictEqual(await cacheService.get('catalog:product:p10'), null);

    // Invalidate product
    await cacheService.invalidateCatalogProduct('p10');
    assert.strictEqual(await cacheService.get('catalog:product:p10'), null);
  });

  test('createDistributedRateLimiter tracks hits and enforces 429 when max is exceeded', async () => {
    const rateLimiter = createDistributedRateLimiter({
      name: 'test_limit',
      windowMs: 1000,
      maxRequests: 3,
      message: 'Rate limit exceeded for test',
      redis: redisManager,
    });

    const headers = {};
    const mockRes = {
      setHeader: (name, val) => {
        headers[name] = val;
      },
    };

    const mockReq = { ip: '192.168.1.100' };

    // Request 1: Allowed
    let nextError = null;
    await rateLimiter(mockReq, mockRes, (err) => { nextError = err; });
    assert.strictEqual(nextError, undefined);
    assert.strictEqual(headers['X-RateLimit-Limit'], 3);
    assert.strictEqual(headers['X-RateLimit-Remaining'], 2);

    // Request 2: Allowed
    await rateLimiter(mockReq, mockRes, (err) => { nextError = err; });
    assert.strictEqual(nextError, undefined);
    assert.strictEqual(headers['X-RateLimit-Remaining'], 1);

    // Request 3: Allowed (last allowed)
    await rateLimiter(mockReq, mockRes, (err) => { nextError = err; });
    assert.strictEqual(nextError, undefined);
    assert.strictEqual(headers['X-RateLimit-Remaining'], 0);

    // Request 4: Blocked with 429
    await rateLimiter(mockReq, mockRes, (err) => { nextError = err; });
    assert.ok(nextError instanceof AppError);
    assert.strictEqual(nextError.statusCode, 429);
    assert.strictEqual(headers['Retry-After'], 1);
  });

  test('RedisClientManager single-flight connect deduplicates concurrent calls safely', async () => {
    let connectCalls = 0;
    const mockIoredis = {
      status: 'wait',
      connect: async () => {
        connectCalls++;
        await new Promise((r) => setTimeout(r, 20));
        mockIoredis.status = 'ready';
        mockIoredis._emitReady();
      },
      once: (evt, cb) => {
        if (evt === 'ready') mockIoredis._onReady = cb;
      },
      off: () => {},
      _emitReady: () => {
        manager.isReady = true;
        if (mockIoredis._onReady) mockIoredis._onReady();
      },
      quit: async () => {},
      disconnect: () => {},
    };

    const manager = new RedisClientManager({ url: '' });
    manager.client = mockIoredis;

    // Launch 10 simultaneous connect calls
    const results = await Promise.all(
      Array.from({ length: 10 }, () => manager.connect())
    );

    // Exactly one underlying ioredis.connect() call should have occurred
    assert.strictEqual(connectCalls, 1, 'Concurrent connect calls must be deduplicated to exactly 1 socket connect attempt');
    assert.strictEqual(results.every((r) => r === true), true);
    assert.strictEqual(manager.isAvailable(), true);

    // Clean shutdown resets state
    await manager.disconnect();
    assert.strictEqual(manager.isAvailable(), false);
    assert.strictEqual(manager.client, null);
  });

  test('RedisClientManager enforces TLS certificate verification for rediss:// and fails closed on offline set()', async () => {
    const tlsManager = new RedisClientManager({
      url: 'rediss://default:secret@redis.example.com:6379',
      tlsCaCert: '-----BEGIN CERTIFICATE-----\\nTESTCERT\\n-----END CERTIFICATE-----',
    });
    const tlsOpts = tlsManager._buildTlsOptions();
    assert.strictEqual(tlsOpts.rejectUnauthorized, true);
    assert.ok(Array.isArray(tlsOpts.ca) && tlsOpts.ca[0].includes('BEGIN CERTIFICATE'));
    await tlsManager.disconnect();

    const plainManager = new RedisClientManager({ url: 'redis://localhost:6379' });
    assert.strictEqual(plainManager._buildTlsOptions(), undefined);
    await plainManager.disconnect();

    const offline = new RedisClientManager({ url: '' });
    assert.strictEqual(await offline.get('k'), null);
    assert.strictEqual(await offline.del('k'), 0);
    await assert.rejects(() => offline.set('k', 'v', 10), /not connected or available/);
  });
});

