// =========================================================================
// ONE KEEP — Hybrid Search Repository
// Implements multi-layered retrieval combining:
// 1. Layer A: Exact SKU, GTIN, barcode, and product title matching
// 2. Layer B: PostgreSQL Full-Text Search (tsvector) & pg_trgm lexical retrieval
// 3. Layer C: pgvector 1536-dim semantic cosine similarity retrieval
// 4. Layer D: PostGIS geospatial proximity filtering & distance calculation
// 5. Layer E: Reciprocal Rank Fusion (RRF) with exact match preservation
// =========================================================================

const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const EmbeddingProvider = require('../infrastructure/ai/embedding-provider');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

class HybridSearchRepository {
  /**
   * @param {Object} [options]
   * @param {import('@prisma/client').PrismaClient} [options.prisma]
   * @param {EmbeddingProvider} [options.embeddingProvider]
   */
  constructor(options = {}) {
    this._prisma = options.prisma || null;
    this.embeddingProvider = options.embeddingProvider || new EmbeddingProvider();
  }

  get prisma() {
    return this._prisma || getPrismaClient();
  }

  /**
   * Reciprocal Rank Fusion (RRF) algorithm:
   * Score(d) = sum( weight_m / (k + rank_m(d)) ) + exactBonus
   * 
   * @param {Array<Object>} candidatesLists - Array of candidate arrays from each retrieval method
   * @param {Object} options - Configuration and weights
   * @returns {Array<Object>} Fused and re-ranked results
   */
  static reciprocalRankFusion(candidatesLists, { k = 60, weights = { exact: 1.0, lexical: 0.6, semantic: 0.6 } } = {}) {
    const scores = new Map();
    const itemMap = new Map();

    const layerKeys = ['exact', 'lexical', 'semantic'];

    candidatesLists.forEach((list, listIndex) => {
      const layerKey = layerKeys[listIndex] || 'lexical';
      const weight = weights[layerKey] !== undefined ? weights[layerKey] : 0.5;

      list.forEach((item, rank) => {
        const id = item.listingId || item.id;
        if (!id) return;

        const isExact = (layerKey === 'exact' || item.isExactMatch === true);

        if (!itemMap.has(id)) {
          itemMap.set(id, { ...item, listingId: id, isExactMatch: isExact });
        } else {
          // Merge attributes if new data present
          const existing = itemMap.get(id);
          itemMap.set(id, {
            ...existing,
            ...item,
            listingId: id,
            isExactMatch: existing.isExactMatch || isExact,
          });
        }

        const currentScore = scores.get(id) || 0;
        // RRF contribution: weight / (k + rank + 1)
        const rankScore = weight / (k + rank + 1);
        // Deterministic exact bonus guarantees exact identifier matches outrank all non-exact candidates
        const exactBonus = isExact ? 10.0 : 0.0;

        scores.set(id, currentScore + rankScore + exactBonus);
      });
    });

    // Sort with deterministic priority for exact identifier matches (barcode, GTIN, UPC, EAN, ISBN)
    const fused = Array.from(itemMap.keys()).map((id) => {
      const item = itemMap.get(id);
      return {
        ...item,
        hybridScore: parseFloat((scores.get(id) || 0).toFixed(4)),
      };
    });

    fused.sort((a, b) => {
      // Deterministic priority: exact identifier matches CANNOT be demoted by RRF below non-exact candidates
      if (a.isExactMatch && !b.isExactMatch) return -1;
      if (!a.isExactMatch && b.isExactMatch) return 1;
      return b.hybridScore - a.hybridScore;
    });
    return fused;
  }

