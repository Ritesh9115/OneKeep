// =========================================================================
// WYNKIE — Distributed Redis Rate Limiter Middleware
// Atomic sliding-window rate limiting using Redis Sorted Sets with strict production fail-closed semantics
//
// SECURITY INVARIANTS:
// 1. Sensitive authentication endpoints (login, session bootstrap, OTP dispatch, OTP verification)
//    MUST fail closed (HTTP 503) in production if Redis is offline or throws.
//    In-memory fallback is strictly forbidden for sensitive auth in production to prevent
//    unbounded multi-instance brute-force bypass.
// 2. Non-sensitive endpoints (catalogue, general browsing) may fail open to bounded local memory.
// =========================================================================

const crypto = require('crypto');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');
const { redisManager } = require('../../infrastructure/cache/redis.client');
const { resolveClientAddress } = require('./clientIdentity');

// Anonymous callers behind a shared proxy get their own bucket, but all of them together may not
// exceed this multiple of the limit, so forging the forwarded address cannot bypass the limiter.
const SHARED_PEER_MULTIPLIER = 10;
// How long a caller stays blocked locally after Redis reports the shared limit was exceeded.
const DEFERRED_BLOCK_MS = 30 * 1000;
// Grace period for Redis to finish (re)connecting before a fail-closed limiter answers 503.
const REDIS_READY_WAIT_MS = 2000;

async function countHit(client, key, now, windowMs) {
  const member = `${now}:${crypto.randomBytes(4).toString('hex')}`;
  const results = await client
    .multi()
    .zremrangebyscore(key, 0, now - windowMs)
    .zadd(key, now, member)
    .zcard(key)
    .pexpire(key, windowMs)
    .exec();
  // results: [[null, removedCount], [null, addedCount], [null, currentCount], [null, 1]]
  return results[2] ? results[2][1] : 1;
}

/**
 * Creates a distributed rate-limiting middleware powered by Redis
 * 
 * @param {Object} options
 * @param {string} [options.name='default'] - Rate limiter bucket name
 * @param {number} [options.windowMs=60000] - Window duration in milliseconds (default 1 min)
 * @param {number} [options.maxRequests=10] - Max requests permitted in the window
 * @param {string} [options.message='Too many requests, please try again later']
 * @param {Function} [options.keyGenerator] - Custom key generator function
 * @param {boolean} [options.failClosed=false] - If true, refuses requests when Redis is unavailable
 * @param {number} [options.identifiedMaxRequests] - Higher limit for callers with a verified identity
 * @param {boolean} [options.deferRedis=false] - Decide from local memory and sync Redis in the background,
 *   removing a network round trip from every request. Only for non-sensitive limits.
 * @param {number} [options.sharedPeerMultiplier=10] - How far all anonymous callers behind one proxy may exceed the limit together
 * @param {Function} [options.skip] - Return true to leave a request uncounted
 * @param {boolean} [options.enforceFailClosedInTest=false] - For test suites verifying fail-closed behavior
 * @param {import('../../infrastructure/cache/redis.client').RedisClientManager} [options.redis]
 */
