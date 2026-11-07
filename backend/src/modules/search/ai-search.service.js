// =========================================================================
// ONE KEEP — AI Search & Autocomplete Service
// Natural language semantic search parsing, entity matching, and query logging
// =========================================================================

const EmbeddingProvider = require('../../infrastructure/ai/embedding-provider');
const { QueryUnderstandingService } = require('./query-understanding.service');
const HybridSearchRepository = require('../../repositories/HybridSearchRepository');
const { searchDemoProducts, DEMO_PRODUCTS, DEMO_SHOPS } = require('../../infrastructure/demo/demoData');
const { AppError, ERROR_CODES } = require('../../shared/errors/AppError');

class AiSearchService {
  /**
   * @param {Object} options
   * @param {import('../../repositories/ListingRepository')} options.listingRepo
   * @param {import('../../repositories/CategoryRepository')} options.categoryRepo
   * @param {import('../../repositories/CatalogRepository')} options.catalogRepo
   * @param {import('../../repositories/AiMetadataRepository')} options.aiMetadataRepo
   * @param {import('../../repositories/VectorSearchRepository')} [options.vectorSearchRepo]
   * @param {EmbeddingProvider} [options.embeddingProvider]
   * @param {QueryUnderstandingService} [options.queryUnderstandingService]
   * @param {HybridSearchRepository} [options.hybridSearchRepo]
   */
  constructor({
    listingRepo,
    categoryRepo,
    catalogRepo,
    aiMetadataRepo,
    vectorSearchRepo = null,
    embeddingProvider = null,
    queryUnderstandingService = null,
    hybridSearchRepo = null,
  }) {
    this.listingRepo = listingRepo;
    this.categoryRepo = categoryRepo;
    this.catalogRepo = catalogRepo;
    this.aiMetadataRepo = aiMetadataRepo;
    this.vectorSearchRepo = vectorSearchRepo;
    this.embeddingProvider = embeddingProvider || new EmbeddingProvider();
    this.queryUnderstanding = queryUnderstandingService || new QueryUnderstandingService();
    this.hybridSearchRepo = hybridSearchRepo || new HybridSearchRepository({
      prisma: this.listingRepo?.prisma,
      embeddingProvider: this.embeddingProvider,
    });
  }

