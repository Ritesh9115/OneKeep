// =========================================================================
// ONE KEEP — Verified Reviews & Ratings Express Routes (MOD-12)
// =========================================================================

const express = require('express');
const ReviewController = require('./reviews.controller');
const { authenticate, optionalAuth } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireVendorScope,
  requireVendorRole,
} = require('../../middleware/auth/authorize');
const { generalRateLimiter, sensitiveActionRateLimiter } = require('../../middleware/rate-limit/redisRateLimiter');

const controller = new ReviewController();
const router = express.Router();

const VENDOR_RESPONDER_ROLES = ['VENDOR_OWNER', 'VENDOR_MANAGER', 'VENDOR_STAFF'];

// Public / Authenticated Discovery
// API-REV-02: List reviews for vendor or listing
router.get(
  '/',
  optionalAuth,
  generalRateLimiter,
  controller.listReviews
);

// API-REV-03: Get review details with vendor response
router.get(
  '/:id',
  optionalAuth,
  generalRateLimiter,
  controller.getReview
);

// Customer Actions
// API-REV-01: Submit verified review
router.post(
  '/',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.createReview
);

// Mark review as helpful
router.post(
  '/:id/helpful',
  authenticate,
  requireActiveUser,
  controller.markHelpful
);

// Vendor Actions
// API-REV-04: Post vendor response
router.post(
  '/:id/responses',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...VENDOR_RESPONDER_ROLES),
  sensitiveActionRateLimiter,
  controller.createResponse
);

module.exports = router;