function createDistributedRateLimiter({
  name = 'default',
  windowMs = 60000,
  maxRequests: baseMaxRequests = 10,
  identifiedMaxRequests = null,
  message = 'Too many requests, please try again later',
  keyGenerator = null,
  failClosed = false,
  deferRedis = false,
  enforceFailClosedInTest = false,
  sharedPeerMultiplier = SHARED_PEER_MULTIPLIER,
  skip = null,
  redis = redisManager,
} = {}) {
  // Local in-memory sliding-window fallback (development/test and non-sensitive endpoints ONLY)
  const localHits = new Map();
  // identifier -> timestamp until which Redis told us this caller is over the shared limit
  const deferredBlocks = new Map();

  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, timestamps] of localHits.entries()) {
      const valid = timestamps.filter((t) => now - t < windowMs);
      if (valid.length === 0) {
        localHits.delete(key);
      } else {
        localHits.set(key, valid);
      }
    }
    for (const [key, until] of deferredBlocks.entries()) {
      if (until <= now) deferredBlocks.delete(key);
    }
  }, windowMs);

  if (cleanupInterval.unref) {
    cleanupInterval.unref();
  }

  return async function distributedRateLimiter(req, res, next) {
    if (skip?.(req)) return next();
    const now = Date.now();
    const resolvedUserId = req.user?.id || req.auth?.userId || null;
    const verifiedIdentity = resolvedUserId ? `user:${resolvedUserId}` : (req.rateLimitIdentity || null);
    const address = keyGenerator || verifiedIdentity ? null : resolveClientAddress(req);
    const identifier = keyGenerator
      ? keyGenerator(req)
      : (verifiedIdentity || (address.isClaimed ? `${address.peerIp}|${address.clientIp}` : address.clientIp));
    const maxRequests = verifiedIdentity && identifiedMaxRequests ? identifiedMaxRequests : baseMaxRequests;

    const redisKey = `ratelimit:${name}:${identifier}`;
    const shouldFailClosed = failClosed && (process.env.NODE_ENV === 'production' || enforceFailClosedInTest);

    // A cold start or brief reconnect should not turn into a failed login or a lost session
    if (shouldFailClosed && !redis.isAvailable() && typeof redis.waitUntilReady === 'function') {
      await redis.waitUntilReady(REDIS_READY_WAIT_MS);
    }

    // Path 0: Non-sensitive limits sync to Redis in the background and are enforced from memory below
    if (deferRedis) {
      if (redis.isAvailable()) {
        countHit(redis.getClient(), redisKey, now, windowMs)
          .then((count) => {
            if (count > maxRequests) deferredBlocks.set(identifier, Date.now() + DEFERRED_BLOCK_MS);
          })
          .catch(() => {});
      }
      if ((deferredBlocks.get(identifier) || 0) > now) {
        res.setHeader('Retry-After', Math.ceil(DEFERRED_BLOCK_MS / 1000));
        return next(new AppError(message, 429, ErrorCodes.RATE_LIMIT_EXCEEDED));
      }
    }

    // Path 1: Redis is available — execute atomic sliding-window transaction
    if (!deferRedis && redis.isAvailable()) {
      try {
        const client = redis.getClient();
        const [count, peerCount] = await Promise.all([
          countHit(client, redisKey, now, windowMs),
          address?.isClaimed
            ? countHit(client, `ratelimit:${name}:peer:${address.peerIp}`, now, windowMs)
            : Promise.resolve(0),
        ]);

        res.setHeader('X-RateLimit-Limit', maxRequests);
        res.setHeader('X-RateLimit-Remaining', Math.max(0, maxRequests - count));

        if (count > maxRequests || peerCount > maxRequests * sharedPeerMultiplier) {
          res.setHeader('Retry-After', Math.ceil(windowMs / 1000));
          return next(new AppError(message, 429, ErrorCodes.RATE_LIMIT_EXCEEDED));
        }

        return next();
      } catch (err) {
        if (shouldFailClosed) {
          return next(new AppError(
            'Authentication and rate-limiting service temporarily busy, please retry in a moment',
            503,
            ErrorCodes.SERVICE_UNAVAILABLE
          ));
        }
        // Non-sensitive path: fall through to bounded local fallback
      }
    }

    // Path 2: Redis is unavailable
    if (shouldFailClosed) {
      return next(new AppError(
        'Authentication and rate-limiting service temporarily busy, please retry in a moment',
        503,
        ErrorCodes.SERVICE_UNAVAILABLE
      ));
    }

    // Path 3: In-memory sliding window (deferred limits, Redis outage on non-sensitive paths, local dev)
    if (address?.isClaimed) {
      const peerKey = `peer:${address.peerIp}`;
      const peerHits = (localHits.get(peerKey) || []).filter((t) => now - t < windowMs);
      if (peerHits.length >= maxRequests * sharedPeerMultiplier) {
        res.setHeader('Retry-After', Math.ceil(windowMs / 1000));
        return next(new AppError(message, 429, ErrorCodes.RATE_LIMIT_EXCEEDED));
      }
      peerHits.push(now);
      localHits.set(peerKey, peerHits);
    }

    let timestamps = localHits.get(identifier) || [];
    timestamps = timestamps.filter((t) => now - t < windowMs);

    if (timestamps.length >= maxRequests) {
      res.setHeader('Retry-After', Math.ceil(windowMs / 1000));
      return next(new AppError(message, 429, ErrorCodes.RATE_LIMIT_EXCEEDED));
    }

    timestamps.push(now);
    localHits.set(identifier, timestamps);

    res.setHeader('X-RateLimit-Limit', maxRequests);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, maxRequests - timestamps.length));

    return next();
  };
}

