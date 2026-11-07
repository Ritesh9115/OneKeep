// =========================================================================
// ONE KEEP — RBAC Express Routes (Part 3)
// Routes for platform roles, permission inspection, role assignment and revocation
// =========================================================================

const express = require('express');
const RbacController = require('./rbac.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole, requireMfa } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new RbacController();

// 1. List Platform Roles (Admins only)
router.get('/roles', authenticate, requireActiveUser, requireRole('CORE_ADMIN', 'DISTRICT_ADMIN'), controller.listRoles);

// 2. List System Permissions (Core Admin only)
router.get('/permissions', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), controller.listPermissions);

// 3. Assign Platform Role (Core Admin + MFA only)
router.post('/assign-role', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.assignRole);

// 4. Revoke Platform Role (Core Admin + MFA only)
router.post('/revoke-role', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.revokeRole);

module.exports = router;

