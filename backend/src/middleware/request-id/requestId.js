// =========================================================================
// ONE KEEP — Request Correlation ID Middleware
// Assigns or propagates X-Request-ID for tracing across distributed logs
// =========================================================================

const crypto = require('crypto');

/**
 * Express middleware to propagate or assign unique request ID
 * 
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
function requestIdMiddleware(req, res, next) {
  const incomingId = req.headers['x-request-id'];
  const requestId = (typeof incomingId === 'string' && incomingId.trim()) 
    ? incomingId.trim() 
    : crypto.randomUUID();

  req.id = requestId;
  res.setHeader('X-Request-ID', requestId);
  next();
}

module.exports = requestIdMiddleware;

