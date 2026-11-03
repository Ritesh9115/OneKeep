// =========================================================================
// WYNKIE — Shipment Express Routes (MOD-08)
// =========================================================================

const express = require('express');
const ShipmentController = require('./shipment.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new ShipmentController();

// 1. Create shipment for vendor order
router.post('/', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.createShipment);

// 2. Get shipment details
router.get('/:id', authenticate, requireActiveUser, controller.getShipment);

// 3. Generate / retrieve shipping label
router.get('/:id/label', authenticate, requireActiveUser, controller.getShipmentLabel);

module.exports = router;

