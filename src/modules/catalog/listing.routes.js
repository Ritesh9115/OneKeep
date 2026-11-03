// =========================================================================
// ONE KEEP — Vendor Listing Routes
// =========================================================================

const express = require('express');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireVendorScope } = require('../../middleware/auth/authorize');

const ListingRepository = require('../../repositories/ListingRepository');
const ListingService = require('./listing.service');
const ListingController = require('./listing.controller');

function createListingRouter(listingController) {
  const router = express.Router();

  // Public listings browse
  router.get('/', (req, res, next) => listingController.getListings(req, res, next));
  router.get('/:listingId', (req, res, next) => listingController.getById(req, res, next));

  // Vendor listing management
  router.post(
    '/draft',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.saveDraft(req, res, next)
  );

  router.post(
    '/',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.create(req, res, next)
  );

  router.patch(
    '/:listingId',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.update(req, res, next)
  );

  router.patch(
    '/:listingId/versioned',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.updateWithVersioning(req, res, next)
  );

  router.post(
    '/:listingId/branches',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.associateBranches(req, res, next)
  );

  router.post(
    '/:listingId/variants',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.createVariant(req, res, next)
  );

  router.patch(
    '/variants/:variantId/price',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.updatePricing(req, res, next)
  );

  router.put(
    '/variants/:variantId/branches/:branchId/price',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.setBranchPricing(req, res, next)
  );

  router.post(
    '/:listingId/attributes',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.setAttributes(req, res, next)
  );

  router.get(
    '/:listingId/eligibility',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.checkEligibility(req, res, next)
  );

  router.post(
    '/:listingId/publish',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.publish(req, res, next)
  );

  router.post(
    '/:listingId/pause',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.pause(req, res, next)
  );

  router.post(
    '/:listingId/resume',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.resume(req, res, next)
  );

  router.post(
    '/:listingId/archive',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.archive(req, res, next)
  );

  router.post(
    '/:listingId/reactivate',
    authenticate,
    requireActiveUser,
    (req, res, next) => listingController.reactivate(req, res, next)
  );

  return router;
}

const defaultController = new ListingController(new ListingService(new ListingRepository()));
const defaultRouter = createListingRouter(defaultController);
defaultRouter.createListingRouter = createListingRouter;

module.exports = defaultRouter;
