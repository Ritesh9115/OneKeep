// =========================================================================
// ONE KEEP — Part 4: Categories, Catalogue, Listings, Media, Geospatial & AI Search
// Full Domain Verification Test Suite
// =========================================================================

const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { PassThrough } = require('stream');
const crypto = require('crypto');

const { createApp } = require('../src/app');
const { setPrismaClient } = require('../src/infrastructure/prisma/client');
const { createTestToken } = require('../src/infrastructure/auth/supabaseAuth');
const CategoryRepository = require('../src/repositories/CategoryRepository');
const CatalogRepository = require('../src/repositories/CatalogRepository');
const ListingRepository = require('../src/repositories/ListingRepository');
const MediaRepository = require('../src/repositories/MediaRepository');
const SpatialRepository = require('../src/repositories/SpatialRepository');
const AiMetadataRepository = require('../src/repositories/AiMetadataRepository');
const VectorSearchRepository = require('../src/repositories/VectorSearchRepository');
const EmbeddingProvider = require('../src/infrastructure/ai/embedding-provider');
const { validateProductIdentifier } = require('../src/shared/utils/product-identifiers');
const {
  validateMagicBytes,
  validateFileSize,
  validateImageDimensions,
  stripExifGps,
} = require('../src/shared/utils/media-validator');
const CategoryService = require('../src/modules/catalog/category.service');
const CatalogService = require('../src/modules/catalog/catalog.service');
const ListingService = require('../src/modules/catalog/listing.service');
const MediaService = require('../src/modules/media/media.service');
const DiscoveryService = require('../src/modules/search/discovery.service');
const AiSearchService = require('../src/modules/search/ai-search.service');

/**
 * Pure in-process HTTP dispatcher for testing Express endpoints
 */
function dispatch(app, options = {}) {
  return new Promise((resolve) => {
    const { method = 'GET', url = '/', headers = {}, body = null } = options;

    const reqSocket = new PassThrough();
    const req = new http.IncomingMessage(reqSocket);
    req.method = method;
    req.url = url;

    const formattedHeaders = {
      host: 'localhost',
      'x-forwarded-for': options.headers?.['x-forwarded-for'] || `10.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`,
      ...headers,
    };
    let bodyBuffer = null;
    if (body) {
      bodyBuffer = typeof body === 'string' ? Buffer.from(body) : Buffer.from(JSON.stringify(body));
      formattedHeaders['content-type'] = formattedHeaders['content-type'] || 'application/json';
      formattedHeaders['content-length'] = bodyBuffer.length;
    }
    req.headers = formattedHeaders;

    const resSocket = new PassThrough();
    const res = new http.ServerResponse(req);
    res.assignSocket(resSocket);

    let rawOutput = '';
    resSocket.on('data', (chunk) => {
      rawOutput += chunk.toString();
    });

    res.on('finish', () => {
      const headerEndIndex = rawOutput.indexOf('\r\n\r\n');
      const resBody = headerEndIndex !== -1 ? rawOutput.substring(headerEndIndex + 4) : rawOutput;
      resolve({
        statusCode: res.statusCode,
        statusMessage: res.statusMessage,
        headers: res.getHeaders(),
        body: resBody,
        json: () => {
          try {
            return JSON.parse(resBody);
          } catch (e) {
            return null;
          }
        },
      });
    });

    if (bodyBuffer) {
      req.push(bodyBuffer);
    }
    req.push(null);
    app.handle(req, res);
  });
}

/**
 * In-memory Mock Prisma client tailored for Part 4
 */
