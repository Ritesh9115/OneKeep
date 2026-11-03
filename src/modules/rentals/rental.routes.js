// =========================================================================
// WYNKIE — Equipment & Vehicle Rentals Express Routes (MOD-10)
// =========================================================================

const express = require('express');
const RentalController = require('./rental.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new RentalController();

// Roles definitions
const VENDOR_STAFF_ROLES = [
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

// 1. Rental Offering Management
router.post(
  '/offerings',
  authenticate,
  requireActiveUser,
  requireRole(...MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.createOffering
);

router.get('/offerings/:id', generalRateLimiter, controller.getOffering);

// 2. Serialized Rental Assets
router.post(
  '/offerings/:id/assets',
  authenticate,
  requireActiveUser,
  requireRole(...MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.registerAsset
);

// 3. Rental Calendar Availability
router.get('/offerings/:id/availability', generalRateLimiter, controller.getAvailability);

// 4. Rental Reservations & Bookings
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

// 5. Pre-Handover & Post-Return Inspections
router.post(
  '/bookings/:id/inspections',
  authenticate,
  requireActiveUser,
  requireRole(...VENDOR_STAFF_ROLES),
  sensitiveActionRateLimiter,
  controller.recordInspection
);

// 6. Security Deposit Escrow Settlement
router.post(
  '/deposits/:id/settle',
  authenticate,
  requireActiveUser,
  requireRole(...MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.settleDeposit
);

module.exports = router;

