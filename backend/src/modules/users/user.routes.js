// =========================================================================
// ONE KEEP — User Express Routes (Part 3)
// Routes for profile management, sensitive identity changes, deactivation & admin suspension
// =========================================================================

const express = require('express');
const UserController = require('./user.controller');
const { authenticate, optionalAuth } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole, requireMfa } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new UserController();

// 1. Current Authenticated User Private Profile
router.get('/me', authenticate, requireActiveUser, controller.getPrivateProfile);

// 2. Update Current User Editable Profile
router.patch('/me', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.updateProfile);

// 2b. Update User Account Privacy (Public vs Private)
router.patch('/me/privacy', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.updatePrivacy);

// 3. Request Sensitive Identity Change (Email / Phone) with OTP challenge
router.post('/me/sensitive-change/request', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.requestSensitiveChange);

// 4. Verify Sensitive Identity Change with OTP challenge
router.post('/me/sensitive-change/verify', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.verifySensitiveChange);

// 5. Self-Initiated Account Deactivation
router.delete('/me', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.deactivateAccount);

// 5b. Current Authenticated User Saved Delivery / Billing Addresses
router.get('/me/addresses', authenticate, requireActiveUser, controller.listAddresses);
router.post('/me/addresses', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.createAddress);
router.patch('/me/addresses/:addressId', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.updateAddress);
router.delete('/me/addresses/:addressId', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.deleteAddress);

// 5c. Current Authenticated User Blocked Accounts (Users & Vendors)
router.get('/me/blocks', authenticate, requireActiveUser, controller.listBlocks);
router.post('/me/blocks', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.blockTarget);
router.delete('/me/blocks/:targetId', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.unblockTarget);

// 6. Public Profile Search & Inspection (Publicly accessible, sanitized, viewer-context aware)
router.get('/public', optionalAuth, controller.searchPublicProfiles);
router.get('/:userId/public', optionalAuth, controller.getPublicProfile);

// 7. Administrative User Suspension (Core Admin + MFA)
router.post('/:userId/suspend', authenticate, requireRole('CORE_ADMIN'), requireMfa, controller.suspendUser);

// 8. Administrative User Reactivation (Core Admin + MFA)
router.post('/:userId/reactivate', authenticate, requireRole('CORE_ADMIN'), requireMfa, controller.reactivateUser);

module.exports = router;

