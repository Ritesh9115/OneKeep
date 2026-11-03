// =========================================================================
// ONE KEEP — Transactional Outbox Express Routes (MOD-13)
// Machine-authenticated worker operations & Core Admin queue diagnostics.
// =========================================================================

const express = require('express');
const OutboxController = require('./outbox.controller');
const { optionalAuth, authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole } = require('../../middleware/auth/authorize');
const { generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const controller = new OutboxController();
const router = express.Router();

// -------------------------------------------------------------------------
// Machine / Worker Operations (Authenticated via x-worker-secret or SYSTEM_WORKER role)
// -------------------------------------------------------------------------

// API-NOT-08: Concurrently claim pending outbox events (FOR UPDATE SKIP LOCKED)
router.post(
  '/claim',
  optionalAuth,
  generalRateLimiter,
  controller.claimEvents
);

// API-NOT-09: Mark outbox event completed after external dispatch
router.post(
  '/events/:id/complete',
  optionalAuth,
  generalRateLimiter,
  controller.completeEvent
);

// API-NOT-10: Record outbox event failure with exponential backoff & dead-letter queue
router.post(
  '/events/:id/fail',
  optionalAuth,
  generalRateLimiter,
  controller.failEvent
);

// -------------------------------------------------------------------------
// System Operations & Diagnostics (Core Admin Only)
// -------------------------------------------------------------------------

// API-NOT-11: Outbox queue metrics & latency diagnostics
router.get(
  '/metrics',
  authenticate,
  requireActiveUser,
  requireRole(['CORE_ADMIN']),
  generalRateLimiter,
  controller.getMetrics
);

// API-NOT-12: Administrative dead-letter event replay
router.post(
  '/dead-letter/replay',
  authenticate,
  requireActiveUser,
  requireRole(['CORE_ADMIN']),
  generalRateLimiter,
  controller.replayDeadLetter
);

module.exports = router;
