// =========================================================================
// WYNKIE — Finance, Payouts & Settlements Express Routes (MOD-07)
// =========================================================================

const express = require('express');
const FinanceController = require('./finance.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireRole,
  requireMfa,
  requireStepUp,
  requireVendorScope,
  requireVendorRole,
  requireVendorPermission,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new FinanceController();

const requireVendorFinanceRead = [
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
];

const requireVendorPayoutOwner = [
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole('VENDOR_OWNER'),
  requireVendorPermission('vendor:store:manage'),
  requireMfa,
  requireStepUp('PAYOUT_ACCOUNT_UPDATE', { allowAal2: true }),
];

const requireCoreFinanceAdmin = [
  authenticate,
  requireActiveUser,
  requireRole('CORE_ADMIN'),
  requireMfa,
];

// =========================================================================
// VENDOR SELF-SERVICE FINANCE ROUTES
// =========================================================================

// 1. API-FIN-08: Register vendor payout account (Vendor Owner + MFA)
router.post(
  '/payout-accounts',
  ...requireVendorPayoutOwner,
  sensitiveActionRateLimiter,
  controller.registerPayoutAccount
);

// 2. API-FIN-09: List vendor payout accounts (masked, Vendor Owner/Manager)
router.get('/payout-accounts', ...requireVendorFinanceRead, controller.listPayoutAccounts);

// 3. Set primary payout account (Vendor Owner + MFA)
router.patch(
  '/payout-accounts/:id/primary',
  ...requireVendorPayoutOwner,
  sensitiveActionRateLimiter,
  controller.setPrimaryPayoutAccount
);

// 4. API-FIN-11: List settlement batches (scoped to vendor for non-admins)
router.get('/settlements', ...requireVendorFinanceRead, controller.listSettlementBatches);
router.get('/settlements/:id', ...requireVendorFinanceRead, controller.getSettlementBatch);

// 5. List vendor payout requests (scoped to vendor)
router.get('/payouts', ...requireVendorFinanceRead, controller.listPayoutRequests);

// 6. API-FIN-14: Get vendor financial ledger statement & earnings summary
router.get('/ledger', ...requireVendorFinanceRead, controller.getLedgerStatement);
router.get('/summary', ...requireVendorFinanceRead, controller.getVendorSummary);

// =========================================================================
// PLATFORM CORE_ADMIN FINANCE ROUTES (MFA ENFORCED)
// =========================================================================

// 7. API-FIN-10: Trigger platform settlement batch calculation
router.post(
  '/settlements/calculate',
  ...requireCoreFinanceAdmin,
  sensitiveActionRateLimiter,
  controller.calculateSettlements
);
router.post(
  '/admin/settlements/calculate',
  ...requireCoreFinanceAdmin,
  sensitiveActionRateLimiter,
  controller.calculateSettlements
);

// 8. API-FIN-12: Execute payout request to vendor bank account
router.post(
  '/payouts/:id/execute',
  ...requireCoreFinanceAdmin,
  sensitiveActionRateLimiter,
  controller.executePayout
);
router.post(
  '/admin/payouts/:id/execute',
  ...requireCoreFinanceAdmin,
  sensitiveActionRateLimiter,
  controller.executePayout
);

// 9. Financial reconciliation audit
router.get('/reconciliation', ...requireCoreFinanceAdmin, controller.getReconciliationReport);
router.get('/admin/reconciliation', ...requireCoreFinanceAdmin, controller.getReconciliationReport);

module.exports = router;