  /**
   * Layer A: Exact and identifier search.
   * Matches barcode, GTIN, UPC, EAN, ISBN, or exact product title.
   */
  async findExactMatches({
    queryText,
    categoryId = null,
    maxPrice = null,
    minPrice = null,
    inStockOnly = false,
    latitude = null,
    longitude = null,
    radiusKm = 10,
  }) {
    if (!queryText || typeof queryText !== 'string' || queryText.trim().length === 0) {
      return [];
    }

    const clean = queryText.trim();
    const hasSpatial = typeof latitude === 'number' && typeof longitude === 'number';
    let spatialVendorIds = null;
    if (hasSpatial && typeof this.prisma?.$queryRaw === 'function') {
      try {
        const radiusMeters = (Number(radiusKm) || 10) * 1000;
        const nearby = await this.prisma.$queryRaw`
          SELECT DISTINCT b.vendor_id AS "vendorId"
          FROM public.vendor_branches b
          WHERE b.is_active = true
            AND b.is_temporarily_closed = false
            AND b.location_geog IS NOT NULL
            AND ST_DWithin(
              b.location_geog,
              ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography,
              ${radiusMeters}
            );
        `;
        spatialVendorIds = nearby.map((r) => r.vendorId);
        if (spatialVendorIds.length === 0) return [];
      } catch {
        spatialVendorIds = null;
      }
    }

    try {
      // Started first so it runs alongside the identifier lookup below
      const exactTitlePromise = this.prisma.vendorListing.findMany({
        where: {
          title: { equals: clean, mode: 'insensitive' },
          listingStatus: 'PUBLISHED',
          vendor: {
            status: 'ACTIVE',
            NOT: { slug: { startsWith: 'wynkie-demo-' } },
            ...(spatialVendorIds ? { id: { in: spatialVendorIds } } : {}),
          },
          ...(categoryId ? { categoryId } : {}),
        },
        include: {
          vendor: { select: { id: true, tradeName: true, slug: true } },
          category: { select: { id: true, name: true, slug: true } },
          variants: {
            where: {
              isActive: true,
              ...(maxPrice != null ? { sellingPrice: { lte: maxPrice } } : {}),
              ...(minPrice != null ? { sellingPrice: { gte: minPrice } } : {}),
            },
          },
        },
        take: 5,
      });
      exactTitlePromise.catch?.(() => {}); // awaited below; avoids an unhandled rejection if step 1 throws

      // 1. Check Product Identifiers (GTIN, EAN, UPC, ISBN, BARCODE)
      const matchingIdentifiers = await this.prisma.productIdentifier.findMany({
        where: {
          idValue: { equals: clean, mode: 'insensitive' },
        },
        include: {
          listingVariant: {
            include: {
              listing: {
                include: {
                  vendor: { select: { id: true, tradeName: true, slug: true, status: true } },
                  category: { select: { id: true, name: true, slug: true } },
                  variants: {
                    where: {
                      isActive: true,
                      ...(maxPrice != null ? { sellingPrice: { lte: maxPrice } } : {}),
                      ...(minPrice != null ? { sellingPrice: { gte: minPrice } } : {}),
                    },
                  },
                },
              },
            },
          },
          catalogVariant: {
            include: {
              catalogProduct: {
                include: {
                  vendorListings: {
                    where: {
                      listingStatus: 'PUBLISHED',
                      vendor: {
                        status: 'ACTIVE',
                        NOT: { slug: { startsWith: 'wynkie-demo-' } },
                        ...(spatialVendorIds ? { id: { in: spatialVendorIds } } : {}),
                      },
                      ...(categoryId ? { categoryId } : {}),
                    },
                    include: {
                      vendor: { select: { id: true, tradeName: true, slug: true } },
                      category: { select: { id: true, name: true, slug: true } },
                      variants: {
                        where: {
                          isActive: true,
                          ...(maxPrice != null ? { sellingPrice: { lte: maxPrice } } : {}),
                          ...(minPrice != null ? { sellingPrice: { gte: minPrice } } : {}),
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        take: 5,
      });

      const results = [];
      const pushExactListing = (vl, idType, idValue) => {
        if (!vl || vl.listingStatus !== 'PUBLISHED' || vl.vendor?.status === 'SUSPENDED') return;
        if (spatialVendorIds && !spatialVendorIds.includes(vl.vendorId)) return;
        if (categoryId && vl.categoryId !== categoryId) return;
        const eligibleVariants = (vl.variants || []).filter((v) => {
          if (v.isActive === false) return false;
          if (maxPrice != null && Number(v.sellingPrice) > Number(maxPrice)) return false;
          if (minPrice != null && Number(v.sellingPrice) < Number(minPrice)) return false;
          return true;
        });
        if (eligibleVariants.length > 0 && !results.some((r) => r.listingId === vl.id)) {
          const prices = eligibleVariants.map((v) => Number(v.sellingPrice));
          const mrps = eligibleVariants.map((v) => Number(v.mrp || v.sellingPrice));
          results.push({
            listingId: vl.id,
            id: vl.id,
            title: vl.title,
            slug: vl.slug,
            categoryId: vl.categoryId,
            vendorId: vl.vendorId,
            vendorTradeName: vl.vendor?.tradeName || 'Vendor',
            categoryName: vl.category?.name || 'Category',
            minSellingPrice: Math.min(...prices),
            minMrp: Math.min(...mrps),
            isExactMatch: true,
            exactMatchType: `IDENTIFIER_${idType}`,
            exactIdentifier: idValue,
            exactScore: 1.0,
          });
        }
      };

      for (const pi of matchingIdentifiers) {
        if (pi.listingVariant?.listing) {
          pushExactListing(pi.listingVariant.listing, pi.idType, pi.idValue);
        }
        const catalogListings = pi.catalogVariant?.catalogProduct?.vendorListings || pi.canonicalProduct?.vendorListings || [];
        for (const vl of catalogListings) {
          pushExactListing(vl, pi.idType, pi.idValue);
        }
      }

      // 2. Check Exact Title match on vendor_listings
      const exactTitleListings = await exactTitlePromise;

      for (const vl of exactTitleListings) {
        if (String(vl.title || '').trim().toLowerCase() !== clean.toLowerCase()) continue;
        const eligibleVariants = (vl.variants || []).filter((v) => {
          if (v.isActive === false) return false;
          if (maxPrice != null && Number(v.sellingPrice) > Number(maxPrice)) return false;
          if (minPrice != null && Number(v.sellingPrice) < Number(minPrice)) return false;
          return true;
        });
        if (eligibleVariants.length > 0 && !results.some((r) => r.listingId === vl.id)) {
          const prices = eligibleVariants.map((v) => Number(v.sellingPrice));
          const mrps = eligibleVariants.map((v) => Number(v.mrp || v.sellingPrice));
          results.push({
            listingId: vl.id,
            id: vl.id,
            title: vl.title,
            slug: vl.slug,
            categoryId: vl.categoryId,
            vendorId: vl.vendorId,
            vendorTradeName: vl.vendor.tradeName,
            categoryName: vl.category.name,
            minSellingPrice: Math.min(...prices),
            minMrp: Math.min(...mrps),
            isExactMatch: true,
            exactMatchType: 'TITLE_EXACT',
            exactScore: 1.0,
          });
        }
      }

      return results;
    } catch (_) {
      // In mock environments where productIdentifier table is not queried
      return [];
    }
  }

  /**
   * Layer B: PostgreSQL Lexical Search with FTS (tsvector/websearch_to_tsquery/ts_rank),
   * pg_trgm trigram similarity, unaccent normalization, and Hindi/Hinglish synonyms.
   * Falls back cleanly to Prisma `contains` in minimal mock environments without `$queryRaw`.
   */
  async findLexicalMatches({
    keywords,
    synonyms = [],
    categoryId = null,
    minPrice = null,
    maxPrice = null,
    inStockOnly = false,
    latitude = null,
    longitude = null,
    radiusKm = 10,
    limit = 25,
  }) {
    if (!keywords && synonyms.length === 0) return [];

    const searchTokens = Array.from(
      new Set(
        [keywords, ...synonyms]
          .filter((t) => typeof t === 'string' && t.trim().length > 0)
          .map((t) => t.trim())
      )
    );
    if (searchTokens.length === 0) return [];

    const combinedQuery = searchTokens.join(' OR ');
    const primaryText = (keywords || searchTokens[0]).trim();
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 25, 1), 100);
    const hasSpatial = typeof latitude === 'number' && typeof longitude === 'number';
    const radiusMeters = (Number(radiusKm) || 10) * 1000;

    if (typeof this.prisma?.$queryRaw === 'function') {
      try {
        const rows = await this.prisma.$queryRaw`
          SELECT
            vl.id AS "listingId",
            vl.id AS "id",
            vl.title,
            vl.slug,
            vl.category_id AS "categoryId",
            vl.vendor_id AS "vendorId",
            v.trade_name AS "vendorTradeName",
            c.name AS "categoryName",
            MIN(lv.selling_price)::float AS "minSellingPrice",
            MIN(COALESCE(lv.mrp, lv.selling_price))::float AS "minMrp",
            (
              ts_rank(
                to_tsvector('simple', unaccent(vl.title || ' ' || COALESCE(vl.description, ''))),
                websearch_to_tsquery('simple', unaccent(${combinedQuery}))
              ) * 2.0 +
              GREATEST(
                similarity(unaccent(lower(vl.title)), unaccent(lower(${primaryText}))),
                0
              )
            )::float AS "lexicalScore"
          FROM public.vendor_listings vl
          JOIN public.vendors v ON v.id = vl.vendor_id AND v.status = 'ACTIVE'
          JOIN public.categories c ON c.id = vl.category_id AND c.is_enabled = true
          JOIN public.listing_variants lv ON lv.listing_id = vl.id AND lv.is_active = true
          ${hasSpatial ? Prisma.sql`
          JOIN public.vendor_branches b
            ON b.vendor_id = v.id
            AND b.is_active = true
            AND b.is_temporarily_closed = false
            AND b.location_geog IS NOT NULL
            AND ST_DWithin(
              b.location_geog,
              ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography,
              ${radiusMeters}
            )` : Prisma.empty}
          WHERE vl.listing_status = 'PUBLISHED'
            ${categoryId ? Prisma.sql`AND vl.category_id = ${categoryId}::uuid` : Prisma.empty}
            ${minPrice != null ? Prisma.sql`AND lv.selling_price >= ${Number(minPrice)}` : Prisma.empty}
            ${maxPrice != null ? Prisma.sql`AND lv.selling_price <= ${Number(maxPrice)}` : Prisma.empty}
            ${inStockOnly ? Prisma.sql`AND EXISTS (
              SELECT 1 FROM public.inventory_balances ib
              WHERE ib.listing_variant_id = lv.id AND (ib.on_hand_qty - ib.reserved_qty) > 0
            )` : Prisma.empty}
            AND (
              to_tsvector('simple', unaccent(vl.title || ' ' || COALESCE(vl.description, '')))
                @@ websearch_to_tsquery('simple', unaccent(${combinedQuery}))
              OR similarity(unaccent(lower(vl.title)), unaccent(lower(${primaryText}))) >= 0.2
              OR vl.title ILIKE ${'%' + primaryText + '%'}
            )
          GROUP BY vl.id, vl.title, vl.slug, vl.category_id, vl.vendor_id, v.trade_name, c.name
          ORDER BY "lexicalScore" DESC
          LIMIT ${safeLimit};
        `;

        return rows.map((row, index) => ({
          ...row,
          lexicalRank: index + 1,
          isLexicalMatch: true,
        }));
      } catch (_) {
        // Fall back to Prisma query if raw SQL extensions are unavailable in test harness
      }
    }

    const orClauses = searchTokens.map((token) => ({
      title: { contains: token, mode: 'insensitive' },
    }));

    try {
      const rows = await this.prisma.vendorListing.findMany({
        where: {
          listingStatus: 'PUBLISHED',
          vendor: { status: 'ACTIVE' },
          OR: orClauses,
          ...(categoryId ? { categoryId } : {}),
          variants: {
            some: {
              isActive: true,
              ...(maxPrice != null ? { sellingPrice: { lte: maxPrice } } : {}),
              ...(minPrice != null ? { sellingPrice: { gte: minPrice } } : {}),
            },
          },
        },
        include: {
          vendor: { select: { id: true, tradeName: true, slug: true } },
          category: { select: { id: true, name: true, slug: true } },
          variants: { where: { isActive: true } },
        },
        take: limit,
      });

      return rows.map((vl, index) => {
        const prices = vl.variants.map((v) => Number(v.sellingPrice));
        const mrps = vl.variants.map((v) => Number(v.mrp || v.sellingPrice));
        return {
          listingId: vl.id,
          id: vl.id,
          title: vl.title,
          slug: vl.slug,
          categoryId: vl.categoryId,
          vendorId: vl.vendorId,
          vendorTradeName: vl.vendor?.tradeName || 'Vendor',
          categoryName: vl.category?.name || 'Category',
          minSellingPrice: prices.length > 0 ? Math.min(...prices) : null,
          minMrp: mrps.length > 0 ? Math.min(...mrps) : null,
          lexicalRank: index + 1,
          isLexicalMatch: true,
        };
      });
    } catch (_) {
      return [];
    }
  }

  /**
   * Executes Complete Multi-Layered Hybrid Retrieval Pipeline:
   * Exact Match -> Lexical Search -> Vector Search -> Geospatial PostGIS Filter -> RRF Fusion.
   */
  async executeHybridSearch({
    query,
    parsedIntent,
    queryEmbeddingResult = null,
    categoryId = null,
    inStockOnly = false,
    latitude = null,
    longitude = null,
    radiusKm = 10,
    limit = 20,
    offset = 0,
    vectorSearchRepo = null,
  }) {
    const cleanQuery = query ? query.trim() : '';
    const keywords = parsedIntent?.normalizedKeywords || cleanQuery;
    const synonyms = parsedIntent?.synonyms || [];
    const maxPrice = parsedIntent?.maxPrice ?? null;
    const minPrice = parsedIntent?.minPrice ?? null;

    // 1. Layer A: Exact & Identifier Retrieval
    const exactPromise = this.findExactMatches({
      queryText: cleanQuery,
      categoryId,
      maxPrice,
      minPrice,
      inStockOnly,
      latitude,
      longitude,
      radiusKm,
    });

    // 2. Layer B: Lexical Retrieval (FTS, Trigrams, Synonyms)
    const lexicalPromise = this.findLexicalMatches({
      keywords,
      synonyms,
      categoryId,
      maxPrice,
      minPrice,
      inStockOnly,
      latitude,
      longitude,
      radiusKm,
      limit: Math.max(limit * 2, 20),
    });

    // 3. Layer C & D: Vector & Geospatial Retrieval (if vectorSearchRepo configured)
    let vectorPromise = Promise.resolve([]);
    if (vectorSearchRepo && queryEmbeddingResult) {
      vectorPromise = vectorSearchRepo.hybridSearch({
        queryVector: queryEmbeddingResult.embedding,
        queryEmbedding: queryEmbeddingResult,
        provider: queryEmbeddingResult.provider,
        modelName: queryEmbeddingResult.modelName,
        modelVersion: queryEmbeddingResult.modelVersion,
        dimension: queryEmbeddingResult.dimension,
        queryText: keywords,
        categoryId,
        latitude,
        longitude,
        radiusKm,
        maxPrice,
        minPrice,
        limit: Math.max(limit * 2, 20),
        offset: 0,
      }).then((res) => (res && res.results ? res.results : [])).catch(() => []);
    }

    const [exactCandidates, lexicalCandidates, vectorCandidates] = await Promise.all([
      exactPromise,
      lexicalPromise,
      vectorPromise,
    ]);

    // 4. Layer E: Reciprocal Rank Fusion (RRF)
    const fusedResults = HybridSearchRepository.reciprocalRankFusion(
      [exactCandidates, lexicalCandidates, vectorCandidates],
      {
        k: 60,
        weights: { exact: 1.0, lexical: 0.6, semantic: 0.6 },
      }
    );

    // 5. Authoritative Pagination & Formatting
    const safeOffset = Math.max(parseInt(offset, 10) || 0, 0);
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
    const paginated = fusedResults.slice(safeOffset, safeOffset + safeLimit);

    return {
      query: cleanQuery,
      parsedIntent,
      results: paginated,
      total: fusedResults.length,
      pipelineDiagnostics: {
        exactMatchesCount: exactCandidates.length,
        lexicalCandidatesCount: lexicalCandidates.length,
        semanticCandidatesCount: vectorCandidates.length,
        totalFusedCount: fusedResults.length,
        hasGeospatialFilter: typeof latitude === 'number' && typeof longitude === 'number',
        fusionAlgorithm: 'ReciprocalRankFusion (RRF k=60)',
      },
    };
  }
}

module.exports = HybridSearchRepository;

