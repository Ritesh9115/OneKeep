// =========================================================================
// WYNKIE — Equipment & Vehicle Rentals Express Routes (MOD-10)
// =========================================================================

const express = require('express');
const RentalController = require('./rental.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireVendorScope,
  requireVendorRole,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new RentalController();

const VENDOR_STAFF_ROLES = ['VENDOR_OWNER', 'VENDOR_MANAGER', 'VENDOR_STAFF'];
const MANAGEMENT_ROLES = ['VENDOR_OWNER', 'VENDOR_MANAGER'];

// 1. Rental Offering Management
router.post(
  '/offerings',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.createOffering
);

router.get('/offerings/:id', generalRateLimiter, controller.getOffering);

// 2. Serialized Rental Assets
router.post(
  '/offerings/:id/assets',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...MANAGEMENT_ROLES),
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
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...VENDOR_STAFF_ROLES),
  sensitiveActionRateLimiter,
  controller.recordInspection
);

// 6. Security Deposit Escrow Settlement
router.post(
  '/deposits/:id/settle',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.settleDeposit
);

module.exports = router;

