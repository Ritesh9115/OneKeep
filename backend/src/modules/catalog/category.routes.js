// =========================================================================
// ONE KEEP — Category Routes
// =========================================================================

const express = require('express');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireRole } = require('../../middleware/auth/authorize');

const CategoryRepository = require('../../repositories/CategoryRepository');
const CategoryService = require('./category.service');
const CategoryController = require('./category.controller');

function createCategoryRouter(categoryController) {
  const router = express.Router();

  // Public category hierarchy browse
  router.get('/', (req, res, next) => categoryController.getTree(req, res, next));
  router.get('/:categoryId', (req, res, next) => categoryController.getById(req, res, next));

  // Category governance proposals and requests
  router.post(
    '/proposals',
    authenticate,
    requireRole('DISTRICT_ADMIN'),
    (req, res, next) => categoryController.propose(req, res, next)
  );

  router.post(
    '/proposals/:proposalId/approve',
    authenticate,
    requireRole('CORE_ADMIN'),
    (req, res, next) => categoryController.approveProposal(req, res, next)
  );

  router.post(
    '/requests',
    authenticate,
    (req, res, next) => categoryController.requestCategory(req, res, next)
  );

  router.post(
    '/merge',
    authenticate,
    requireRole('CORE_ADMIN'),
    (req, res, next) => categoryController.merge(req, res, next)
  );

  // Administrative category management (Core Admin)
  router.post(
    '/',
    authenticate,
    requireRole('CORE_ADMIN'),
    (req, res, next) => categoryController.create(req, res, next)
  );

  router.patch(
    '/:categoryId',
    authenticate,
    requireRole('CORE_ADMIN'),
    (req, res, next) => categoryController.update(req, res, next)
  );

  router.patch(
    '/:categoryId/disable',
    authenticate,
    requireRole('CORE_ADMIN'),
    (req, res, next) => categoryController.softDisable(req, res, next)
  );

  router.delete(
    '/:categoryId',
    authenticate,
    requireRole('CORE_ADMIN'),
    (req, res, next) => categoryController.delete(req, res, next)
  );

  router.post(
    '/:categoryId/attributes',
    authenticate,
    requireRole('CORE_ADMIN'),
    (req, res, next) => categoryController.addAttribute(req, res, next)
  );

  return router;
}

const defaultController = new CategoryController(new CategoryService(new CategoryRepository()));
const defaultRouter = createCategoryRouter(defaultController);
defaultRouter.createCategoryRouter = createCategoryRouter;

module.exports = defaultRouter;
