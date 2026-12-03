// =========================================================================
// WYNKIE — Returns Express Routes (MOD-07)
// Endpoints for customer return submission, browsing, and vendor adjudication
// =========================================================================

const express = require('express');
const ReturnController = require('./return.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireVendorScope,
  requireVendorRole,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new ReturnController();

const requireReturnVendorAccess = [
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
];

// 1. API-FIN-01: Customer submits return request
router.post('/', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.submitReturn);

// 2. API-FIN-02: Customer lists own returns
router.get('/', authenticate, requireActiveUser, controller.listUserReturns);

// 3. API-FIN-03: Vendor lists return requests
router.get('/vendor', ...requireReturnVendorAccess, controller.listVendorReturns);

// 4. API-FIN-04: Vendor adjudicates return request
router.post('/:id/adjudicate', ...requireReturnVendorAccess, sensitiveActionRateLimiter, controller.adjudicateReturn);

module.exports = router;

