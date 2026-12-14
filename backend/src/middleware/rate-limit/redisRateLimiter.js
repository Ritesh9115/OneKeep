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
 * @param {boolean} [options.enforceFailClosedInTest=false] - For test suites verifying fail-closed behavior
 * @param {import('../../infrastructure/cache/redis.client').RedisClientManager} [options.redis]
 */
function createDistributedRateLimiter({
  name = 'default',
  windowMs = 60000,
  maxRequests = 10,
  message = 'Too many requests, please try again later',
  keyGenerator = null,
  failClosed = false,
  enforceFailClosedInTest = false,
  redis = redisManager,
} = {}) {
  // Local in-memory sliding-window fallback (development/test and non-sensitive endpoints ONLY)
  const localHits = new Map();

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
  }, windowMs);

  if (cleanupInterval.unref) {
    cleanupInterval.unref();
  }

  return async function distributedRateLimiter(req, res, next) {
    const now = Date.now();
    const resolvedUserId = req.user?.id || req.auth?.userId || null;
    const identifier = keyGenerator
      ? keyGenerator(req)
      : (resolvedUserId ? `user:${resolvedUserId}` : (req.ip || req.socket.remoteAddress || 'unknown'));

    const redisKey = `ratelimit:${name}:${identifier}`;
    const shouldFailClosed = failClosed && (process.env.NODE_ENV === 'production' || enforceFailClosedInTest);

    // Path 1: Redis is available — execute atomic sliding-window transaction
    if (redis.isAvailable()) {
      try {
        const client = redis.getClient();
        const member = `${now}:${crypto.randomBytes(4).toString('hex')}`;
        const clearBefore = now - windowMs;

        const results = await client
          .multi()
          .zremrangebyscore(redisKey, 0, clearBefore)
          .zadd(redisKey, now, member)
          .zcard(redisKey)
          .pexpire(redisKey, windowMs)
          .exec();

        // results: [[null, removedCount], [null, addedCount], [null, currentCount], [null, 1]]
        const count = results[2] ? results[2][1] : 1;

        res.setHeader('X-RateLimit-Limit', maxRequests);
        res.setHeader('X-RateLimit-Remaining', Math.max(0, maxRequests - count));

        if (count > maxRequests) {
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

    // Path 3: Bounded In-Memory Sliding-Window Fallback (non-sensitive / local dev only)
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
    : (req.ip || req.socket?.remoteAddress || 'unknown');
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
