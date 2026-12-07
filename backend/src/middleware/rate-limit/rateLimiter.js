// =========================================================================
// ONE KEEP — Sensitive Endpoint Rate Limiter Middleware
// In-memory sliding window rate limiter for brute-force and abuse protection
// =========================================================================

const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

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

module.exports = {
  createRateLimiter,
  authRateLimiter: createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 30,
    message: 'Too many authentication attempts, please slow down',
  }),
  sensitiveActionRateLimiter: createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 10,
    message: 'Too many sensitive operations requested, please wait before retrying',
  }),
  searchRateLimiter: createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: process.env.NODE_ENV === 'test' ? 10000 : (parseInt(process.env.SEARCH_RATE_LIMIT_MAX_REQUESTS, 10) || 60),
    message: 'Too many search requests, please slow down',
  }),
  aiExpensiveSearchRateLimiter: createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: process.env.NODE_ENV === 'test' ? 10000 : (parseInt(process.env.SEARCH_AI_RATE_LIMIT_MAX_REQUESTS, 10) || 20),
    message: 'Too many AI semantic/generative search requests, please wait a moment',
  }),
  generalRateLimiter: createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: process.env.NODE_ENV === 'test' ? 10000 : (parseInt(process.env.RATE_LIMIT_MAX_REQUESTS, 10) || 300),
    message: 'Too many requests, please try again later',
  }),
};

