// =========================================================================
// WYNKIE — Delivery Express Routes (MOD-08)
// =========================================================================

const express = require('express');
const DeliveryController = require('./delivery.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new DeliveryController();

// 1. Task Management
router.post('/tasks/dispatch', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.dispatchTask);
router.get('/tasks', authenticate, requireActiveUser, controller.listTasks);
router.get('/tasks/:id', authenticate, requireActiveUser, controller.getTask);
router.post('/tasks/:id/assign', authenticate, requireActiveUser, requireRole('ADMIN', 'SUPER_ADMIN', 'DISTRICT_ADMIN', 'VENDOR_OWNER', 'VENDOR_MANAGER'), sensitiveActionRateLimiter, controller.assignRider);
router.patch('/tasks/:id/status', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.updateTaskStatus);
router.post('/tasks/:id/verify-otp', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.verifyOtp);
router.post('/tasks/:id/pod-qr', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.generatePodQr);

// 1b. Rider Availability & Location
router.post('/rider/availability', authenticate, requireActiveUser, controller.updateRiderAvailability);
router.get('/rider/availability', authenticate, requireActiveUser, controller.getRiderAvailability);

// 2. Public Tracking (Privacy-Safe DTO, Rate-Limited)
router.get('/tracking/:trackingNumber', generalRateLimiter, controller.getPublicTracking);

// 3. 3PL Carrier Webhooks (HMAC Signature Verification)
router.post('/webhooks/:carrier', controller.handleCarrierWebhook);

// 4. Delivery Fee Rules (Admin Only for Global Rules)
router.get('/fee-rules', authenticate, requireActiveUser, controller.listFeeRules);
router.post('/fee-rules', authenticate, requireActiveUser, requireRole('ADMIN', 'SUPER_ADMIN'), sensitiveActionRateLimiter, controller.createFeeRule);

// 5. PostGIS Geospatial Delivery Fee Quote
router.post('/quote', generalRateLimiter, controller.getDeliveryQuote);

module.exports = router;

