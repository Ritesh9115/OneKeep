// =========================================================================
// ONE KEEP — AI Search Routes
// =========================================================================

const express = require('express');

const ListingRepository = require('../../repositories/ListingRepository');
const CategoryRepository = require('../../repositories/CategoryRepository');
const CatalogRepository = require('../../repositories/CatalogRepository');
const AiMetadataRepository = require('../../repositories/AiMetadataRepository');
const VectorSearchRepository = require('../../repositories/VectorSearchRepository');
const AiSearchService = require('./ai-search.service');
const AiSearchController = require('./ai-search.controller');

const { validateRequest } = require('../../middleware/validation/validate');
const { searchRateLimiter, aiExpensiveSearchRateLimiter } = require('../../middleware/rate-limit/rateLimiter');
const { searchQuerySchema, autocompleteQuerySchema } = require('./search.validation');

function createAiSearchRouter(aiSearchController) {
  const router = express.Router();

  // Apply search rate limiting
  router.use(searchRateLimiter);

  // Stricter rate limit for expensive semantic/generative AI queries
  const expensiveAiGuard = (req, res, next) => {
    const { preferVector, useGenerative } = req.query || {};
    if (preferVector === true || preferVector === 'true' || useGenerative === true || useGenerative === 'true') {
      return aiExpensiveSearchRateLimiter(req, res, next);
    }
    return next();
  };

  // GET /api/v1/search - Semantic natural language catalog search
  router.get(
    '/',
    validateRequest({ query: searchQuerySchema }),
    expensiveAiGuard,
    (req, res, next) => aiSearchController.search(req, res, next)
  );

  // GET /api/v1/search/autocomplete - Prefix typeahead autocomplete
  router.get(
    '/autocomplete',
    validateRequest({ query: autocompleteQuerySchema }),
    (req, res, next) => aiSearchController.autocomplete(req, res, next)
  );

  return router;
}

const defaultAiSearchService = new AiSearchService({
  listingRepo: new ListingRepository(),
  categoryRepo: new CategoryRepository(),
  catalogRepo: new CatalogRepository(),
  aiMetadataRepo: new AiMetadataRepository(),
  vectorSearchRepo: new VectorSearchRepository(),
});
const defaultController = new AiSearchController(defaultAiSearchService);
const defaultRouter = createAiSearchRouter(defaultController);
defaultRouter.createAiSearchRouter = createAiSearchRouter;

module.exports = defaultRouter;
