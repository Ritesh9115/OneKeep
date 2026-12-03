// =========================================================================
// ONE KEEP — Canonical Catalog Routes
// =========================================================================

const express = require('express');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireRole } = require('../../middleware/auth/authorize');

const CatalogRepository = require('../../repositories/CatalogRepository');
const CatalogService = require('./catalog.service');
const CatalogController = require('./catalog.controller');

function createCatalogRouter(catalogController) {
  const router = express.Router();

  // Public Brands Browse
  router.get('/brands', (req, res, next) => catalogController.getBrands(req, res, next));
  router.get('/brands/:brandId', (req, res, next) => catalogController.getBrandById(req, res, next));

  // Admin Brand Creation (Core Admin)
  router.post(
    '/brands',
    authenticate,
    requireRole('CORE_ADMIN'),
    (req, res, next) => catalogController.createBrand(req, res, next)
  );

  // Public Canonical Products Browse & Barcode Lookup
  router.get('/products', (req, res, next) => catalogController.getProducts(req, res, next));
  router.get('/products/:productId', (req, res, next) => catalogController.getProductById(req, res, next));
  router.get('/barcode/:barcode', (req, res, next) => catalogController.lookupByBarcode(req, res, next));

  // Admin Canonical Products & Variants Curating (Core Admin)
  router.post(
    '/products',
    authenticate,
    requireRole('CORE_ADMIN'),
    (req, res, next) => catalogController.createProduct(req, res, next)
  );

  router.post(
    '/products/:productId/variants',
    authenticate,
    requireRole('CORE_ADMIN'),
    (req, res, next) => catalogController.createVariant(req, res, next)
  );

  router.post(
    '/identifiers',
    authenticate,
    requireRole('CORE_ADMIN'),
    (req, res, next) => catalogController.addIdentifier(req, res, next)
  );

  return router;
}

const defaultController = new CatalogController(new CatalogService(new CatalogRepository()));
const defaultRouter = createCatalogRouter(defaultController);
defaultRouter.createCatalogRouter = createCatalogRouter;

module.exports = defaultRouter;
