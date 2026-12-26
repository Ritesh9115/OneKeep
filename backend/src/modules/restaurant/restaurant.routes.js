// =========================================================================
// WYNKIE — Restaurant Express Routes (MOD-09)
// =========================================================================

const express = require('express');
const RestaurantController = require('./restaurant.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireVendorScope,
  requireVendorRole,
  requireBranchScope,
  requireVerticalCapability,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new RestaurantController();

const STAFF_ROLES = ['VENDOR_OWNER', 'VENDOR_MANAGER', 'VENDOR_STAFF', 'KITCHEN_STAFF'];
const MANAGEMENT_ROLES = ['VENDOR_OWNER', 'VENDOR_MANAGER'];

const requireRestaurantManage = [
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...MANAGEMENT_ROLES),
  requireVerticalCapability('FOOD_BEVERAGE'),
];

const requireRestaurantStaff = [
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole(...STAFF_ROLES),
  requireVerticalCapability('FOOD_BEVERAGE'),
];

// 1. Digital Menu Management
router.post(
  '/menus',
  ...requireRestaurantManage,
  sensitiveActionRateLimiter,
  controller.createMenu
);
router.get('/branches', generalRateLimiter, controller.listRestaurants);
router.get('/menus', generalRateLimiter, controller.listMenus);
router.get('/menus/:id', generalRateLimiter, controller.getMenu);
router.patch(
  '/menus/:id/status',
  ...requireRestaurantManage,
  sensitiveActionRateLimiter,
  controller.updateMenuStatus
);

// 2. Menu Item Management & Instant 86ing
router.post(
  '/menus/:id/items',
  ...requireRestaurantManage,
  sensitiveActionRateLimiter,
  controller.addMenuItem
);
router.patch(
  '/items/:id/availability',
  ...requireRestaurantStaff,
  sensitiveActionRateLimiter,
  controller.updateItemAvailability
);

// 3. Modifiers & Options Management
router.post(
  ['/items/:id/modifiers', '/items/:id/modifier-groups'],
  ...requireRestaurantManage,
  sensitiveActionRateLimiter,
  controller.addModifierGroup
);
router.post(
  '/modifiers/:id/options',
  ...requireRestaurantManage,
  sensitiveActionRateLimiter,
  controller.addModifierOption
);
router.patch(
  '/modifiers/options/:optionId/availability',
  ...requireRestaurantStaff,
  sensitiveActionRateLimiter,
  controller.updateOptionAvailability
);

// 4. Kitchen Order Tickets (KOT) & Kitchen Display System (KDS)
router.post(
  '/orders/:suborderId/kot',
  ...requireRestaurantStaff,
  sensitiveActionRateLimiter,
  controller.generateKot
);
router.get(
  '/branches/:branchId/kots',
  authenticate,
  requireActiveUser,
  requireBranchScope('branchId'),
  requireVendorRole(...STAFF_ROLES),
  requireVerticalCapability('FOOD_BEVERAGE'),
  generalRateLimiter,
  controller.getKitchenDisplayFeed
);
router.patch(
  '/kots/:kotId/status',
  ...requireRestaurantStaff,
  sensitiveActionRateLimiter,
  controller.updateKotStatus
);

module.exports = router;

