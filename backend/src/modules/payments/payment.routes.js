// =========================================================================
// WYNKIE — Payment Express Routes (Part 6)
// Routes for payment initiation, gateway webhooks, and status checks
// =========================================================================

const express = require('express');
const PaymentController = require('./payment.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireRole,
  requireMfa,
  requireVendorScope,
  requireVendorRole,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new PaymentController();

// 1. Payment Initiation & Gateway Verification
router.post('/initiate', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.initiatePayment);
router.post('/verify', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.verifyPayment);

// 2. Public Gateway Webhook (Razorpay / Stripe / Cashfree)
router.post('/webhook', controller.handleWebhook);
router.post('/webhooks/cashfree', controller.handleWebhook);

// 3. Payment Status check
router.get('/order/:orderId', authenticate, requireActiveUser, controller.getOrderPaymentStatus);

// 4. Easy Split Marketplace Settlements
router.post(
  '/vendors/onboard-split',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole('VENDOR_OWNER'),
  requireMfa,
  sensitiveActionRateLimiter,
  controller.onboardVendorForEasySplit
);
router.get(
  '/vendors/:vendorId/split-status',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId'),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
  controller.getVendorEasySplitStatus
);
router.post(
  '/split/:paymentIntentId',
  authenticate,
  requireActiveUser,
  requireRole('CORE_ADMIN'),
  requireMfa,
  controller.triggerOrderSplit
);
router.get(
  '/split/:paymentIntentId',
  authenticate,
  requireActiveUser,
  requireRole('CORE_ADMIN'),
  controller.getOrderSplitDetails
);

// 5. Payment Disputes & Chargebacks (MOD-07: API-FIN-13)
router.post('/disputes/webhook', controller.handleDisputeWebhook);
router.get(
  '/disputes',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
  controller.listDisputes
);

module.exports = router;

