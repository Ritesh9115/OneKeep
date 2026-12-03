// =========================================================================
// WYNKIE — POS & Advanced Store Operations Express Routes (Phase 4)
// =========================================================================

const express = require('express');
const PosController = require('./pos.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireVendorScope,
  requireVendorRole,
  requireBranchScope,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new PosController();

const CASHIER_ROLES = ['VENDOR_OWNER', 'VENDOR_MANAGER', 'VENDOR_STAFF', 'CASHIER_POS'];
const MANAGEMENT_ROLES = ['VENDOR_OWNER', 'VENDOR_MANAGER'];

const requirePosCashier = [
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireBranchScope('branchId'),
  requireVendorRole(...CASHIER_ROLES),
];

const requirePosManager = [
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...MANAGEMENT_ROLES),
];

// Cashfree UPI POS Webhook (fail-closed signature verified in controller/service)
router.post('/webhooks/cashfree-upi', controller.handleUpiWebhook);

// Product & Barcode Lookup
router.get('/products', ...requirePosCashier, generalRateLimiter, controller.lookupProducts);

// Register Configuration (Manager / Owner)
router.get('/registers', authenticate, requireActiveUser, requireVendorScope('vendorId', { allowImplicitSingleVendor: true }), requireVendorRole(...CASHIER_ROLES), controller.listRegisters);
router.post('/registers', ...requirePosManager, requireBranchScope('branchId'), sensitiveActionRateLimiter, controller.createRegister);

// Shift & Drawer Lifecycle
router.post('/shifts/open', ...requirePosCashier, sensitiveActionRateLimiter, controller.openShift);
router.get('/shifts/:shiftId/summary', authenticate, requireActiveUser, requireVendorScope('vendorId', { allowImplicitSingleVendor: true }), requireVendorRole(...CASHIER_ROLES), controller.getShiftSummary);
router.post('/shifts/:shiftId/drawer-movements', ...requirePosCashier, sensitiveActionRateLimiter, controller.recordDrawerMovement);
router.post('/shifts/:shiftId/close', ...requirePosCashier, sensitiveActionRateLimiter, controller.closeShift);

// POS Billing & Sales
router.post('/sales', ...requirePosCashier, sensitiveActionRateLimiter, controller.createSale);

// Returns & Exchanges
router.post('/returns', ...requirePosCashier, sensitiveActionRateLimiter, controller.processReturn);
router.post('/exchanges', ...requirePosCashier, sensitiveActionRateLimiter, controller.processExchange);

// Operational Reports (Manager / Owner)
router.get('/reports', ...requirePosManager, generalRateLimiter, controller.getReports);

module.exports = router;
