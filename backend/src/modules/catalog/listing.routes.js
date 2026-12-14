// =========================================================================
// ONE KEEP — Vendor Listing Routes
// =========================================================================

const express = require('express');
const { authenticate, optionalAuth } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireVendorScope,
  requireVendorPermission,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const ListingRepository = require('../../repositories/ListingRepository');
const ListingService = require('./listing.service');
const ListingController = require('./listing.controller');

function createListingRouter(listingController) {
  const router = express.Router();

  // Public listings browse (non-PUBLISHED queries require matching vendor scope or CORE_ADMIN)
  router.get('/', optionalAuth, (req, res, next) => listingController.getListings(req, res, next));
  router.get('/:listingId', optionalAuth, (req, res, next) => listingController.getById(req, res, next));

  const requireListingVendor = [
    authenticate,
    requireActiveUser,
    requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  ];

  // Vendor listing management
  router.post(
    '/draft',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:create'),
    (req, res, next) => listingController.saveDraft(req, res, next)
  );

  router.post(
    '/',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:create'),
    (req, res, next) => listingController.create(req, res, next)
  );

  router.patch(
    '/:listingId',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:create'),
    (req, res, next) => listingController.update(req, res, next)
  );

  router.patch(
    '/:listingId/versioned',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:create'),
    (req, res, next) => listingController.updateWithVersioning(req, res, next)
  );

  router.post(
    '/:listingId/branches',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:create'),
    (req, res, next) => listingController.associateBranches(req, res, next)
  );

  router.post(
    '/:listingId/variants',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:create'),
    (req, res, next) => listingController.createVariant(req, res, next)
  );

  router.patch(
    '/variants/:variantId/price',
    ...requireListingVendor,
    requireVendorPermission('vendor:price:update'),
    (req, res, next) => listingController.updatePricing(req, res, next)
  );

  router.put(
    '/variants/:variantId/branches/:branchId/price',
    ...requireListingVendor,
    requireVendorPermission('vendor:price:update'),
    (req, res, next) => listingController.setBranchPricing(req, res, next)
  );

  router.post(
    '/variants/:variantId/identifiers',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:create'),
    sensitiveActionRateLimiter,
    (req, res, next) => listingController.registerVariantIdentifier(req, res, next)
  );

  router.post(
    '/:listingId/attributes',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:create'),
    (req, res, next) => listingController.setAttributes(req, res, next)
  );

  router.get(
    '/:listingId/eligibility',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:create'),
    (req, res, next) => listingController.checkEligibility(req, res, next)
  );

  router.post(
    '/:listingId/publish',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:publish'),
    (req, res, next) => listingController.publish(req, res, next)
  );

  router.post(
    '/:listingId/pause',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:publish'),
    (req, res, next) => listingController.pause(req, res, next)
  );

  router.post(
    '/:listingId/resume',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:publish'),
    (req, res, next) => listingController.resume(req, res, next)
  );

  router.post(
    '/:listingId/archive',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:publish'),
    (req, res, next) => listingController.archive(req, res, next)
  );

  router.post(
    '/:listingId/reactivate',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:publish'),
    (req, res, next) => listingController.reactivate(req, res, next)
  );

  router.delete(
    '/:listingId',
    ...requireListingVendor,
    requireVendorPermission('vendor:listing:create'),
    (req, res, next) => listingController.remove(req, res, next)
  );

  return router;
}

const defaultController = new ListingController(new ListingService(new ListingRepository()));
const defaultRouter = createListingRouter(defaultController);
defaultRouter.createListingRouter = createListingRouter;

module.exports = defaultRouter;
