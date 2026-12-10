// =========================================================================
// ONE KEEP — Compliance Express Routes (Part 3)
// Routes for vendor compliance documents, review adjudications & rules
// =========================================================================

const express = require('express');
const ComplianceController = require('./compliance.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireRole,
  requireVendorScope,
  requireVendorRole,
  requireVendorPermission,
  requireMfa,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new ComplianceController();

// 1. Submit Compliance Document (Vendor Owner/Manager or Core Admin)
router.post(
  '/vendors/:vendorId/documents',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId'),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
  requireVendorPermission('vendor:store:manage'),
  sensitiveActionRateLimiter,
  controller.submitDocument
);

// 2. List Compliance Documents for Vendor (Vendor Owner/Manager or Core Admin)
router.get(
  '/vendors/:vendorId/documents',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId'),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
  controller.listVendorDocuments
);

// 3. Review & Adjudicate Compliance Document (Core/Regional/District Admin + MFA only)
router.post('/documents/:documentId/review', authenticate, requireActiveUser, requireRole('CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.reviewDocument);

// 4. List Compliance Rules
router.get('/rules', authenticate, requireActiveUser, controller.listRules);

// 5. Propose Compliance Rule (District Admin or Core Admin)
router.post('/rules/propose', authenticate, requireActiveUser, requireRole('DISTRICT_ADMIN', 'CORE_ADMIN'), sensitiveActionRateLimiter, controller.proposeRule);

// 6. Approve Compliance Rule (Core Admin + MFA only)
router.post('/rules/:ruleId/approve', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.approveRule);

// 7. Authoritative Compliance Evaluation for Vendor (Vendor Owner/Manager or Core Admin)
router.get(
  '/vendors/:vendorId/evaluate',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId'),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
  controller.evaluateVendor
);

module.exports = router;

