// =========================================================================
// ONE KEEP — Branch Express Routes (Part 3)
// Routes for physical branches, operating hours, closures & branch staff scoping
// =========================================================================

const express = require('express');
const BranchController = require('./branch.controller');
const { authenticate, optionalAuth } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireVendorScope, requireBranchScope } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new BranchController();

// 1. Create New Branch (Vendor Member or Core Admin)
router.post('/', authenticate, requireActiveUser, requireVendorScope('vendorId'), sensitiveActionRateLimiter, controller.createBranch);

// 2. List All Branches for a Vendor
router.get('/vendor/:vendorId', authenticate, requireActiveUser, requireVendorScope('vendorId'), controller.listVendorBranches);

// 3. Get Branch Details (Publicly accessible with privacy masking when pickup is disabled)
router.get('/:branchId', optionalAuth, controller.getBranch);

// 4. Update Branch Profile
router.patch('/:branchId', authenticate, requireActiveUser, requireBranchScope('branchId'), sensitiveActionRateLimiter, controller.updateBranch);

// 5. Configure Operating Hours with Overlap Prevention
router.post('/:branchId/hours', authenticate, requireActiveUser, requireBranchScope('branchId'), sensitiveActionRateLimiter, controller.setOperatingHours);

// 6. Schedule Temporary Branch Closure
router.post('/:branchId/closures', authenticate, requireActiveUser, requireBranchScope('branchId'), sensitiveActionRateLimiter, controller.addClosure);

// 7. Assign Staff Member to Branch Scope
router.post('/:branchId/branch-scopes', authenticate, requireActiveUser, requireBranchScope('branchId'), sensitiveActionRateLimiter, controller.assignBranchScope);

// 8. Revoke Staff Member Branch Scope
router.delete('/:branchId/branch-scopes/:membershipId', authenticate, requireActiveUser, requireBranchScope('branchId'), sensitiveActionRateLimiter, controller.revokeBranchScope);

module.exports = router;

