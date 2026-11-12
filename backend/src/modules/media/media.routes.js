// =========================================================================
// ONE KEEP — Media Asset Routes
// =========================================================================

const express = require('express');
const { authenticate, optionalAuth } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole } = require('../../middleware/auth/authorize');
const { socialMediaUploadRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/redisRateLimiter');
const { AppError } = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const MediaRepository = require('../../repositories/MediaRepository');
const MediaService = require('./media.service');
const MediaController = require('./media.controller');

/**
 * Middleware ensuring endpoint is restricted to authorized internal/system worker
 * execution (via X-Internal-System-Key / X-Monitoring-Secret) or CORE_ADMIN / SYSTEM role.
 */
function requireInternalOrAdmin(req, res, next) {
  const internalSecret = process.env.INTERNAL_SYSTEM_KEY || process.env.INTERNAL_MONITORING_SECRET;
  const incoming = req.headers['x-internal-system-key'] || req.headers['x-monitoring-secret'];

  if (internalSecret && typeof incoming === 'string' && incoming.trim() === internalSecret.trim()) {
    req.auth = req.auth || { userId: 'system-worker', roles: ['SYSTEM'] };
    return next();
  }

  if (!req.auth || !req.auth.userId) {
    return next(new AppError('Authentication required: internal system token or admin credentials', 401, ErrorCodes.AUTH_REQUIRED));
  }

  const userRoles = req.auth.roles || [];
  if (userRoles.includes('CORE_ADMIN') || userRoles.includes('SYSTEM')) {
    return next();
  }

  return next(new AppError('Access denied: restricted to authorized internal/system or CORE_ADMIN execution', 403, ErrorCodes.FORBIDDEN));
}

function createMediaRouter(mediaController) {
  const router = express.Router();

  // Administrative/system cleanup of expired upload intents
  router.post(
    '/cleanup-expired',
    optionalAuth,
    requireInternalOrAdmin,
    (req, res, next) => mediaController.cleanupExpired(req, res, next)
  );

  // Asset metadata & signed download URL
  router.get(
    '/:assetId',
    optionalAuth,
    generalRateLimiter,
    (req, res, next) => mediaController.getAsset(req, res, next)
  );

  // Authenticated upload lifecycle
  router.post(
    '/direct-upload',
    authenticate,
    requireActiveUser,
    socialMediaUploadRateLimiter,
    (req, res, next) => mediaController.directUpload(req, res, next)
  );

  router.post(
    '/upload-intent',
    authenticate,
    requireActiveUser,
    socialMediaUploadRateLimiter,
    (req, res, next) => mediaController.createUploadIntent(req, res, next)
  );

  router.post(
    '/:assetId/confirm',
    authenticate,
    requireActiveUser,
    socialMediaUploadRateLimiter,
    (req, res, next) => mediaController.confirmUpload(req, res, next)
  );

  router.delete(
    '/:assetId',
    authenticate,
    requireActiveUser,
    socialMediaUploadRateLimiter,
    (req, res, next) => mediaController.deleteAsset(req, res, next)
  );

  router.post(
    '/link',
    authenticate,
    requireActiveUser,
    socialMediaUploadRateLimiter,
    (req, res, next) => mediaController.linkMedia(req, res, next)
  );

  return router;
}

const defaultController = new MediaController(new MediaService(new MediaRepository()));
const defaultRouter = createMediaRouter(defaultController);
defaultRouter.createMediaRouter = createMediaRouter;

module.exports = defaultRouter;
