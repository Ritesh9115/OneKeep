// =========================================================================
// ONE KEEP — Sensitive Endpoint Rate Limiter Middleware
// In-memory sliding window rate limiter for brute-force and abuse protection
// =========================================================================

const crypto = require('crypto');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');
const {
  createDistributedRateLimiter,
  sensitiveActionKeyGenerator,
  SENSITIVE_ACTION_MAX_REQUESTS,
} = require('./redisRateLimiter');

/**
 * Creates an Express rate-limiting middleware
 * 
 * @param {Object} options
 * @param {number} [options.windowMs=60000] - Window duration in milliseconds (default 1 min)
 * @param {number} [options.maxRequests=10] - Max requests permitted in the window
 * @param {string} [options.message='Too many requests, please try again later']
 * @param {Function} [options.keyGenerator] - Custom key generator function
 */
function createRateLimiter({
  windowMs = 60000,
  maxRequests = 10,
  message = 'Too many requests, please try again later',
  keyGenerator = null,
} = {}) {
  // Store hits: key -> Array of timestamps
  const hits = new Map();

  // Periodic cleanup to avoid memory leaks
  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, timestamps] of hits.entries()) {
      const valid = timestamps.filter(t => now - t < windowMs);
      if (valid.length === 0) {
        hits.delete(key);
      } else {
        hits.set(key, valid);
      }
    }
  }, windowMs);

  if (cleanupInterval.unref) {
    cleanupInterval.unref();
  }

  return function rateLimiter(req, res, next) {
    const now = Date.now();
    const key = keyGenerator
      ? keyGenerator(req)
      : (req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown');

    let timestamps = hits.get(key) || [];
    timestamps = timestamps.filter(t => now - t < windowMs);

    if (timestamps.length >= maxRequests) {
      res.setHeader('Retry-After', Math.ceil(windowMs / 1000));
      return next(new AppError(message, 429, ErrorCodes.RATE_LIMIT_EXCEEDED));
    }

    timestamps.push(now);
    hits.set(key, timestamps);

    res.setHeader('X-RateLimit-Limit', maxRequests);
    res.setHeader('X-RateLimit-Remaining', maxRequests - timestamps.length);

    return next();
  };
}

// The account a credential request is aimed at, hashed so emails never appear in Redis keys
function targetAccount(req) {
  const account = req.body?.email || req.body?.employeeId || req.body?.phoneNumber || req.body?.phone;
  if (typeof account !== 'string' && typeof account !== 'number') return null;
  const normalized = String(account).trim().toLowerCase();
  return normalized ? crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 32) : null;
}

const GENERAL_MAX_REQUESTS = parseInt(process.env.RATE_LIMIT_MAX_REQUESTS, 10) || 300;
const isProdOrStaging = process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'staging';

module.exports = {
  createRateLimiter,
  authRateLimiter: createDistributedRateLimiter({
    name: 'auth',
    windowMs: 60 * 1000,
    maxRequests: isProdOrStaging ? 30 : 10000,
    // Customers arrive through shared Vercel addresses, so allow some headroom but far less than for browsing
    sharedPeerMultiplier: 3,
    failClosed: isProdOrStaging,
    message: 'Too many authentication attempts, please slow down',
  }),
  // Guessing one account's password or code is capped no matter how many addresses the attempts come from
  accountAttemptRateLimiter: createDistributedRateLimiter({
    name: 'auth_account',
    windowMs: 60 * 1000,
    maxRequests: isProdOrStaging ? 10 : 10000,
    keyGenerator: targetAccount,
    skip: (req) => !targetAccount(req),
    failClosed: isProdOrStaging,
    message: 'Too many attempts for this account. Please wait a minute and try again.',
  }),
  sensitiveActionRateLimiter: createDistributedRateLimiter({
    name: 'sensitive_action',
    windowMs: 60 * 1000,
    maxRequests: isProdOrStaging ? SENSITIVE_ACTION_MAX_REQUESTS : 10000,
    keyGenerator: sensitiveActionKeyGenerator,
    failClosed: isProdOrStaging,
    message: 'Too many sensitive operations requested, please wait before retrying',
  }),
  searchRateLimiter: createDistributedRateLimiter({
    name: 'search',
    windowMs: 60 * 1000,
    maxRequests: process.env.NODE_ENV === 'test' ? 10000 : (parseInt(process.env.SEARCH_RATE_LIMIT_MAX_REQUESTS, 10) || 60),
    failClosed: false,
    message: 'Too many search requests, please slow down',
  }),
  aiExpensiveSearchRateLimiter: createDistributedRateLimiter({
    name: 'ai_search',
    windowMs: 60 * 1000,
    maxRequests: process.env.NODE_ENV === 'test' ? 10000 : (parseInt(process.env.SEARCH_AI_RATE_LIMIT_MAX_REQUESTS, 10) || 20),
    failClosed: false,
    message: 'Too many AI semantic/generative search requests, please wait a moment',
  }),
  generalRateLimiter: createDistributedRateLimiter({
    name: 'general',
    windowMs: 15 * 60 * 1000,
    maxRequests: process.env.NODE_ENV === 'test' ? 10000 : GENERAL_MAX_REQUESTS,
    // Signed-in portals poll orders, tasks and notifications, so they need far more headroom than anonymous visitors
    identifiedMaxRequests: process.env.NODE_ENV === 'test' ? 10000 : GENERAL_MAX_REQUESTS * 5,
    failClosed: false,
    deferRedis: true,
    message: 'Too many requests, please try again later',
  }),
};