  /**
   * Parse natural language search queries and execute filtered catalog search.
   */
  async executeAiSearch({
    query = '',
    category = null,
    userId = null,
    sessionId = null,
    latitude = null,
    longitude = null,
    minPrice = null,
    maxPrice = null,
    sortBy = 'relevance',
    inStockOnly = false,
    limit = 20,
    offset = 0,
    preferVector = false,
    useGenerative = false,
    useHybrid = false,
  }) {
    const rawSearch = (query || '').trim();
    const effectiveCategory = category && category !== 'all' ? category : null;
    const effectiveQuery = rawSearch || effectiveCategory || '';

    if (!effectiveQuery && !effectiveCategory) {
      return {
        query: '',
        parsedIntent: {},
        results: [],
        total: 0,
        isVectorSearch: false,
        isLiveEmbeddingProvider: this.embeddingProvider.isLiveProvider,
      };
    }

    const trimmed = effectiveQuery;

    // 1. Natural Language Intent & Multi-lingual Constraint Extraction
    const parsedIntent = await this.queryUnderstanding.parseQuery(trimmed, { useGenerative });
    const keywords = parsedIntent.normalizedKeywords || trimmed;

    // Check if DEMO_MODE is explicitly requested (strictly disabled in production)
    const isDemoMode = process.env.NODE_ENV !== 'production' && process.env.DEMO_MODE === 'true';

    let matchingCategories = [];
    let matchingBrands = [];
    let listings = [];
    let total = 0;
    let vectorResults = null;
    let queryEmbeddingResult = null;
    let hybridPipelineResult = null;
    let usedDemoFallback = false;

    if (!isDemoMode) {
      if (!this.categoryRepo?.prisma || !this.listingRepo?.prisma) {
        throw new AppError(
          'Search service temporarily unavailable: database connection not initialized',
          503,
          ERROR_CODES.DATABASE_UNAVAILABLE
        );
      }

      try {
        // 2. Search matched Categories and Brands
        [matchingCategories, matchingBrands] = await Promise.all([
          this.categoryRepo.prisma.category.findMany({
            where: {
              isEnabled: true,
              name: { contains: keywords, mode: 'insensitive' },
            },
            take: 3,
          }),
          this.catalogRepo.prisma.brand.findMany({
            where: {
              name: { contains: keywords, mode: 'insensitive' },
            },
            take: 3,
          }),
        ]);

        if (matchingCategories.length > 0 && !parsedIntent.detectedCategory) {
          parsedIntent.detectedCategory = matchingCategories[0].name;
        }
        if (matchingBrands.length > 0 && !parsedIntent.detectedBrand) {
          parsedIntent.detectedBrand = matchingBrands[0].name;
        }

        // 3. Vector Hybrid Search if enabled/requested
        if (this.vectorSearchRepo) {
          try {
            queryEmbeddingResult = await this.embeddingProvider.generateEmbedding(keywords, { taskType: 'RETRIEVAL_QUERY' });
            const hybrid = await this.vectorSearchRepo.hybridSearch({
              queryVector: queryEmbeddingResult.embedding,
              queryEmbedding: queryEmbeddingResult,
              provider: queryEmbeddingResult.provider,
              modelName: queryEmbeddingResult.modelName,
              modelVersion: queryEmbeddingResult.modelVersion,
              dimension: queryEmbeddingResult.dimension,
              queryText: keywords,
              categoryId: matchingCategories[0]?.id || null,
              maxPrice: parsedIntent.maxPrice ?? maxPrice,
              minPrice: parsedIntent.minPrice ?? minPrice,
              latitude,
              longitude,
              limit,
              offset,
            });
            if (hybrid && hybrid.results && hybrid.results.length > 0) {
              vectorResults = hybrid;
            }
          } catch (err) {
            // Safe fallback on missing table, provider failure, or space mismatch error
          }
        }

        // 4. Multi-Layer Hybrid Retrieval & RRF Fusion (Exact + Lexical + Vector)
        if (useHybrid && this.hybridSearchRepo) {
          try {
            hybridPipelineResult = await this.hybridSearchRepo.executeHybridSearch({
              query: trimmed,
              parsedIntent,
              queryEmbeddingResult,
              latitude,
              longitude,
              limit,
              offset,
              vectorSearchRepo: this.vectorSearchRepo,
            });
          } catch (err) {
            // Safe fallback
          }
        }

        // 5. Structured & Token Match fallback / baseline
        const tokens = keywords.split(/\s+/).filter(Boolean);
        const orClauses = [
          { title: { contains: keywords, mode: 'insensitive' } },
          { description: { contains: keywords, mode: 'insensitive' } },
          ...tokens.map((token) => ({ title: { contains: token, mode: 'insensitive' } })),
        ];
        if (parsedIntent.synonyms && parsedIntent.synonyms.length > 0) {
          for (const syn of parsedIntent.synonyms) {
            orClauses.push({ title: { contains: syn, mode: 'insensitive' } });
          }
        }

        const listingWhere = {
          listingStatus: 'PUBLISHED',
          OR: orClauses,
        };

        if (matchingCategories.length > 0) {
          listingWhere.OR.push({ categoryId: { in: matchingCategories.map((c) => c.id) } });
        }

        const effectiveMinPrice = parsedIntent.minPrice ?? minPrice;
        const effectiveMaxPrice = parsedIntent.maxPrice ?? maxPrice;
        if (effectiveMaxPrice != null || effectiveMinPrice != null) {
          listingWhere.variants = {
            some: {
              isActive: true,
              ...(effectiveMaxPrice != null ? { sellingPrice: { lte: effectiveMaxPrice } } : {}),
              ...(effectiveMinPrice != null ? { sellingPrice: { gte: effectiveMinPrice } } : {}),
            },
          };
        }

        [listings, total] = await Promise.all([
          this.listingRepo.prisma.vendorListing.findMany({
            where: listingWhere,
            take: parseInt(limit, 10),
            skip: parseInt(offset, 10),
            orderBy: { createdAt: 'desc' },
            include: {
              vendor: { select: { id: true, tradeName: true, slug: true } },
              category: { select: { id: true, name: true, slug: true } },
              variants: { where: { isActive: true } },
              media: {
                include: { mediaAsset: true },
                orderBy: { displayOrder: 'asc' },
              },
            },
          }),
          this.listingRepo.prisma.vendorListing.count({ where: listingWhere }),
        ]);
      } catch (dbErr) {
        // In normal mode: NEVER substitute demo inventory for actual inventory!
        // Return 503 DATABASE_UNAVAILABLE so clients know the database is unavailable
        throw new AppError(
          'Search service temporarily unavailable due to database connectivity issue',
          503,
          ERROR_CODES.DATABASE_UNAVAILABLE,
          { originalError: dbErr.message }
        );
      }
    } else {
      // Explicit DEMO_MODE=true: allow clearly labelled demo search results
      const demo = searchDemoProducts({
        query: rawSearch,
        category: effectiveCategory || 'all',
        minPrice: parsedIntent.minPrice ?? minPrice,
        maxPrice: parsedIntent.maxPrice ?? maxPrice,
        inStockOnly,
        sortBy,
        limit,
        offset,
      });
      listings = (demo.results || []).map((r) => ({ ...r, isDemo: true }));
      total = demo.total;
      usedDemoFallback = true;
    }

    // Determine final candidate set based on query options
    let finalResults = listings;
    let finalTotal = total;

    if (!usedDemoFallback) {
      if (hybridPipelineResult && hybridPipelineResult.results.length > 0) {
        finalResults = hybridPipelineResult.results;
        finalTotal = hybridPipelineResult.total;
      } else if (vectorResults && preferVector) {
        finalResults = vectorResults.results;
        finalTotal = vectorResults.total;
      }
    }

    // 6. Log AI search query for continuous training & analytics (non-blocking)
    if (!usedDemoFallback && this.aiMetadataRepo && typeof this.aiMetadataRepo.logSearchQuery === 'function') {
      try {
        await this.aiMetadataRepo.logSearchQuery({
          userId,
          sessionId,
          rawQuery: trimmed,
          normalizedQuery: keywords.toLowerCase(),
          extractedEntitiesJson: {
            maxPrice: parsedIntent.maxPrice ?? maxPrice,
            minPrice: parsedIntent.minPrice ?? minPrice,
            detectedCategory: parsedIntent.detectedCategory,
            detectedBrand: parsedIntent.detectedBrand,
            language: parsedIntent.language,
            isVectorSearch: Boolean(vectorResults),
            isHybridSearch: Boolean(hybridPipelineResult),
            modelName: queryEmbeddingResult?.modelName || null,
          },
          searchFilterParamsJson: {
            latitude,
            longitude,
            limit,
            offset,
          },
          resultCount: finalTotal,
          returnedEntityIdsJson: finalResults.slice(0, 10).map((l) => l.id || l.listingId),
        });
      } catch (_) {
        // Logging non-blocking
      }
    }

    return {
      query: trimmed,
      parsedIntent,
      matchedCategories: matchingCategories.length > 0 ? matchingCategories : (effectiveCategory ? [{ id: `cat-${effectiveCategory}`, name: effectiveCategory, slug: effectiveCategory }] : []),
      matchedBrands: matchingBrands,
      results: finalResults,
      total: finalTotal,
      isVectorSearch: Boolean(vectorResults),
      isHybridSearch: Boolean(hybridPipelineResult),
      pipelineDiagnostics: hybridPipelineResult?.pipelineDiagnostics || null,
      embeddingModel: queryEmbeddingResult?.modelName || this.embeddingProvider.modelName,
      embeddingVersion: queryEmbeddingResult?.modelVersion || this.embeddingProvider.version,
      isLiveEmbeddingProvider: this.embeddingProvider.isLiveProvider,
      isDemo: usedDemoFallback,
      isDemoFallback: usedDemoFallback,
    };
  }

