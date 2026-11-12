// =========================================================================
// WYNKIE — Coupon Express Routes
// =========================================================================

const express = require('express');
const CouponController = require('./coupon.controller');
const { optionalAuth, authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new CouponController();

router.get('/available', optionalAuth, controller.listAvailable);
router.get('/my', authenticate, requireActiveUser, controller.listWallet);
router.post('/claim', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.claimCoupon);
router.post('/validate', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.validateCoupon);

module.exports = router;
