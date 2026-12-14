// =========================================================================
// ONE KEEP — MOD-12: Distributed Redis Rate Limiter Test Suite
// Verifies:
// 1. Authenticated user ID identification (user:${userId}) preventing IP-cycling bypass
// 2. Unauthenticated IP fallback identification
// 3. Rate-limiting threshold enforcement and 429 responses
// 4. Rate-limit HTTP response headers (Limit, Remaining, Retry-After)
// 5. Per-user isolation (User 1 hitting limit does not block User 2)
// 6. Fail-closed semantics for critical actions when Redis is offline
// 7. Presence of dedicated MOD-12 rate limiters
// =========================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  createDistributedRateLimiter,
  socialPostRateLimiter,
  socialCommentRateLimiter,
  socialMediaUploadRateLimiter,
  socialReactionRateLimiter,
  messagingRateLimiter,
} = require('../src/middleware/rate-limit/redisRateLimiter');

describe('ONE KEEP — MOD-12: Distributed Redis Rate Limiter', () => {
  function createMockResponse() {
    const headers = {};
    const res = {
      statusCode: 200,
      headers,
      setHeader: (key, val) => {
        headers[key.toLowerCase()] = val;
      },
      status: (code) => {
        res.statusCode = code;
        return res;
      },
      json: (payload) => {
        res.body = payload;
        return res;
      },
    };
    return res;
  }

  function createMockRedis(initialState = {}) {
    const store = new Map(); // key -> [{ score, member }]

    const client = {
      multi: () => {
        const operations = [];
        const multi = {
          zremrangebyscore: (key, min, max) => {
            operations.push(['zremrangebyscore', key, min, max]);
            return multi;
          },
          zadd: (key, score, member) => {
            operations.push(['zadd', key, score, member]);
            return multi;
          },
          zcard: (key) => {
            operations.push(['zcard', key]);
            return multi;
          },
          pexpire: (key, ttl) => {
            operations.push(['pexpire', key, ttl]);
            return multi;
          },
          exec: async () => {
            const results = [];
            for (const op of operations) {
              const [type, key, arg1, arg2] = op;
              if (type === 'zremrangebyscore') {
                const list = store.get(key) || [];
                const filtered = list.filter((item) => item.score > arg2);
                const removed = list.length - filtered.length;
                store.set(key, filtered);
                results.push([null, removed]);
              } else if (type === 'zadd') {
                const list = store.get(key) || [];
                list.push({ score: arg1, member: arg2 });
                store.set(key, list);
                results.push([null, 1]);
              } else if (type === 'zcard') {
                const list = store.get(key) || [];
                results.push([null, list.length]);
              } else if (type === 'pexpire') {
                results.push([null, 1]);
              }
            }
            return results;
          },
        };
        return multi;
      },
    };

    let available = initialState.available !== false;

    return {
      isAvailable: () => available,
      setAvailable: (v) => { available = v; },
      getClient: () => client,
      store,
    };
  }

  describe('1. Dedicated Rate Limiter Configurations', () => {
    it('exports all MOD-12 rate limiters as middleware functions', () => {
      assert.equal(typeof socialPostRateLimiter, 'function');
      assert.equal(typeof socialCommentRateLimiter, 'function');
      assert.equal(typeof socialMediaUploadRateLimiter, 'function');
      assert.equal(typeof socialReactionRateLimiter, 'function');
      assert.equal(typeof messagingRateLimiter, 'function');
    });
  });

  describe('2. User Identification Strategy', () => {
    it('uses user:${userId} when req.user.id is populated', async () => {
      const mockRedis = createMockRedis();
      const limiter = createDistributedRateLimiter({
        name: 'test-user-id',
        maxRequests: 5,
        windowMs: 60000,
        redis: mockRedis,
      });

      const req = { user: { id: 'usr-12345' }, ip: '1.2.3.4' };
      const res = createMockResponse();
      let nextCalled = false;

      await limiter(req, res, () => { nextCalled = true; });

      assert.equal(nextCalled, true);
      assert.ok(mockRedis.store.has('ratelimit:test-user-id:user:usr-12345'));
    });

    it('uses user:${userId} when req.auth.userId is populated', async () => {
      const mockRedis = createMockRedis();
      const limiter = createDistributedRateLimiter({
        name: 'test-auth-id',
        maxRequests: 5,
        windowMs: 60000,
        redis: mockRedis,
      });

      const req = { auth: { userId: 'usr-auth-678' }, ip: '1.2.3.4' };
      const res = createMockResponse();
      let nextCalled = false;

      await limiter(req, res, () => { nextCalled = true; });

      assert.equal(nextCalled, true);
      assert.ok(mockRedis.store.has('ratelimit:test-auth-id:user:usr-auth-678'));
    });

    it('falls back to req.ip when user is unauthenticated', async () => {
      const mockRedis = createMockRedis();
      const limiter = createDistributedRateLimiter({
        name: 'test-ip-fallback',
        maxRequests: 5,
        windowMs: 60000,
        redis: mockRedis,
      });

      const req = { ip: '192.168.1.100' };
      const res = createMockResponse();
      let nextCalled = false;

      await limiter(req, res, () => { nextCalled = true; });

      assert.equal(nextCalled, true);
      assert.ok(mockRedis.store.has('ratelimit:test-ip-fallback:192.168.1.100'));
    });
  });

  describe('3. Sliding-Window Limit Enforcement & Response Headers', () => {
    it('sets standard rate limit headers on allowed requests', async () => {
      const mockRedis = createMockRedis();
      const limiter = createDistributedRateLimiter({
        name: 'test-headers',
        maxRequests: 3,
        windowMs: 60000,
        redis: mockRedis,
      });

      const req = { user: { id: 'usr-head' } };
      const res = createMockResponse();
      let nextCalled = false;

      await limiter(req, res, () => { nextCalled = true; });

      assert.equal(nextCalled, true);
      assert.equal(res.headers['x-ratelimit-limit'], 3);
      assert.equal(res.headers['x-ratelimit-remaining'], 2);
    });

    it('returns 429 and sets Retry-After when rate limit is exceeded', async () => {
      const mockRedis = createMockRedis();
      const limiter = createDistributedRateLimiter({
        name: 'test-throttle',
        maxRequests: 2,
        windowMs: 60000,
        redis: mockRedis,
      });

      const req = { user: { id: 'usr-heavy' } };

      const handleNext = (resObj, flagHolder) => (err) => {
        if (err) {
          resObj.status(err.statusCode || 500).json({
            status: 'error',
            error: { code: err.errorCode, message: err.message },
          });
        } else {
          flagHolder.allowed = true;
        }
      };

      // Request 1: Allowed
      const res1 = createMockResponse();
      const flag1 = { allowed: false };
      await limiter(req, res1, handleNext(res1, flag1));
      assert.equal(flag1.allowed, true);
      assert.equal(res1.headers['x-ratelimit-remaining'], 1);

      // Request 2: Allowed
      const res2 = createMockResponse();
      const flag2 = { allowed: false };
      await limiter(req, res2, handleNext(res2, flag2));
      assert.equal(flag2.allowed, true);
      assert.equal(res2.headers['x-ratelimit-remaining'], 0);

      // Request 3: Throttled (429)
      const res3 = createMockResponse();
      const flag3 = { allowed: false };
      await limiter(req, res3, handleNext(res3, flag3));
      assert.equal(flag3.allowed, false, 'Route handler must NOT be reached on 429');
      assert.equal(res3.statusCode, 429);
      assert.ok(res3.headers['retry-after']);
      assert.equal(res3.body.status, 'error');
      assert.equal(res3.body.error.code, 'RATE_LIMIT_EXCEEDED');
    });

    it('enforces per-user isolation: User A at limit does not throttle User B', async () => {
      const mockRedis = createMockRedis();
      const limiter = createDistributedRateLimiter({
        name: 'test-isolation',
        maxRequests: 1,
        windowMs: 60000,
        redis: mockRedis,
      });

      const reqA = { user: { id: 'user-alpha' } };
      const reqB = { user: { id: 'user-beta' } };

      const handleNext = (resObj, flagHolder) => (err) => {
        if (err) {
          resObj.status(err.statusCode || 500).json({
            status: 'error',
            error: { code: err.errorCode, message: err.message },
          });
        } else {
          flagHolder.allowed = true;
        }
      };

      // User A request 1: Allowed
      const resA1 = createMockResponse();
      const flagA1 = { allowed: false };
      await limiter(reqA, resA1, handleNext(resA1, flagA1));
      assert.equal(flagA1.allowed, true);

      // User A request 2: Throttled
      const resA2 = createMockResponse();
      const flagA2 = { allowed: false };
      await limiter(reqA, resA2, handleNext(resA2, flagA2));
      assert.equal(flagA2.allowed, false);
      assert.equal(resA2.statusCode, 429);

      // User B request 1: Allowed (NOT throttled by User A's activity)
      const resB1 = createMockResponse();
      const flagB1 = { allowed: false };
      await limiter(reqB, resB1, handleNext(resB1, flagB1));
      assert.equal(flagB1.allowed, true, 'User B must not be throttled by User A');
      assert.equal(resB1.statusCode, 200);
    });
  });

  describe('4. Fail-Closed Resilience Semantics', () => {
    it('fails closed (503) when Redis is unavailable and failClosed is configured', async () => {
      const mockRedis = createMockRedis({ available: false });
      const limiter = createDistributedRateLimiter({
        name: 'test-fail-closed',
        maxRequests: 5,
        windowMs: 60000,
        failClosed: true,
        enforceFailClosedInTest: true,
        redis: mockRedis,
      });

      const req = { user: { id: 'usr-sensitive' } };
      const res = createMockResponse();
      let routeAllowed = false;

      await limiter(req, res, (err) => {
        if (err) {
          res.status(err.statusCode || 500).json({
            status: 'error',
            error: { code: err.errorCode, message: err.message },
          });
        } else {
          routeAllowed = true;
        }
      });

      assert.equal(routeAllowed, false);
      assert.equal(res.statusCode, 503);
      assert.equal(res.body.error.code, 'SERVICE_UNAVAILABLE');
    });

    it('falls back to local memory when non-sensitive endpoint has Redis offline', async () => {
      const mockRedis = createMockRedis({ available: false });
      const limiter = createDistributedRateLimiter({
        name: 'test-fail-open',
        maxRequests: 2,
        windowMs: 60000,
        failClosed: false,
        redis: mockRedis,
      });

      const req = { user: { id: 'usr-browse' } };
      const res1 = createMockResponse();
      let next1 = false;
      await limiter(req, res1, () => { next1 = true; });
      assert.equal(next1, true, 'Non-sensitive route should succeed using local memory fallback');
    });

    it('isolates sensitiveActionKeyGenerator per user and route pattern', () => {
      const { sensitiveActionKeyGenerator } = require('../src/middleware/rate-limit/redisRateLimiter');

      const acceptReq = {
        auth: { userId: 'u-1' },
        method: 'POST',
        baseUrl: '/api/v1/orders',
        route: { path: '/suborders/:id/accept' },
      };
      const stockReq = {
        auth: { userId: 'u-1' },
        method: 'POST',
        baseUrl: '/api/v1/inventory',
        route: { path: '/branches/:branchId/adjust' },
      };

      assert.equal(
        sensitiveActionKeyGenerator(acceptReq),
        'user:u-1:POST:/api/v1/orders/suborders/:id/accept'
      );
      assert.notEqual(
        sensitiveActionKeyGenerator(acceptReq),
        sensitiveActionKeyGenerator(stockReq)
      );
    });
  });
});
