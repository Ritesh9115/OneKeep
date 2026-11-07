// =========================================================================
// ONE KEEP — Standardized API Response Utilities
// Consistent response envelopes for all mobile and web clients
// =========================================================================

/**
 * Send a standardized success JSON response
 * 
 * @param {import('express').Response} res
 * @param {any} data
 * @param {number} [statusCode=200]
 * @param {object} [meta]
 */
function sendSuccess(res, data, statusCode = 200, meta = null) {
  const payload = {
    success: true,
    data,
  };
  if (meta && typeof meta === 'object' && Object.keys(meta).length > 0) {
    payload.meta = meta;
  }
  return res.status(statusCode).json(payload);
}

/**
 * Send a standardized error JSON response
 * 
 * @param {import('express').Response} res
 * @param {string} code
 * @param {string} message
 * @param {number} [statusCode=500]
 * @param {any} [details=null]
 */
function sendError(res, code, message, statusCode = 500, details = null) {
  const payload = {
    success: false,
    error: {
      code,
      message,
    },
  };
  if (details !== null && details !== undefined) {
    payload.error.details = details;
  }
  return res.status(statusCode).json(payload);
}

module.exports = {
  sendSuccess,
  sendError,
};