function createMockPrisma() {
  const categories = new Map();
  const categoryAttributeDefinitions = new Map();
  const brands = new Map();
  const catalogProducts = new Map();
  const catalogVariants = new Map();
  const productIdentifiers = new Map();
  const vendors = new Map();
  const vendorBranches = new Map();
  const branchOperatingHours = new Map();
  const branchTemporaryClosures = new Map();
  const vendorListings = new Map();
  const listingVariants = new Map();
  const listingAttributeValues = new Map();
  const mediaAssets = new Map();
  const mediaDerivatives = new Map();
  const catalogProductMedia = new Map();
  const listingMedia = new Map();
  const aiInteractionSessions = new Map();
  const aiInteractionMessages = new Map();
  const aiSearchQueryLogs = new Map();
  const users = new Map();
  const authSessions = new Map();
  const platformRoles = new Map();
  const userPlatformRoles = new Map();
  const vendorMemberships = new Map();
  const contentEmbeddings = new Map();
  const securityAuditLogs = new Map();
  const inventoryBalances = new Map();

  // Seed default admin role and user
  const adminRole = { id: 'role-core-admin', roleCode: 'CORE_ADMIN', name: 'Core Admin', isActive: true };
  platformRoles.set(adminRole.id, adminRole);

  const client = {
    _stores: {
      categories,
      categoryAttributeDefinitions,
      brands,
      catalogProducts,
      catalogVariants,
      productIdentifiers,
      vendors,
      vendorBranches,
      branchOperatingHours,
      branchTemporaryClosures,
      vendorListings,
      listingVariants,
      listingAttributeValues,
      mediaAssets,
      mediaDerivatives,
      catalogProductMedia,
      listingMedia,
      aiInteractionSessions,
      aiInteractionMessages,
      aiSearchQueryLogs,
      users,
      platformRoles,
      userPlatformRoles,
      vendorMemberships,
      contentEmbeddings,
      securityAuditLogs,
      inventoryBalances,
    },
    $transaction: async (fn) => {
      if (typeof fn === 'function') {
        return fn(client);
      }
      return Promise.all(fn);
    },
    $executeRaw: async (query, ...params) => {
      const qStr = String(query && query.raw ? query.raw.join(' ') : query);
      if (qStr.includes('content_embeddings')) {
        const entityType = params[0] || 'VENDOR_LISTING';
        const entityId = params[1];
        const contentText = params[2];
        const contentSha256 = params[3];
        const provider = params[4] || 'OPENAI';
        const modelName = params[5] || 'text-embedding-3-small';
        const modelVersion = params[6] || '1.0';
        const dimension = params[7] || 1536;
        contentEmbeddings.set(`${entityType}:${entityId}`, {
          entityType,
          entityId,
          contentText,
          contentSha256,
          provider,
          modelName,
          modelVersion,
          dimension,
        });
      }
      return 1;
    },
    $queryRaw: async (query, ...params) => {
      const qStr = String(query && query.raw ? query.raw.join(' ') : query);

      if (qStr.includes('content_sha256')) {
        const stored = Array.from(contentEmbeddings.values())[0];
        if (stored) {
          return [{ content_sha256: stored.contentSha256, model_name: stored.modelName, model_version: stored.modelVersion }];
        }
        return [];
      }

      if (qStr.includes('content_embeddings') || qStr.includes('hybridScore') || qStr.includes('embedding <=>')) {
        return Array.from(vendorListings.values()).map((l) => ({
          listingId: l.id,
          id: l.id,
          title: l.title,
          slug: l.slug,
          description: l.description,
          categoryId: l.categoryId,
          vendorId: l.vendorId,
          vendorTradeName: 'Kollam Supermart',
          categoryName: 'Beverages',
          minSellingPrice: 150.00,
          minMrp: 180.00,
          semanticSimilarity: 0.94,
          nearestBranchDistanceMeters: 1200,
          hybridScore: 0.88,
          similarityScore: 0.94,
          distanceMeters: 1200,
        }));
      }

      // Spatial mock branch query with camelCase aliases matching SpatialRepository SQL
      return Array.from(vendorBranches.values()).map((b) => ({
        id: b.id,
        vendorId: b.vendorId,
        vendorTradeName: 'Kollam Supermart',
        vendorSlug: 'kollam-supermart',
        branchCode: b.branchCode || 'BR-01',
        branchName: b.branchName || b.name,
        branchSlug: b.branchSlug || 'kollam-central',
        phoneNumber: b.phoneNumber || '+919999900000',
        latitude: Number(b.latitude),
        longitude: Number(b.longitude),
        distanceMeters: 1500,
        addressLine1: b.addressLine1,
        addressLine2: b.addressLine2,
        city: b.city,
        state: b.state,
        postalCode: b.postalCode,
        isActive: b.isActive,
        isPickupEnabled: b.isPickupEnabled !== false,
        isDeliveryEnabled: b.isDeliveryEnabled !== false,
        isTemporarilyClosed: false,
        deliveryRadiusKm: Number(b.deliveryRadiusKm || 10),
      }));
    },
    user: {
      findUnique: async ({ where }) => {
        let u = null;
        if (where.id) u = users.get(where.id);
        if (!u && where.email) {
          for (const cand of users.values()) if (cand.email === where.email) { u = cand; break; }
        }
        if (!u) return null;
        const uRoles = Array.from(userPlatformRoles.values())
          .filter((r) => r.userId === u.id)
          .map((r) => ({
            ...r,
            role: { ...platformRoles.get(r.roleId), permissions: [] },
          }));
        const uMemberships = Array.from(vendorMemberships.values())
          .filter((m) => m.userId === u.id && m.status === 'ACTIVE');
        return {
          ...u,
          platformRoles: uRoles,
          vendorMemberships: uMemberships,
        };
      },
    },
    authSession: {
      findUnique: async ({ where }) => {
        if (where.id) return authSessions.get(where.id) || null;
        if (where.supabaseSessionId) {
          for (const s of authSessions.values()) {
            if (s.supabaseSessionId === where.supabaseSessionId) return s;
          }
        }
        return null;
      },
      findFirst: async ({ where }) => {
        for (const s of authSessions.values()) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.supabaseSessionId && s.supabaseSessionId !== where.supabaseSessionId) continue;
          if (where.isRevoked !== undefined && s.isRevoked !== where.isRevoked) continue;
          return s;
        }
        return null;
      },
      findMany: async ({ where }) => {
        const results = [];
        for (const s of authSessions.values()) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.isRevoked !== undefined && s.isRevoked !== where.isRevoked) continue;
          results.push(s);
        }
        return results;
      },
      create: async ({ data }) => {
        const row = {
          ...data,
          id: data.id || crypto.randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        authSessions.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = authSessions.get(where.id);
        if (!existing) throw new Error('Session not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        authSessions.set(where.id, updated);
        return updated;
      },
    },
    vendor: {
      findUnique: async ({ where }) => {
        const v = vendors.get(where.id);
        if (!v) return null;
        return {
          ...v,
          memberships: v.memberships || [
            {
              id: 'mem-owner-1',
              status: 'ACTIVE',
              vendorRole: { roleCode: 'VENDOR_OWNER' },
              user: { id: 'u-owner-1', isActive: true, isSuspended: false },
            },
          ],
          complianceDocuments: v.complianceDocuments || [
            {
              id: 'doc-fssai',
              documentType: 'FSSAI',
              status: 'VERIFIED',
              expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
            },
            {
              id: 'doc-pan',
              documentType: 'PAN_CARD',
              status: 'VERIFIED',
              expiresAt: null,
            },
          ],
          branches: v.branches || [],
        };
      },
      findMany: async () => Array.from(vendors.values()),
    },
    vendorComplianceDocument: {
      findMany: async ({ where }) => [
        {
          id: 'doc-fssai',
          vendorId: where?.vendorId,
          documentType: 'FSSAI',
          status: 'VERIFIED',
          expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        },
      ],
    },
    complianceRule: {
      findMany: async () => [],
    },
    vendorBranch: {
      findUnique: async ({ where }) => vendorBranches.get(where.id) || null,
      findMany: async () => Array.from(vendorBranches.values()),
    },
    category: {
      findUnique: async ({ where }) => {
        if (where.id) return categories.get(where.id) || null;
        if (where.slug) {
          for (const c of categories.values()) if (c.slug === where.slug) return c;
        }
        return null;
      },
      create: async ({ data }) => {
        const id = data.id || `cat-${crypto.randomUUID()}`;
        const record = {
          id,
          name: data.name,
          slug: data.slug,
          parentId: data.parentId || null,
          depth: data.depth || 1,
          verticalType: data.verticalType || 'PRODUCT',
          displayOrder: data.displayOrder || 0,
          isEnabled: data.isEnabled !== false,
          iconMediaId: data.iconMediaId || null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        categories.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const existing = categories.get(where.id);
        if (!existing) return null;
        const updated = { ...existing, ...data, updatedAt: new Date() };
        categories.set(where.id, updated);
        return updated;
      },
      findMany: async ({ where = {}, orderBy = [] } = {}) => {
        let list = Array.from(categories.values());
        if (where.isEnabled !== undefined) list = list.filter((c) => c.isEnabled === where.isEnabled);
        if (where.verticalType) list = list.filter((c) => c.verticalType === where.verticalType);
        if (where.name?.contains) {
          const needle = where.name.contains.toLowerCase();
          list = list.filter((c) => c.name.toLowerCase().includes(needle));
        }
        return list.map((c) => ({
          ...c,
          attributeDefinitions: Array.from(categoryAttributeDefinitions.values()).filter((ad) => ad.categoryId === c.id),
        }));
      },
      delete: async ({ where }) => {
        const c = categories.get(where.id);
        categories.delete(where.id);
        return c;
      },
      count: async ({ where = {} } = {}) => {
        if (where.parentId) return Array.from(categories.values()).filter((c) => c.parentId === where.parentId).length;
        return categories.size;
      },
      updateMany: async ({ where = {}, data }) => {
        let cnt = 0;
        for (const cat of categories.values()) {
          if (!where.parentId || cat.parentId === where.parentId) {
            Object.assign(cat, data);
            cnt++;
          }
        }
        return { count: cnt };
      },
    },
    categoryAttributeDefinition: {
      upsert: async ({ where, update, create }) => {
        let existing = null;
        for (const ad of categoryAttributeDefinitions.values()) {
          if (where.categoryId_attributeKey && ad.categoryId === where.categoryId_attributeKey.categoryId && ad.attributeKey === where.categoryId_attributeKey.attributeKey) {
            existing = ad;
            break;
          }
        }
        if (existing) {
          const updated = { ...existing, ...update, updatedAt: new Date() };
          categoryAttributeDefinitions.set(existing.id, updated);
          return updated;
        }
        const id = `attr-${crypto.randomUUID()}`;
        const record = { id, ...create, createdAt: new Date(), updatedAt: new Date() };
        categoryAttributeDefinitions.set(id, record);
        return record;
      },
      findMany: async ({ where = {} } = {}) => {
        let list = Array.from(categoryAttributeDefinitions.values());
        if (where.categoryId) list = list.filter((a) => a.categoryId === where.categoryId);
        return list;
      },
    },
    brand: {
      findUnique: async ({ where }) => {
        if (where.id) return brands.get(where.id) || null;
        if (where.slug) {
          for (const b of brands.values()) if (b.slug === where.slug) return b;
        }
        return null;
      },
      create: async ({ data }) => {
        const id = data.id || `brand-${crypto.randomUUID()}`;
        const record = {
          id,
          name: data.name,
          slug: data.slug,
          logoMediaId: data.logoMediaId || null,
          isVerified: data.isVerified || false,
          isActive: data.isActive !== false,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        brands.set(id, record);
        return record;
      },
      findMany: async ({ where = {} } = {}) => {
        let list = Array.from(brands.values());
        if (where.isActive !== undefined) list = list.filter((b) => b.isActive === where.isActive);
        if (where.name?.contains) {
          const needle = where.name.contains.toLowerCase();
          list = list.filter((b) => b.name.toLowerCase().includes(needle));
        }
        return list;
      },
      count: async () => brands.size,
    },
    catalogProduct: {
      findUnique: async ({ where }) => {
        const p = catalogProducts.get(where.id);
        if (!p) return null;
        return {
          ...p,
          category: categories.get(p.categoryId) || null,
          brand: p.brandId ? brands.get(p.brandId) || null : null,
          variants: Array.from(catalogVariants.values())
            .filter((v) => v.catalogProductId === p.id)
            .map((v) => ({
              ...v,
              productIdentifiers: Array.from(productIdentifiers.values()).filter((pi) => pi.catalogVariantId === v.id),
            })),
          productMedia: Array.from(catalogProductMedia.values())
            .filter((cpm) => cpm.catalogProductId === p.id)
            .map((cpm) => ({
              ...cpm,
              mediaAsset: mediaAssets.get(cpm.mediaAssetId) || null,
            })),
        };
      },
      create: async ({ data }) => {
        const id = data.id || `cp-${crypto.randomUUID()}`;
        const record = {
          id,
          categoryId: data.categoryId,
          brandId: data.brandId || null,
          canonicalTitle: data.canonicalTitle,
          slug: data.slug,
          description: data.description || null,
          verticalType: data.verticalType || 'PRODUCT',
          isActive: data.isActive !== false,
          isCanonicalVerified: data.isCanonicalVerified || false,
          primaryMediaId: data.primaryMediaId || null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        catalogProducts.set(id, record);
        return client.catalogProduct.findUnique({ where: { id } });
      },
      findMany: async ({ where = {}, take = 50, skip = 0 } = {}) => {
        let list = Array.from(catalogProducts.values());
        if (where.isActive !== undefined) list = list.filter((p) => p.isActive === where.isActive);
        if (where.categoryId) list = list.filter((p) => p.categoryId === where.categoryId);
        if (where.brandId) list = list.filter((p) => p.brandId === where.brandId);
        if (where.canonicalTitle?.contains) {
          const needle = where.canonicalTitle.contains.toLowerCase();
          list = list.filter((p) => p.canonicalTitle.toLowerCase().includes(needle));
        }
        return list.slice(skip, skip + take).map((p) => ({
          ...p,
          category: categories.get(p.categoryId) || null,
          brand: p.brandId ? brands.get(p.brandId) || null : null,
          variants: Array.from(catalogVariants.values()).filter((v) => v.catalogProductId === p.id),
          productMedia: Array.from(catalogProductMedia.values()).filter((cpm) => cpm.catalogProductId === p.id),
        }));
      },
      count: async ({ where = {} } = {}) => {
        if (where.categoryId) return Array.from(catalogProducts.values()).filter((p) => p.categoryId === where.categoryId).length;
        return catalogProducts.size;
      },
      updateMany: async ({ where = {}, data }) => {
        let cnt = 0;
        for (const p of catalogProducts.values()) {
          if (!where.categoryId || p.categoryId === where.categoryId) {
            Object.assign(p, data);
            cnt++;
          }
        }
        return { count: cnt };
      },
    },
    catalogVariant: {
      findUnique: async ({ where }) => catalogVariants.get(where.id) || null,
      create: async ({ data }) => {
        const id = data.id || `cvar-${crypto.randomUUID()}`;
        const record = {
          id,
          catalogProductId: data.catalogProductId,
          variantName: data.variantName,
          skuCanonical: data.skuCanonical,
          attributesJson: data.attributesJson || {},
          primaryMediaId: data.primaryMediaId || null,
          isActive: data.isActive !== false,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        catalogVariants.set(id, record);
        return {
          ...record,
          productIdentifiers: [],
        };
      },
    },
    productIdentifier: {
      create: async ({ data }) => {
        const id = data.id || `pid-${crypto.randomUUID()}`;
        const record = {
          id,
          catalogVariantId: data.catalogVariantId || null,
          listingVariantId: data.listingVariantId || null,
          idType: data.idType,
          idValue: data.idValue,
          isPrimary: data.isPrimary || false,
          createdAt: new Date(),
        };
        productIdentifiers.set(id, record);
        return record;
      },
    },
    vendorListing: {
      findUnique: async ({ where }) => {
        const l = vendorListings.get(where.id);
        if (!l) return null;
        const cat = categories.get(l.categoryId);
        const attrDefs = Array.from(categoryAttributeDefinitions.values()).filter((ad) => ad.categoryId === l.categoryId);
        return {
          ...l,
          vendor: vendors.get(l.vendorId) || null,
          category: cat ? { ...cat, attributeDefinitions: attrDefs } : null,
          catalogProduct: l.catalogProductId ? await client.catalogProduct.findUnique({ where: { id: l.catalogProductId } }) : null,
          variants: Array.from(listingVariants.values()).filter((v) => v.listingId === l.id),
          attributeValues: Array.from(listingAttributeValues.values()).filter((av) => av.listingId === l.id),
          media: Array.from(listingMedia.values())
            .filter((lm) => lm.listingId === l.id)
            .map((lm) => ({
              ...lm,
              mediaAsset: mediaAssets.get(lm.mediaAssetId) || null,
            })),
        };
      },
      create: async ({ data }) => {
        const id = data.id || `list-${crypto.randomUUID()}`;
        const record = {
          id,
          vendorId: data.vendorId,
          catalogProductId: data.catalogProductId || null,
          categoryId: data.categoryId,
          title: data.title,
          slug: data.slug,
          description: data.description || null,
          listingStatus: data.listingStatus || 'DRAFT',
          isAvailableOnline: data.isAvailableOnline !== false,
          isAvailablePos: data.isAvailablePos !== false,
          publishedAt: data.publishedAt || null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        vendorListings.set(id, record);
        return client.vendorListing.findUnique({ where: { id } });
      },
      update: async ({ where, data }) => {
        const existing = vendorListings.get(where.id);
        if (!existing) return null;
        const updated = { ...existing, ...data, updatedAt: new Date() };
        vendorListings.set(where.id, updated);
        return client.vendorListing.findUnique({ where: { id: where.id } });
      },
      findMany: async ({ where = {}, take = 50, skip = 0 } = {}) => {
        let list = Array.from(vendorListings.values());
        if (where.vendorId) {
          if (where.vendorId.in) list = list.filter((l) => where.vendorId.in.includes(l.vendorId));
          else list = list.filter((l) => l.vendorId === where.vendorId);
        }
        if (where.categoryId) list = list.filter((l) => l.categoryId === where.categoryId);
        if (where.listingStatus) list = list.filter((l) => l.listingStatus === where.listingStatus);
        if (where.OR) {
          list = list.filter((l) => {
            return where.OR.some((cond) => {
              if (cond.title?.contains) return l.title.toLowerCase().includes(cond.title.contains.toLowerCase());
              if (cond.description?.contains) return (l.description || '').toLowerCase().includes(cond.description.contains.toLowerCase());
              if (cond.categoryId?.in) return cond.categoryId.in.includes(l.categoryId);
              return false;
            });
          });
        }
        if (where.variants?.some?.sellingPrice?.lte != null) {
          const maxP = where.variants.some.sellingPrice.lte;
          list = list.filter((l) => {
            const vars = Array.from(listingVariants.values()).filter((v) => v.listingId === l.id && v.isActive);
            return vars.some((v) => Number(v.sellingPrice) <= maxP);
          });
        }
        return list.slice(skip, skip + take).map((l) => ({
          ...l,
          vendor: vendors.get(l.vendorId) || null,
          category: categories.get(l.categoryId) || null,
          variants: Array.from(listingVariants.values()).filter((v) => v.listingId === l.id),
          media: Array.from(listingMedia.values()).filter((lm) => lm.listingId === l.id),
        }));
      },
      count: async ({ where = {} } = {}) => {
        if (where.categoryId) return Array.from(vendorListings.values()).filter((l) => l.categoryId === where.categoryId).length;
        const items = await client.vendorListing.findMany({ where, take: 9999 });
        return items.length;
      },
      updateMany: async ({ where = {}, data }) => {
        let cnt = 0;
        for (const l of vendorListings.values()) {
          if (!where.categoryId || l.categoryId === where.categoryId) {
            Object.assign(l, data);
            cnt++;
          }
        }
        return { count: cnt };
      },
    },
    listingVariant: {
      findUnique: async ({ where, include }) => {
        const v = listingVariants.get(where.id);
        if (!v) return null;
        return {
          ...v,
          listing: vendorListings.get(v.listingId) || null,
          identifiers: Array.from(productIdentifiers.values()).filter((pi) => pi.listingVariantId === v.id),
        };
      },
      create: async ({ data }) => {
        const id = data.id || `lvar-${crypto.randomUUID()}`;
        const record = {
          id,
          listingId: data.listingId,
          catalogVariantId: data.catalogVariantId || null,
          vendorSku: data.vendorSku,
          variantTitle: data.variantTitle,
          currency: data.currency || 'INR',
          mrp: Number(data.mrp),
          sellingPrice: Number(data.sellingPrice),
          costPrice: data.costPrice != null ? Number(data.costPrice) : null,
          quantityUnit: data.quantityUnit || 'PCS',
          isWeighted: data.isWeighted || false,
          attributesJson: data.attributesJson || {},
          isActive: data.isActive !== false,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        listingVariants.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const existing = listingVariants.get(where.id);
        if (!existing) return null;
        const updated = {
          ...existing,
          ...data,
          mrp: data.mrp != null ? Number(data.mrp) : existing.mrp,
          sellingPrice: data.sellingPrice != null ? Number(data.sellingPrice) : existing.sellingPrice,
          updatedAt: new Date(),
        };
        listingVariants.set(where.id, updated);
        return updated;
      },
    },
    listingAttributeValue: {
      upsert: async ({ where, update, create }) => {
        let existing = null;
        for (const av of listingAttributeValues.values()) {
          if (where.listingId_attributeDefinitionId &&
            av.listingId === where.listingId_attributeDefinitionId.listingId &&
            av.attributeDefinitionId === where.listingId_attributeDefinitionId.attributeDefinitionId) {
            existing = av;
            break;
          }
        }
        if (existing) {
          const updated = { ...existing, ...update, updatedAt: new Date() };
          listingAttributeValues.set(existing.id, updated);
          return updated;
        }
        const id = `lav-${crypto.randomUUID()}`;
        const record = { id, ...create, createdAt: new Date(), updatedAt: new Date() };
        listingAttributeValues.set(id, record);
        return record;
      },
      findMany: async ({ where = {} } = {}) => {
        let list = Array.from(listingAttributeValues.values());
        if (where.listingId) list = list.filter((av) => av.listingId === where.listingId);
        return list;
      },
    },
    mediaAsset: {
      findFirst: async ({ where }) => {
        if (where.contentSha256) {
          for (const m of mediaAssets.values()) {
            if (m.contentSha256 === where.contentSha256) return m;
          }
        }
        return null;
      },
      findUnique: async ({ where }) => {
        const asset = mediaAssets.get(where.id);
        if (!asset) return null;
        return {
          ...asset,
          derivatives: Array.from(mediaDerivatives.values()).filter((d) => d.mediaAssetId === asset.id),
        };
      },
      create: async ({ data }) => {
        const id = data.id || `media-${crypto.randomUUID()}`;
        const record = {
          id,
          vendorId: data.vendorId || null,
          uploadedByUserId: data.uploadedByUserId || null,
          s3Bucket: data.s3Bucket,
          s3Key: data.s3Key,
          originalFileName: data.originalFileName,
          mimeType: data.mimeType,
          fileSizeBytes: data.fileSizeBytes,
          contentSha256: data.contentSha256,
          perceptualHash: data.perceptualHash || null,
          width: data.width || null,
          height: data.height || null,
          moderationStatus: data.moderationStatus || 'PENDING',
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        mediaAssets.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const existing = mediaAssets.get(where.id);
        if (!existing) return null;
        const updated = { ...existing, ...data, updatedAt: new Date() };
        mediaAssets.set(where.id, updated);
        return updated;
      },
      findMany: async () => Array.from(mediaAssets.values()),
      deleteMany: async () => ({ count: 0 }),
    },
    mediaDerivative: {
      createMany: async ({ data }) => {
        const records = (Array.isArray(data) ? data : [data]).map((d) => {
          const id = `deriv-${crypto.randomUUID()}`;
          const rec = { id, ...d, createdAt: new Date() };
          mediaDerivatives.set(id, rec);
          return rec;
        });
        return { count: records.length };
      },
    },
    catalogProductMedia: {
      upsert: async ({ where, update, create }) => {
        const key = `${create.catalogProductId}_${create.mediaAssetId}`;
        const existing = catalogProductMedia.get(key);
        if (existing) {
          const updated = { ...existing, ...update };
          catalogProductMedia.set(key, updated);
          return updated;
        }
        const id = `cpm-${crypto.randomUUID()}`;
        const record = { id, ...create, createdAt: new Date() };
        catalogProductMedia.set(key, record);
        return record;
      },
    },
    listingMedia: {
      upsert: async ({ where, update, create }) => {
        const key = `${create.listingId}_${create.mediaAssetId}`;
        const existing = listingMedia.get(key);
        if (existing) {
          const updated = { ...existing, ...update };
          listingMedia.set(key, updated);
          return updated;
        }
        const id = `lm-${crypto.randomUUID()}`;
        const record = { id, ...create, createdAt: new Date() };
        listingMedia.set(key, record);
        return record;
      },
    },
    aiInteractionSession: {
      create: async ({ data }) => {
        const id = data.id || `ais-${crypto.randomUUID()}`;
        const record = { id, ...data, createdAt: new Date() };
        aiInteractionSessions.set(id, record);
        return record;
      },
    },
    aiInteractionMessage: {
      create: async ({ data }) => {
        const id = data.id || `aim-${crypto.randomUUID()}`;
        const record = { id, ...data, createdAt: new Date() };
        aiInteractionMessages.set(id, record);
        return record;
      },
    },
    aiSearchQueryLog: {
      create: async ({ data }) => {
        const id = data.id || `asql-${crypto.randomUUID()}`;
        const record = { id, ...data, createdAt: new Date() };
        aiSearchQueryLogs.set(id, record);
        return record;
      },
    },
    contentEmbedding: {
      findFirst: async ({ where }) => {
        for (const ce of contentEmbeddings.values()) {
          if (where.entityType && ce.entityType !== where.entityType) continue;
          if (where.entityId && ce.entityId !== where.entityId) continue;
          return ce;
        }
        return null;
      },
      upsert: async ({ where, update, create }) => {
        const key = `${where.entityType_entityId.entityType}:${where.entityType_entityId.entityId}`;
        const existing = contentEmbeddings.get(key);
        if (existing) {
          const updated = { ...existing, ...update, updatedAt: new Date() };
          contentEmbeddings.set(key, updated);
          return updated;
        }
        const record = {
          id: `ce-${crypto.randomUUID()}`,
          ...create,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        contentEmbeddings.set(key, record);
        return record;
      },
      deleteMany: async ({ where }) => {
        let count = 0;
        for (const [key, ce] of Array.from(contentEmbeddings.entries())) {
          if (where?.provider && ce.provider !== where.provider) continue;
          if (where?.modelName && ce.modelName !== where.modelName) continue;
          contentEmbeddings.delete(key);
          count++;
        }
        return { count };
      },
    },
    securityAuditLog: {
      create: async ({ data }) => {
        const id = `sal-${crypto.randomUUID()}`;
        const record = { id, ...data, createdAt: new Date() };
        securityAuditLogs.set(id, record);
        return record;
      },
      findMany: async () => Array.from(securityAuditLogs.values()),
    },
    inventoryBalance: {
      upsert: async ({ where, update, create }) => {
        const key = `${where.branchId_listingVariantId.branchId}_${where.branchId_listingVariantId.listingVariantId}`;
        const existing = inventoryBalances.get(key);
        if (existing) {
          const updated = { ...existing, ...update, updatedAt: new Date() };
          inventoryBalances.set(key, updated);
          return updated;
        }
        const record = {
          id: `ib-${crypto.randomUUID()}`,
          ...create,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        inventoryBalances.set(key, record);
        return record;
      },
      findMany: async ({ where }) => {
        let list = Array.from(inventoryBalances.values());
        if (where?.branchId) list = list.filter((b) => b.branchId === where.branchId);
        if (where?.listingVariantId) list = list.filter((b) => b.listingVariantId === where.listingVariantId);
        return list;
      },
    },
  };

  return client;
}

describe('ONE KEEP — Part 4: Categories, Catalogue, Listings, Media, Geospatial & AI Search', () => {
  let mockPrisma;
  let categoryRepo;
  let catalogRepo;
  let listingRepo;
  let mediaRepo;
  let spatialRepo;
  let aiMetadataRepo;
  let vectorSearchRepo;
  let embeddingProvider;
  let categoryService;
  let catalogService;
  let listingService;
  let mediaService;
  let discoveryService;
  let aiSearchService;
  let app;

  let testAdminUser;
  let testDistrictAdminUser;
  let testVendorUser;
  let testActiveVendor;
  let adminJwt;
  let districtAdminJwt;
  let vendorJwt;

  beforeEach(() => {
    mockPrisma = createMockPrisma();
    setPrismaClient(mockPrisma);

    // Repositories
    categoryRepo = new CategoryRepository(mockPrisma);
    catalogRepo = new CatalogRepository(mockPrisma);
    listingRepo = new ListingRepository(mockPrisma);
    mediaRepo = new MediaRepository(mockPrisma);
    spatialRepo = new SpatialRepository(mockPrisma);
    aiMetadataRepo = new AiMetadataRepository(mockPrisma);
    vectorSearchRepo = new VectorSearchRepository(mockPrisma);
    embeddingProvider = new EmbeddingProvider({ mockMode: true });

    // Services
    categoryService = new CategoryService(categoryRepo);
    catalogService = new CatalogService(catalogRepo);
    listingService = new ListingService(listingRepo);
    mediaService = new MediaService(mediaRepo);
    discoveryService = new DiscoveryService(spatialRepo, listingRepo);
    aiSearchService = new AiSearchService({
      listingRepo,
      categoryRepo,
      catalogRepo,
      aiMetadataRepo,
      vectorSearchRepo,
    });

    // App
    app = createApp();

    // Seed test users & roles
    testAdminUser = {
      id: 'usr-admin-1',
      email: 'admin@onekeep.io',
      phone: '+919999900001',
      status: 'ACTIVE',
      accountStatus: 'ACTIVE',
    };
    mockPrisma._stores.users.set(testAdminUser.id, testAdminUser);
    mockPrisma._stores.userPlatformRoles.set('upr-1', {
      id: 'upr-1',
      userId: testAdminUser.id,
      roleId: 'role-core-admin',
      isActive: true,
    });

    // Seed District Admin
    const distRole = { id: 'role-district-admin', roleCode: 'DISTRICT_ADMIN', name: 'District Admin', isActive: true };
    mockPrisma._stores.platformRoles.set(distRole.id, distRole);

    testDistrictAdminUser = {
      id: 'usr-dist-admin-1',
      email: 'district.admin@onekeep.io',
      phone: '+919999900003',
      status: 'ACTIVE',
      accountStatus: 'ACTIVE',
    };
    mockPrisma._stores.users.set(testDistrictAdminUser.id, testDistrictAdminUser);
    mockPrisma._stores.userPlatformRoles.set('upr-dist-1', {
      id: 'upr-dist-1',
      userId: testDistrictAdminUser.id,
      roleId: distRole.id,
      isActive: true,
    });

    testVendorUser = {
      id: 'usr-vendor-1',
      email: 'vendor1@store.com',
      phone: '+919999900002',
      status: 'ACTIVE',
      accountStatus: 'ACTIVE',
    };
    mockPrisma._stores.users.set(testVendorUser.id, testVendorUser);

    testActiveVendor = {
      id: 'ven-supermart-1',
      tradeName: 'Kollam Supermart',
      legalBusinessName: 'Kollam Supermart Pvt Ltd',
      businessType: 'GROCERY',
      status: 'ACTIVE',
      isVerified: true,
      verificationStatus: 'VERIFIED',
    };
    mockPrisma._stores.vendors.set(testActiveVendor.id, testActiveVendor);

    mockPrisma._stores.vendorMemberships.set('vm-supermart-owner-1', {
      id: 'vm-supermart-owner-1',
      userId: testVendorUser.id,
      vendorId: testActiveVendor.id,
      status: 'ACTIVE',
      isAllBranches: true,
      branchScopeType: 'ALL_BRANCHES',
      vendor: {
        id: testActiveVendor.id,
        slug: 'kollam-supermart',
        tradeName: testActiveVendor.tradeName,
        status: testActiveVendor.status,
        verificationStatus: testActiveVendor.verificationStatus,
        isVerified: true,
        businessType: testActiveVendor.businessType,
      },
      vendorRole: {
        roleCode: 'VENDOR_OWNER',
        isActive: true,
        isOwnerRole: true,
        permissions: [
          { permission: { permissionKey: 'vendor:store:manage', isActive: true } },
          { permission: { permissionKey: 'vendor:listing:create', isActive: true } },
          { permission: { permissionKey: 'vendor:listing:publish', isActive: true } },
          { permission: { permissionKey: 'vendor:price:update', isActive: true } },
        ],
      },
      branchScopes: [],
    });

    adminJwt = createTestToken({ sub: testAdminUser.id, role: 'authenticated' });
    districtAdminJwt = createTestToken({ sub: testDistrictAdminUser.id, role: 'authenticated' });
    vendorJwt = createTestToken({ sub: testVendorUser.id, role: 'authenticated' });
  });

  // =========================================================================
  // 1. DYNAMIC CATEGORY TAXONOMY & HIERARCHY
  // =========================================================================
  describe('1. Dynamic Category Taxonomy & Hierarchy', () => {
    test('1.1 Creates root level category with depth = 1', async () => {
      const root = await categoryRepo.createCategory({
        name: 'Groceries & Gourmet',
        slug: 'groceries-gourmet',
        verticalType: 'PRODUCT',
        displayOrder: 1,
      });

      assert.equal(root.name, 'Groceries & Gourmet');
      assert.equal(root.depth, 1);
      assert.equal(root.parentId, null);
    });

    test('1.2 Creates subcategory (depth 2) and grandchild (depth 3)', async () => {
      const root = await categoryRepo.createCategory({
        name: 'Beverages',
        slug: 'beverages',
      });

      const sub = await categoryRepo.createCategory({
        name: 'Tea & Infusions',
        slug: 'tea-infusions',
        parentId: root.id,
      });

      const leaf = await categoryRepo.createCategory({
        name: 'Green Tea',
        slug: 'green-tea',
        parentId: sub.id,
      });

      assert.equal(sub.depth, 2);
      assert.equal(leaf.depth, 3);
      assert.equal(leaf.parentId, sub.id);
    });

    test('1.3 Strictly rejects 4th level category exceeding max depth 3', async () => {
      const root = await categoryRepo.createCategory({ name: 'L1', slug: 'l1' });
      const sub = await categoryRepo.createCategory({ name: 'L2', slug: 'l2', parentId: root.id });
      const leaf = await categoryRepo.createCategory({ name: 'L3', slug: 'l3', parentId: sub.id });

      await assert.rejects(
        async () => {
          await categoryRepo.createCategory({
            name: 'L4 Invalid',
            slug: 'l4-invalid',
            parentId: leaf.id,
          });
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /depth cannot exceed 3 levels/i);
          return true;
        }
      );
    });

    test('1.4 Builds structured nested category tree', async () => {
      const root = await categoryRepo.createCategory({ name: 'Electronics', slug: 'electronics' });
      const sub = await categoryRepo.createCategory({ name: 'Audio', slug: 'audio', parentId: root.id });
      await categoryRepo.createCategory({ name: 'Headphones', slug: 'headphones', parentId: sub.id });

      const tree = await categoryRepo.getCategoryTree();
      assert.ok(tree.length > 0);
      const audioRoot = tree.find((t) => t.id === root.id);
      assert.ok(audioRoot);
      assert.equal(audioRoot.children.length, 1);
      assert.equal(audioRoot.children[0].id, sub.id);
      assert.equal(audioRoot.children[0].children.length, 1);
    });

    test('1.5 Adds mandatory and optional attribute definitions to category', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Dairy & Eggs', slug: 'dairy-eggs' });

      const attr1 = await categoryRepo.addAttributeDefinition(cat.id, {
        attributeKey: 'fat_content',
        name: 'Fat Content Percentage',
        attributeType: 'NUMBER',
        isRequired: true,
        isFilterEnabled: true,
      });

      const attr2 = await categoryRepo.addAttributeDefinition(cat.id, {
        attributeKey: 'is_organic',
        name: 'Certified Organic',
        attributeType: 'BOOLEAN',
        isRequired: false,
      });

      assert.equal(attr1.attributeKey, 'fat_content');
      assert.equal(attr1.isRequired, true);
      assert.equal(attr2.attributeKey, 'is_organic');
      assert.equal(attr2.isRequired, false);
    });
  });

  // =========================================================================
  // 2. CANONICAL CATALOGUE & BRAND MANAGEMENT
  // =========================================================================
  describe('2. Canonical Brand & Product Management', () => {
    test('2.1 Creates canonical brand with unique slug', async () => {
      const brand = await catalogRepo.createBrand({
        name: 'Tata Tea',
        slug: 'tata-tea',
        isVerified: true,
      });

      assert.equal(brand.name, 'Tata Tea');
      assert.equal(brand.slug, 'tata-tea');
      assert.equal(brand.isVerified, true);
    });

    test('2.2 Creates canonical product with category and brand linkages', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Spices', slug: 'spices' });
      const brand = await catalogRepo.createBrand({ name: 'Everest', slug: 'everest' });

      const product = await catalogRepo.createCatalogProduct({
        categoryId: cat.id,
        brandId: brand.id,
        canonicalTitle: 'Everest Garam Masala 100g',
        slug: 'everest-garam-masala-100g',
        description: 'Authentic Indian spice blend',
      });

      assert.equal(product.canonicalTitle, 'Everest Garam Masala 100g');
      assert.equal(product.category.name, 'Spices');
      assert.equal(product.brand.name, 'Everest');
    });

    test('2.3 Creates canonical variant with attributes', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Flours', slug: 'flours' });
      const product = await catalogRepo.createCatalogProduct({
        categoryId: cat.id,
        canonicalTitle: 'Aashirvaad Shudh Chakki Atta',
        slug: 'aashirvaad-atta',
      });

      const variant = await catalogRepo.createCatalogVariant(product.id, {
        variantName: '5 kg Pack',
        skuCanonical: 'AASH-ATTA-5KG',
        attributesJson: { weight: '5kg', grain: 'whole-wheat' },
      });

      assert.equal(variant.variantName, '5 kg Pack');
      assert.equal(variant.skuCanonical, 'AASH-ATTA-5KG');
      assert.equal(variant.attributesJson.weight, '5kg');
    });

    test('2.4 Registers valid barcode identifier (GTIN, EAN, UPC, ISBN)', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Snacks', slug: 'snacks' });
      const product = await catalogRepo.createCatalogProduct({
        categoryId: cat.id,
        canonicalTitle: 'Lays Classic Salted 50g',
        slug: 'lays-classic-50g',
      });
      const variant = await catalogRepo.createCatalogVariant(product.id, {
        variantName: '50g Pouch',
        skuCanonical: 'LAYS-SALT-50G',
      });

      const idRecord = await catalogRepo.addProductIdentifier({
        catalogVariantId: variant.id,
        idType: 'EAN',
        idValue: '8901491101844',
      });

      assert.equal(idRecord.idType, 'EAN');
      assert.equal(idRecord.idValue, '8901491101844');
    });

    test('2.5 Rejects unsupported identifier types', async () => {
      await assert.rejects(
        async () => {
          await catalogRepo.addProductIdentifier({
            catalogVariantId: 'cvar-123',
            idType: 'INVALID_CODE_TYPE',
            idValue: '123456789',
          });
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /Invalid idType/i);
          return true;
        }
      );
    });
  });

  // =========================================================================
  // 3. VENDOR LISTINGS & PRICING INVARIANTS
  // =========================================================================
  describe('3. Vendor Listings & Pricing Invariants', () => {
    test('3.1 Creates vendor listing in DRAFT state', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Edible Oils', slug: 'edible-oils' });

      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Pure Cold Pressed Coconut Oil 1L',
      });

      assert.equal(listing.title, 'Pure Cold Pressed Coconut Oil 1L');
      assert.equal(listing.listingStatus, 'DRAFT');
      assert.equal(listing.vendorId, testActiveVendor.id);
    });

    test('3.2 Creates sellable listing variant with valid pricing (sellingPrice <= MRP)', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Ghee', slug: 'ghee' });
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Fresh Cow Ghee 500ml',
      });

      const variant = await listingRepo.createListingVariant(listing.id, {
        vendorSku: 'GHEE-COW-500ML',
        variantTitle: '500ml Glass Jar',
        mrp: 450.00,
        sellingPrice: 399.00,
      });

      assert.equal(variant.vendorSku, 'GHEE-COW-500ML');
      assert.equal(variant.mrp, 450);
      assert.equal(variant.sellingPrice, 399);
    });

    test('3.3 Strictly rejects sellingPrice exceeding MRP', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Pulses', slug: 'pulses' });
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Toor Dal 1kg',
      });

      await assert.rejects(
        async () => {
          await listingRepo.createListingVariant(listing.id, {
            vendorSku: 'TOOR-DAL-1KG',
            variantTitle: '1kg Pack',
            mrp: 150.00,
            sellingPrice: 180.00, // Invalid: sellingPrice > MRP
          });
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /cannot exceed MRP/i);
          return true;
        }
      );
    });

    test('3.4 Strictly rejects non-positive sellingPrice (<= 0)', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Rice', slug: 'rice' });
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Basmati Rice 1kg',
      });

      await assert.rejects(
        async () => {
          await listingRepo.createListingVariant(listing.id, {
            vendorSku: 'BASMATI-1KG',
            variantTitle: '1kg Pouch',
            mrp: 120.00,
            sellingPrice: 0, // Invalid
          });
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /greater than zero/i);
          return true;
        }
      );
    });

    test('3.5 Updates variant pricing maintaining sellingPrice <= MRP invariant', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Salt', slug: 'salt' });
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Iodized Salt 1kg',
      });
      const variant = await listingRepo.createListingVariant(listing.id, {
        vendorSku: 'SALT-IOD-1KG',
        variantTitle: '1kg Bag',
        mrp: 30.00,
        sellingPrice: 28.00,
      });

      const updated = await listingRepo.updateVariantPricing(variant.id, {
        mrp: 35.00,
        sellingPrice: 32.00,
      });

      assert.equal(updated.mrp, 35);
      assert.equal(updated.sellingPrice, 32);

      // Attempting illegal update throws
      await assert.rejects(
        async () => {
          await listingRepo.updateVariantPricing(variant.id, {
            sellingPrice: 40.00, // MRP is 35
          });
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /cannot exceed MRP/i);
          return true;
        }
      );
    });

    test('3.6 Saves dynamic attribute values for a listing', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Honey', slug: 'honey' });
      const attrDef = await categoryRepo.addAttributeDefinition(cat.id, {
        attributeKey: 'origin_region',
        name: 'Origin Region',
      });

      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Wild Forest Honey 500g',
      });

      const values = await listingRepo.setListingAttributeValues(listing.id, [
        {
          attributeDefinitionId: attrDef.id,
          valueText: 'Western Ghats, Kerala',
        },
      ]);

      assert.equal(values.length, 1);
      assert.equal(values[0].valueText, 'Western Ghats, Kerala');
    });
  });

  // =========================================================================
  // 4. PUBLICATION ELIGIBILITY GATE
  // =========================================================================
  describe('4. Listing Publication Eligibility Gate', () => {
    test('4.1 Blocks publication if vendor is not ACTIVE', async () => {
      const suspendedVendor = {
        id: 'ven-suspended-1',
        tradeName: 'Suspended Mart',
        status: 'SUSPENDED',
      };
      mockPrisma._stores.vendors.set(suspendedVendor.id, suspendedVendor);

      const cat = await categoryRepo.createCategory({ name: 'Bakery', slug: 'bakery' });
      const listing = await listingRepo.createListing({
        vendorId: suspendedVendor.id,
        categoryId: cat.id,
        title: 'Fresh Sourdough Bread',
      });

      const gate = await listingRepo.validatePublicationEligibility(listing.id);
      assert.equal(gate.isEligible, false);
      assert.ok(gate.issues.some((i) => i.includes('Vendor must be ACTIVE')));
    });

    test('4.2 Blocks publication if listing has no active variants', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Juices', slug: 'juices' });
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Cold Pressed Orange Juice 300ml',
      });

      const gate = await listingRepo.validatePublicationEligibility(listing.id);
      assert.equal(gate.isEligible, false);
      assert.ok(gate.issues.some((i) => i.includes('at least one active sellable variant')));
    });

    test('4.3 Blocks publication if mandatory category attribute is missing', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Baby Food', slug: 'baby-food' });
      await categoryRepo.addAttributeDefinition(cat.id, {
        attributeKey: 'age_group',
        name: 'Target Age Group',
        isRequired: true,
      });

      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Organic Apple Puree 120g',
      });

      await listingRepo.createListingVariant(listing.id, {
        vendorSku: 'BABY-APPL-120G',
        variantTitle: '120g Pouch',
        mrp: 180,
        sellingPrice: 160,
      });

      const gate = await listingRepo.validatePublicationEligibility(listing.id);
      assert.equal(gate.isEligible, false);
      assert.ok(gate.issues.some((i) => i.includes('Mandatory category attribute')));
    });

    test('4.4 Blocks publication if listing has no media assets', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Coffee', slug: 'coffee' });
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Arabica Roasted Beans 250g',
      });

      await listingRepo.createListingVariant(listing.id, {
        vendorSku: 'COFFEE-ARA-250G',
        variantTitle: '250g Bag',
        mrp: 350,
        sellingPrice: 320,
      });

      const gate = await listingRepo.validatePublicationEligibility(listing.id);
      assert.equal(gate.isEligible, false);
      assert.ok(gate.issues.some((i) => i.includes('at least one product photo or media asset')));
    });

    test('4.5 Successfully publishes listing when all gate conditions are satisfied', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Tea', slug: 'tea' });
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Premium Assam Orthodox Black Tea 250g',
      });

      await listingRepo.createListingVariant(listing.id, {
        vendorSku: 'TEA-ASSAM-250G',
        variantTitle: '250g Tin',
        mrp: 290,
        sellingPrice: 250,
      });

      // Add media asset
      const media = await mediaRepo.createUploadIntent({
        filename: 'assam-tea.jpg',
        mimeType: 'image/jpeg',
        contentSha256: crypto.createHash('sha256').update('tea-photo-bytes').digest('hex'),
      });
      await mediaRepo.linkListingMedia(listing.id, media.mediaAsset.id, { isPrimary: true });

      const published = await listingRepo.publishListing(listing.id);
      assert.equal(published.listingStatus, 'PUBLISHED');
      assert.ok(published.publishedAt instanceof Date);
    });
  });

  // =========================================================================
  // 5. MEDIA PIPELINE & EXACT DEDUPLICATION
  // =========================================================================
  describe('5. Media Pipeline & Exact Deduplication', () => {
    test('5.1 Creates upload intent with deterministic S3 key', async () => {
      const sha256 = crypto.createHash('sha256').update('test-image-1').digest('hex');
      const intent = await mediaRepo.createUploadIntent({
        vendorId: testActiveVendor.id,
        uploadedByUserId: testVendorUser.id,
        filename: 'organic-honey.jpg',
        mimeType: 'image/jpeg',
        fileSizeBytes: 204800,
        contentSha256: sha256,
      });

      assert.equal(intent.isDeduplicated, false);
      assert.equal(intent.uploadRequired, true);
      assert.ok(intent.s3UploadUrl.includes(sha256));
      assert.equal(intent.mediaAsset.contentSha256, sha256);
    });

    test('5.2 Exact SHA-256 deduplication avoids duplicate storage', async () => {
      const sha256 = crypto.createHash('sha256').update('identical-content-bytes').digest('hex');

      // First upload intent
      const intent1 = await mediaRepo.createUploadIntent({
        filename: 'cookie-box.png',
        mimeType: 'image/png',
        contentSha256: sha256,
      });

      // Second upload intent with identical SHA-256
      const intent2 = await mediaRepo.createUploadIntent({
        filename: 'cookie-box-duplicate.png',
        mimeType: 'image/png',
        contentSha256: sha256,
      });

      assert.equal(intent1.uploadRequired, true);
      assert.equal(intent2.isDeduplicated, true);
      assert.equal(intent2.uploadRequired, false);
      assert.equal(intent2.mediaAsset.id, intent1.mediaAsset.id);
    });

    test('5.3 Confirms upload, persists dimensions and generates derivatives', async () => {
      const sha256 = crypto.createHash('sha256').update('high-res-photo').digest('hex');
      const intent = await mediaRepo.createUploadIntent({
        filename: 'olive-oil.jpg',
        mimeType: 'image/jpeg',
        contentSha256: sha256,
      });

      const confirmed = await mediaRepo.confirmUpload(intent.mediaAsset.id, {
        width: 1920,
        height: 1080,
        perceptualHash: 'pHash1234567890',
      });

      assert.equal(confirmed.width, 1920);
      assert.equal(confirmed.height, 1080);
      assert.equal(confirmed.perceptualHash, 'pHash1234567890');

      const assetWithDerivatives = await mediaRepo.getMediaAssetById(intent.mediaAsset.id);
      assert.equal(assetWithDerivatives.derivatives.length, 2);
      const types = assetWithDerivatives.derivatives.map((d) => d.variantType);
      assert.ok(types.includes('THUMBNAIL'));
      assert.ok(types.includes('WEBP'));
    });

    test('5.4 Links media asset to canonical product with display order', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Snack Foods', slug: 'snack-foods' });
      const product = await catalogRepo.createCatalogProduct({
        categoryId: cat.id,
        canonicalTitle: 'Roasted Almonds 200g',
        slug: 'roasted-almonds-200g',
      });

      const sha256 = crypto.createHash('sha256').update('almond-photo').digest('hex');
      const intent = await mediaRepo.createUploadIntent({
        filename: 'almonds.jpg',
        mimeType: 'image/jpeg',
        contentSha256: sha256,
      });

      const link = await mediaRepo.linkCatalogProductMedia(product.id, intent.mediaAsset.id, {
        isPrimary: true,
        displayOrder: 1,
      });

      assert.equal(link.catalogProductId, product.id);
      assert.equal(link.mediaAssetId, intent.mediaAsset.id);
      assert.equal(link.isPrimary, true);
    });
  });

  // =========================================================================
  // 6. GEOSPATIAL NEARBY DISCOVERY
  // =========================================================================
  describe('6. Geospatial Nearby Discovery', () => {
    test('6.1 Finds nearby serviceable branches and formats public DTO', async () => {
      // Seed branch
      const branchId = 'br-kollam-central';
      mockPrisma._stores.vendorBranches.set(branchId, {
        id: branchId,
        vendorId: testActiveVendor.id,
        branchName: 'Kollam Central Supermart',
        latitude: 8.8932,
        longitude: 76.6141,
        addressLine1: 'Main Market Road, Beach Ward',
        city: 'Kollam',
        state: 'Kerala',
        postalCode: '691001',
        isActive: true,
        isPickupEnabled: true,
        isDeliveryEnabled: true,
        deliveryRadiusKm: 15,
      });

      const nearby = await discoveryService.findNearbyBranches({
        latitude: 8.8910,
        longitude: 76.6120,
        radiusKm: 10,
      });

      assert.ok(nearby.length > 0);
      assert.equal(nearby[0].id, branchId);
      assert.equal(nearby[0].branchName, 'Kollam Central Supermart');
      assert.equal(nearby[0].isPickupEnabled, true);
    });

    test('6.2 Discovers published listings for nearby active branches', async () => {
      const branchId = 'br-tvm-south';
      mockPrisma._stores.vendorBranches.set(branchId, {
        id: branchId,
        vendorId: testActiveVendor.id,
        branchName: 'TVM Branch',
        latitude: 8.5241,
        longitude: 76.9366,
        isActive: true,
      });

      const cat = await categoryRepo.createCategory({ name: 'Organic Millets', slug: 'organic-millets' });
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Foxtail Millet 1kg',
        listingStatus: 'PUBLISHED',
      });

      await listingRepo.createListingVariant(listing.id, {
        vendorSku: 'MILLET-FOX-1KG',
        variantTitle: '1kg Pouch',
        mrp: 140,
        sellingPrice: 120,
      });

      const result = await discoveryService.findNearbyListings({
        latitude: 8.5250,
        longitude: 76.9370,
        radiusKm: 10,
      });

      assert.ok(result.listings.length > 0);
      assert.equal(result.listings[0].id, listing.id);
      assert.equal(result.listings[0].title, 'Foxtail Millet 1kg');
    });
  });

  // =========================================================================
  // 7. AI SEMANTIC SEARCH & AUTOCOMPLETE
  // =========================================================================
  describe('7. AI Semantic Search & Autocomplete', () => {
    test('7.1 Parses natural language query with price ceiling and keyword constraints', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Green Tea Bags', slug: 'green-tea-bags' });
      const listing1 = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Organic Kashmiri Kahwa Green Tea',
        listingStatus: 'PUBLISHED',
      });
      await listingRepo.createListingVariant(listing1.id, {
        vendorSku: 'KAHWA-TEA',
        variantTitle: '100g Box',
        mrp: 450,
        sellingPrice: 380, // Under 500
      });

      const listing2 = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Expensive Luxury Silver Needle Tea',
        listingStatus: 'PUBLISHED',
      });
      await listingRepo.createListingVariant(listing2.id, {
        vendorSku: 'SILVER-TEA',
        variantTitle: '50g Tin',
        mrp: 950,
        sellingPrice: 850, // Above 500
      });

      const searchResult = await aiSearchService.executeAiSearch({
        query: 'organic green tea under 500',
        userId: testVendorUser.id,
      });

      assert.equal(searchResult.parsedIntent.maxPrice, 500);
      assert.ok(searchResult.results.some((r) => r.id === listing1.id));
      assert.ok(!searchResult.results.some((r) => r.id === listing2.id));
    });

    test('7.2 Autocomplete typeahead returns matching categories and listings', async () => {
      await categoryRepo.createCategory({ name: 'Almond Milk', slug: 'almond-milk' });
      await categoryRepo.createCategory({ name: 'Almond Flour', slug: 'almond-flour' });

      const suggestions = await aiSearchService.getAutocompleteSuggestions('almond');

      assert.ok(suggestions.categories.length >= 2);
      assert.ok(suggestions.categories.some((c) => c.name === 'Almond Milk'));
      assert.ok(suggestions.categories.some((c) => c.name === 'Almond Flour'));
    });
  });

  // =========================================================================
  // 8. EXPRESS HTTP API INTEGRATION ENDPOINTS
  // =========================================================================
  describe('8. Express HTTP API Endpoints Integration', () => {
    test('8.1 GET /api/v1/categories - Returns public category hierarchy', async () => {
      await categoryRepo.createCategory({ name: 'Beverages Public', slug: 'beverages-public' });

      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/categories',
      });

      assert.equal(res.statusCode, 200);
      const json = res.json();
      assert.equal(json.status, 'success');
      assert.ok(Array.isArray(json.data));
    });

    test('8.2 POST /api/v1/categories - Core Admin creates category (201)', async () => {
      const res = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/categories',
        headers: {
          authorization: `Bearer ${adminJwt}`,
        },
        body: {
          name: 'Personal Care',
          slug: 'personal-care',
          verticalType: 'PRODUCT',
        },
      });

      assert.equal(res.statusCode, 201);
      const json = res.json();
      assert.equal(json.status, 'success');
      assert.equal(json.data.slug, 'personal-care');
    });

    test('8.3 POST /api/v1/categories - Rejects non-admin attempt with 403 Forbidden', async () => {
      const res = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/categories',
        headers: {
          authorization: `Bearer ${vendorJwt}`, // Non-admin user
        },
        body: {
          name: 'Unauthorized Category',
          slug: 'unauthorized-cat',
        },
      });

      assert.equal(res.statusCode, 403);
    });

    test('8.4 GET /api/v1/catalog/products - Returns public canonical products', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Dry Fruits', slug: 'dry-fruits' });
      await catalogRepo.createCatalogProduct({
        categoryId: cat.id,
        canonicalTitle: 'California Walnuts 500g',
        slug: 'california-walnuts-500g',
      });

      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/catalog/products',
      });

      assert.equal(res.statusCode, 200);
      const json = res.json();
      assert.equal(json.status, 'success');
      assert.ok(json.data.length > 0);
    });

    test('8.5 POST /api/v1/listings - Vendor creates listing (201)', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Pasta', slug: 'pasta' });

      const res = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/listings',
        headers: {
          authorization: `Bearer ${vendorJwt}`,
        },
        body: {
          vendorId: testActiveVendor.id,
          categoryId: cat.id,
          title: 'Durum Wheat Penne Rigate 500g',
        },
      });

      assert.equal(res.statusCode, 201);
      const json = res.json();
      assert.equal(json.status, 'success');
      assert.equal(json.data.title, 'Durum Wheat Penne Rigate 500g');
    });

    test('8.6 POST /api/v1/media/upload-intent - Generates pre-signed upload intent (201)', async () => {
      const sha256 = crypto.createHash('sha256').update('http-upload-test').digest('hex');

      const res = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/media/upload-intent',
        headers: {
          authorization: `Bearer ${vendorJwt}`,
        },
        body: {
          filename: 'product-shot.jpg',
          mimeType: 'image/jpeg',
          fileSizeBytes: 1048576,
          contentSha256: sha256,
        },
      });

      assert.equal(res.statusCode, 201);
      const json = res.json();
      assert.equal(json.status, 'success');
      assert.equal(json.data.uploadRequired, true);
      assert.ok(json.data.s3UploadUrl);
    });

    test('8.7 GET /api/v1/discovery/branches/nearby - Returns nearby branches (200)', async () => {
      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/discovery/branches/nearby?latitude=8.8932&longitude=76.6141&radiusKm=10',
      });

      assert.equal(res.statusCode, 200);
      const json = res.json();
      assert.equal(json.status, 'success');
      assert.ok(Array.isArray(json.data));
    });

    test('8.8 GET /api/v1/search - Natural language AI search returns results (200)', async () => {
      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/search?q=tea+under+500',
      });

      assert.equal(res.statusCode, 200);
      const json = res.json();
      assert.equal(json.status, 'success');
      assert.ok(json.data.parsedIntent);
      assert.equal(json.data.parsedIntent.maxPrice, 500);
    });
  });

  // =========================================================================
  // 9. SEMANTIC VECTOR SEARCH & HYBRID RETRIEVAL
  // =========================================================================
  describe('9. Semantic Vector Search & Hybrid Search', () => {
    test('9.1 Generates 1536-dimensional normalized unit embedding vector', async () => {
      const provider = new EmbeddingProvider({ mockMode: true });
      const result = await provider.generateEmbedding('Premium Darjeeling Green Tea 100g');
      const embedding = result.embedding;
      assert.equal(embedding.length, 1536);

      // Verify unit vector normalization (|v| approx 1.0)
      const magnitude = Math.sqrt(embedding.reduce((sum, v) => sum + v * v, 0));
      assert.ok(Math.abs(magnitude - 1.0) < 1e-4, `Expected unit magnitude ~1.0, got ${magnitude}`);
    });

    test('9.2 Distinguishes mock local vector generation from live provider', () => {
      const mockProv = new EmbeddingProvider({ mockMode: true });
      assert.equal(mockProv.isLiveProvider, false);
      assert.equal(mockProv.modelName, 'mock-deterministic-text-embedding-3-small');

      const liveProv = new EmbeddingProvider({ apiKey: 'sk-test-key-12345', mockMode: false });
      assert.equal(liveProv.isLiveProvider, true);
      assert.equal(liveProv.modelName, 'text-embedding-3-small');
    });

    test('9.3 Upserts embedding and detects staleness via SHA-256 hash comparison', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Spices', slug: 'spices' });
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Organic Malabar Black Pepper 250g',
      });

      const initialText = 'Organic Malabar Black Pepper 250g Spices';
      const initialSha = crypto.createHash('sha256').update(initialText).digest('hex');
      const mockVec = new Array(1536).fill(0.02);

      await vectorSearchRepo.upsertEmbedding({
        entityType: 'VENDOR_LISTING',
        entityId: listing.id,
        contentText: initialText,
        contentSha256: initialSha,
        embedding: mockVec,
      });

      // Same content -> not stale
      const sameCheck = await vectorSearchRepo.isEmbeddingStale({
        entityType: 'VENDOR_LISTING',
        entityId: listing.id,
        currentSha256: initialSha,
      });
      assert.equal(sameCheck.isStale, false);

      // Modified content -> stale
      const newSha = crypto.createHash('sha256').update('Modified text').digest('hex');
      const modCheck = await vectorSearchRepo.isEmbeddingStale({
        entityType: 'VENDOR_LISTING',
        entityId: listing.id,
        currentSha256: newSha,
      });
      assert.equal(modCheck.isStale, true);
    });

    test('9.4 Executes hybrid vector search combining semantic similarity, price ceiling, and PostGIS distance', async () => {
      const queryVec = new Array(1536).fill(0.02);
      const response = await vectorSearchRepo.hybridSearch({
        queryEmbedding: queryVec,
        latitude: 8.8932,
        longitude: 76.6141,
        radiusKm: 10,
        maxPrice: 300,
        limit: 10,
      });

      assert.ok(Array.isArray(response.results));
      assert.equal(response.hasVectorSearch, true);
      assert.equal(response.hasGeospatialSearch, true);
      if (response.results.length > 0) {
        assert.ok(response.results[0].hybridScore !== undefined);
        assert.ok(response.results[0].semanticSimilarity !== undefined);
      }
    });
  });

  // =========================================================================
  // 10. CATEGORY GOVERNANCE & AUDIT LOGGING
  // =========================================================================
  describe('10. Category Governance & Audit Logging', () => {
    test('10.1 Strictly rejects category deletion when in use by child categories (409 Conflict)', async () => {
      const parent = await categoryRepo.createCategory({ name: 'Beverages Root', slug: 'bev-root' });
      await categoryRepo.createCategory({ name: 'Teas Sub', slug: 'teas-sub', parentId: parent.id });

      await assert.rejects(
        async () => categoryRepo.deleteCategory(parent.id, testAdminUser.id),
        (err) => {
          assert.equal(err.statusCode, 409);
          assert.ok(err.message.includes('child categories'));
          return true;
        }
      );
    });

    test('10.2 Soft-disable category hides it while preserving existing listings', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Seasonal Sweets', slug: 'seasonal-sweets' });
      assert.equal(cat.isEnabled, true);

      const disabled = await categoryRepo.softDisableCategory(cat.id, testAdminUser.id);
      assert.equal(disabled.isEnabled, false);

      // Verify audit trail logged
      const logs = await mockPrisma.securityAuditLog.findMany();
      assert.ok(logs.some((l) => l.action === 'CATEGORY_SOFT_DISABLED' && l.targetEntityId === cat.id));
    });

    test('10.3 Category merge re-links products, listings, and children to target, soft-disabling source', async () => {
      const sourceCat = await categoryRepo.createCategory({ name: 'Cold Drinks', slug: 'cold-drinks' });
      const targetCat = await categoryRepo.createCategory({ name: 'Carbonated Beverages', slug: 'carbonated-beverages' });

      // Create a listing in source category
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: sourceCat.id,
        title: 'Sparkling Lemonade 500ml',
      });

      const mergeResult = await categoryRepo.mergeCategories(sourceCat.id, targetCat.id, testAdminUser.id);
      assert.equal(mergeResult.success, true);
      assert.equal(mergeResult.sourceCategory.isEnabled, false);

      // Verify listing was re-linked to target category
      const updatedListing = await listingRepo.getListingById(listing.id);
      assert.equal(updatedListing.categoryId, targetCat.id);
    });

    test('10.4 District Admin proposes category change for jurisdiction (201 Created)', async () => {
      const res = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/categories/proposals',
        headers: { authorization: `Bearer ${districtAdminJwt}` },
        body: {
          districtJurisdictionCode: 'KL-KLM',
          name: 'Coir Handicrafts',
          slug: 'coir-handicrafts',
          rationale: 'Local artisan cluster onboarding',
        },
      });

      assert.equal(res.statusCode, 201);
      const json = res.json();
      assert.equal(json.status, 'success');
      assert.equal(json.data.status, 'PROPOSED');
      assert.equal(json.data.name, 'Coir Handicrafts');
    });

    test('10.5 Core Admin approves category proposal creating new official node (201 Created)', async () => {
      const res = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/categories/proposals/prop-1234/approve',
        headers: { authorization: `Bearer ${adminJwt}` },
        body: {
          name: 'Handloom Sarees',
          slug: 'handloom-sarees',
        },
      });

      assert.equal(res.statusCode, 201);
      const json = res.json();
      assert.equal(json.status, 'success');
      assert.equal(json.data.name, 'Handloom Sarees');
    });

    test('10.6 Vendor requests missing category for inventory (201 Created)', async () => {
      const res = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/categories/requests',
        headers: { authorization: `Bearer ${vendorJwt}` },
        body: {
          vendorId: testActiveVendor.id,
          name: 'Hydroponic Greens',
          description: 'Speciality soil-less organic produce',
        },
      });

      assert.equal(res.statusCode, 201);
      const json = res.json();
      assert.equal(json.status, 'success');
      assert.equal(json.data.status, 'REQUESTED');
      assert.equal(json.data.name, 'Hydroponic Greens');
    });
  });

  // =========================================================================
  // 11. LISTING LIFECYCLE, DRAFTS, MULTI-BRANCH & PRICING
  // =========================================================================
  describe('11. Listing Lifecycle, Drafts, Multi-Branch & Pricing', () => {
    test('11.1 Saves listing in DRAFT status without enforcing strict publication rules', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Snacks', slug: 'snacks-draft-test' });

      // Draft listing created with no variants or media - must succeed
      const draft = await listingRepo.saveDraftListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Kerala Banana Chips Incomplete Draft',
      });

      assert.equal(draft.listingStatus, 'DRAFT');
      assert.equal(draft.title, 'Kerala Banana Chips Incomplete Draft');
    });

    test('11.2 Associates listing with multiple vendor branches and initializes inventory balances', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Dairy', slug: 'dairy-branch-test' });
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Farm Fresh Milk 1L',
      });
      const variant = await listingRepo.createListingVariant(listing.id, {
        vendorSku: 'MILK-1L',
        variantTitle: '1 Litre Pouch',
        mrp: 60,
        sellingPrice: 55,
      });

      // Create two vendor branches
      const branch1 = {
        id: `br-1-${crypto.randomUUID()}`,
        vendorId: testActiveVendor.id,
        branchCode: 'KLM-01',
        name: 'Kollam Main',
      };
      const branch2 = {
        id: `br-2-${crypto.randomUUID()}`,
        vendorId: testActiveVendor.id,
        branchCode: 'KLM-02',
        name: 'Asramam Branch',
      };
      mockPrisma._stores.vendorBranches.set(branch1.id, branch1);
      mockPrisma._stores.vendorBranches.set(branch2.id, branch2);

      const assoc = await listingRepo.associateListingBranches(listing.id, [branch1.id, branch2.id]);
      assert.equal(assoc.associatedBranchCount, 2);
      assert.equal(assoc.balancesCreatedCount, 2);
    });

    test('11.3 Sets branch-specific pricing on variant with strict sellingPrice <= MRP check', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Fruits', slug: 'fruits-branch-pricing' });
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Alphonso Mangoes 1kg',
      });
      const variant = await listingRepo.createListingVariant(listing.id, {
        vendorSku: 'MANGO-1KG',
        variantTitle: '1kg Box',
        mrp: 500,
        sellingPrice: 450,
      });

      const branch = {
        id: `br-pr-${crypto.randomUUID()}`,
        vendorId: testActiveVendor.id,
        branchCode: 'KLM-PR',
        name: 'Premium Branch',
      };
      mockPrisma._stores.vendorBranches.set(branch.id, branch);

      // Valid branch price: 420 <= 500 MRP
      const updatedVariant = await listingRepo.setBranchPricing(variant.id, branch.id, {
        sellingPrice: 420,
        mrp: 500,
      });
      assert.equal(updatedVariant.attributesJson.branchPricing[branch.id].sellingPrice, 420);

      // Rejects branch sellingPrice > MRP
      await assert.rejects(
        async () => listingRepo.setBranchPricing(variant.id, branch.id, { sellingPrice: 550, mrp: 500 }),
        /cannot exceed MRP/
      );
    });

    test('11.4 Material category change on published listing triggers re-review and audit logging', async () => {
      const cat1 = await categoryRepo.createCategory({ name: 'Stationery', slug: 'stationery-ver' });
      const cat2 = await categoryRepo.createCategory({ name: 'Office Supplies', slug: 'office-supplies-ver' });

      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat1.id,
        title: 'Spiral Notebook A4',
        listingStatus: 'PUBLISHED',
      });

      // Material change: switching category on published listing
      const result = await listingRepo.updateListingWithVersioning(
        listing.id,
        { categoryId: cat2.id },
        testAdminUser.id
      );

      assert.equal(result.categoryId, cat2.id);
      assert.equal(result.listingStatus, 'PENDING_APPROVAL');

      // Verify audit log
      const logs = await mockPrisma.securityAuditLog.findMany();
      assert.ok(logs.some((l) => l.action === 'LISTING_MATERIAL_EDIT' && l.targetEntityId === listing.id));
    });

    test('11.5 Pause listing preserves existing customer commitments and orders', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Bakery', slug: 'bakery-pause' });
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Whole Wheat Bread 400g',
        listingStatus: 'PUBLISHED',
      });

      const paused = await listingRepo.pauseListing(listing.id, testAdminUser.id, 'Temporary oven breakdown');
      assert.equal(paused.listingStatus, 'PAUSED');

      // Verify audit log verifies preserved commitments
      const logs = await mockPrisma.securityAuditLog.findMany();
      const pauseLog = logs.find((l) => l.action === 'LISTING_PAUSED' && l.targetEntityId === listing.id);
      assert.ok(pauseLog);
      assert.equal(pauseLog.metadata.preservedCommitments, true);
    });

    test('11.6 Resumes paused listing to PUBLISHED status', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Beverage Pause', slug: 'bev-pause-resume' });
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Green Tea 100g',
        listingStatus: 'PAUSED',
      });
      await listingRepo.createListingVariant(listing.id, {
        vendorSku: 'GT-100',
        variantTitle: '100g Pack',
        mrp: 200,
        sellingPrice: 180,
      });
      const media = await mediaRepo.createUploadIntent({
        filename: 'tea.jpg',
        mimeType: 'image/jpeg',
        contentSha256: crypto.createHash('sha256').update('tea-shot').digest('hex'),
        fileSizeBytes: 100000,
      });
      await mediaRepo.linkListingMedia(listing.id, media.mediaAsset.id);

      const resumed = await listingRepo.resumeListing(listing.id, testAdminUser.id);
      assert.equal(resumed.listingStatus, 'PUBLISHED');
    });

    test('11.7 Soft-archives listing preserving history, and reactivates via publication gate', async () => {
      const cat = await categoryRepo.createCategory({ name: 'Archive Cat', slug: 'archive-cat' });
      const listing = await listingRepo.createListing({
        vendorId: testActiveVendor.id,
        categoryId: cat.id,
        title: 'Old Model Headphones',
        listingStatus: 'PUBLISHED',
      });

      const archived = await listingRepo.archiveListing(listing.id, testAdminUser.id);
      assert.equal(archived.listingStatus, 'ARCHIVED');

      // Reactivate listing
      const { listing: reactivated } = await listingRepo.reactivateListing(listing.id, testAdminUser.id);
      assert.ok(['DRAFT', 'PUBLISHED'].includes(reactivated.listingStatus));
    });
  });

  // =========================================================================
  // 12. MEDIA SECURITY, MAGIC BYTES, PRIVACY & DEDUPLICATION
  // =========================================================================
  describe('12. Media Security, Magic Bytes, Privacy & Deduplication', () => {
    test('12.1 Validates magic-byte signatures rejecting file with spoofed extension (e.g. JPEG disguised as PDF)', () => {
      const fakePdfBuffer = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]); // Actually a JPEG
      const result = validateMagicBytes(fakePdfBuffer, 'application/pdf');
      assert.equal(result.isValid, false);
      assert.equal(result.detectedMimeType, 'image/jpeg');

      const genuinePdf = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
      const validResult = validateMagicBytes(genuinePdf, 'application/pdf');
      assert.equal(validResult.isValid, true);
    });

    test('12.2 Enforces file size limits (rejects images > 10MB, documents > 25MB)', () => {
      // 12 MB image exceeds 10 MB limit
      assert.throws(
        () => validateFileSize(12 * 1024 * 1024, false),
        /exceeds maximum allowed limit of 10 MB/
      );

      // 20 MB document within 25 MB limit
      assert.equal(validateFileSize(20 * 1024 * 1024, true), true);

      // 30 MB document exceeds 25 MB limit
      assert.throws(
        () => validateFileSize(30 * 1024 * 1024, true),
        /exceeds maximum allowed limit of 25 MB/
      );
    });

    test('12.3 Enforces dimension boundaries (rejects images < 100x100 or > 8000x8000)', () => {
      assert.throws(() => validateImageDimensions(50, 50), /too small/);
      assert.throws(() => validateImageDimensions(9000, 9000), /exceed maximum allowed limit/);
      assert.equal(validateImageDimensions(1920, 1080), true);
    });

    test('12.4 Strips EXIF GPS metadata from JPEG buffer to prevent geolocation leakage', () => {
      const mockJpegWithGps = Buffer.from([
        0xff, 0xd8, // SOI
        0xff, 0xe1, // APP1
        0x00, 0x18, // Length: 24 bytes
        0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // Exif\0\0
        0x49, 0x49, 0x2a, 0x00, // TIFF header
        0x08, 0x00, 0x00, 0x00,
        0x88, 0x25, 0x04, 0x00, // GPS tag 0x8825
        0x01, 0x00, 0x00, 0x00,
      ]);

      const stripped = stripExifGps(mockJpegWithGps);
      assert.equal(stripped.length, mockJpegWithGps.length);
      // Verify GPS tag bytes (0x88, 0x25) were zeroed out
      assert.ok(!stripped.includes(Buffer.from([0x88, 0x25])));
    });

    test('12.5 Exact SHA-256 deduplication NEVER leaks private documents across vendors', async () => {
      const sensitiveSha256 = crypto.createHash('sha256').update('confidential-vendor-fssai-doc').digest('hex');

      // Vendor A uploads private compliance document
      const vendorAUpload = await mediaRepo.createUploadIntent({
        vendorId: 'ven-vendor-A',
        filename: 'fssai_cert.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 204800,
        contentSha256: sensitiveSha256,
        isPrivate: true,
      });

      assert.equal(vendorAUpload.isDeduplicated, false);
      assert.ok(vendorAUpload.mediaAsset.s3Key.startsWith('private/ven-vendor-A'));

      // Vendor B uploads the exact same file content hash
      const vendorBUpload = await mediaRepo.createUploadIntent({
        vendorId: 'ven-vendor-B',
        filename: 'my_license.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 204800,
        contentSha256: sensitiveSha256,
        isPrivate: true,
      });

      // MUST NOT deduplicate to prevent Vendor B from learning Vendor A's file or accessing it!
      assert.equal(vendorBUpload.isDeduplicated, false);
      assert.ok(vendorBUpload.mediaAsset.s3Key.startsWith('private/ven-vendor-B'));
      assert.notEqual(vendorAUpload.mediaAsset.id, vendorBUpload.mediaAsset.id);
    });

    test('12.6 Rejects cross-vendor access to private media assets (403 Forbidden)', async () => {
      const sha = crypto.createHash('sha256').update('vendor-a-private-gst').digest('hex');
      const upload = await mediaRepo.createUploadIntent({
        vendorId: 'ven-vendor-A',
        filename: 'gst_doc.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 300000,
        contentSha256: sha,
        isPrivate: true,
      });

      // Vendor B tries to read Vendor A's private document
      await assert.rejects(
        async () => mediaRepo.getMediaAssetById(upload.mediaAsset.id, { requestingVendorId: 'ven-vendor-B' }),
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.ok(err.message.includes('Cross-vendor access'));
          return true;
        }
      );

      // Core Admin has authorized purpose-bound access
      const adminAccess = await mediaRepo.getMediaAssetById(upload.mediaAsset.id, { isCoreAdmin: true });
      assert.ok(adminAccess);
      assert.ok(adminAccess.downloadUrl.includes('X-Amz-Signature'));
    });

    test('12.7 Generates PutObject pre-signed upload URL and short-lived GetObject signed URL for private assets', async () => {
      const sha = crypto.createHash('sha256').update('test-presigned-urls').digest('hex');
      const upload = await mediaRepo.createUploadIntent({
        vendorId: testActiveVendor.id,
        filename: 'kyc-cert.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 500000,
        contentSha256: sha,
        isPrivate: true,
      });

      assert.ok(upload.s3UploadUrl.includes('X-Amz-Signature'));
      assert.ok(upload.s3UploadUrl.includes('X-Amz-Expires=900'));

      const retrieved = await mediaRepo.getMediaAssetById(upload.mediaAsset.id, {
        requestingVendorId: testActiveVendor.id,
      });
      assert.ok(retrieved.downloadUrl.includes('X-Amz-Signature'));
      assert.ok(retrieved.downloadUrl.includes('X-Amz-Expires=300'));
    });

    test('12.8 Cleans up expired unconfirmed upload intents older than TTL', async () => {
      const cleanupResult = await mediaRepo.cleanupExpiredUploadIntents({ ttlHours: 24, actorUserId: testAdminUser.id });
      assert.ok(cleanupResult.cleanedCount !== undefined);
      assert.ok(Array.isArray(cleanupResult.assetIds));
    });
  });

  // =========================================================================
  // 13. AUTHORITATIVE COMPLIANCE GATE & STATUTORY RULES
  // =========================================================================
  describe('13. Authoritative Compliance Gate & Statutory Rules', () => {
    test('13.1 Blocks listing publication if vendor is not ACTIVE', async () => {
      const inactiveVendor = {
        id: `ven-inactive-${crypto.randomUUID()}`,
        status: 'SUSPENDED',
      };
      mockPrisma._stores.vendors.set(inactiveVendor.id, inactiveVendor);

      const cat = await categoryRepo.createCategory({ name: 'General', slug: 'gen-inactive' });
      const listing = await listingRepo.createListing({
        vendorId: inactiveVendor.id,
        categoryId: cat.id,
        title: 'Suspended Vendor Listing',
      });

      const gate = await listingRepo.validatePublicationEligibility(listing.id);
      assert.equal(gate.isEligible, false);
      assert.ok(gate.issues.some((i) => i.includes('Vendor must be ACTIVE')));
    });

    test('13.2 Blocks listing publication if category requires statutory FSSAI and vendor has none or expired', async () => {
      const foodVendor = {
        id: `ven-food-no-fssai-${crypto.randomUUID()}`,
        status: 'ACTIVE',
        isVerified: true,
      };
      mockPrisma._stores.vendors.set(foodVendor.id, foodVendor);

      // Create Food category requiring FSSAI
      const foodCat = await categoryRepo.createCategory({ name: 'Packaged Food & Gourmet', slug: 'packaged-food' });
      const listing = await listingRepo.createListing({
        vendorId: foodVendor.id,
        categoryId: foodCat.id,
        title: 'Artisanal Cookies 200g',
      });
      await listingRepo.createListingVariant(listing.id, {
        vendorSku: 'COOKIES-200',
        variantTitle: '200g Box',
        mrp: 150,
        sellingPrice: 130,
      });

      // Empty compliance documents (no FSSAI)
      mockPrisma.vendorComplianceDocument.findMany = async () => [];

      const gate = await listingRepo.validatePublicationEligibility(listing.id);
      assert.equal(gate.isEligible, false);
      assert.ok(gate.issues.some((i) => i.includes('FSSAI')));
    });

    test('13.3 Prevents stale boolean bypass (isVerified alone does not bypass missing statutory documents)', async () => {
      const pharmaVendor = {
        id: `ven-pharma-bypass-${crypto.randomUUID()}`,
        status: 'ACTIVE',
        isVerified: true, // Legacy boolean flag
        verificationStatus: 'NOT_REQUIRED', // Attempted bypass
      };
      mockPrisma._stores.vendors.set(pharmaVendor.id, pharmaVendor);

      const pharmaCat = await categoryRepo.createCategory({ name: 'Medicines & Pharmacy', slug: 'medicines-pharma' });
      const listing = await listingRepo.createListing({
        vendorId: pharmaVendor.id,
        categoryId: pharmaCat.id,
        title: 'Cough Syrup 100ml',
      });
      await listingRepo.createListingVariant(listing.id, {
        vendorSku: 'SYRUP-100',
        variantTitle: '100ml Bottle',
        mrp: 90,
        sellingPrice: 85,
      });

      // No Drug License in compliance documents
      mockPrisma.vendorComplianceDocument.findMany = async () => [];

      const gate = await listingRepo.validatePublicationEligibility(listing.id);
      assert.equal(gate.isEligible, false);
      assert.ok(gate.issues.some((i) => i.includes('Drug License')));
    });
  });

  // =========================================================================
  // 14. PRODUCT IDENTIFIER CHECK-DIGIT VERIFICATION
  // =========================================================================
  describe('14. Product Identifier Check-Digit Verification', () => {
    test('14.1 Validates GS1 Modulo 10 check digits for GTIN-8, GTIN-12 (UPC-A), GTIN-13 (EAN-13), GTIN-14', () => {
      // GTIN-8: 96385074
      const gtin8 = validateProductIdentifier('GTIN-8', '96385074');
      assert.equal(gtin8.isValid, true);
      assert.equal(gtin8.isGs1Global, true);

      // UPC-A (12 digits): 012345678905
      const upc = validateProductIdentifier('UPC', '012345678905');
      assert.equal(upc.isValid, true);
      assert.equal(upc.isGs1Global, true);

      // EAN-13 (13 digits): 8901030383458
      const ean = validateProductIdentifier('EAN', '8901030383458');
      assert.equal(ean.isValid, true);
      assert.equal(ean.isGs1Global, true);

      // GTIN-14: 10012345678902
      const gtin14 = validateProductIdentifier('GTIN-14', '10012345678902');
      assert.equal(gtin14.isValid, true);
      assert.equal(gtin14.isGs1Global, true);
    });

    test('14.2 Strictly rejects GTIN with corrupted check digit', () => {
      // EAN-13 with corrupted last digit (expected 8, got 9)
      const corruptedEan = validateProductIdentifier('EAN', '8901030383459');
      assert.equal(corruptedEan.isValid, false);
      assert.ok(corruptedEan.error.includes('Invalid check digit'));

      // UPC with corrupted check digit
      const corruptedUpc = validateProductIdentifier('UPC', '012345678906');
      assert.equal(corruptedUpc.isValid, false);
      assert.ok(corruptedUpc.error.includes('Invalid check digit'));
    });

    test('14.3 Validates Modulo 11 check digit for ISBN-10 (including X) and GS1 Modulo 10 for ISBN-13', () => {
      // ISBN-10 standard
      const isbn10 = validateProductIdentifier('ISBN-10', '0306406152');
      assert.equal(isbn10.isValid, true);

      // ISBN-10 with check digit 'X' (e.g. 0-8044-2957-X)
      const isbn10X = validateProductIdentifier('ISBN-10', '080442957X');
      assert.equal(isbn10X.isValid, true);

      // ISBN-13 starting with 978
      const isbn13 = validateProductIdentifier('ISBN-13', '9780306406157');
      assert.equal(isbn13.isValid, true);
      assert.equal(isbn13.isGs1Global, true);

      // Corrupted ISBN-10
      const badIsbn10 = validateProductIdentifier('ISBN-10', '0306406153');
      assert.equal(badIsbn10.isValid, false);
    });

    test('14.4 Distinguishes generic internal BARCODE from globally registered GS1 formats', () => {
      const customBarcode = validateProductIdentifier('BARCODE', 'STORE-INTERNAL-SKU-9901');
      assert.equal(customBarcode.isValid, true);
      assert.equal(customBarcode.idType, 'BARCODE');
      assert.equal(customBarcode.isGs1Global, false, 'BARCODE must not falsely assert global GS1 registration');
    });
  });

  describe('15. Production Embedding & Media System Security', () => {
    test('15.1 Production embedding strictly prohibits deterministic mock vectors in NODE_ENV=production', async () => {
      const prevEnv = process.env.NODE_ENV;
      const prevKey = process.env.OPENAI_API_KEY;
      try {
        process.env.NODE_ENV = 'production';
        delete process.env.OPENAI_API_KEY;
        delete process.env.GEMINI_API_KEY;

        // Constructor throws when trying to initialize with mockMode or without live provider in production
        assert.throws(() => {
          new EmbeddingProvider({ mockMode: true });
        }, /Deterministic mock embeddings are strictly prohibited in production/i);

        assert.throws(() => {
          new EmbeddingProvider();
        }, /Production environment requires a configured live embedding provider/i);
      } finally {
        process.env.NODE_ENV = prevEnv;
        if (prevKey) process.env.OPENAI_API_KEY = prevKey;
      }
    });

    test('15.2 Production embedding supports symmetric 1536-dim live provider config and query/document compatibility', () => {
      const provider = new EmbeddingProvider({
        apiKey: 'test-key',
        isLiveProvider: true,
        modelName: 'text-embedding-3-small',
        dimension: 1536,
      });

      assert.equal(provider.isLiveProvider, true);
      assert.equal(provider.dimension, 1536);
      assert.equal(provider.modelName, 'text-embedding-3-small');
      assert.equal(provider.version, 'v1');

      // Query and document SHA256 hashes are deterministic and compatible
      const docHash = provider.computeContentSha256('Organic Darjeeling Tea');
      const queryHash = provider.computeContentSha256('organic darjeeling tea');
      assert.ok(docHash);
      assert.ok(queryHash);
    });

    test('15.3 Safe fallback in AiSearchService when live provider fails in production without polluting vector space', async () => {
      const prevEnv = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = 'production';

        // Mock provider where _callLiveProvider throws
        const failingLiveProvider = new EmbeddingProvider({
          apiKey: 'mock-key',
          isLiveProvider: true,
        });
        failingLiveProvider._callLiveProvider = async () => {
          throw new Error('API gateway timeout');
        };

        const aiService = new AiSearchService({
          listingRepo,
          categoryRepo,
          catalogRepo,
          aiMetadataRepo,
          vectorSearchRepo,
          embeddingProvider: failingLiveProvider,
        });

        // Search must not crash - it safely catches the provider error and falls back to structured/token search
        const result = await aiService.executeAiSearch({ query: 'Green Tea' });
        assert.ok(result);
        assert.equal(result.query, 'Green Tea');
        assert.ok(Array.isArray(result.results));
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });

    test('15.4 Media cleanup endpoint rejects unauthenticated caller with 401 Unauthorized', async () => {
      const res = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/media/cleanup-expired',
      });
      assert.equal(res.statusCode, 401);
      const json = res.json();
      assert.equal(json.error.code, 'AUTH_REQUIRED');
    });

    test('15.5 Media cleanup endpoint rejects customer/vendor caller with 403 Forbidden', async () => {
      const res = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/media/cleanup-expired',
        headers: {
          authorization: `Bearer ${vendorJwt}`,
        },
      });
      assert.equal(res.statusCode, 403);
      const json = res.json();
      assert.equal(json.error.code, 'FORBIDDEN');
    });

    test('15.6 Media cleanup endpoint allows authorized internal system key (X-Internal-System-Key)', async () => {
      process.env.INTERNAL_SYSTEM_KEY = 'test-secret-sys-key-9988';
      const res = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/media/cleanup-expired',
        headers: {
          'x-internal-system-key': 'test-secret-sys-key-9988',
        },
        body: { ttlHours: 24 },
      });
      assert.equal(res.statusCode, 200);
      const json = res.json();
      assert.equal(json.status, 'success');
      assert.ok(typeof (json.data.purgedCount ?? json.data.cleanedCount) === 'number');
      assert.ok(Array.isArray(json.data.assetIds));
    });

    test('15.7 Media cleanup endpoint allows authenticated CORE_ADMIN execution', async () => {
      const res = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/media/cleanup-expired',
        headers: {
          authorization: `Bearer ${adminJwt}`,
        },
        body: { ttlHours: 48 },
      });
      assert.equal(res.statusCode, 200);
      const json = res.json();
      assert.equal(json.status, 'success');
    });

    test('15.8 Explicitly rejects retired Gemini models (text-embedding-004 shut down Jan 14, 2026)', () => {
      assert.throws(() => {
        new EmbeddingProvider({
          provider: 'GEMINI',
          modelName: 'text-embedding-004',
          apiKey: 'fake-gemini-key',
        });
      }, /Retired model rejected: 'text-embedding-004' was shut down on January 14, 2026/i);

      assert.throws(() => {
        new EmbeddingProvider({
          provider: 'GEMINI',
          modelName: 'models/text-embedding-004',
          apiKey: 'fake-gemini-key',
        });
      }, /Retired model rejected: 'models\/text-embedding-004' was shut down on January 14, 2026/i);

      // Supported model gemini-embedding-2 is accepted
      const modernProvider = new EmbeddingProvider({
        provider: 'GEMINI',
        modelName: 'gemini-embedding-2',
        apiKey: 'fake-gemini-key',
        isLiveProvider: false,
      });
      assert.equal(modernProvider.modelName, 'gemini-embedding-2');
      assert.equal(modernProvider.provider, 'GEMINI');
      assert.equal(modernProvider.dimension, 1536);
    });

    test('15.9 Strict embedding-space compatibility enforcement (zero cross-space contamination)', () => {
      const openAiSpace = {
        provider: 'OPENAI',
        modelName: 'text-embedding-3-small',
        dimension: 1536,
      };

      const geminiSpace = {
        provider: 'GEMINI',
        modelName: 'gemini-embedding-2',
        dimension: 1536,
      };

      // Cross-provider comparison is strictly prohibited
      assert.throws(() => {
        EmbeddingProvider.validateEmbeddingSpaceCompatibility(openAiSpace, geminiSpace);
      }, /Embedding space provider mismatch: cannot mix 'OPENAI' with 'GEMINI'/i);

      // Cross-model comparison within same provider is strictly prohibited
      const openAiLargeSpace = {
        provider: 'OPENAI',
        modelName: 'text-embedding-3-large',
        dimension: 1536,
      };
      assert.throws(() => {
        EmbeddingProvider.validateEmbeddingSpaceCompatibility(openAiSpace, openAiLargeSpace);
      }, /Embedding space model mismatch: cannot mix 'text-embedding-3-small' with 'text-embedding-3-large'/i);

      // Dimension mismatch is strictly prohibited
      const openAiDimMismatch = {
        provider: 'OPENAI',
        modelName: 'text-embedding-3-small',
        dimension: 512,
      };
      assert.throws(() => {
        EmbeddingProvider.validateEmbeddingSpaceCompatibility(openAiSpace, openAiDimMismatch);
      }, /Embedding space dimension mismatch: cannot mix 1536 with 512/i);

      // Identical space succeeds
      assert.equal(EmbeddingProvider.validateEmbeddingSpaceCompatibility(openAiSpace, { ...openAiSpace }), true);
      assert.equal(EmbeddingProvider.validateEmbeddingSpaceCompatibility(geminiSpace, { ...geminiSpace }), true);
    });

    test('15.10 Controlled re-embedding and purge prevents index contamination', async () => {
      // Re-embed entities
      const reembedResult = await vectorSearchRepo.reembedEntities({
        entityType: 'VENDOR_LISTING',
        targetProvider: 'OPENAI',
        targetModelName: 'text-embedding-3-small',
        targetDimension: 1536,
        batchSize: 10,
      });
      assert.ok(reembedResult);
      assert.ok(typeof reembedResult.processedCount === 'number');
      assert.equal(reembedResult.targetProvider, 'OPENAI');
      assert.equal(reembedResult.targetModelName, 'text-embedding-3-small');

      // Purge old space
      const purgeResult = await vectorSearchRepo.purgeOldEmbeddingSpace({
        deprecatedProvider: 'LEGACY_MOCK',
        deprecatedModelName: 'mock-old-model',
      });
      assert.ok(purgeResult);
      assert.ok(typeof purgeResult.deletedCount === 'number');
    });

    test('15.11 Secret redaction utility protects keys in logs and diagnostics', () => {
      const sensitiveGeminiUrl = 'https://api.example.com?key=AIzaSyA1234567890abcdefghijklmnopqrstuvwxyz';
      const sensitiveOpenAiHeader = 'Bearer sk-proj-1234567890abcdefghijklmnopqrstuvwxyz';

      const redactedGemini = EmbeddingProvider.redactSecret(sensitiveGeminiUrl);
      const redactedOpenAi = EmbeddingProvider.redactSecret(sensitiveOpenAiHeader);

      assert.ok(!redactedGemini.includes('AIzaSyA1234567890'));
      assert.ok(redactedGemini.includes('AIza***REDACTED***'));

      assert.ok(!redactedOpenAi.includes('sk-proj-1234567890'));
      assert.ok(redactedOpenAi.includes('sk-***REDACTED***'));
    });
  });

  // =========================================================================
  // 16. LISTING DELETION & LEDGER SAFETY
  // =========================================================================
  describe('16. Listing Deletion & Ledger Safety', () => {
    test('16.1 Hard-deletes unsold listing with zero inventory movements, soft-archives listing with stock ledger, and blocks listings with orders', async () => {
      const makeListingPrisma = ({ orderCount = 0, movementCount = 0 } = {}) => {
        const calls = { deletedListing: false, deletedBalances: false, archivedListing: false, deletedMovements: false };
        const tx = {
          cartItem: { deleteMany: async () => ({ count: 0 }) },
          stockReservation: { deleteMany: async () => ({ count: 0 }) },
          inventoryBalance: {
            deleteMany: async () => {
              calls.deletedBalances = true;
              return { count: 1 };
            },
          },
          inventoryMovement: {
            deleteMany: async () => {
              calls.deletedMovements = true;
              return { count: 0 };
            },
          },
          productIdentifier: { deleteMany: async () => ({ count: 0 }) },
          listingVariant: {
            deleteMany: async () => ({ count: 1 }),
            updateMany: async () => ({ count: 1 }),
          },
          listingMedia: { deleteMany: async () => ({ count: 0 }) },
          listingAttributeValue: { deleteMany: async () => ({ count: 0 }) },
          vendorListing: {
            delete: async () => {
              calls.deletedListing = true;
              return { id: 'lst-1' };
            },
            update: async () => {
              calls.archivedListing = true;
              return { id: 'lst-1', listingStatus: 'ARCHIVED' };
            },
          },
        };
        const prisma = {
          vendorListing: {
            findUnique: async () => ({ id: 'lst-1', vendorId: 'ven-1', variants: [], media: [], attributeValues: [] }),
          },
          listingVariant: { findMany: async () => [{ id: 'var-1' }] },
          orderItem: { count: async () => orderCount },
          checkoutItem: { count: async () => 0 },
          stockTransferItem: { count: async () => 0 },
          inventoryReconciliationRecord: { count: async () => 0 },
          grocerySubstitution: { count: async () => 0 },
          inventoryMovement: { count: async () => movementCount },
          $transaction: async (fn) => fn(tx),
        };
        return { prisma, calls };
      };

      // Case A: zero movements, zero orders -> hard delete
      const clean = makeListingPrisma({ orderCount: 0, movementCount: 0 });
      const resA = await new ListingRepository(clean.prisma).deleteListing('lst-1', 'u-1', 'ven-1');
      assert.equal(resA.mode, 'HARD_DELETE');
      assert.equal(clean.calls.deletedListing, true);
      assert.equal(clean.calls.deletedBalances, true);

      // Case B: has stock ledger movement -> removes balance & archives without deleting immutable movement
      const withLedger = makeListingPrisma({ orderCount: 0, movementCount: 2 });
      const resB = await new ListingRepository(withLedger.prisma).deleteListing('lst-1', 'u-1', 'ven-1');
      assert.equal(resB.mode, 'ARCHIVED_WITH_LEDGER');
      assert.equal(withLedger.calls.deletedBalances, true);
      assert.equal(withLedger.calls.archivedListing, true);
      assert.equal(withLedger.calls.deletedMovements, false);

      // Case C: has past orders -> blocks delete with 409
      const withOrders = makeListingPrisma({ orderCount: 1, movementCount: 1 });
      await assert.rejects(
        () => new ListingRepository(withOrders.prisma).deleteListing('lst-1', 'u-1', 'ven-1'),
        (err) => err.statusCode === 409
      );
    });
  });
});