  /**
   * Fast prefix and fuzzy autocomplete across categories, brands, and listings.
   */
  async getAutocompleteSuggestions(prefix, { limit = 8 } = {}) {
    if (!prefix || prefix.trim().length === 0) {
      return { suggestions: [] };
    }

    const clean = prefix.trim();

    const isDemoMode = process.env.NODE_ENV !== 'production' && process.env.DEMO_MODE === 'true';

    if (!isDemoMode) {
      if (!this.categoryRepo?.prisma || !this.listingRepo?.prisma) {
        throw new AppError(
          'Autocomplete service temporarily unavailable: database connection not initialized',
          503,
          ERROR_CODES.DATABASE_UNAVAILABLE
        );
      }

      try {
        const [categories, brands, listings] = await Promise.all([
          this.categoryRepo.prisma.category.findMany({
            where: {
              isEnabled: true,
              name: { contains: clean, mode: 'insensitive' },
            },
            take: 3,
            select: { id: true, name: true, slug: true, verticalType: true },
          }),
          this.catalogRepo.prisma.brand.findMany({
            where: {
              name: { contains: clean, mode: 'insensitive' },
            },
            take: 3,
            select: { id: true, name: true, slug: true },
          }),
          this.listingRepo.prisma.vendorListing.findMany({
            where: {
              listingStatus: 'PUBLISHED',
              title: { contains: clean, mode: 'insensitive' },
            },
            take: 4,
            select: { id: true, title: true, vendor: { select: { tradeName: true } } },
          }),
        ]);

        const suggestions = [
          ...categories.map((c) => ({ type: 'CATEGORY', label: c.name, id: c.id, slug: c.slug })),
          ...brands.map((b) => ({ type: 'BRAND', label: b.name, id: b.id, slug: b.slug })),
          ...listings.map((l) => ({ type: 'LISTING', label: l.title, id: l.id, subtitle: l.vendor ? l.vendor.tradeName : null })),
        ].slice(0, limit);

        return {
          suggestions,
          categories,
          brands,
          listings,
        };
      } catch (dbErr) {
        throw new AppError(
          'Autocomplete service temporarily unavailable due to database connectivity issue',
          503,
          ERROR_CODES.DATABASE_UNAVAILABLE,
          { originalError: dbErr.message }
        );
      }
    }

    // Explicit DEMO_MODE=true: clearly labeled demo autocomplete suggestions
    const matchingProds = DEMO_PRODUCTS.filter(
      (p) => p.title.toLowerCase().includes(clean.toLowerCase()) || (p.tags || []).some((t) => t.includes(clean.toLowerCase()))
    ).slice(0, 4);

    const matchingShops = DEMO_SHOPS.filter(
      (s) => s.name.toLowerCase().includes(clean.toLowerCase()) || s.category.toLowerCase().includes(clean.toLowerCase())
    ).slice(0, 2);

    const suggestions = [
      ...matchingShops.map((s) => ({ type: 'VENDOR', label: s.name, id: s.id, subtitle: s.category, isDemo: true })),
      ...matchingProds.map((p) => ({ type: 'LISTING', label: p.title, id: p.id, subtitle: p.vendor?.name, isDemo: true })),
    ].slice(0, limit);

    return {
      suggestions,
      categories: [],
      brands: [],
      listings: matchingProds.map((p) => ({ ...p, isDemo: true })),
      isDemo: true,
    };
  }
}

module.exports = AiSearchService;
