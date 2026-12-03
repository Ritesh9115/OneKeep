// =========================================================================
// ONE KEEP — Customer-Vendor Messaging Express Routes (MOD-12)
// =========================================================================

const express = require('express');
const MessagingController = require('./messaging.controller');
const { authenticate, authenticateSse } = require('../../middleware/auth/authenticate');
const { requireActiveUser } = require('../../middleware/auth/authorize');
const { generalRateLimiter, messagingRateLimiter, sensitiveActionRateLimiter } = require('../../middleware/rate-limit/redisRateLimiter');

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

// API-MSG-02b: Lightweight unread conversation badge count
router.get(
  '/unread-count',
  authenticate,
  requireActiveUser,
  generalRateLimiter,
  controller.getUnreadCount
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
  messagingRateLimiter,
  controller.sendMessage
);

// API-MSG-07: Acknowledge message delivery
router.post(
  '/conversations/:id/delivered',
  authenticate,
  requireActiveUser,
  generalRateLimiter,
  controller.markDelivered
);

// API-MSG-08: Acknowledge messages read
router.post(
  '/conversations/:id/read',
  authenticate,
  requireActiveUser,
  generalRateLimiter,
  controller.markRead
);

// API-MSG-09: Unsend message for everyone
router.delete(
  '/conversations/:id/messages/:messageId',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.unsendMessage
);

// API-MSG-10: Issue short-lived opaque SSE ticket for browser EventSource connections
router.post(
  '/sse-token',
  authenticate,
  requireActiveUser,
  generalRateLimiter,
  controller.issueSseTicket
);

// API-MSG-05 / SSE: Real-time conversation event stream
router.get(
  '/conversations/:id/stream',
  authenticateSse,
  requireActiveUser,
  generalRateLimiter,
  controller.streamConversation
);

// API-MSG-06 / SSE: Real-time user event stream (inbox updates, new message alerts)
router.get(
  '/stream',
  authenticateSse,
  requireActiveUser,
  generalRateLimiter,
  controller.streamUserUpdates
);

module.exports = router;

