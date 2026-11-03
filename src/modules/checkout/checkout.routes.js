// =========================================================================
// WYNKIE — Checkout Express Routes (Part 6)
// Routes for checkout quotes, session creation, and stock reservations
// =========================================================================

const express = require('express');
const CheckoutController = require('./checkout.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new CheckoutController();

// 1. Checkout Quote calculation
router.post('/quote', authenticate, requireActiveUser, controller.getQuote);

// 2. Checkout Session creation with atomic reservations
router.post('/', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.createCheckout);
router.post('/create', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.createCheckout);

// 3. Retrieve Checkout Session
router.get('/:sessionToken', authenticate, requireActiveUser, controller.getSession);

module.exports = router;

