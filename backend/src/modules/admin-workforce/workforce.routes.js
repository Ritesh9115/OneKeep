// =========================================================================
// WYNKIE Admin Phase 1 — Workforce, Geography & Hiring Routes
// =========================================================================

const express = require('express');
const AdminWorkforceController = require('./workforce.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole, requireMfa } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new AdminWorkforceController();

// 1. Authenticated Employee Workspace Resolution
router.get('/workspace', authenticate, requireActiveUser, controller.getMyWorkspace);

// 2. Geographical Organization (Country -> Region -> District)
router.get('/regions', authenticate, requireActiveUser, controller.listRegions);
router.get('/regions/:regionId', authenticate, requireActiveUser, controller.getRegion);
router.post(
  '/regions',
  authenticate,
  requireActiveUser,
  requireRole('CORE_ADMIN'),
  requireMfa,
  sensitiveActionRateLimiter,
  controller.createRegion
);
router.patch(
  '/regions/:regionId',
  authenticate,
  requireActiveUser,
  requireRole('CORE_ADMIN'),
  requireMfa,
  sensitiveActionRateLimiter,
  controller.updateRegion
);

router.get('/districts', authenticate, requireActiveUser, controller.listDistricts);
router.get('/districts/:districtId', authenticate, requireActiveUser, controller.getDistrict);
router.post(
  '/districts',
  authenticate,
  requireActiveUser,
  requireRole('CORE_ADMIN'),
  requireMfa,
  sensitiveActionRateLimiter,
  controller.createDistrict
);
router.post(
  '/districts/:districtId/transfer',
  authenticate,
  requireActiveUser,
  requireRole('CORE_ADMIN'),
  requireMfa,
  sensitiveActionRateLimiter,
  controller.transferDistrict
);

// 3. Employee Registry & Lifecycle
router.get('/employees', authenticate, requireActiveUser, controller.listEmployees);
router.get('/employees/:employeeId', authenticate, requireActiveUser, controller.getEmployee);
router.post(
  '/employees',
  authenticate,
  requireActiveUser,
  requireMfa,
  sensitiveActionRateLimiter,
  controller.createEmployeeDirect
);
router.patch(
  '/employees/:employeeId/status',
  authenticate,
  requireActiveUser,
  requireMfa,
  sensitiveActionRateLimiter,
  controller.updateEmployeeStatus
);
router.post(
  '/employees/:employeeId/transfer',
  authenticate,
  requireActiveUser,
  requireMfa,
  sensitiveActionRateLimiter,
  controller.transferEmployee
);

// 4. Hiring Request & Approval Workflow
router.get('/hiring-requests', authenticate, requireActiveUser, controller.listHiringRequests);
router.post(
  '/hiring-requests',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.createHiringRequest
);
router.post(
  '/hiring-requests/:requestId/approve',
  authenticate,
  requireActiveUser,
  requireMfa,
  sensitiveActionRateLimiter,
  controller.approveHiringRequest
);
router.post(
  '/hiring-requests/:requestId/reject',
  authenticate,
  requireActiveUser,
  requireMfa,
  sensitiveActionRateLimiter,
  controller.rejectHiringRequest
);

// 5. Workforce & Security Audit Trail
router.get('/audit-logs', authenticate, requireActiveUser, controller.listAuditLogs);

// 6. Admin Employee AAL2 TOTP MFA Enrollment & Verification
router.get('/mfa/totp/status', authenticate, requireActiveUser, controller.getMfaStatus);
router.post('/mfa/totp/enroll', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.enrollTotpMfa);
router.post('/mfa/totp/verify', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.verifyTotpMfa);

module.exports = router;
