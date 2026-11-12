// =========================================================================
// ONE KEEP — User Notifications & Preferences Express Routes (MOD-13)
// =========================================================================

const express = require('express');
const NotificationsController = require('./notifications.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser } = require('../../middleware/auth/authorize');
const { generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const controller = new NotificationsController();
const router = express.Router();

// All notification and preference endpoints require authentication
router.use(authenticate, requireActiveUser);

// API-NOT-01: List user notifications (cursor paginated, unread filter)
router.get('/', generalRateLimiter, controller.listNotifications);

// API-NOT-02: Get unread count badge
router.get('/unread-count', generalRateLimiter, controller.getUnreadCount);

// API-NOT-04: Mark all unread notifications as read
router.post('/read-all', generalRateLimiter, controller.markAllRead);

// API-NOT-06: Retrieve notification channel/category preferences (must precede /:id routes)
router.get('/preferences', generalRateLimiter, controller.getPreferences);

// API-NOT-07: Update notification preferences with critical alert protection
router.put('/preferences', generalRateLimiter, controller.updatePreferences);

// API-NOT-03: Mark single notification as read
router.patch('/:id/read', generalRateLimiter, controller.markRead);

// API-NOT-05: Dismiss single in-app notification
router.delete('/:id', generalRateLimiter, controller.dismissNotification);

module.exports = router;

