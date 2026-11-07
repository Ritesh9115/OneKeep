// =========================================================================
// ONE KEEP — Common Error Definitions
// Standardized application errors with HTTP status codes and error codes
// =========================================================================

const ERROR_CODES = {
  BAD_REQUEST: 'BAD_REQUEST',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  TOKEN_INVALID: 'TOKEN_INVALID',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  SESSION_REVOKED: 'SESSION_REVOKED',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  MFA_REQUIRED: 'MFA_REQUIRED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  UNPROCESSABLE_ENTITY: 'UNPROCESSABLE_ENTITY',
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
  DATABASE_UNAVAILABLE: 'DATABASE_UNAVAILABLE',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  CONFIG_ERROR: 'CONFIG_ERROR',
};

class AppError extends Error {
  /**
   * @param {string} message
   * @param {number} statusCode
   * @param {string} errorCode
   * @param {any} [details=null]
   * @param {boolean} [isOperational=true]
   */
  constructor(message, statusCode = 500, errorCode = ERROR_CODES.INTERNAL_SERVER_ERROR, details = null, isOperational = true) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.details = details;
    this.isOperational = isOperational;
    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(message = 'Bad request', details = null, errorCode = ERROR_CODES.BAD_REQUEST) {
    return new AppError(message, 400, errorCode, details);
  }

  static validation(message = 'Validation failed', details = null) {
    return new AppError(message, 422, ERROR_CODES.VALIDATION_ERROR, details);
  }

  static unauthorized(message = 'Authentication required', errorCode = ERROR_CODES.UNAUTHORIZED) {
    return new AppError(message, 401, errorCode);
  }

  static forbidden(message = 'Access denied', errorCode = ERROR_CODES.FORBIDDEN) {
    return new AppError(message, 403, errorCode);
  }

  static notFound(message = 'Resource not found', errorCode = ERROR_CODES.NOT_FOUND) {
    return new AppError(message, 404, errorCode);
  }

  static conflict(message = 'Resource conflict', details = null, errorCode = ERROR_CODES.CONFLICT) {
    return new AppError(message, 409, errorCode, details);
  }

  static internal(message = 'Internal server error', details = null) {
    return new AppError(message, 500, ERROR_CODES.INTERNAL_SERVER_ERROR, details, false);
  }

  static serviceUnavailable(message = 'Service unavailable', details = null, errorCode = ERROR_CODES.SERVICE_UNAVAILABLE) {
    return new AppError(message, 503, errorCode, details);
  }
}

AppError.AppError = AppError;
AppError.ERROR_CODES = ERROR_CODES;

module.exports = AppError;

