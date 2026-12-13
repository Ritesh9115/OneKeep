// =========================================================================
// ONE KEEP — Phase 6C Live Disposable PostgreSQL Integration Suite
// Executes real SQL against PostgreSQL with pg_trgm, unaccent, pgvector & PostGIS:
// - Exact identifier (GTIN) & exact title priority
// - PostgreSQL FTS (tsvector / websearch_to_tsquery / ts_rank)
// - unaccent & pg_trgm typo similarity
// - pgvector cosine retrieval + UNKNOWN provenance exclusion
// - PostGIS ST_DWithin / ST_Distance + active/open branch filtering
// - Price, stock, PUBLISHED & restricted-role RLS isolation checks
// =========================================================================

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const { getPrismaClient, disconnectPrisma } = require('../src/infrastructure/prisma/client');
const EmbeddingProvider = require('../src/infrastructure/ai/embedding-provider');
const VectorSearchRepository = require('../src/repositories/VectorSearchRepository');
const HybridSearchRepository = require('../src/repositories/HybridSearchRepository');

const RUN_PG = process.env.RUN_POSTGRES_INTEGRATION === 'true' && Boolean(process.env.TEST_DATABASE_URL);

test('Phase 6C Live PostgreSQL Integration: Hybrid FTS, unaccent, pg_trgm, pgvector, PostGIS & RLS', async (t) => {
  if (!RUN_PG) {
    t.skip('SKIPPED: RUN_POSTGRES_INTEGRATION!=true or TEST_DATABASE_URL not set');
    return;
  }

  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  console.log('[Phase6C-PG] 1/3 Seeding hybrid search catalog, PostGIS branches & pgvector embeddings...');
  const prisma = getPrismaClient();
  const suffix = crypto.randomBytes(4).toString('hex');
  const vendorId = crypto.randomUUID();
  const vendor2Id = crypto.randomUUID();
  const branchNearId = crypto.randomUUID();
  const branchFarId = crypto.randomUUID();
  const catId = crypto.randomUUID();
  const prodNearId = crypto.randomUUID();
  const prodDraftId = crypto.randomUUID();
  const listingNearId = crypto.randomUUID();
  const listingFarId = crypto.randomUUID();
  const listingDraftId = crypto.randomUUID();
  const varNearId = crypto.randomUUID();
  const varFarId = crypto.randomUUID();
  const varDraftId = crypto.randomUUID();

  // Bengaluru MG Road (near) vs Mumbai (far ~840km)
  const nearLat = 12.9716;
  const nearLng = 77.5946;
  const farLat = 19.0760;
  const farLng = 72.8777;

  const embedProvider = new EmbeddingProvider({ mockMode: true });
  const vectorRepo = new VectorSearchRepository({ prisma, embeddingProvider: embedProvider });
  const hybridRepo = new HybridSearchRepository({ prisma, embeddingProvider: embedProvider });

  try {
    await prisma.category.create({
      data: {
        id: catId,
        name: `Groceries ${suffix}`,
        slug: `groceries-${suffix}`,
        depth: 1,
        isEnabled: true,
        verticalType: 'GROCERY',
      },
    });

    await prisma.vendor.createMany({
      data: [
        { id: vendorId, legalName: 'Near Mart', tradeName: 'Near Mart', slug: `near-mart-${suffix}`, status: 'ACTIVE', businessType: 'RETAIL', primaryContactName: 'Near Owner', primaryContactEmail: `near_${suffix}@wynkie-test.local`, primaryContactPhone: '+919000000001' },
        { id: vendor2Id, legalName: 'Far Mart', tradeName: 'Far Mart', slug: `far-mart-${suffix}`, status: 'ACTIVE', businessType: 'RETAIL', primaryContactName: 'Far Owner', primaryContactEmail: `far_${suffix}@wynkie-test.local`, primaryContactPhone: '+919000000002' },
      ],
    });

    await prisma.$executeRaw`
      INSERT INTO public.vendor_branches (id, vendor_id, branch_code, name, slug, phone_number, address_line1, city, state, postal_code, latitude, longitude, location_geog, is_active, is_temporarily_closed, updated_at)
      VALUES
        (${branchNearId}::uuid, ${vendorId}::uuid, ${'BR1-' + suffix}, 'Near Branch', ${'br-near-' + suffix}, '+919000000011', 'MG Road', 'Bengaluru', 'KA', '560001', ${nearLat}, ${nearLng}, ST_SetSRID(ST_MakePoint(${nearLng}, ${nearLat}), 4326)::geography, true, false, NOW()),
        (${branchFarId}::uuid, ${vendor2Id}::uuid, ${'BR2-' + suffix}, 'Far Branch', ${'br-far-' + suffix}, '+919000000012', 'Bandra', 'Mumbai', 'MH', '400050', ${farLat}, ${farLng}, ST_SetSRID(ST_MakePoint(${farLng}, ${farLat}), 4326)::geography, true, false, NOW());
    `;

    await prisma.catalogProduct.createMany({
      data: [
        { id: prodNearId, categoryId: catId, canonicalTitle: `Café Basmati Rice ${suffix}`, slug: `cafe-basmati-${suffix}`, description: 'Aromatic long grain basmati rice' },
        { id: prodDraftId, categoryId: catId, canonicalTitle: `Secret Draft Rice ${suffix}`, slug: `draft-rice-${suffix}`, description: 'Unpublished draft item' },
      ],
    });

    await prisma.vendorListing.createMany({
      data: [
        {
          id: listingNearId,
          vendorId,
          catalogProductId: prodNearId,
          categoryId: catId,
          title: `Café Basmati Rice 5kg ${suffix}`,
          slug: `cafe-basmati-5kg-${suffix}`,
          description: 'Premium aged basmati rice for biryani',
          listingStatus: 'PUBLISHED',
        },
        {
          id: listingFarId,
          vendorId: vendor2Id,
          catalogProductId: prodNearId,
          categoryId: catId,
          title: `Far Mumbai Basmati Rice 5kg ${suffix}`,
          slug: `far-basmati-5kg-${suffix}`,
          description: 'Mumbai basmati rice',
          listingStatus: 'PUBLISHED',
        },
        {
          id: listingDraftId,
          vendorId,
          catalogProductId: prodDraftId,
          categoryId: catId,
          title: `Secret Draft Rice ${suffix}`,
          slug: `secret-draft-rice-${suffix}`,
          description: 'Unpublished draft listing',
          listingStatus: 'DRAFT',
        },
      ],
    });

    await prisma.listingVariant.createMany({
      data: [
        { id: varNearId, listingId: listingNearId, vendorSku: `SKU-NEAR-${suffix}`, variantTitle: '5kg', mrp: 550, sellingPrice: 450, isActive: true },
        { id: varFarId, listingId: listingFarId, vendorSku: `SKU-FAR-${suffix}`, variantTitle: '5kg', mrp: 550, sellingPrice: 420, isActive: true },
        { id: varDraftId, listingId: listingDraftId, vendorSku: `SKU-DRAFT-${suffix}`, variantTitle: '5kg', mrp: 500, sellingPrice: 300, isActive: true },
      ],
    });

    const gtin = `890${String(Date.now()).slice(-10)}`;
    await prisma.productIdentifier.create({
      data: {
        listingVariantId: varNearId,
        vendorId,
        idType: 'EAN_13',
        idValue: gtin,
      },
    });

    await prisma.inventoryBalance.create({
      data: {
        branchId: branchNearId,
        listingVariantId: varNearId,
        onHandQty: 10,
        reservedQty: 0,
      },
    });

    // Embed near listing in pgvector
    const docVec = await embedProvider.generateEmbedding(`Cafe Basmati Rice 5kg ${suffix} Premium aged basmati rice`, { taskType: 'RETRIEVAL_DOCUMENT' });
    await vectorRepo.upsertEmbedding({
      entityType: 'VENDOR_LISTING',
      entityId: listingNearId,
      contentText: `Cafe Basmati Rice 5kg ${suffix}`,
      embedding: docVec.embedding,
      provider: docVec.provider,
      modelName: docVec.modelName,
      modelVersion: docVec.modelVersion,
      dimension: docVec.dimension,
    });

    console.log('[Phase6C-PG] 2/3 Running exact, FTS/unaccent, pg_trgm, pgvector & PostGIS hybrid queries...');
    // 1. Exact GTIN identifier match outranks everything
    const exactGtinRes = await hybridRepo.executeHybridSearch({
      query: gtin,
      parsedIntent: { normalizedKeywords: gtin, synonyms: [] },
      latitude: nearLat,
      longitude: nearLng,
      radiusKm: 10,
    });
    assert.ok(exactGtinRes.results.length >= 1);
    assert.equal(exactGtinRes.results[0].listingId, listingNearId);
    assert.equal(exactGtinRes.results[0].isExactMatch, true);

    // 2. Exact title match
    const exactTitleRes = await hybridRepo.findExactMatches({
      queryText: `Café Basmati Rice 5kg ${suffix}`,
      latitude: nearLat,
      longitude: nearLng,
      radiusKm: 10,
    });
    assert.equal(exactTitleRes.length, 1);
    assert.equal(exactTitleRes[0].listingId, listingNearId);

    // 3. PostgreSQL FTS + unaccent ('Cafe' matches 'Café') + PostGIS radius excludes far & draft listings
    const ftsUnaccent = await hybridRepo.findLexicalMatches({
      keywords: `Cafe Basmati ${suffix}`,
      synonyms: ['rice'],
      maxPrice: 500,
      inStockOnly: true,
      latitude: nearLat,
      longitude: nearLng,
      radiusKm: 10,
    });
    assert.ok(ftsUnaccent.some((r) => r.listingId === listingNearId));
    assert.ok(!ftsUnaccent.some((r) => r.listingId === listingFarId), 'Far branch outside 10km must be excluded');
    assert.ok(!ftsUnaccent.some((r) => r.listingId === listingDraftId), 'DRAFT listing must be excluded');

    // 4. pg_trgm typo similarity ('Basmti' matches 'Basmati')
    const trigramRes = await hybridRepo.findLexicalMatches({
      keywords: `Cafe Basmti Rice 5kg ${suffix}`,
      latitude: nearLat,
      longitude: nearLng,
      radiusKm: 10,
    });
    assert.ok(trigramRes.some((r) => r.listingId === listingNearId));

    // 5. Price constraint exclusion (maxPrice: 400 excludes sellingPrice 450)
    const priceExcluded = await hybridRepo.findLexicalMatches({
      keywords: `Basmati ${suffix}`,
      maxPrice: 400,
      latitude: nearLat,
      longitude: nearLng,
      radiusKm: 10,
    });
    assert.equal(priceExcluded.length, 0);

    // 6. pgvector + PostGIS ST_DWithin / ST_Distance + Hybrid RRF
    const qVec = await embedProvider.generateEmbedding(`Cafe Basmati Rice ${suffix}`, { taskType: 'RETRIEVAL_QUERY' });
    const vecHybrid = await vectorRepo.hybridSearch({
      queryVector: qVec.embedding,
      queryEmbedding: qVec,
      latitude: nearLat,
      longitude: nearLng,
      radiusKm: 10,
      maxPrice: 500,
    });
    assert.ok(vecHybrid.results.some((r) => r.listingId === listingNearId));
    assert.ok(typeof vecHybrid.results[0].nearestBranchDistanceMeters === 'number');
    assert.ok(vecHybrid.results[0].nearestBranchDistanceMeters < 100);

    const fullHybrid = await hybridRepo.executeHybridSearch({
      query: `Cafe Basmati ${suffix}`,
      parsedIntent: { normalizedKeywords: `Cafe Basmati ${suffix}`, synonyms: ['rice'], maxPrice: 500 },
      queryEmbeddingResult: qVec,
      categoryId: catId,
      inStockOnly: true,
      latitude: nearLat,
      longitude: nearLng,
      radiusKm: 10,
      vectorSearchRepo: vectorRepo,
    });
    assert.equal(fullHybrid.results[0].listingId, listingNearId);
    assert.ok(fullHybrid.pipelineDiagnostics.hasGeospatialFilter);

    // 7. UNKNOWN provenance rejected
    await assert.rejects(
      () => vectorRepo.hybridSearch({ queryVector: qVec.embedding, provider: 'UNKNOWN', modelName: 'legacy', dimension: 1536 }),
      (e) => e.statusCode === 400
    );

    console.log('[Phase6C-PG] 3/3 Running onekeep_app RLS isolation verification...');
    // 8. Restricted runtime role / RLS verification on vendor_listings under onekeep_app
    const roleExists = await prisma.$queryRaw`SELECT 1 FROM pg_roles WHERE rolname = 'onekeep_app'`;
    if (roleExists.length > 0) {
      await prisma.$executeRawUnsafe(`ALTER TABLE public.vendor_listings ENABLE ROW LEVEL SECURITY`);
      await prisma.$executeRawUnsafe(`DROP POLICY IF EXISTS phase6c_test_vl_isolation ON public.vendor_listings`);
      await prisma.$executeRawUnsafe(`
        CREATE POLICY phase6c_test_vl_isolation ON public.vendor_listings
          FOR SELECT TO onekeep_app
          USING (
            listing_status = 'PUBLISHED'
            OR vendor_id::text = NULLIF(current_setting('app.current_vendor_id', true), '')
            OR current_setting('app.current_user_role', true) = 'CORE_ADMIN'
          )
      `);
      await prisma.$executeRawUnsafe(`GRANT SELECT ON public.vendor_listings TO onekeep_app`);

      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE onekeep_app`);
        await tx.$executeRawUnsafe(`SELECT set_config('app.current_vendor_id', '', true)`);
        await tx.$executeRawUnsafe(`SELECT set_config('app.current_user_role', '', true)`);
        const visibleDraftsAnon = await tx.$queryRaw`
          SELECT id FROM public.vendor_listings WHERE id = ${listingDraftId}::uuid
        `;
        assert.equal(visibleDraftsAnon.length, 0, 'Restricted role must not see unpublished DRAFT listings');

        // Cross-vendor isolation: vendor2 cannot see vendor1 DRAFT
        await tx.$executeRawUnsafe(`SELECT set_config('app.current_vendor_id', '${vendor2Id}', true)`);
        const visibleCrossVendor = await tx.$queryRaw`
          SELECT id FROM public.vendor_listings WHERE id = ${listingDraftId}::uuid
        `;
        assert.equal(visibleCrossVendor.length, 0, 'Cross-vendor restricted role must not see another vendor DRAFT listing');

        // Owner vendor isolation: vendor1 CAN see its own DRAFT
        await tx.$executeRawUnsafe(`SELECT set_config('app.current_vendor_id', '${vendorId}', true)`);
        const visibleOwn = await tx.$queryRaw`
          SELECT id FROM public.vendor_listings WHERE id = ${listingDraftId}::uuid
        `;
        assert.equal(visibleOwn.length, 1, 'Owner vendor should see its own DRAFT listing under RLS');
      });
    }
  } finally {
    console.log('[Phase6C-PG] Cleaning up & disconnecting Prisma/Redis...');
    try {
      await prisma.$executeRaw`DELETE FROM public.content_embeddings WHERE entity_id = ${listingNearId}::uuid`.catch(() => {});
      await prisma.inventoryBalance.deleteMany({ where: { listingVariantId: { in: [varNearId, varFarId, varDraftId] } } }).catch(() => {});
      await prisma.productIdentifier.deleteMany({ where: { listingVariantId: varNearId } }).catch(() => {});
      await prisma.listingVariant.deleteMany({ where: { listingId: { in: [listingNearId, listingFarId, listingDraftId] } } }).catch(() => {});
      await prisma.vendorListing.deleteMany({ where: { id: { in: [listingNearId, listingFarId, listingDraftId] } } }).catch(() => {});
      await prisma.catalogProduct.deleteMany({ where: { id: { in: [prodNearId, prodDraftId] } } }).catch(() => {});
      await prisma.vendorBranch.deleteMany({ where: { id: { in: [branchNearId, branchFarId] } } }).catch(() => {});
      await prisma.vendor.deleteMany({ where: { id: { in: [vendorId, vendor2Id] } } }).catch(() => {});
      await prisma.category.deleteMany({ where: { id: catId } }).catch(() => {});
    } finally {
      try {
        const { redisManager } = require('../src/infrastructure/cache/redis.client');
        await redisManager.disconnect().catch(() => {});
      } catch {}
      await disconnectPrisma().catch(() => {});
      console.log('[Phase6C-PG] Cleanup complete.');
    }
  }
});
