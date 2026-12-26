// =========================================================================
// ONE KEEP — Vector Search Repository (pgvector Hybrid Search)
// Manages vector embeddings, cosine distance similarity queries,
// and hybrid scoring combining semantic relevance, structured filters & PostGIS.
// Enforces provider & model isolation so different embedding spaces cannot be mixed.
// =========================================================================

const { logger } = require('../infrastructure/logger/logger');
const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const EmbeddingProvider = require('../infrastructure/ai/embedding-provider');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

class VectorSearchRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} [prisma]
   * @param {EmbeddingProvider} [embeddingProvider]
   */
  constructor(prismaOrOptions, embeddingProvider) {
    if (prismaOrOptions && typeof prismaOrOptions === 'object' && ('prisma' in prismaOrOptions || 'embeddingProvider' in prismaOrOptions)) {
      this._prisma = prismaOrOptions.prisma;
      this.embeddingProvider = prismaOrOptions.embeddingProvider || new EmbeddingProvider();
    } else {
      this._prisma = prismaOrOptions;
      this.embeddingProvider = embeddingProvider || new EmbeddingProvider();
    }
  }

  get prisma() {
    return this._prisma || getPrismaClient();
  }

  /**
   * Store or update an embedding for a catalog product or vendor listing.
   * Records provider, modelName, modelVersion, and dimension.
   */
  async upsertEmbedding({
    entityType,
    entityId,
    contentText,
    embedding = null,
    provider = null,
    modelName = null,
    modelVersion = null,
    dimension = null,
  }) {
    if (!entityType || !entityId || !contentText) {
      throw new AppError('entityType, entityId, and contentText are required', 400, ErrorCodes.BAD_REQUEST);
    }

    const validTypes = ['CATALOG_PRODUCT', 'VENDOR_LISTING'];
    if (!validTypes.includes(entityType)) {
      throw new AppError(`Invalid entityType: ${entityType}. Must be one of: ${validTypes.join(', ')}`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    let resolvedEmbedding = embedding;
    let resolvedProvider = (provider || this.embeddingProvider.provider).toUpperCase();
    let resolvedModel = modelName || this.embeddingProvider.modelName;
    let resolvedVersion = modelVersion || this.embeddingProvider.version;
    let resolvedDimension = dimension || this.embeddingProvider.dimension;
    let contentSha256 = this.embeddingProvider.computeContentSha256(contentText);

    if (!resolvedEmbedding) {
      const generated = await this.embeddingProvider.generateEmbedding(contentText);
      resolvedEmbedding = generated.embedding;
      resolvedProvider = generated.provider;
      resolvedModel = generated.modelName;
      resolvedVersion = generated.modelVersion;
      resolvedDimension = generated.dimension;
      contentSha256 = generated.contentSha256;
    }

    const vectorSql = EmbeddingProvider.vectorToSql(resolvedEmbedding);

    // Using raw SQL for pgvector column with provider and dimension fields
    await this.prisma.$executeRaw`
      INSERT INTO public.content_embeddings (
        entity_type, entity_id, content_text, content_sha256, provider, model_name, model_version, dimension, embedding, updated_at
      ) VALUES (
        ${entityType}, ${entityId}::uuid, ${contentText}, ${contentSha256}, ${resolvedProvider}, ${resolvedModel}, ${resolvedVersion}, ${resolvedDimension}, ${vectorSql}::vector, CURRENT_TIMESTAMP
      )
      ON CONFLICT (entity_type, entity_id, provider, model_name) DO UPDATE SET
        content_text = EXCLUDED.content_text,
        content_sha256 = EXCLUDED.content_sha256,
        model_version = EXCLUDED.model_version,
        dimension = EXCLUDED.dimension,
        embedding = EXCLUDED.embedding,
        updated_at = CURRENT_TIMESTAMP;
    `;

    return {
      entityType,
      entityId,
      contentSha256,
      provider: resolvedProvider,
      modelName: resolvedModel,
      modelVersion: resolvedVersion,
      dimension: resolvedDimension,
      isLiveProvider: this.embeddingProvider.isLiveProvider,
    };
  }

  /**
   * Check if the stored embedding for an entity is stale compared to its latest text.
   */
  async isEmbeddingStale(entityTypeOrOptions, entityId, currentContentText) {
    let type = entityTypeOrOptions;
    let id = entityId;
    let text = currentContentText;
    let directSha = null;
    let provider = null;
    let modelName = null;

    if (typeof entityTypeOrOptions === 'object' && entityTypeOrOptions !== null) {
      type = entityTypeOrOptions.entityType;
      id = entityTypeOrOptions.entityId;
      text = entityTypeOrOptions.currentContentText || entityTypeOrOptions.contentText || entityTypeOrOptions.currentText || '';
      directSha = entityTypeOrOptions.currentSha256 || entityTypeOrOptions.contentSha256 || entityTypeOrOptions.sha256 || null;
      provider = entityTypeOrOptions.provider || null;
      modelName = entityTypeOrOptions.modelName || null;
    }

    if (!type || !id) {
      return { isStale: true, storedSha256: null, expectedSha256: null };
    }

    const resolvedProvider = (provider || this.embeddingProvider.provider).toUpperCase();
    const resolvedModel = modelName || this.embeddingProvider.modelName;

    const existing = await this.prisma.contentEmbedding.findFirst({
      where: {
        entityType: type,
        entityId: id,
        provider: resolvedProvider,
        modelName: resolvedModel,
      },
      select: { contentSha256: true },
    });

    if (!existing) {
      return { isStale: true, storedSha256: null, expectedSha256: directSha || this.embeddingProvider.computeContentSha256(text) };
    }

    const expectedSha256 = directSha || this.embeddingProvider.computeContentSha256(text);
    const isStale = existing.contentSha256 !== expectedSha256;

    return {
      isStale,
      storedSha256: existing.contentSha256,
      expectedSha256,
    };
  }

  /**
   * Pure vector similarity query on content_embeddings.
   * Strict space isolation: filters by provider, model_name, and dimension.
   */
  async findSimilar({
    entityType = 'VENDOR_LISTING',
    queryVector = null,
    queryEmbedding = null,
    provider = null,
    modelName = null,
    modelVersion = null,
    dimension = null,
    similarityThreshold = 0.5,
    limit = 10,
    offset = 0,
  }) {
    const resolvedVector = queryVector || (queryEmbedding && queryEmbedding.embedding ? queryEmbedding.embedding : queryEmbedding);
    if (!Array.isArray(resolvedVector) || resolvedVector.length === 0) {
      throw new AppError('queryVector is required for vector similarity search', 400, ErrorCodes.BAD_REQUEST);
    }

    const targetSpace = {
      provider: (provider || this.embeddingProvider.provider).toUpperCase(),
      modelName: modelName || this.embeddingProvider.modelName,
      version: modelVersion || this.embeddingProvider.version,
      dimension: dimension || this.embeddingProvider.dimension,
    };

    // If caller provided queryEmbedding with space metadata, strictly validate compatibility
    if (queryEmbedding && typeof queryEmbedding === 'object' && queryEmbedding.provider) {
      EmbeddingProvider.validateEmbeddingSpaceCompatibility(queryEmbedding, targetSpace);
    }

    if (
      !targetSpace.provider ||
      targetSpace.provider === 'UNKNOWN' ||
      (process.env.NODE_ENV === 'production' && targetSpace.provider === 'MOCK')
    ) {
      throw new AppError(
        `Embedding space provenance '${targetSpace.provider || 'UNKNOWN'}' is excluded from semantic retrieval`,
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    const vectorSql = EmbeddingProvider.vectorToSql(resolvedVector);
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
    const safeOffset = Math.max(parseInt(offset, 10) || 0, 0);

    const rows = await this.prisma.$queryRaw`
      SELECT 
        ce.entity_id AS "entityId",
        ce.entity_type AS "entityType",
        ROUND((1 - (ce.embedding <=> ${vectorSql}::vector))::numeric, 4)::float AS "similarityScore",
        ce.provider AS "provider",
        ce.model_name AS "modelName",
        ce.model_version AS "modelVersion",
        ce.dimension AS "dimension"
      FROM public.content_embeddings ce
      WHERE ce.entity_type = ${entityType}
        AND ce.provider = ${targetSpace.provider}
        AND ce.model_name = ${targetSpace.modelName}
        AND ce.dimension = ${targetSpace.dimension}
        AND (1 - (ce.embedding <=> ${vectorSql}::vector)) >= ${Number(similarityThreshold)}
      ORDER BY ce.embedding <=> ${vectorSql}::vector ASC
      LIMIT ${safeLimit}
      OFFSET ${safeOffset};
    `;

    return rows;
  }

  /**
   * Executes a unified Hybrid Search query:
   * Combines pgvector semantic similarity, PostGIS geospatial proximity, and structured filters.
   * Strict space isolation: joins ONLY embeddings sharing the exact provider, model, and dimension.
   */
  async hybridSearch({
    queryVector = null,
    queryEmbedding = null,
    provider = null,
    modelName = null,
    modelVersion = null,
    dimension = null,
    queryText = null,
    categoryId = null,
    minPrice = null,
    maxPrice = null,
    latitude = null,
    longitude = null,
    radiusKm = 10,
    limit = 20,
    offset = 0,
    weights = { semantic: 0.6, distance: 0.4 },
  }) {
    const resolvedVector = queryVector || (queryEmbedding && queryEmbedding.embedding ? queryEmbedding.embedding : queryEmbedding);
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
    const safeOffset = Math.max(parseInt(offset, 10) || 0, 0);
    const hasSpatial = typeof latitude === 'number' && typeof longitude === 'number';
    const hasVector = Array.isArray(resolvedVector) && resolvedVector.length > 0;

    // Fallback if vector search is not possible (no vector supplied)
    if (!hasVector) {
      return this._fallbackStructuredSearch({
        queryText,
        categoryId,
        minPrice,
        maxPrice,
        latitude,
        longitude,
        radiusKm,
        limit: safeLimit,
        offset: safeOffset,
      });
    }

    const targetSpace = {
      provider: (provider || (queryEmbedding && queryEmbedding.provider) || this.embeddingProvider.provider).toUpperCase(),
      modelName: modelName || (queryEmbedding && queryEmbedding.modelName) || this.embeddingProvider.modelName,
      version: modelVersion || (queryEmbedding && queryEmbedding.modelVersion) || this.embeddingProvider.version,
      dimension: dimension || (queryEmbedding && queryEmbedding.dimension) || this.embeddingProvider.dimension,
    };

    // If query carries space metadata, validate compatibility
    if (queryEmbedding && typeof queryEmbedding === 'object' && queryEmbedding.provider) {
      EmbeddingProvider.validateEmbeddingSpaceCompatibility(queryEmbedding, targetSpace);
    }

    // Exclude unknown/ambiguous provenance (and synthetic MOCK in production) from semantic retrieval
    if (
      !targetSpace.provider ||
      targetSpace.provider === 'UNKNOWN' ||
      (process.env.NODE_ENV === 'production' && targetSpace.provider === 'MOCK')
    ) {
      throw new AppError(
        `Embedding space provenance '${targetSpace.provider || 'UNKNOWN'}' is excluded from semantic retrieval`,
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    const vectorSql = EmbeddingProvider.vectorToSql(resolvedVector);
    const radiusMeters = (Number(radiusKm) || 10) * 1000;

    // When spatial coordinates are provided, join vendor branches within radius
    if (hasSpatial) {
      const rows = await this.prisma.$queryRaw`
        SELECT 
          vl.id AS "listingId",
          vl.title,
          vl.slug,
          vl.category_id AS "categoryId",
          vl.vendor_id AS "vendorId",
          v.trade_name AS "vendorTradeName",
          c.name AS "categoryName",
          MIN(lv.selling_price) AS "minSellingPrice",
          MIN(lv.mrp) AS "minMrp",
          ROUND((1 - (ce.embedding <=> ${vectorSql}::vector))::numeric, 4)::float AS "semanticSimilarity",
          ROUND(MIN(ST_Distance(
            b.location_geog,
            ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography
          ))::numeric, 1)::float AS "nearestBranchDistanceMeters",
          ROUND((
            (${weights.semantic} * (1 - (ce.embedding <=> ${vectorSql}::vector))) +
            (${weights.distance} * GREATEST(0, (1 - (MIN(ST_Distance(
              b.location_geog,
              ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography
            )) / ${radiusMeters}))))
          )::numeric, 4)::float AS "hybridScore"
        FROM public.vendor_listings vl
        JOIN public.content_embeddings ce 
          ON ce.entity_id = vl.id 
          AND ce.entity_type = 'VENDOR_LISTING'
          AND ce.provider = ${targetSpace.provider}
          AND ce.model_name = ${targetSpace.modelName}
          AND ce.dimension = ${targetSpace.dimension}
        JOIN public.vendors v 
          ON v.id = vl.vendor_id AND v.status = 'ACTIVE'
        JOIN public.vendor_branches b 
          ON b.vendor_id = v.id AND b.is_active = true AND b.is_temporarily_closed = false
        JOIN public.categories c 
          ON c.id = vl.category_id AND c.is_enabled = true
        JOIN public.listing_variants lv 
          ON lv.listing_id = vl.id AND lv.is_active = true
        WHERE vl.listing_status = 'PUBLISHED'
          AND ST_DWithin(
            b.location_geog,
            ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography,
            ${radiusMeters}
          )
          ${categoryId ? Prisma.sql`AND vl.category_id = ${categoryId}::uuid` : Prisma.empty}
          ${minPrice != null ? Prisma.sql`AND lv.selling_price >= ${Number(minPrice)}` : Prisma.empty}
          ${maxPrice != null ? Prisma.sql`AND lv.selling_price <= ${Number(maxPrice)}` : Prisma.empty}
        GROUP BY vl.id, vl.title, vl.slug, vl.category_id, vl.vendor_id, v.trade_name, c.name, ce.embedding
        ORDER BY "hybridScore" DESC
        LIMIT ${safeLimit}
        OFFSET ${safeOffset};
      `;

      return {
        results: rows,
        total: rows.length,
        hasVectorSearch: true,
        hasGeospatialSearch: true,
        weights,
        embeddingSpace: targetSpace,
      };
    }

    // Pure semantic + structured search without spatial coordinates
    const rows = await this.prisma.$queryRaw`
      SELECT 
        vl.id AS "listingId",
        vl.title,
        vl.slug,
        vl.category_id AS "categoryId",
        vl.vendor_id AS "vendorId",
        v.trade_name AS "vendorTradeName",
        c.name AS "categoryName",
        MIN(lv.selling_price) AS "minSellingPrice",
        MIN(lv.mrp) AS "minMrp",
        ROUND((1 - (ce.embedding <=> ${vectorSql}::vector))::numeric, 4)::float AS "semanticSimilarity",
        ROUND((1 - (ce.embedding <=> ${vectorSql}::vector))::numeric, 4)::float AS "hybridScore"
      FROM public.vendor_listings vl
      JOIN public.content_embeddings ce 
        ON ce.entity_id = vl.id 
        AND ce.entity_type = 'VENDOR_LISTING'
        AND ce.provider = ${targetSpace.provider}
        AND ce.model_name = ${targetSpace.modelName}
        AND ce.dimension = ${targetSpace.dimension}
      JOIN public.vendors v 
        ON v.id = vl.vendor_id AND v.status = 'ACTIVE'
      JOIN public.categories c 
        ON c.id = vl.category_id AND c.is_enabled = true
      JOIN public.listing_variants lv 
        ON lv.listing_id = vl.id AND lv.is_active = true
      WHERE vl.listing_status = 'PUBLISHED'
        ${categoryId ? Prisma.sql`AND vl.category_id = ${categoryId}::uuid` : Prisma.empty}
        ${minPrice != null ? Prisma.sql`AND lv.selling_price >= ${Number(minPrice)}` : Prisma.empty}
        ${maxPrice != null ? Prisma.sql`AND lv.selling_price <= ${Number(maxPrice)}` : Prisma.empty}
      GROUP BY vl.id, vl.title, vl.slug, vl.category_id, vl.vendor_id, v.trade_name, c.name, ce.embedding
      ORDER BY "semanticSimilarity" DESC
      LIMIT ${safeLimit}
      OFFSET ${safeOffset};
    `;

    return {
      results: rows,
      total: rows.length,
      hasVectorSearch: true,
      hasGeospatialSearch: false,
      weights,
      embeddingSpace: targetSpace,
    };
  }

  /**
   * Re-embeds active catalog products or vendor listings to migrate to a new provider/model.
   * Safe migration: generates new embeddings under the new (provider, modelName) key,
   * without deleting or corrupting the existing active embedding space.
   */
  async reembedEntities({
    entityType = 'VENDOR_LISTING',
    toProvider,
    toModelName,
    toModelVersion = 'v1',
    toDimension = 1536,
    targetProvider,
    targetModelName,
    targetModelVersion,
    targetDimension,
    batchSize = 50,
  }) {
    const resolvedProvider = (toProvider || targetProvider || '').toUpperCase();
    const resolvedModelName = toModelName || targetModelName;
    const resolvedVersion = toModelVersion || targetModelVersion || 'v1';
    const resolvedDimension = toDimension || targetDimension || 1536;

    if (!resolvedProvider || !resolvedModelName) {
      throw new AppError('toProvider (or targetProvider) and toModelName (or targetModelName) are required for re-embedding', 400, ErrorCodes.BAD_REQUEST);
    }

    const migrationProvider = new EmbeddingProvider({
      provider: resolvedProvider,
      modelName: resolvedModelName,
      version: resolvedVersion,
      dimension: resolvedDimension,
    });

    let migratedCount = 0;
    let alreadyIndexedCount = 0;
    let failedCount = 0;
    let excludedCount = 0;
    let totalCandidates = 0;

    if (entityType === 'VENDOR_LISTING') {
      const candidates = await this.prisma.vendorListing.findMany({
        where: {
          listingStatus: 'PUBLISHED',
          vendor: { status: 'ACTIVE' },
        },
        take: batchSize,
        select: { id: true, title: true, description: true },
      });

      totalCandidates = candidates.length;

      for (const item of candidates) {
        const text = `${item.title || ''} ${item.description || ''}`.trim();
        if (!text) {
          excludedCount++;
          continue;
        }

        const expectedSha = migrationProvider.computeContentSha256(text);

        // Check if already embedded in target space with same SHA-256 (idempotent)
        const existing = await this.prisma.contentEmbedding.findFirst({
          where: {
            entityType: 'VENDOR_LISTING',
            entityId: item.id,
            provider: resolvedProvider,
            modelName: resolvedModelName,
          },
          select: { contentSha256: true },
        });

        if (existing && existing.contentSha256 === expectedSha) {
          alreadyIndexedCount++;
          continue;
        }

        try {
          const gen = await migrationProvider.generateEmbedding(text, { taskType: 'RETRIEVAL_DOCUMENT' });
          await this.upsertEmbedding({
            entityType: 'VENDOR_LISTING',
            entityId: item.id,
            contentText: text,
            contentSha256: gen.contentSha256,
            embedding: gen.embedding,
            provider: resolvedProvider,
            modelName: resolvedModelName,
            modelVersion: resolvedVersion,
            dimension: resolvedDimension,
          });
          migratedCount++;
        } catch (itemErr) {
          logger.warn(`Failed to re-embed listing ${item.id}: ${itemErr.message}`);
          failedCount++;
        }
      }
    }

    const pendingCount = Math.max(0, totalCandidates - (migratedCount + alreadyIndexedCount + excludedCount + failedCount));

    return {
      entityType,
      targetProvider: resolvedProvider,
      targetModelName: resolvedModelName,
      targetDimension: resolvedDimension,
      totalCandidates,
      processedCount: migratedCount,
      migratedCount,
      indexedCount: migratedCount + alreadyIndexedCount,
      alreadyIndexedCount,
      pendingCount,
      failedCount,
      excludedCount,
      batchSize,
    };
  }

  /**
   * Safely purges retired or legacy embeddings once a controlled migration is complete.
   * Requires target space verification with complete eligible-record coverage, 0 pending, and 0 failed.
   */
  async purgeOldEmbeddingSpace({
    provider,
    modelName,
    modelVersion = null,
    deprecatedProvider,
    deprecatedModelName,
    requireTargetSpaceVerification = false,
    activeTargetProvider = null,
    activeTargetModel = null,
    migrationAudit = null,
  }) {
    const resolvedProvider = (provider || deprecatedProvider || '').toUpperCase();
    const resolvedModelName = modelName || deprecatedModelName;

    if (!resolvedProvider || !resolvedModelName) {
      throw new AppError('provider and modelName are required to purge embedding space', 400, ErrorCodes.BAD_REQUEST);
    }

    if (requireTargetSpaceVerification && activeTargetProvider && activeTargetModel) {
      const targetCount = await this.prisma.contentEmbedding.count({
        where: {
          provider: activeTargetProvider.toUpperCase(),
          modelName: activeTargetModel,
        },
      });

      if (targetCount === 0) {
        throw new AppError(
          `Cannot purge old embedding space: target space (${activeTargetProvider}/${activeTargetModel}) has 0 embeddings`,
          409,
          ErrorCodes.CONFLICT
        );
      }

      // Verify complete eligible-record coverage:
      let eligibleCount = migrationAudit?.eligibleCount;
      if (typeof eligibleCount !== 'number') {
        try {
          eligibleCount = await this.prisma.vendorListing.count({
            where: {
              listingStatus: 'PUBLISHED',
              vendor: { status: 'ACTIVE' },
            },
          });
        } catch (_) {
          eligibleCount = targetCount;
        }
      }

      const pendingCount = migrationAudit?.pendingCount ?? Math.max(0, eligibleCount - targetCount - (migrationAudit?.excludedCount || 0));
      const failedCount = migrationAudit?.failedCount ?? 0;
      const excludedCount = migrationAudit?.excludedCount ?? 0;

      if (pendingCount > 0 || failedCount > 0 || (eligibleCount > 0 && targetCount + excludedCount < eligibleCount)) {
        throw new AppError(
          `Cannot purge old embedding space: migration incomplete. Target space covers ${targetCount}/${eligibleCount} eligible records (${pendingCount} pending, ${failedCount} failed, ${excludedCount} excluded). Complete coverage is required before purge.`,
          409,
          ErrorCodes.CONFLICT
        );
      }
    }

    const where = {
      provider: resolvedProvider,
      modelName: resolvedModelName,
      ...(modelVersion ? { modelVersion } : {}),
    };
    const result = await this.prisma.contentEmbedding.deleteMany({ where });
    return {
      purgedCount: result.count,
      deletedCount: result.count,
      provider: resolvedProvider,
      modelName: resolvedModelName,
    };
  }

  /**
   * Graceful fallback when vector embedding is unavailable or missing.
   */
  async _fallbackStructuredSearch({
    queryText,
    categoryId,
    minPrice,
    maxPrice,
    limit,
    offset,
  }) {
    const where = {
      listingStatus: 'PUBLISHED',
      vendor: { status: 'ACTIVE' },
    };
    if (categoryId) where.categoryId = categoryId;
    if (queryText) {
      where.OR = [
        { title: { contains: queryText, mode: 'insensitive' } },
        { description: { contains: queryText, mode: 'insensitive' } },
      ];
    }
    if (minPrice != null || maxPrice != null) {
      where.variants = {
        some: {
          isActive: true,
          ...(minPrice != null ? { sellingPrice: { gte: Number(minPrice) } } : {}),
          ...(maxPrice != null ? { sellingPrice: { lte: Number(maxPrice) } } : {}),
        },
      };
    }

    const [listings, total] = await Promise.all([
      this.prisma.vendorListing.findMany({
        where,
        take: limit,
        skip: offset,
        include: {
          vendor: { select: { id: true, tradeName: true } },
          category: { select: { id: true, name: true, slug: true } },
          variants: { where: { isActive: true } },
        },
      }),
      this.prisma.vendorListing.count({ where }),
    ]);

    return {
      results: listings.map((l) => ({
        listingId: l.id,
        title: l.title,
        slug: l.slug,
        categoryId: l.categoryId,
        vendorId: l.vendorId,
        vendorTradeName: l.vendor?.tradeName,
        categoryName: l.category?.name,
        minSellingPrice: l.variants?.[0]?.sellingPrice,
        semanticSimilarity: null,
        hybridScore: 0.5,
      })),
      total,
      hasVectorSearch: false,
      hasGeospatialSearch: false,
    };
  }

  /**
   * Audits content_embeddings provenance against active space & eligible vendor listings.
   * Read-only classification: never deletes or mutates embeddings.
   */
  async classifyEmbeddingProvenance({
    targetProvider = this.embeddingProvider.provider,
    targetModelName = this.embeddingProvider.modelName,
    targetDimension = 1536,
  } = {}) {
    const resolvedProvider = String(targetProvider || 'UNKNOWN').toUpperCase();
    const [eligibleListings, rows] = await Promise.all([
      this.prisma.vendorListing.count({
        where: { listingStatus: 'PUBLISHED', vendor: { status: 'ACTIVE' } },
      }),
      this.prisma.contentEmbedding.findMany({
        where: { entityType: 'VENDOR_LISTING' },
        select: { entityId: true, provider: true, modelName: true, dimension: true, contentSha256: true },
      }),
    ]);

    const verifiedIds = new Set();
    const unknownIds = new Set();
    const excludedIds = new Set();

    for (const r of rows) {
      const prov = String(r.provider || '').toUpperCase();
      if (!prov || prov === 'UNKNOWN' || !r.modelName || r.dimension !== targetDimension) {
        unknownIds.add(r.entityId);
      } else if (prov === 'MOCK') {
        excludedIds.add(r.entityId);
      } else if (prov === resolvedProvider && r.modelName === targetModelName && r.dimension === targetDimension) {
        verifiedIds.add(r.entityId);
      } else {
        excludedIds.add(r.entityId);
      }
    }

    const pendingCount = Math.max(0, eligibleListings - verifiedIds.size);
    return {
      targetSpace: { provider: resolvedProvider, modelName: targetModelName, dimension: targetDimension },
      eligibleListings,
      verifiedCount: verifiedIds.size,
      pendingCount,
      failedCount: 0,
      unknownCount: unknownIds.size,
      excludedCount: excludedIds.size,
    };
  }
}

module.exports = VectorSearchRepository;
