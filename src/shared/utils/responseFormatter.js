// =========================================================================
// WYNKIE — Standardized Response Formatter
// =========================================================================

/**
 * Format a standard success response payload
 *
 * @param {any} data
 * @param {string} [requestId]
 * @param {object} [meta]
 * @returns {object}
 */
function formatSuccessResponse(data, requestId = null, meta = {}) {
  const payload = {
    success: true,
    data,
  };
  if (requestId) {
    payload.requestId = requestId;
  }
  if (meta && typeof meta === 'object' && Object.keys(meta).length > 0) {
    payload.meta = meta;
  }
  return payload;
}

module.exports = {
  formatSuccessResponse,
};

