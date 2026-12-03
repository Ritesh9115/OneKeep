// =========================================================================
// ONE KEEP — Vendor Subscriptions Express Routes (MOD-11)
// =========================================================================

const express = require('express');
const SubscriptionController = require('./subscription.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireVendorScope,
  requireVendorRole,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new SubscriptionController();

const VENDOR_MANAGEMENT_ROLES = ['VENDOR_OWNER', 'VENDOR_MANAGER'];
const VENDOR_STAFF_ROLES = ['VENDOR_OWNER', 'VENDOR_MANAGER', 'VENDOR_STAFF'];

// Public / Vendor Catalog: List plans & get plan details
router.get('/plans', generalRateLimiter, controller.listPlans); // API-SUB-01
router.get('/plans/:id', generalRateLimiter, controller.getPlan); // API-SUB-02

// Vendor Subscriptions
router.post(
  '/vendor-subscriptions',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...VENDOR_MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.subscribe
); // API-SUB-03

router.patch(
  '/vendor-subscriptions/:id',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...VENDOR_MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.updateSubscription
); // API-SUB-04

// Entitlements checking
router.get(
  '/entitlements',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...VENDOR_STAFF_ROLES),
  generalRateLimiter,
  controller.getEntitlements
);

module.exports = router;
module.exports.SubscriptionController = SubscriptionController;
