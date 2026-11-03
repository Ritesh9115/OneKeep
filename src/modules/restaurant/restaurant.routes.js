// =========================================================================
// WYNKIE — Restaurant Express Routes (MOD-09)
// =========================================================================

const express = require('express');
const RestaurantController = require('./restaurant.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new RestaurantController();

// Roles definitions
const STAFF_ROLES = [
  'VENDOR_OWNER',
  'VENDOR_MANAGER',
  'BRANCH_STAFF',
  'KITCHEN_STAFF',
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

// 1. Digital Menu Management
router.post(
  '/menus',
  authenticate,
  requireActiveUser,
  requireRole(...MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.createMenu
);
router.get('/menus', generalRateLimiter, controller.listMenus);
router.get('/menus/:id', generalRateLimiter, controller.getMenu);

// 2. Menu Item Management & Instant 86ing
router.post(
  '/menus/:id/items',
  authenticate,
  requireActiveUser,
  requireRole(...MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.addMenuItem
);
router.patch(
  '/items/:id/availability',
  authenticate,
  requireActiveUser,
  requireRole(...STAFF_ROLES),
  sensitiveActionRateLimiter,
  controller.updateItemAvailability
);

// 3. Modifiers & Options Management
router.post(
  ['/items/:id/modifiers', '/items/:id/modifier-groups'],
  authenticate,
  requireActiveUser,
  requireRole(...MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.addModifierGroup
);
router.post(
  '/modifiers/:id/options',
  authenticate,
  requireActiveUser,
  requireRole(...MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.addModifierOption
);
router.patch(
  '/modifiers/options/:optionId/availability',
  authenticate,
  requireActiveUser,
  requireRole(...STAFF_ROLES),
  sensitiveActionRateLimiter,
  controller.updateOptionAvailability
);

// 4. Kitchen Order Tickets (KOT) & Kitchen Display System (KDS)
router.post(
  '/orders/:suborderId/kot',
  authenticate,
  requireActiveUser,
  requireRole(...STAFF_ROLES),
  sensitiveActionRateLimiter,
  controller.generateKot
);
router.get(
  '/branches/:branchId/kots',
  authenticate,
  requireActiveUser,
  requireRole(...STAFF_ROLES),
  generalRateLimiter,
  controller.getKitchenDisplayFeed
);
router.patch(
  '/kots/:kotId/status',
  authenticate,
  requireActiveUser,
  requireRole(...STAFF_ROLES),
  sensitiveActionRateLimiter,
  controller.updateKotStatus
);

module.exports = router;

