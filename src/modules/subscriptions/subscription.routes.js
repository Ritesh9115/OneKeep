// =========================================================================
// ONE KEEP — Vendor Subscriptions Express Routes (MOD-11)
// =========================================================================

const express = require('express');
const SubscriptionController = require('./subscription.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new SubscriptionController();

const VENDOR_MANAGEMENT_ROLES = [
  'VENDOR_OWNER',
  'VENDOR_MANAGER',
  'ADMIN',
  'SUPER_ADMIN',
  'DISTRICT_ADMIN',
];
const VENDOR_STAFF_ROLES = [
  'VENDOR_OWNER',
  'VENDOR_MANAGER',
  'BRANCH_STAFF',
  'ADMIN',
  'SUPER_ADMIN',
  'DISTRICT_ADMIN',
];

// Public / Vendor Catalog: List plans & get plan details
router.get('/plans', generalRateLimiter, controller.listPlans); // API-SUB-01
router.get('/plans/:id', generalRateLimiter, controller.getPlan); // API-SUB-02

// Vendor Subscriptions
router.post(
  '/vendor-subscriptions',
  authenticate,
  requireActiveUser,
  requireRole(...VENDOR_MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.subscribe
); // API-SUB-03

router.patch(
  '/vendor-subscriptions/:id',
  authenticate,
  requireActiveUser,
  requireRole(...VENDOR_MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.updateSubscription
); // API-SUB-04

// Entitlements checking
router.get(
  '/entitlements',
  authenticate,
  requireActiveUser,
  requireRole(...VENDOR_STAFF_ROLES),
  generalRateLimiter,
  controller.getEntitlements
);

module.exports = router;
module.exports.SubscriptionController = SubscriptionController;
