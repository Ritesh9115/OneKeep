// =========================================================================
// ONE KEEP — Content Moderation Express Routes (MOD-12)
// =========================================================================

const express = require('express');
const ModerationController = require('./moderation.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole } = require('../../middleware/auth/authorize');
const { generalRateLimiter, sensitiveActionRateLimiter } = require('../../middleware/rate-limit/redisRateLimiter');

const controller = new ModerationController();
const router = express.Router();

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'CORE_ADMIN', 'DISTRICT_ADMIN'];

// API-MOD-01: Submit content report (Authenticated user)
router.post(
  '/reports',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.submitReport
);

// Admin Queue Discovery: View reported content queue
router.get(
  '/reports',
  authenticate,
  requireActiveUser,
  requireRole(ADMIN_ROLES),
  generalRateLimiter,
  controller.getQueue
);

// API-MOD-02: Execute moderation action (Remove, Hide, Warn, Dismiss)
router.post(
  '/actions',
  authenticate,
  requireActiveUser,
  requireRole(ADMIN_ROLES),
  sensitiveActionRateLimiter,
  controller.takeAction
);

module.exports = router;

