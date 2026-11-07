// =========================================================================
// ONE KEEP — Central Error Handling Middleware
// Uniform error interception, Prisma code translation, and safe JSON serialization
// =========================================================================

const { AppError, ERROR_CODES } = require('../../shared/errors/AppError');
const { sendError } = require('../../shared/utils/response');
const { logger } = require('../../infrastructure/logger/logger');
const config = require('../../config/env');

/**
 * 404 Not Found Middleware for unmatched routes
 */
function notFoundHandler(req, res, next) {
  next(AppError.notFound(`Route not found: ${req.method} ${req.originalUrl}`));
}

/**
 * Central Error Handler Middleware
 * 
 * @param {Error} err
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
function errorHandler(err, req, res, next) {
  let statusCode = 500;
  let errorCode = ERROR_CODES.INTERNAL_SERVER_ERROR;
  let message = 'An unexpected internal error occurred';
  let details = null;

  // 1. AppError operational errors
  if (err instanceof AppError) {
    statusCode = err.statusCode;
    errorCode = err.errorCode;
    message = err.message;
    details = err.details;
  }
  // 2. Zod validation errors
  else if (err.name === 'ZodError' || (err.issues && Array.isArray(err.issues))) {
    statusCode = 400;
    errorCode = ERROR_CODES.VALIDATION_ERROR || 'VALIDATION_ERROR';
    message = 'Validation error: one or more request parameters or fields are invalid';
    details = (err.issues || err.errors || []).map((issue) => ({
      field: Array.isArray(issue.path) ? issue.path.join('.') : issue.path,
      message: issue.message,
      rule: issue.code,
    }));
  }
  // 3. Payload size limit exceeded
  else if (err.type === 'entity.too.large' || err.status === 413) {
    statusCode = 413;
    errorCode = 'PAYLOAD_TOO_LARGE';
    message = 'Request payload exceeds maximum allowed size limit';
  }
  // 4. SyntaxError (malformed JSON body in request)
  else if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    statusCode = 400;
    errorCode = ERROR_CODES.BAD_REQUEST;
    message = 'Malformed JSON payload in request body';
  }
  // 5. Prisma Known Request Errors
  else if (err.code && typeof err.code === 'string' && err.code.startsWith('P')) {
    switch (err.code) {
      case 'P2002': {
        statusCode = 409;
        errorCode = ERROR_CODES.CONFLICT;
        const target = err.meta?.target ? ` on field(s): ${Array.isArray(err.meta.target) ? err.meta.target.join(', ') : err.meta.target}` : '';
        message = `A record with this identifier already exists${target}`;
        details = { target: err.meta?.target };
        break;
      }
      case 'P2025': {
        statusCode = 404;
        errorCode = ERROR_CODES.NOT_FOUND;
        message = err.meta?.cause || 'Record to operate upon not found in database';
        break;
      }
      case 'P2003': {
        statusCode = 400;
        errorCode = ERROR_CODES.BAD_REQUEST;
        message = 'Foreign key constraint violation: referenced record does not exist';
        details = { field: err.meta?.field_name };
        break;
      }
      default: {
        statusCode = 500;
        errorCode = ERROR_CODES.DATABASE_UNAVAILABLE;
        message = 'Database operation failed';
        details = config.isDevelopment ? { prismaCode: err.code, meta: err.meta } : null;
      }
    }
  }
  // 4. CORS rejection
  else if (err.message && err.message.includes('CORS')) {
    statusCode = 403;
    errorCode = ERROR_CODES.FORBIDDEN;
    message = err.message;
  }
  // 5. Generic Error fallback
  else if (err instanceof Error) {
    const isProd = process.env.NODE_ENV === 'production' || config.isProduction;
    const isDev = (process.env.NODE_ENV === 'development' || config.isDevelopment) && !isProd;
    message = isProd ? 'An unexpected internal error occurred' : err.message;
    details = isDev ? { stack: err.stack } : null;
  }

  // Log error with correlation context
  logger.error(`[${req.id || 'NO-REQ-ID'}] ${req.method} ${req.originalUrl} failed: ${err.message}`, {
    requestId: req.id,
    method: req.method,
    url: req.originalUrl,
    statusCode,
    errorCode,
    errorName: err.name,
    details,
  });

  return sendError(res, errorCode, message, statusCode, details);
}

module.exports = {
  notFoundHandler,
  errorHandler,
};