function sensitiveActionKeyGenerator(req) {
  const resolvedUserId = req.user?.id || req.auth?.userId || null;
  const actor = resolvedUserId
    ? `user:${resolvedUserId}`
    : resolveClientAddress(req).clientIp;
  const routePath = req.route?.path ? `${req.baseUrl || ''}${req.route.path}` : (req.baseUrl || req.path || '');
  return `${actor}:${req.method}:${routePath}`;
}

const SENSITIVE_ACTION_MAX_REQUESTS =
  process.env.NODE_ENV === 'test'
    ? 10000
    : (parseInt(process.env.SENSITIVE_ACTION_RATE_LIMIT_MAX_REQUESTS, 10) || 30);

module.exports = {
  createDistributedRateLimiter,
  sensitiveActionKeyGenerator,
  SENSITIVE_ACTION_MAX_REQUESTS,
  authRateLimiter: createDistributedRateLimiter({
    name: 'auth',
    windowMs: 60 * 1000,
    maxRequests: 30,
    message: 'Too many authentication attempts, please slow down',
    failClosed: true,
  }),
  otpSendRateLimiter: createDistributedRateLimiter({
    name: 'otp_send',
    windowMs: 5 * 60 * 1000,
    maxRequests: 3,
    message: 'Too many OTP dispatch attempts. Please wait 5 minutes before requesting a new code.',
    failClosed: true,
  }),
  otpVerifyRateLimiter: createDistributedRateLimiter({
    name: 'otp_verify',
    windowMs: 5 * 60 * 1000,
    maxRequests: 5,
    message: 'Too many verification attempts. Please wait 5 minutes before retrying.',
    failClosed: true,
  }),
  sensitiveActionRateLimiter: createDistributedRateLimiter({
    name: 'sensitive',
    windowMs: 60 * 1000,
    maxRequests: SENSITIVE_ACTION_MAX_REQUESTS,
    keyGenerator: sensitiveActionKeyGenerator,
    message: 'Too many sensitive operations requested, please wait before retrying',
    failClosed: true,
  }),
  searchRateLimiter: createDistributedRateLimiter({
    name: 'search',
    windowMs: 60 * 1000,
    maxRequests: process.env.NODE_ENV === 'test' ? 10000 : (parseInt(process.env.SEARCH_RATE_LIMIT_MAX_REQUESTS, 10) || 60),
    message: 'Too many search requests, please slow down',
    failClosed: false,
  }),
  generalRateLimiter: createDistributedRateLimiter({
    name: 'general',
    windowMs: 15 * 60 * 1000,
    maxRequests: process.env.NODE_ENV === 'test' ? 10000 : (parseInt(process.env.RATE_LIMIT_MAX_REQUESTS, 10) || 300),
    message: 'Too many requests, please try again later',
    failClosed: false,
  }),
  socialPostRateLimiter: createDistributedRateLimiter({
    name: 'social_post',
    windowMs: 60 * 1000,
    maxRequests: process.env.NODE_ENV === 'test' ? 10000 : 10,
    message: 'Too many posts created in a short period. Please wait a minute before publishing again.',
    failClosed: true,
  }),
  socialCommentRateLimiter: createDistributedRateLimiter({
    name: 'social_comment',
    windowMs: 60 * 1000,
    maxRequests: process.env.NODE_ENV === 'test' ? 10000 : 30,
    message: 'Too many comments submitted. Please slow down.',
    failClosed: true,
  }),
  socialMediaUploadRateLimiter: createDistributedRateLimiter({
    name: 'media_upload',
    windowMs: 60 * 1000,
    maxRequests: process.env.NODE_ENV === 'test' ? 10000 : 15,
    message: 'Too many media uploads. Please wait before uploading more files.',
    failClosed: true,
  }),
  socialReactionRateLimiter: createDistributedRateLimiter({
    name: 'social_reaction',
    windowMs: 60 * 1000,
    maxRequests: process.env.NODE_ENV === 'test' ? 10000 : 60,
    message: 'Too many reaction operations. Please slow down.',
    failClosed: false,
  }),
  messagingRateLimiter: createDistributedRateLimiter({
    name: 'messaging',
    windowMs: 60 * 1000,
    maxRequests: process.env.NODE_ENV === 'test' ? 10000 : 60,
    message: 'Too many messages sent. Please slow down.',
    failClosed: true,
  }),
};
