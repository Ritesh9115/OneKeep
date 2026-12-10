// =========================================================================
// ONE KEEP — Vendor Express Routes (Part 3)
// Routes for progressive onboarding, status transitions, staff & ownership
// =========================================================================

const express = require('express');
const VendorController = require('./vendor.controller');
const { authenticate, optionalAuth } = require('../../middleware/auth/authenticate');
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
const controller = new VendorController();

// 0. Public Customer-Facing Storefront Directory & Details (Discoverable by any customer)
router.get('/public', optionalAuth, controller.listPublicVendors);
router.get('/:vendorId/public', optionalAuth, controller.getPublicStorefront);

// 1. Progressive Onboarding: Register vendor draft & view own application status
router.get('/my-applications', authenticate, requireActiveUser, controller.listMyApplications);
router.post('/onboard', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.onboard);

// 1b. Admin Hierarchy KYC Application Queue & Details (CORE_ADMIN, REGIONAL_ADMIN, DISTRICT_ADMIN; AAL2 MFA enforced)
router.get('/admin/applications', authenticate, requireActiveUser, requireRole('CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN'), requireMfa, controller.listAdminApplications);
router.get('/admin/applications/:vendorId', authenticate, requireActiveUser, requireRole('CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN'), requireMfa, controller.getAdminApplication);
router.post('/admin/applications/:vendorId/start-review', authenticate, requireActiveUser, requireRole('CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.startAdminApplicationReview);
router.post('/admin/applications/:vendorId/approve', authenticate, requireActiveUser, requireRole('CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.approveAdminApplication);
router.post('/admin/applications/:vendorId/request-changes', authenticate, requireActiveUser, requireRole('CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.requestAdminApplicationChanges);
router.post('/admin/applications/:vendorId/reject', authenticate, requireActiveUser, requireRole('CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.rejectAdminApplication);

// 1c. CORE_ADMIN Multi-Vertical Capability Governance (AAL2 MFA enforced)
router.get('/admin/capabilities', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), requireMfa, controller.listAdminCapabilities);
router.patch('/admin/capabilities/:capabilityId', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.adjudicateCapability);

// 2. Accept Staff Invitation (Any authenticated user with token)
router.post('/staff/accept-invite', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.acceptInvite);

// 3. Vendor Profile Details
router.get('/:vendorId', authenticate, requireActiveUser, requireVendorScope('vendorId'), controller.getVendor);

// 4. Update Vendor Profile (Owner/Manager + store:manage permission; post-KYC identity fields locked)
router.patch(
  '/:vendorId',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId'),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
  requireVendorPermission('vendor:store:manage'),
  sensitiveActionRateLimiter,
  controller.updateProfile
);

// 5. Vendor Lifecycle Status Transition (Self-activation strictly forbidden; CORE_ADMIN + MFA required for ACTIVE)
router.post(
  '/:vendorId/submit-application',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId'),
  requireVendorRole('VENDOR_OWNER'),
  sensitiveActionRateLimiter,
  controller.submitApplication
);

router.post(
  '/:vendorId/status',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId'),
  requireVendorRole('VENDOR_OWNER'),
  sensitiveActionRateLimiter,
  controller.updateStatus
);

// 6. Bilateral Ownership Transfer (MFA required)
router.post('/:vendorId/transfer-ownership/request', authenticate, requireActiveUser, requireVendorScope('vendorId'), requireVendorRole('VENDOR_OWNER'), requireMfa, sensitiveActionRateLimiter, controller.requestOwnershipTransfer);
router.post('/:vendorId/transfer-ownership/accept', authenticate, requireActiveUser, requireMfa, sensitiveActionRateLimiter, controller.acceptOwnershipTransfer);
router.post('/:vendorId/transfer-ownership', authenticate, requireActiveUser, requireVendorScope('vendorId'), requireVendorRole('VENDOR_OWNER'), requireMfa, sensitiveActionRateLimiter, controller.transferOwnership);

// 7. Invite Staff Member (Owner/Manager + vendor:staff:invite permission)
router.post(
  '/:vendorId/staff/invite',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId'),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
  requireVendorPermission('vendor:staff:invite'),
  sensitiveActionRateLimiter,
  controller.inviteStaff
);

// 8. Revoke Staff Invitation (Owner/Manager + vendor:staff:invite permission)
router.post(
  '/:vendorId/staff/:membershipId/revoke',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId'),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
  requireVendorPermission('vendor:staff:invite'),
  sensitiveActionRateLimiter,
  controller.revokeInvite
);

// 9. Remove Staff Member (Owner/Manager + vendor:staff:invite permission)
router.delete(
  '/:vendorId/staff/:membershipId',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId'),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
  requireVendorPermission('vendor:staff:invite'),
  sensitiveActionRateLimiter,
  controller.removeStaff
);

// 10. List Vendor Staff Members (Owner/Manager)
router.get(
  '/:vendorId/staff',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId'),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
  controller.listStaff
);

// 11. Multi-Vertical Vendor Capabilities (Phase 3B)
router.get(
  '/:vendorId/capabilities',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId'),
  controller.listCapabilities
);

router.post(
  '/:vendorId/capabilities',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId'),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
  sensitiveActionRateLimiter,
  controller.requestCapability
);

module.exports = router;

