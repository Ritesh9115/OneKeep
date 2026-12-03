// =========================================================================
// WYNKIE — Coupon Express Routes
// =========================================================================

const express = require('express');
const CouponController = require('./coupon.controller');
const { optionalAuth, authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireRole,
  requireMfa,
  requireVendorScope,
  requireVendorRole,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new CouponController();

const requireVendorCouponManager = [
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
];

const requireCoreAdminMfa = [
  authenticate,
  requireActiveUser,
  requireRole('CORE_ADMIN'),
  requireMfa,
];

router.get('/available', optionalAuth, controller.listAvailable);
router.get('/my', authenticate, requireActiveUser, controller.listWallet);
router.post('/claim', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.claimCoupon);
router.post('/validate', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.validateCoupon);

// Vendor Coupon Hub
router.get('/vendor', ...requireVendorCouponManager, controller.listVendorCoupons);
router.post('/vendor', ...requireVendorCouponManager, sensitiveActionRateLimiter, controller.createVendorCoupon);
router.patch('/vendor/:id/status', ...requireVendorCouponManager, sensitiveActionRateLimiter, controller.updateVendorCouponStatus);
router.get('/vendor/:id/redemptions', ...requireVendorCouponManager, controller.getVendorCouponRedemptions);

// Admin Platform Coupon & Governance (CORE_ADMIN + MFA)
router.get('/admin/campaigns', ...requireCoreAdminMfa, controller.listAdminCoupons);
router.post('/admin/campaigns', ...requireCoreAdminMfa, sensitiveActionRateLimiter, controller.createAdminPlatformCoupon);
router.patch('/admin/campaigns/:id/status', ...requireCoreAdminMfa, sensitiveActionRateLimiter, controller.updateAdminCouponStatus);

module.exports = router;
