// =========================================================================
// WYNKIE — Service Appointments Express Routes (MOD-10)
// =========================================================================

const express = require('express');
const ServiceController = require('./service.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new ServiceController();

// Roles definitions
const VENDOR_ROLES = [
  'VENDOR_OWNER',
  'VENDOR_MANAGER',
  'BRANCH_STAFF',
  'ADMIN',
  'SUPER_ADMIN',
  'DISTRICT_ADMIN',
];
const MANAGEMENT_ROLES = [
  'VENDOR_OWNER',
  'VENDOR_MANAGER',
  'ADMIN',
  'SUPER_ADMIN',
  'DISTRICT_ADMIN',
];

// 1. Service Offering Management
router.post(
  '/offerings',
  authenticate,
  requireActiveUser,
  requireRole(...MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.createOffering
);

router.get('/offerings/:id', generalRateLimiter, controller.getOffering);

// Availability query route (sub-resource & alias for API-SRV-02 availability query)
router.get('/offerings/:id/availability', generalRateLimiter, controller.getAvailability);

// 2. Weekly Availability Slots
router.post(
  '/offerings/:id/slots',
  authenticate,
  requireActiveUser,
  requireRole(...MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.createSlot
);

// 3. Service Bookings & Appointments
router.post(
  '/bookings',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.createBooking
);

router.get(
  '/bookings',
  authenticate,
  requireActiveUser,
  generalRateLimiter,
  controller.listBookings
);

router.patch(
  '/bookings/:id/status',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.updateBookingStatus
);

// 4. Custom Service Quotations
router.post(
  '/quotations',
  authenticate,
  requireActiveUser,
  requireRole(...VENDOR_ROLES),
  sensitiveActionRateLimiter,
  controller.createQuotation
);

router.post(
  '/quotations/:id/accept',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.acceptQuotation
);

module.exports = router;

