// =========================================================================
// ONE KEEP — Customer-Vendor Messaging Express Routes (MOD-12)
// =========================================================================

const express = require('express');
const MessagingController = require('./messaging.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser } = require('../../middleware/auth/authorize');
const { generalRateLimiter, sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const controller = new MessagingController();
const router = express.Router();

// All messaging endpoints require an authenticated, active user

// API-MSG-01: Initiate or resume conversation (customer or vendor)
router.post(
  '/conversations',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.createConversation
);

// API-MSG-02: List conversations with participant metadata & unread counters
router.get(
  '/conversations',
  authenticate,
  requireActiveUser,
  generalRateLimiter,
  controller.listConversations
);

// API-MSG-03: Get conversation messages with cursor pagination
router.get(
  '/conversations/:id/messages',
  authenticate,
  requireActiveUser,
  generalRateLimiter,
  controller.getMessages
);

// API-MSG-04: Send message with idempotency key
router.post(
  '/conversations/:id/messages',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.sendMessage
);

module.exports = router;

