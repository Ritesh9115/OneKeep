// =========================================================================
// ONE KEEP — Inventory Express Routes (Part 5)
// Routes for branch inventory, stock adjustments, checkout reservations,
// branch-to-branch transfers, POS sync events, bulk imports, and reconciliation.
// =========================================================================

const express = require('express');
const InventoryController = require('./inventory.controller');
const { authenticate, optionalAuth } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireVendorScope,
  requireVendorPermission,
  requireBranchScope,
  requireInternalOrAdmin,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new InventoryController();

const requireTransferAccess = [
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorPermission('vendor:inventory:transfer'),
];

const requireImportAccess = [
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorPermission('vendor:import:execute'),
];

const requireReconcileAccess = [
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorPermission('vendor:inventory:adjust'),
];

// 1. INVENTORY BALANCES & MOVEMENTS
// List branch inventory balances
router.get(
  '/branches/:branchId',
  authenticate,
  requireActiveUser,
  requireBranchScope('branchId'),
  requireVendorPermission('vendor:inventory:view'),
  controller.getBranchInventory
);

// View variant stock levels across all branches of vendor
router.get(
  '/variants/:variantId/branches',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorPermission('vendor:inventory:view'),
  controller.getVariantStock
);

// List branch movement audit ledger
router.get(
  '/branches/:branchId/movements',
  authenticate,
  requireActiveUser,
  requireBranchScope('branchId'),
  requireVendorPermission('vendor:inventory:view'),
  controller.getMovements
);

// Adjust inventory balance (cycle count, damage quarantine, write-off, expiry)
router.post(
  '/branches/:branchId/adjust',
  authenticate,
  requireActiveUser,
  requireBranchScope('branchId'),
  requireVendorPermission('vendor:inventory:adjust'),
  sensitiveActionRateLimiter,
  controller.adjustStock
);

// Remove inventory balance entry for a variant in a branch
router.delete(
  '/branches/:branchId/items/:listingVariantId',
  authenticate,
  requireActiveUser,
  requireBranchScope('branchId'),
  requireVendorPermission('vendor:inventory:adjust'),
  sensitiveActionRateLimiter,
  controller.deleteBranchInventoryItem
);

// 2. STOCK RESERVATIONS
// Atomically reserve stock for checkout (5-minute TTL)
router.post(
  '/reservations',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.reserveStock
);

// Fulfill and consume reservation on payment success
router.post(
  '/reservations/:reservationId/consume',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.consumeReservation
);

// Cancel checkout reservation and release reserved stock
router.post(
  '/reservations/:reservationId/cancel',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.cancelReservation
);

// Expired reservation reaper execution (restricted strictly to internal/system or CORE_ADMIN)
router.post(
  '/reservations/reap',
  optionalAuth,
  requireInternalOrAdmin,
  controller.reapExpiredReservations
);

// 3. BRANCH-TO-BRANCH STOCK TRANSFERS
// Create transfer request
router.post(
  '/transfers',
  ...requireTransferAccess,
  sensitiveActionRateLimiter,
  controller.createTransfer
);

// List transfers
router.get(
  '/transfers',
  ...requireTransferAccess,
  controller.listTransfers
);

// Get transfer details
router.get(
  '/transfers/:transferId',
  ...requireTransferAccess,
  controller.getTransfer
);

// Approve transfer (locks stock at source branch)
router.post(
  '/transfers/:transferId/approve',
  ...requireTransferAccess,
  sensitiveActionRateLimiter,
  controller.approveTransfer
);

// Reject transfer
router.post(
  '/transfers/:transferId/reject',
  ...requireTransferAccess,
  sensitiveActionRateLimiter,
  controller.rejectTransfer
);

// Cancel transfer (releases stock if approved)
router.post(
  '/transfers/:transferId/cancel',
  ...requireTransferAccess,
  sensitiveActionRateLimiter,
  controller.cancelTransfer
);

// Dispatch transfer (moves stock to in-transit)
router.post(
  '/transfers/:transferId/dispatch',
  ...requireTransferAccess,
  sensitiveActionRateLimiter,
  controller.dispatchTransfer
);

// Receive transfer at destination branch (handles discrepancies & quarantine)
router.post(
  '/transfers/:transferId/receive',
  ...requireTransferAccess,
  sensitiveActionRateLimiter,
  controller.receiveTransfer
);

// 4. POS INTEGRATION
// Configure POS integration for branch
router.post(
  '/pos/config',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorPermission('vendor:pos:operate'),
  sensitiveActionRateLimiter,
  controller.configurePos
);

// Ingest POS webhook event (HMAC verified, replay protected)
router.post(
  '/pos/webhook',
  sensitiveActionRateLimiter,
  controller.handlePosWebhook
);

// List POS sync events
router.get(
  '/pos/events',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorPermission('vendor:pos:operate'),
  controller.listPosEvents
);

// 5. BULK INVENTORY IMPORTS
// Phase 1: Upload CSV/Excel and generate preview (zero stock alteration)
router.post(
  '/imports/preview',
  ...requireImportAccess,
  sensitiveActionRateLimiter,
  controller.previewImport
);

// Phase 2: Explicit vendor confirmation and atomic ledger execution
router.post(
  '/imports/:importJobId/confirm',
  ...requireImportAccess,
  sensitiveActionRateLimiter,
  controller.confirmImport
);

// Get import job details and preview summary
router.get(
  '/imports/:importJobId',
  ...requireImportAccess,
  controller.getImportJob
);

// List import jobs
router.get(
  '/imports',
  ...requireImportAccess,
  controller.listImportJobs
);

// 6. RECONCILIATIONS & EXCEPTIONS
// Submit physical cycle count audit
router.post(
  '/reconciliations/audit',
  ...requireReconcileAccess,
  sensitiveActionRateLimiter,
  controller.auditCycleCount
);

// List inventory reconciliation exceptions
router.get(
  '/reconciliations',
  ...requireReconcileAccess,
  controller.listExceptions
);

// Resolve inventory discrepancy
router.post(
  '/reconciliations/:reconciliationId/resolve',
  ...requireReconcileAccess,
  sensitiveActionRateLimiter,
  controller.resolveDiscrepancy
);

module.exports = router;

