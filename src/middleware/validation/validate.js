// =========================================================================
// ONE KEEP — Request Validation Middleware (Zod)
// Validates request body, query params, and route params before handlers
// =========================================================================

const { z } = require('zod');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

/**
 * Middleware factory validating req.body, req.query, and/or req.params against Zod schemas.
 * 
 * @param {Object} schemas
 * @param {z.ZodSchema} [schemas.body]
 * @param {z.ZodSchema} [schemas.query]
 * @param {z.ZodSchema} [schemas.params]
 * @returns {import('express').RequestHandler}
 */
function validateRequest({ body = null, query = null, params = null } = {}) {
  return async (req, res, next) => {
    try {
      if (params) {
        req.params = await params.parseAsync(req.params);
      }
      if (query) {
        req.query = await query.parseAsync(req.query);
      }
      if (body) {
        req.body = await body.parseAsync(req.body);
      }
      next();
    } catch (err) {
      if (err.name === 'ZodError') {
        const fieldErrors = (err.issues || err.errors || []).map((issue) => ({
          field: Array.isArray(issue.path) ? issue.path.join('.') : String(issue.path),
          message: issue.message,
          rule: issue.code,
        }));
        return next(new AppError(
          `Validation failed: ${fieldErrors.map((f) => `${f.field}: ${f.message}`).join(', ')}`,
          400,
          ErrorCodes.VALIDATION_ERROR,
          fieldErrors
        ));
      }
      next(err);
    }
  };
}

module.exports = {
  validateRequest,
};

