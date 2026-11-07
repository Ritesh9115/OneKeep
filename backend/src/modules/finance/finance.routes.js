// =========================================================================
// WYNKIE — Finance, Payouts & Settlements Express Routes (MOD-07)
// =========================================================================

const express = require('express');
const FinanceController = require('./finance.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new FinanceController();

// 1. API-FIN-08: Register vendor payout account
router.post('/payout-accounts', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.registerPayoutAccount);

// 2. API-FIN-09: List vendor payout accounts (masked)
router.get('/payout-accounts', authenticate, requireActiveUser, controller.listPayoutAccounts);

// 3. Set primary payout account
router.patch('/payout-accounts/:id/primary', authenticate, requireActiveUser, controller.setPrimaryPayoutAccount);

// 4. API-FIN-10: Trigger settlement batch calculation
router.post('/settlements/calculate', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.calculateSettlements);

// 5. API-FIN-11: List settlement batches
router.get('/settlements', authenticate, requireActiveUser, controller.listSettlementBatches);
router.get('/settlements/:id', authenticate, requireActiveUser, controller.getSettlementBatch);

// 6. API-FIN-12: Execute payout request
router.post('/payouts/:id/execute', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.executePayout);
router.get('/payouts', authenticate, requireActiveUser, controller.listPayoutRequests);

// 7. API-FIN-14: Get vendor financial ledger statement
router.get('/ledger', authenticate, requireActiveUser, controller.getLedgerStatement);

// 8. Financial reconciliation audit
router.get('/reconciliation', authenticate, requireActiveUser, controller.getReconciliationReport);

module.exports = router;

