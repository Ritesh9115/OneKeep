// =========================================================================
// ONE KEEP — Search Fallback & Database Failure Regression Tests
// Verifies that database failures in normal mode return HTTP 503 DATABASE_UNAVAILABLE
// and NEVER silently return fake demo products with HTTP 200.
// Verifies that explicit DEMO_MODE=true returns clearly labeled demo fixtures.
// =========================================================================

const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const AiSearchService = require('../src/modules/search/ai-search.service');
const EmbeddingProvider = require('../src/infrastructure/ai/embedding-provider');
const { AppError } = require('../src/shared/errors/AppError');

describe('Search Fallback & Database Error Handling Regression Suite', () => {
  let prevDemoMode;

  beforeEach(() => {
    prevDemoMode = process.env.DEMO_MODE;
  });

  afterEach(() => {
    if (prevDemoMode === undefined) {
      delete process.env.DEMO_MODE;
    } else {
      process.env.DEMO_MODE = prevDemoMode;
    }
  });

  test('Normal Mode: Database connection failure throws HTTP 503 DATABASE_UNAVAILABLE and never returns demo items', async () => {
    process.env.DEMO_MODE = 'false';

    // Mock repos that simulate a database connection timeout / failure
    const failingListingRepo = {
      prisma: {
        vendorListing: {
          findMany: async () => {
            const err = new Error('Connection pool closed / P1001: Can\'t reach database server');
            err.code = 'P1001';
            throw err;
          },
          count: async () => 0,
        },
      },
    };

    const failingCategoryRepo = {
      prisma: {
        category: {
          findMany: async () => {
            const err = new Error('Connection terminated');
            throw err;
          },
        },
      },
    };

    const failingCatalogRepo = {
      prisma: {
        brand: {
          findMany: async () => [],
        },
      },
    };

    const embeddingProvider = new EmbeddingProvider({ isLiveProvider: false });

    const aiSearchService = new AiSearchService({
      listingRepo: failingListingRepo,
      categoryRepo: failingCategoryRepo,
      catalogRepo: failingCatalogRepo,
      embeddingProvider,
    });

    await assert.rejects(
      async () => {
        await aiSearchService.executeAiSearch({ query: 'organic milk' });
      },
      (err) => {
        assert.ok(err instanceof AppError, 'Error must be an instance of AppError');
        assert.equal(err.statusCode, 503, 'Must return HTTP 503 Service Unavailable');
        assert.equal(err.errorCode, 'DATABASE_UNAVAILABLE', 'Must use DATABASE_UNAVAILABLE error code');
        assert.ok(
          err.message.includes('Search service temporarily unavailable'),
          'Error message must clearly inform the client of service unavailability'
        );
        return true;
      }
    );
  });

  test('Normal Mode: Uninitialized database connection in AiSearchService throws HTTP 503', async () => {
    process.env.DEMO_MODE = 'false';

    const aiSearchService = new AiSearchService({
      listingRepo: {},
      categoryRepo: {},
      catalogRepo: {},
      embeddingProvider: new EmbeddingProvider({ isLiveProvider: false }),
    });

    await assert.rejects(
      async () => {
        await aiSearchService.executeAiSearch({ query: 'fresh apples' });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 503);
        assert.equal(err.errorCode, 'DATABASE_UNAVAILABLE');
        return true;
      }
    );
  });

  test('Normal Mode: Autocomplete throws HTTP 503 when database fails', async () => {
    process.env.DEMO_MODE = 'false';

    const failingCategoryRepo = {
      prisma: {
        category: {
          findMany: async () => {
            throw new Error('Database offline');
          },
        },
      },
    };

    const aiSearchService = new AiSearchService({
      listingRepo: { prisma: { vendorListing: { findMany: async () => [] } } },
      categoryRepo: failingCategoryRepo,
      catalogRepo: { prisma: { brand: { findMany: async () => [] } } },
      embeddingProvider: new EmbeddingProvider({ isLiveProvider: false }),
    });

    await assert.rejects(
      async () => {
        await aiSearchService.getAutocompleteSuggestions('mil');
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 503);
        assert.equal(err.errorCode, 'DATABASE_UNAVAILABLE');
        return true;
      }
    );
  });

  test('Explicit DEMO_MODE=true: Gracefully returns clearly labeled demo search results', async () => {
    process.env.DEMO_MODE = 'true';

    const aiSearchService = new AiSearchService({
      listingRepo: null,
      categoryRepo: null,
      catalogRepo: null,
      embeddingProvider: new EmbeddingProvider({ isLiveProvider: false }),
    });

    const result = await aiSearchService.executeAiSearch({ query: 'milk' });
    assert.ok(result, 'Result must exist');
    assert.equal(result.isDemo, true, 'Result must be flagged isDemo: true');
    assert.equal(result.isDemoFallback, true, 'Result must have isDemoFallback: true');
    assert.ok(Array.isArray(result.results), 'Results must be an array');
    assert.ok(result.results.length > 0, 'Demo products must be returned');

    // Every returned item must be labeled isDemo: true
    for (const item of result.results) {
      assert.equal(item.isDemo, true, 'Each demo item must be clearly marked isDemo: true');
    }
  });

  test('Explicit DEMO_MODE=true: Autocomplete returns clearly labeled demo suggestions', async () => {
    process.env.DEMO_MODE = 'true';

    const aiSearchService = new AiSearchService({
      listingRepo: null,
      categoryRepo: null,
      catalogRepo: null,
      embeddingProvider: new EmbeddingProvider({ isLiveProvider: false }),
    });

    const result = await aiSearchService.getAutocompleteSuggestions('cof');
    assert.ok(result, 'Result must exist');
    assert.equal(result.isDemo, true, 'Autocomplete response must be marked isDemo: true');
    assert.ok(Array.isArray(result.suggestions));
    for (const sugg of result.suggestions) {
      assert.equal(sugg.isDemo, true, 'Each suggestion must be labeled isDemo: true');
    }
  });

  test('Normal Mode with Live Database: Returns real database items with isDemo: false', async () => {
    process.env.DEMO_MODE = 'false';

    const mockListing = {
      id: 'listing-real-123',
      title: 'Artisan Sourdough Loaf',
      vendor: { id: 'v1', tradeName: 'Real Bakery', slug: 'real-bakery' },
      category: { id: 'c1', name: 'Bakery', slug: 'bakery' },
      variants: [{ id: 'var-1', sellingPrice: 150, isActive: true }],
      media: [],
    };

    const workingListingRepo = {
      prisma: {
        vendorListing: {
          findMany: async () => [mockListing],
          count: async () => 1,
        },
      },
    };

    const workingCategoryRepo = {
      prisma: {
        category: {
          findMany: async () => [{ id: 'c1', name: 'Bakery', isEnabled: true }],
        },
      },
    };

    const workingCatalogRepo = {
      prisma: {
        brand: {
          findMany: async () => [],
        },
      },
    };

    const aiSearchService = new AiSearchService({
      listingRepo: workingListingRepo,
      categoryRepo: workingCategoryRepo,
      catalogRepo: workingCatalogRepo,
      embeddingProvider: new EmbeddingProvider({ isLiveProvider: false }),
    });

    const result = await aiSearchService.executeAiSearch({ query: 'sourdough' });
    assert.ok(result);
    assert.equal(result.isDemo, false, 'Live database results must have isDemo: false');
    assert.equal(result.isDemoFallback, false);
    assert.equal(result.total, 1);
    assert.equal(result.results[0].id, 'listing-real-123');
  });
});
