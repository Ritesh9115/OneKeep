// =========================================================================
// ONE KEEP — Vendor Express Routes (Part 3)
// Routes for progressive onboarding, status transitions, staff & ownership
// =========================================================================

const express = require('express');
const VendorController = require('./vendor.controller');
const { authenticate, optionalAuth } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireVendorScope, requireMfa } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new VendorController();

// 0. Public Customer-Facing Storefront Directory & Details (Discoverable by any customer)
router.get('/public', optionalAuth, controller.listPublicVendors);
router.get('/:vendorId/public', optionalAuth, controller.getPublicStorefront);

// 1. Progressive Onboarding: Register vendor draft & view own application status
router.get('/my-applications', authenticate, requireActiveUser, controller.listMyApplications);
router.post('/onboard', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.onboard);

// 2. Accept Staff Invitation (Any authenticated user with token)
router.post('/staff/accept-invite', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.acceptInvite);

// 3. Vendor Profile Details
router.get('/:vendorId', authenticate, requireActiveUser, requireVendorScope('vendorId'), controller.getVendor);

// 4. Update Vendor Profile
router.patch('/:vendorId', authenticate, requireActiveUser, requireVendorScope('vendorId'), sensitiveActionRateLimiter, controller.updateProfile);

// 5. Vendor Lifecycle Status Transition
router.post('/:vendorId/status', authenticate, requireActiveUser, requireVendorScope('vendorId'), sensitiveActionRateLimiter, controller.updateStatus);

// 6. Bilateral Ownership Transfer (MFA required)
router.post('/:vendorId/transfer-ownership/request', authenticate, requireActiveUser, requireVendorScope('vendorId'), requireMfa, sensitiveActionRateLimiter, controller.requestOwnershipTransfer);
router.post('/:vendorId/transfer-ownership/accept', authenticate, requireActiveUser, requireMfa, sensitiveActionRateLimiter, controller.acceptOwnershipTransfer);
router.post('/:vendorId/transfer-ownership', authenticate, requireActiveUser, requireVendorScope('vendorId'), requireMfa, sensitiveActionRateLimiter, controller.transferOwnership);

// 7. Invite Staff Member
router.post('/:vendorId/staff/invite', authenticate, requireActiveUser, requireVendorScope('vendorId'), sensitiveActionRateLimiter, controller.inviteStaff);

// 8. Revoke Staff Invitation
router.post('/:vendorId/staff/:membershipId/revoke', authenticate, requireActiveUser, requireVendorScope('vendorId'), sensitiveActionRateLimiter, controller.revokeInvite);

// 9. Remove Staff Member
router.delete('/:vendorId/staff/:membershipId', authenticate, requireActiveUser, requireVendorScope('vendorId'), sensitiveActionRateLimiter, controller.removeStaff);

// 10. List Vendor Staff Members
router.get('/:vendorId/staff', authenticate, requireActiveUser, requireVendorScope('vendorId'), controller.listStaff);

module.exports = router;

