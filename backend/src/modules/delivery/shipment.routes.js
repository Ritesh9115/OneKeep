// =========================================================================
// WYNKIE — Shipment Express Routes (MOD-08)
// =========================================================================

const express = require('express');
const ShipmentController = require('./shipment.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireVendorScope,
  requireVendorRole,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new ShipmentController();

const requireShipmentAccess = [
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER', 'VENDOR_STAFF'),
];

// 1. Create shipment for vendor order
router.post('/', ...requireShipmentAccess, sensitiveActionRateLimiter, controller.createShipment);

// 2. Get shipment details
router.get('/:id', ...requireShipmentAccess, controller.getShipment);

// 3. Generate / retrieve shipping label
router.get('/:id/label', ...requireShipmentAccess, controller.getShipmentLabel);

module.exports = router;

