// =========================================================================
// ONE KEEP — Shared Error & System Constants
// =========================================================================

const HTTP_STATUS = {
  OK: 200,
  CREATED: 201,
  ACCEPTED: 202,
  NO_CONTENT: 204,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNPROCESSABLE_ENTITY: 422,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_SERVER_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
};

const { ERROR_CODES } = require('./AppError');

module.exports = {
  HTTP_STATUS,
  ErrorCodes: ERROR_CODES,
  ERROR_CODES,
};

