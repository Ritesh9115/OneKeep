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

const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

function requireMfaIfCoreAdmin(req, res, next) {
  if (req.auth?.isCoreAdmin && req.auth?.aal !== 'aal2') {
    return next(new AppError('CORE_ADMIN operations require AAL2 MFA verification', 403, ErrorCodes.FORBIDDEN));
  }
  return next();
}

const requirePosCashier = [
  authenticate,
  requireActiveUser,
  requireMfaIfCoreAdmin,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireBranchScope('branchId'),
  requireVendorRole(...CASHIER_ROLES),
];

const requirePosManager = [
  authenticate,
  requireActiveUser,
  requireMfaIfCoreAdmin,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...MANAGEMENT_ROLES),
];

// Cashfree UPI POS Webhooks (fail-closed signature verified in controller/service)
router.post('/webhooks/cashfree-upi', controller.handleUpiWebhook);
router.post('/webhooks/cashfree-refund', controller.handleRefundWebhook);

// Product & Barcode Lookup
router.get('/products', ...requirePosCashier, generalRateLimiter, controller.lookupProducts);

// Register Configuration (Manager / Owner)
router.get('/registers', ...requirePosCashier, controller.listRegisters);
router.post('/registers', ...requirePosManager, requireBranchScope('branchId'), sensitiveActionRateLimiter, controller.createRegister);
router.patch('/registers/:registerId/status', ...requirePosManager, requireBranchScope('branchId'), sensitiveActionRateLimiter, controller.updateRegisterStatus);

// Shift & Drawer Lifecycle
router.post('/shifts/open', ...requirePosCashier, sensitiveActionRateLimiter, controller.openShift);
router.get('/shifts/:shiftId/summary', ...requirePosCashier, controller.getShiftSummary);
router.post('/shifts/:shiftId/drawer-movements', ...requirePosCashier, sensitiveActionRateLimiter, controller.recordDrawerMovement);
router.post('/shifts/:shiftId/close', ...requirePosCashier, sensitiveActionRateLimiter, controller.closeShift);

// POS Billing & Sales
router.get('/sales/by-number/:saleNumber', ...requirePosCashier, controller.findSale);
router.post('/sales', ...requirePosCashier, sensitiveActionRateLimiter, controller.createSale);

// Returns & Exchanges
router.post('/returns', ...requirePosCashier, sensitiveActionRateLimiter, controller.processReturn);
router.post('/returns/:returnId/reconcile', ...requirePosCashier, sensitiveActionRateLimiter, controller.reconcileReturnRefund);
router.post('/returns/:returnId/retry', ...requirePosManager, requireBranchScope('branchId'), sensitiveActionRateLimiter, controller.retryReturnRefund);
router.post('/exchanges', ...requirePosCashier, sensitiveActionRateLimiter, controller.processExchange);

// Operational Reports (Manager / Owner)
router.get('/reports', ...requirePosManager, requireBranchScope('branchId'), generalRateLimiter, controller.getReports);

module.exports = router;
