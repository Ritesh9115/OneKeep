// =========================================================================
// WYNKIE — Service Appointments Express Routes (MOD-10)
// =========================================================================

const express = require('express');
const ServiceController = require('./service.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireVendorScope,
  requireVendorRole,
  requireVerticalCapability,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new ServiceController();

const VENDOR_ROLES = ['VENDOR_OWNER', 'VENDOR_MANAGER', 'VENDOR_STAFF'];
const MANAGEMENT_ROLES = ['VENDOR_OWNER', 'VENDOR_MANAGER'];

// 1. Service Offering Management & Discovery
router.get('/offerings', generalRateLimiter, controller.listOfferings);

router.post(
  '/offerings',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...MANAGEMENT_ROLES),
  requireVerticalCapability('SERVICE'),
  sensitiveActionRateLimiter,
  controller.createOffering
);

router.patch(
  '/offerings/:id',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...MANAGEMENT_ROLES),
  requireVerticalCapability('SERVICE'),
  sensitiveActionRateLimiter,
  controller.updateOffering
);

router.get('/offerings/:id', generalRateLimiter, controller.getOffering);

// Availability query route (sub-resource & alias for API-SRV-02 availability query)
router.get('/offerings/:id/availability', generalRateLimiter, controller.getAvailability);

// 2. Weekly Availability Slots
router.post(
  '/offerings/:id/slots',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...MANAGEMENT_ROLES),
  requireVerticalCapability('SERVICE'),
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
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...VENDOR_ROLES),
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

