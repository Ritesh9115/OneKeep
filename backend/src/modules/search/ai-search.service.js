// =========================================================================
// ONE KEEP — AI Search & Autocomplete Service
// Natural language semantic search parsing, entity matching, and query logging
// =========================================================================

const EmbeddingProvider = require('../../infrastructure/ai/embedding-provider');
const { QueryUnderstandingService } = require('./query-understanding.service');
const HybridSearchRepository = require('../../repositories/HybridSearchRepository');
const { searchDemoProducts, DEMO_PRODUCTS, DEMO_SHOPS } = require('../../infrastructure/demo/demoData');
const { AppError, ERROR_CODES } = require('../../shared/errors/AppError');
const {
  hydrateListing,
  fetchListingReviewStatsMap,
} = require('../../shared/utils/listingHydrator');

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
    radiusKm = null,
    minPrice = null,
    maxPrice = null,
    minRating = null,
    sortBy = 'relevance',
    inStockOnly = false,
    limit = 20,
    offset = 0,
    preferVector = false,
    useGenerative = false,
    useHybrid = true,
  }) {
    const rawSearch = (query || '').trim();
    const effectiveCategory = category && category !== 'all' ? category.trim() : null;
    const isAllBrowse = !rawSearch && (!effectiveCategory || category === 'all');
    const effectiveQuery = rawSearch || effectiveCategory || '';

    // 1. Natural Language Intent & Multi-lingual Constraint Extraction
    const trimmed = effectiveQuery;
    const parsedIntent = trimmed
      ? await this.queryUnderstanding.parseQuery(trimmed, { useGenerative })
      : {};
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
        if (effectiveCategory) {
          const catSlugOrName = effectiveCategory.toLowerCase();
          [matchingCategories, matchingBrands] = await Promise.all([
            this.categoryRepo.prisma.category.findMany({
              where: {
                isEnabled: true,
                OR: [
                  { slug: { contains: catSlugOrName, mode: 'insensitive' } },
                  { name: { contains: effectiveCategory, mode: 'insensitive' } },
                ],
              },
              take: 5,
            }),
            rawSearch
              ? this.catalogRepo.prisma.brand.findMany({
                  where: { name: { contains: keywords, mode: 'insensitive' } },
                  take: 3,
                })
              : Promise.resolve([]),
          ]);
        } else if (keywords) {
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
        }

        if (matchingCategories.length > 0 && !parsedIntent.detectedCategory) {
          parsedIntent.detectedCategory = matchingCategories[0].name;
        } else if (parsedIntent.detectedCategory && !effectiveCategory) {
          // Validate LLM-proposed category against authoritative Category table
          const validatedCat = await this.categoryRepo.prisma.category.findMany({
            where: {
              isEnabled: true,
              OR: [
                { slug: { equals: parsedIntent.detectedCategory.toLowerCase(), mode: 'insensitive' } },
                { name: { equals: parsedIntent.detectedCategory, mode: 'insensitive' } },
              ],
            },
            take: 1,
          }).catch(() => []);
          if (validatedCat.length > 0) {
            matchingCategories = validatedCat;
            parsedIntent.detectedCategory = validatedCat[0].name;
          } else {
            parsedIntent.detectedCategory = null;
          }
        }
        if (matchingBrands.length > 0 && !parsedIntent.detectedBrand) {
          parsedIntent.detectedBrand = matchingBrands[0].name;
        }

        // 3. Query Embedding Generation & Vector/Hybrid Search
        let providerDegraded = false;
        if (!isAllBrowse && keywords && !parsedIntent.isIdentifierQuery && this.vectorSearchRepo) {
          try {
            queryEmbeddingResult = await this.embeddingProvider.generateEmbedding(keywords, { taskType: 'RETRIEVAL_QUERY' });
            if (this.embeddingProvider.isLiveProvider && queryEmbeddingResult?.isLiveProvider === false) {
              providerDegraded = true;
            }
          } catch (_) {
            providerDegraded = true;
          }
        }

        // When useHybrid is active, executeHybridSearch coordinates Exact + Lexical + Vector + PostGIS + RRF.
        // Only run standalone vectorSearchRepo.hybridSearch when useHybrid is explicitly disabled.
        if (!isAllBrowse && !useHybrid && queryEmbeddingResult && this.vectorSearchRepo) {
          try {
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
              ...(radiusKm ? { radiusKm } : {}),
              limit,
              offset,
            });
            if (hybrid && hybrid.results && hybrid.results.length > 0) {
              vectorResults = hybrid;
            }
          } catch (err) {
            providerDegraded = true;
          }
        }

        // 4. Multi-Layer Hybrid Retrieval & RRF Fusion (Exact + Lexical + Vector)
        if (!isAllBrowse && useHybrid && this.hybridSearchRepo) {
          try {
            hybridPipelineResult = await this.hybridSearchRepo.executeHybridSearch({
              query: trimmed,
              parsedIntent: {
                ...parsedIntent,
                minPrice: parsedIntent.minPrice ?? minPrice,
                maxPrice: parsedIntent.maxPrice ?? maxPrice,
              },
              queryEmbeddingResult,
              categoryId: effectiveCategory ? (matchingCategories[0]?.id || null) : null,
              inStockOnly,
              latitude,
              longitude,
              ...(radiusKm ? { radiusKm } : {}),
              limit,
              offset,
              vectorSearchRepo: this.vectorSearchRepo,
            });
          } catch (err) {
            // Safe fallback
          }
        }

        // 5. Structured & Token Match fallback / baseline
        const listingWhere = {
          listingStatus: 'PUBLISHED',
          vendor: { status: 'ACTIVE' },
        };

        if (rawSearch) {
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
          if (matchingCategories.length > 0 && !effectiveCategory) {
            orClauses.push({ categoryId: { in: matchingCategories.map((c) => c.id) } });
          }
          listingWhere.OR = orClauses;
        }

        if (effectiveCategory && matchingCategories.length > 0) {
          listingWhere.categoryId = matchingCategories.length === 1
            ? matchingCategories[0].id
            : { in: matchingCategories.map((c) => c.id) };
        } else if (effectiveCategory && !rawSearch) {
          listingWhere.OR = [
            { title: { contains: effectiveCategory, mode: 'insensitive' } },
            { description: { contains: effectiveCategory, mode: 'insensitive' } },
          ];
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
              vendor: {
                select: {
                  id: true,
                  tradeName: true,
                  slug: true,
                  isVerified: true,
                  verificationStatus: true,
                  logoMedia: true,
                  branches: {
                    where: { isActive: true },
                    take: 2,
                    orderBy: { createdAt: 'asc' },
                  },
                },
              },
              category: { select: { id: true, name: true, slug: true, verticalType: true } },
              variants: {
                where: { isActive: true },
                include: {
                  inventoryBalances: {
                    include: {
                      branch: {
                        select: { id: true, name: true, city: true, isActive: true, isTemporarilyClosed: true },
                      },
                    },
                  },
                },
              },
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

      // Enrich sparse vector/hybrid results with full variant/media details if missing
      const needsEnrichmentIds = finalResults
        .filter((r) => !Array.isArray(r.variants) || !Array.isArray(r.media))
        .map((r) => r.id || r.listingId)
        .filter((id) => typeof id === 'string' && id.length > 0);

      if (needsEnrichmentIds.length > 0 && this.listingRepo?.prisma?.vendorListing?.findMany) {
        try {
          const fullRows = await this.listingRepo.prisma.vendorListing.findMany({
            where: { id: { in: needsEnrichmentIds } },
            include: {
              vendor: {
                select: {
                  id: true,
                  tradeName: true,
                  slug: true,
                  isVerified: true,
                  verificationStatus: true,
                  logoMedia: true,
                  branches: {
                    where: { isActive: true },
                    take: 2,
                    orderBy: { createdAt: 'asc' },
                  },
                },
              },
              category: { select: { id: true, name: true, slug: true, verticalType: true } },
              variants: {
                where: { isActive: true },
                include: {
                  inventoryBalances: {
                    include: {
                      branch: {
                        select: { id: true, name: true, city: true, isActive: true, isTemporarilyClosed: true },
                      },
                    },
                  },
                },
              },
              media: {
                include: { mediaAsset: true },
                orderBy: { displayOrder: 'asc' },
              },
            },
          });
          const fullMap = new Map(fullRows.map((row) => [row.id, row]));
          finalResults = finalResults.map((row) => {
            const full = fullMap.get(row.id || row.listingId);
            return full ? { ...full, ...row, variants: full.variants, media: full.media, vendor: full.vendor, category: full.category } : row;
          });
        } catch {
          // Non-fatal in minimal test mocks
        }
      }

      const reviewStatsMap = await fetchListingReviewStatsMap(
        this.listingRepo?.prisma,
        finalResults.map((r) => r.id || r.listingId)
      );

      finalResults = finalResults.map((r) =>
        hydrateListing(r, {
          reviewStats: reviewStatsMap.get(r.id || r.listingId) || null,
        })
      );

      if (inStockOnly) {
        finalResults = finalResults.filter((item) => item.inStock);
        finalTotal = finalResults.length;
      }

      const authMinPrice = parsedIntent.minPrice ?? minPrice;
      const authMaxPrice = parsedIntent.maxPrice ?? maxPrice;
      if (authMinPrice != null || authMaxPrice != null) {
        finalResults = finalResults.filter((item) => {
          const p = item.price ?? item.minSellingPrice;
          if (p == null) return true;
          if (authMinPrice != null && p < Number(authMinPrice)) return false;
          if (authMaxPrice != null && p > Number(authMaxPrice)) return false;
          return true;
        });
        finalTotal = finalResults.length;
      }

      if (minRating != null && Number(minRating) > 0) {
        const minR = Number(minRating);
        finalResults = finalResults.filter((item) => item.rating != null && item.rating >= minR);
        finalTotal = finalResults.length;
      }

      if (sortBy === 'price_asc') {
        finalResults.sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
      } else if (sortBy === 'price_desc') {
        finalResults.sort((a, b) => (b.price ?? 0) - (a.price ?? 0));
      } else if (sortBy === 'rating') {
        finalResults.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
      } else if (sortBy === 'newest') {
        finalResults.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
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
      isVectorSearch: Boolean(vectorResults || (hybridPipelineResult?.pipelineDiagnostics?.semanticCandidatesCount > 0)),
      isHybridSearch: Boolean(hybridPipelineResult),
      pipelineDiagnostics: hybridPipelineResult?.pipelineDiagnostics || null,
      embeddingModel: queryEmbeddingResult?.modelName || this.embeddingProvider.modelName,
      embeddingVersion: queryEmbeddingResult?.modelVersion || this.embeddingProvider.version,
      isLiveEmbeddingProvider: this.embeddingProvider.isLiveProvider,
      providerDegraded: Boolean(!isDemoMode && queryEmbeddingResult && this.embeddingProvider.isLiveProvider && !queryEmbeddingResult.isLiveProvider),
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
