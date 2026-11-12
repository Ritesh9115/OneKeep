// =========================================================================
// WYNKIE — Cart Express Routes (Part 6)
// Personal cart, guest cart with cryptographic tokens, line items,
// and login cart merge routes
// =========================================================================

const express = require('express');
const CartController = require('./cart.controller');
const { optionalAuth, authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new CartController();

// 1. Core Cart Endpoints (Supports both Authenticated users & Guest tokens)
router.get('/', optionalAuth, controller.getCart);
router.post('/items', optionalAuth, controller.addItem);
router.patch('/items/:itemId', optionalAuth, controller.updateQuantity);
router.delete('/items/:itemId', optionalAuth, controller.removeItem);
router.delete('/', optionalAuth, controller.clearCart);
router.post('/coupon', optionalAuth, controller.applyCoupon);
router.delete('/coupon', optionalAuth, controller.removeCoupon);

// 2. Cart Merge Endpoints (Authenticated User only)
router.get('/merge-preview', authenticate, requireActiveUser, controller.getMergePreview);
router.post('/merge', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.executeMerge);

module.exports = router;

