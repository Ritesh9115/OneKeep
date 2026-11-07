// =========================================================================
// ONE KEEP — Geospatial Discovery Routes
// =========================================================================

const express = require('express');

const SpatialRepository = require('../../repositories/SpatialRepository');
const ListingRepository = require('../../repositories/ListingRepository');
const DiscoveryService = require('./discovery.service');
const DiscoveryController = require('./discovery.controller');

const { validateRequest } = require('../../middleware/validation/validate');
const { nearbyBranchesQuerySchema } = require('./search.validation');

function createDiscoveryRouter(discoveryController) {
  const router = express.Router();

  // Public discovery endpoints
  router.get('/branches/nearby', validateRequest({ query: nearbyBranchesQuerySchema }), (req, res, next) => discoveryController.getNearbyBranches(req, res, next));
  router.get('/listings/nearby', (req, res, next) => discoveryController.getNearbyListings(req, res, next));
  router.get('/coverage', (req, res, next) => discoveryController.checkCoverage(req, res, next));

  return router;
}

const defaultController = new DiscoveryController(new DiscoveryService(new SpatialRepository(), new ListingRepository()));
const defaultRouter = createDiscoveryRouter(defaultController);
defaultRouter.createDiscoveryRouter = createDiscoveryRouter;

module.exports = defaultRouter;
