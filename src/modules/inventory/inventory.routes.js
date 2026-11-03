// =========================================================================
// ONE KEEP — Inventory Express Routes (Part 5)
// Routes for branch inventory, stock adjustments, checkout reservations,
// branch-to-branch transfers, POS sync events, bulk imports, and reconciliation.
// =========================================================================

const express = require('express');
const InventoryController = require('./inventory.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireVendorScope, requireBranchScope } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new InventoryController();

// 1. INVENTORY BALANCES & MOVEMENTS
// List branch inventory balances
router.get(
  '/branches/:branchId',
  authenticate,
  requireActiveUser,
  requireBranchScope('branchId'),
  controller.getBranchInventory
);

// View variant stock levels across all branches of vendor
router.get(
  '/variants/:variantId/branches',
  authenticate,
  requireActiveUser,
  controller.getVariantStock
);

// List branch movement audit ledger
router.get(
  '/branches/:branchId/movements',
  authenticate,
  requireActiveUser,
  requireBranchScope('branchId'),
  controller.getMovements
);

// Adjust inventory balance (cycle count, damage quarantine, write-off, expiry)
router.post(
  '/branches/:branchId/adjust',
  authenticate,
  requireActiveUser,
  requireBranchScope('branchId'),
  sensitiveActionRateLimiter,
  controller.adjustStock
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

// Expired reservation reaper execution (internal/worker/admin trigger)
router.post(
  '/reservations/reap',
  authenticate,
  requireActiveUser,
  controller.reapExpiredReservations
);

// 3. BRANCH-TO-BRANCH STOCK TRANSFERS
// Create transfer request
router.post(
  '/transfers',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.createTransfer
);

// List transfers
router.get(
  '/transfers',
  authenticate,
  requireActiveUser,
  controller.listTransfers
);

// Get transfer details
router.get(
  '/transfers/:transferId',
  authenticate,
  requireActiveUser,
  controller.getTransfer
);

// Approve transfer (locks stock at source branch)
router.post(
  '/transfers/:transferId/approve',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.approveTransfer
);

// Reject transfer
router.post(
  '/transfers/:transferId/reject',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.rejectTransfer
);

// Cancel transfer (releases stock if approved)
router.post(
  '/transfers/:transferId/cancel',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.cancelTransfer
);

// Dispatch transfer (moves stock to in-transit)
router.post(
  '/transfers/:transferId/dispatch',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.dispatchTransfer
);

// Receive transfer at destination branch (handles discrepancies & quarantine)
router.post(
  '/transfers/:transferId/receive',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.receiveTransfer
);

// 4. POS INTEGRATION
// Configure POS integration for branch
router.post(
  '/pos/config',
  authenticate,
  requireActiveUser,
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
  controller.listPosEvents
);

// 5. BULK INVENTORY IMPORTS
// Phase 1: Upload CSV/Excel and generate preview (zero stock alteration)
router.post(
  '/imports/preview',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.previewImport
);

// Phase 2: Explicit vendor confirmation and atomic ledger execution
router.post(
  '/imports/:importJobId/confirm',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.confirmImport
);

// Get import job details and preview summary
router.get(
  '/imports/:importJobId',
  authenticate,
  requireActiveUser,
  controller.getImportJob
);

// List import jobs
router.get(
  '/imports',
  authenticate,
  requireActiveUser,
  controller.listImportJobs
);

// 6. RECONCILIATIONS & EXCEPTIONS
// Submit physical cycle count audit
router.post(
  '/reconciliations/audit',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.auditCycleCount
);

// List inventory reconciliation exceptions
router.get(
  '/reconciliations',
  authenticate,
  requireActiveUser,
  controller.listExceptions
);

// Resolve inventory discrepancy
router.post(
  '/reconciliations/:reconciliationId/resolve',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.resolveDiscrepancy
);

module.exports = router;

