// =========================================================================
// ONE KEEP — Media Asset Routes
// =========================================================================

const express = require('express');
const { authenticate, optionalAuth } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole, requireInternalOrAdmin } = require('../../middleware/auth/authorize');
const { socialMediaUploadRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/redisRateLimiter');

const MediaRepository = require('../../repositories/MediaRepository');
const MediaService = require('./media.service');
const MediaController = require('./media.controller');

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
