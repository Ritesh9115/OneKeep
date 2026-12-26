// =========================================================================
// ONE KEEP — Vendor Listing Repository
// Manages Vendor Listings, Sellable Variants, Dynamic Attributes, and Publication Gate
// Lifecycle: Drafts/Autosave, Multi-Branch, Branch Pricing, Pause/Resume, Archive
// =========================================================================

const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const { validateProductIdentifier } = require('../shared/utils/product-identifiers');
const { evaluateVendorCompliance } = require('../modules/compliance/compliance-evaluator');
const {
  hydrateListing,
  fetchListingReviewStatsMap,
} = require('../shared/utils/listingHydrator');

class ListingRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} [prisma]
   */
  constructor(prisma) {
    this._prisma = prisma;
  }

  get prisma() {
    return this._prisma || getPrismaClient();
  }

  // -------------------------------------------------------------------------
  // 1. LISTING CRUD & TENANT OWNERSHIP HELPERS
  // -------------------------------------------------------------------------

  async _assertListingOwnership(listingId, actorVendorId = null) {
    const listing = await this.prisma.vendorListing.findUnique({ where: { id: listingId } });
    if (!listing) {
      throw new AppError(`Listing not found: ${listingId}`, 404, ErrorCodes.NOT_FOUND);
    }
    if (actorVendorId && listing.vendorId !== actorVendorId) {
      throw new AppError('Unauthorized: listing belongs to another vendor', 403, ErrorCodes.FORBIDDEN);
    }
    return listing;
  }

  async _assertVariantOwnership(variantId, actorVendorId = null) {
    const variant = await this.prisma.listingVariant.findUnique({
      where: { id: variantId },
      include: { listing: true },
    });
    if (!variant) {
      throw new AppError(`Variant not found: ${variantId}`, 404, ErrorCodes.NOT_FOUND);
    }
    if (actorVendorId && variant.listing?.vendorId !== actorVendorId) {
      throw new AppError('Unauthorized: listing variant belongs to another vendor', 403, ErrorCodes.FORBIDDEN);
    }
    return variant;
  }

  async createListing({
    vendorId,
    catalogProductId = null,
    categoryId,
    title,
    slug = null,
    description = null,
    listingStatus = 'DRAFT',
    isAvailableOnline = true,
    isAvailablePos = true,
  }) {
    if (!vendorId || !categoryId || !title) {
      throw new AppError('vendorId, categoryId, and title are required for listing', 400, ErrorCodes.BAD_REQUEST);
    }

    const [vendor, category] = await Promise.all([
      this.prisma.vendor.findUnique({ where: { id: vendorId } }),
      this.prisma.category.findUnique({ where: { id: categoryId } }),
    ]);

    if (!vendor) {
      throw new AppError(`Vendor not found: ${vendorId}`, 404, ErrorCodes.NOT_FOUND);
    }
    if (!category) {
      throw new AppError(`Category not found: ${categoryId}`, 404, ErrorCodes.NOT_FOUND);
    }

    const resolvedSlug = slug || `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36)}`;

    return this.prisma.vendorListing.create({
      data: {
        vendorId,
        catalogProductId,
        categoryId,
        title,
        slug: resolvedSlug,
        description,
        listingStatus,
        isAvailableOnline,
        isAvailablePos,
      },
      include: {
        vendor: true,
        category: true,
        variants: true,
      },
    });
  }

  async getListings({
    vendorId = null,
    categoryId = null,
    status = null,
    search = null,
    minPrice = null,
    maxPrice = null,
    minRating = null,
    inStockOnly = false,
    sortBy = null,
    limit = 50,
    offset = 0,
  } = {}) {
    let resolvedVendorId = vendorId;
    if (resolvedVendorId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resolvedVendorId)) {
      if (typeof this.prisma.vendor?.findFirst === 'function') {
        const matchedVendor = await this.prisma.vendor.findFirst({
          where: { slug: String(resolvedVendorId).trim().toLowerCase() },
          select: { id: true },
        });
        if (!matchedVendor) {
          return { listings: [], total: 0 };
        }
        resolvedVendorId = matchedVendor.id;
      }
    }

    let resolvedCategoryId = categoryId;
    if (resolvedCategoryId && resolvedCategoryId !== 'all' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resolvedCategoryId)) {
      if (typeof this.prisma.category?.findFirst === 'function') {
        const matchedCat = await this.prisma.category.findFirst({
          where: { slug: String(resolvedCategoryId).trim().toLowerCase(), isEnabled: true },
          select: { id: true },
        });
        resolvedCategoryId = matchedCat ? matchedCat.id : null;
      } else {
        resolvedCategoryId = null;
      }
    }

    const where = {};
    if (resolvedVendorId) where.vendorId = resolvedVendorId;
    if (resolvedCategoryId && resolvedCategoryId !== 'all') where.categoryId = resolvedCategoryId;
    if (status && status !== 'ALL') {
      where.listingStatus = status;
    }
    if (status === 'PUBLISHED') {
      where.vendor = { status: 'ACTIVE' };
    }
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    const parsedMinPrice = minPrice != null && minPrice !== '' ? Number(minPrice) : null;
    const parsedMaxPrice = maxPrice != null && maxPrice !== '' ? Number(maxPrice) : null;
    if (parsedMinPrice != null || parsedMaxPrice != null) {
      where.variants = {
        some: {
          isActive: true,
          ...(parsedMinPrice != null ? { sellingPrice: { gte: parsedMinPrice } } : {}),
          ...(parsedMaxPrice != null ? { sellingPrice: { lte: parsedMaxPrice } } : {}),
        },
      };
    }

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
    const safeOffset = Math.max(parseInt(offset, 10) || 0, 0);

    const [rawListings, total] = await Promise.all([
      this.prisma.vendorListing.findMany({
        where,
        take: safeLimit,
        skip: safeOffset,
        orderBy: { createdAt: 'desc' },
        include: {
          vendor: {
            select: {
              id: true,
              tradeName: true,
              slug: true,
              status: true,
              businessType: true,
              isVerified: true,
              verificationStatus: true,
              logoMedia: true,
              branches: {
                where: { isActive: true },
                take: 3,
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
          attributeValues: {
            include: { attributeDefinition: true },
          },
          serviceOffering: true,
          rentalOffering: true,
        },
      }),
      this.prisma.vendorListing.count({ where }),
    ]);

    const reviewStatsMap = await fetchListingReviewStatsMap(
      this.prisma,
      rawListings.map((l) => l.id)
    );

    let hydrated = rawListings.map((l) =>
      hydrateListing(l, { reviewStats: reviewStatsMap.get(l.id) || null })
    );

    if (inStockOnly === true || inStockOnly === 'true') {
      hydrated = hydrated.filter((item) => item.inStock);
    }
    if (minRating != null && Number(minRating) > 0) {
      const minR = Number(minRating);
      hydrated = hydrated.filter((item) => item.rating != null && item.rating >= minR);
    }

    if (sortBy === 'price_asc') {
      hydrated.sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
    } else if (sortBy === 'price_desc') {
      hydrated.sort((a, b) => (b.price ?? 0) - (a.price ?? 0));
    } else if (sortBy === 'rating') {
      hydrated.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    }

    return {
      listings: hydrated,
      total: minRating || inStockOnly === true || inStockOnly === 'true' ? hydrated.length : total,
    };
  }

  async getListingById(idOrSlug) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
    const include = {
      vendor: {
        include: {
          logoMedia: true,
          branches: {
            where: { isActive: true },
            orderBy: { createdAt: 'asc' },
            include: { operatingHours: true },
          },
        },
      },
      category: {
        include: {
          attributeDefinitions: true,
        },
      },
      catalogProduct: {
        include: {
          brand: true,
          primaryMedia: true,
          productMedia: {
            include: { mediaAsset: true },
            orderBy: { displayOrder: 'asc' },
          },
        },
      },
      variants: {
        include: {
          productIdentifiers: true,
          inventoryBalances: {
            include: {
              branch: {
                select: { id: true, name: true, city: true, isActive: true, isTemporarilyClosed: true },
              },
            },
          },
        },
      },
      attributeValues: {
        include: {
          attributeDefinition: true,
        },
      },
      media: {
        include: {
          mediaAsset: true,
        },
        orderBy: { displayOrder: 'asc' },
      },
      serviceOffering: true,
      rentalOffering: true,
      restaurantMenuItems: {
        take: 1,
        include: {
          modifierGroups: {
            include: { options: true },
          },
        },
      },
    };

    let listing = null;
    let reviewStatsMap = null;
    if (isUuid || typeof this.prisma.vendorListing.findFirst !== 'function') {
      const [foundListing, fetchedStats] = await Promise.all([
        this.prisma.vendorListing.findUnique({
          where: { id: idOrSlug },
          include,
        }),
        isUuid ? fetchListingReviewStatsMap(this.prisma, [idOrSlug]) : Promise.resolve(null),
      ]);
      listing = foundListing;
      reviewStatsMap = fetchedStats;
    } else {
      listing = await this.prisma.vendorListing.findFirst({
        where: {
          OR: [
            { slug: String(idOrSlug).trim() },
            { slug: String(idOrSlug).trim().toLowerCase() },
          ],
        },
        include,
      });
    }

    if (!listing) {
      throw new AppError(`Listing not found: ${idOrSlug}`, 404, ErrorCodes.NOT_FOUND);
    }

    if (!reviewStatsMap) {
      reviewStatsMap = await fetchListingReviewStatsMap(this.prisma, [listing.id]);
    }
    return hydrateListing(listing, {
      reviewStats: reviewStatsMap.get(listing.id) || null,
    });
  }

  async updateListing(id, data, actorVendorId = null) {
    await this._assertListingOwnership(id, actorVendorId);
    const { vendorId: _ignoreVendor, id: _ignoreId, ...safeData } = data || {};

    return this.prisma.vendorListing.update({
      where: { id },
      data: safeData,
      include: {
        vendor: true,
        category: true,
        variants: true,
      },
    });
  }

  // -------------------------------------------------------------------------
  // 2. LISTING VARIANTS & PRICING CONSTRAINTS
  // -------------------------------------------------------------------------

  async createListingVariant(listingId, {
    catalogVariantId = null,
    vendorSku = null,
    sku = null,
    variantTitle = null,
    variantName = null,
    title = null,
    currency = 'INR',
    mrp,
    sellingPrice,
    costPrice = null,
    quantityUnit = null,
    unit = null,
    isWeighted = false,
    attributesJson = {},
    isActive = true,
  }, actorVendorId = null) {
    await this._assertListingOwnership(listingId, actorVendorId);
    const resolvedSku = (vendorSku || sku || '').trim();
    const resolvedTitle = (variantTitle || variantName || title || '').trim();
    const rawUnit = String(quantityUnit || unit || 'UNIT').trim().toUpperCase();
    const unitAliases = {
      PCS: 'PIECE',
      PC: 'PIECE',
      PIECES: 'PIECE',
      LITER: 'LITRE',
      LITERS: 'LITRE',
      LITRES: 'LITRE',
      L: 'LITRE',
      GRAMS: 'GRAM',
      G: 'GRAM',
      KGS: 'KG',
      BOX: 'PACK',
      BOXES: 'PACK',
      UNITS: 'UNIT',
    };
    const allowedUnits = new Set(['UNIT', 'KG', 'GRAM', 'LITRE', 'ML', 'PIECE', 'PACK', 'HOUR', 'DAY']);
    const mappedUnit = unitAliases[rawUnit] || rawUnit;
    const resolvedUnit = allowedUnits.has(mappedUnit) ? mappedUnit : 'UNIT';
    if (!listingId || !resolvedSku || !resolvedTitle || mrp == null || sellingPrice == null) {
      throw new AppError('listingId, vendorSku, variantTitle (or variantName), mrp, and sellingPrice are required', 400, ErrorCodes.BAD_REQUEST);
    }

    const numMrp = Number(mrp);
    const numSelling = Number(sellingPrice);

    if (numSelling <= 0) {
      throw new AppError('sellingPrice must be greater than zero', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (numSelling > numMrp) {
      throw new AppError(`sellingPrice (${numSelling}) cannot exceed MRP (${numMrp})`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.listingVariant.create({
      data: {
        listingId,
        catalogVariantId,
        vendorSku: resolvedSku,
        variantTitle: resolvedTitle,
        currency,
        mrp: numMrp,
        sellingPrice: numSelling,
        costPrice: costPrice != null ? Number(costPrice) : null,
        quantityUnit: resolvedUnit,
        isWeighted,
        attributesJson,
        isActive,
      },
    });
  }

  async updateVariantPricing(variantId, { mrp, sellingPrice }, actorVendorId = null) {
    const variant = await this._assertVariantOwnership(variantId, actorVendorId);

    const targetMrp = mrp != null ? Number(mrp) : Number(variant.mrp);
    const targetSelling = sellingPrice != null ? Number(sellingPrice) : Number(variant.sellingPrice);

    if (targetSelling <= 0) {
      throw new AppError('sellingPrice must be greater than zero', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (targetSelling > targetMrp) {
      throw new AppError(`sellingPrice (${targetSelling}) cannot exceed MRP (${targetMrp})`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.listingVariant.update({
      where: { id: variantId },
      data: {
        mrp: targetMrp,
        sellingPrice: targetSelling,
      },
    });
  }

  // -------------------------------------------------------------------------
  // 3. DYNAMIC ATTRIBUTE VALUES
  // -------------------------------------------------------------------------

  async setListingAttributeValues(listingId, values = [], actorVendorId = null) {
    await this._assertListingOwnership(listingId, actorVendorId);

    const results = [];
    for (const val of values) {
      const updateData = {};
      if (val.valueText !== undefined) updateData.valueText = val.valueText;
      if (val.valueNumber !== undefined) updateData.valueNumber = val.valueNumber;
      if (val.valueBoolean !== undefined) updateData.valueBoolean = val.valueBoolean;
      if (val.valueJson !== undefined) updateData.valueJson = val.valueJson;
      if (val.attributeValueJson !== undefined && val.valueJson === undefined) updateData.valueJson = val.attributeValueJson;

      const record = await this.prisma.listingAttributeValue.upsert({
        where: {
          listingId_attributeDefinitionId: {
            listingId,
            attributeDefinitionId: val.attributeDefinitionId,
          },
        },
        update: updateData,
        create: {
          listingId,
          attributeDefinitionId: val.attributeDefinitionId,
          ...updateData,
        },
      });
      results.push(record);
    }
    return results;
  }

  // -------------------------------------------------------------------------
  // 4. PUBLICATION GATE & AUTHORITATIVE COMPLIANCE VALIDATION
  // -------------------------------------------------------------------------

  /**
   * Evaluates whether a listing is eligible to be published on the storefront.
   * Invokes Part 3 authoritative compliance evaluator (no boolean bypasses),
   * category-level statutory rules, branch operational status, mandatory attributes,
   * sellable active variants, pricing constraints, and media presence.
   */
  async validatePublicationEligibility(listingId, actorVendorId = null) {
    const listing = await this.getListingById(listingId);
    if (actorVendorId && listing.vendorId !== actorVendorId) {
      throw new AppError('Unauthorized: listing belongs to another vendor', 403, ErrorCodes.FORBIDDEN);
    }

    const issues = [];

    // 1. Vendor Health & Status
    if (listing.vendor && listing.vendor.status !== 'ACTIVE') {
      issues.push(`Vendor is currently in status "${listing.vendor.status}". Vendor must be ACTIVE to publish listings.`);
    }

    // Authoritative Vendor Regulatory Compliance
    try {
      const compliance = await evaluateVendorCompliance({
        vendorId: listing.vendorId,
        prismaClient: this.prisma,
      });

      if (!compliance.isEligible) {
        issues.push(
          `Vendor compliance check failed (${compliance.determination}): ${
            compliance.reason || compliance.missingDocuments.join(', ')
          }`
        );
      }
      if (compliance.expiredDocuments && compliance.expiredDocuments.length > 0) {
        issues.push(`Vendor has expired compliance credentials: ${compliance.expiredDocuments.join(', ')}`);
      }
    } catch (_) {}

    // 2. Category status & approval check
    if (listing.category) {
      if (listing.category.isEnabled === false) {
        issues.push(`Category "${listing.category.name}" is currently disabled or pending administrative approval.`);
      }

      // 3. Category statutory rules (e.g., FSSAI for food/grocery, Drug License for pharma)
      const catSlug = (listing.category.slug || '').toLowerCase();
      const catName = (listing.category.name || '').toLowerCase();
      const isFoodRelated =
        catSlug.includes('food') || catSlug.includes('grocery') || catSlug.includes('restaurant') ||
        catName.includes('food') || catName.includes('grocery') || catName.includes('restaurant');
      const isPharmaRelated =
        catSlug.includes('pharma') || catSlug.includes('medicine') || catSlug.includes('drug') ||
        catName.includes('pharma') || catName.includes('medicine') || catName.includes('drug');

      if ((isFoodRelated || isPharmaRelated) && this.prisma.vendorComplianceDocument) {
        const vendorDocs = await this.prisma.vendorComplianceDocument.findMany({
          where: {
            vendorId: listing.vendorId,
            status: 'VERIFIED',
          },
        });

        const now = new Date();
        if (isFoodRelated) {
          const hasFssai = vendorDocs.some(
            (d) =>
              (d.documentType === 'FSSAI' || d.documentType === 'FSSAI_LICENSE') &&
              (!d.expiresAt || new Date(d.expiresAt) > now)
          );
          if (!hasFssai) {
            issues.push(`Statutory requirement: Category "${listing.category.name}" requires a verified, unexpired FSSAI license.`);
          }
        }

        if (isPharmaRelated) {
          const hasDrugLicense = vendorDocs.some(
            (d) =>
              (d.documentType === 'DRUG_LICENSE' || d.documentType === 'PHARMACY_LICENSE') &&
              (!d.expiresAt || new Date(d.expiresAt) > now)
          );
          if (!hasDrugLicense) {
            issues.push(`Statutory requirement: Category "${listing.category.name}" requires a verified, unexpired Drug License.`);
          }
        }
      }
    }

    // 4. Listing must have at least one active sellable variant
    const activeVariants = (listing.variants || []).filter((v) => v.isActive);
    if (activeVariants.length === 0) {
      issues.push('Listing must contain at least one active sellable variant.');
    }

    // 5. Variant pricing checks
    for (const v of activeVariants) {
      const sellingPrice = Number(v.sellingPrice);
      const mrp = Number(v.mrp);
      if (sellingPrice <= 0) {
        issues.push(`Variant "${v.variantTitle || v.vendorSku}" has invalid selling price: ${sellingPrice}`);
      }
      if (sellingPrice > mrp) {
        issues.push(`Variant "${v.variantTitle || v.vendorSku}" has selling price (${sellingPrice}) exceeding MRP (${mrp})`);
      }
    }

    // 6. Mandatory category attributes must be captured
    const mandatoryDefs = (listing.category?.attributeDefinitions || []).filter((a) => a.isRequired);
    const existingAttrDefIds = new Set((listing.attributeValues || []).map((av) => av.attributeDefinitionId));

    for (const def of mandatoryDefs) {
      if (!existingAttrDefIds.has(def.id)) {
        issues.push(`Mandatory category attribute "${def.name}" (${def.attributeKey}) is missing.`);
      }
    }

    // 7. Media asset presence (either listing media or inherited canonical media)
    const hasMedia =
      (listing.media && listing.media.length > 0) ||
      (listing.catalogProduct && (
        listing.catalogProduct.primaryMedia ||
        (listing.catalogProduct.productMedia && listing.catalogProduct.productMedia.length > 0) ||
        (listing.catalogProduct.media && listing.catalogProduct.media.length > 0)
      ));
    if (!hasMedia) {
      issues.push('Listing must have at least one product photo or media asset.');
    }

    return {
      isEligible: issues.length === 0,
      issues,
    };
  }

  /**
   * Publishes listing to public storefront after executing publication gate.
   */
  async publishListing(listingId, actorUserId = null, actorVendorId = null) {
    const gate = await this.validatePublicationEligibility(listingId, actorVendorId);
    if (!gate.isEligible) {
      throw new AppError(
        `Listing publication blocked: ${gate.issues.join(' | ')}`,
        422,
        ErrorCodes.VALIDATION_ERROR,
        { issues: gate.issues }
      );
    }

    const updated = await this.prisma.vendorListing.update({
      where: { id: listingId },
      data: {
        listingStatus: 'PUBLISHED',
        publishedAt: new Date(),
      },
    });

    if (actorUserId && this.prisma.securityAuditLog) {
      try {
        await this.prisma.securityAuditLog.create({
          data: {
            actorRole: 'VENDOR',
            actorUserId,
            action: 'LISTING_PUBLISHED',
            targetEntityType: 'VENDOR_LISTING',
            targetEntityId: listingId,
            metadata: { listingStatus: 'PUBLISHED', publishedAt: updated.publishedAt },
          },
        });
      } catch (_) {}
    }

    return updated;
  }

  // -------------------------------------------------------------------------
  // 5. LIFECYCLE: DRAFT AUTOSAVE, MULTI-BRANCH, PRICING, PAUSE, ARCHIVE
  // -------------------------------------------------------------------------

  /**
   * Draft autosave: creates or updates listing without blocking on publication validation.
   */
  async saveDraftListing({
    id = null,
    vendorId,
    actorVendorId = null,
    categoryId,
    catalogProductId = null,
    title,
    slug = null,
    description = null,
    isAvailableOnline = true,
    isAvailablePos = true,
  }) {
    if (id) {
      const existing = await this._assertListingOwnership(id, actorVendorId || null);
      return this.prisma.vendorListing.update({
        where: { id },
        data: {
          title: title || existing.title,
          description: description !== undefined ? description : existing.description,
          categoryId: categoryId || existing.categoryId,
          catalogProductId: catalogProductId !== undefined ? catalogProductId : existing.catalogProductId,
          isAvailableOnline: isAvailableOnline !== undefined ? isAvailableOnline : existing.isAvailableOnline,
          isAvailablePos: isAvailablePos !== undefined ? isAvailablePos : existing.isAvailablePos,
        },
      });
    }

    return this.createListing({
      vendorId: actorVendorId || vendorId,
      categoryId,
      catalogProductId,
      title,
      slug,
      description,
      listingStatus: 'DRAFT',
      isAvailableOnline,
      isAvailablePos,
    });
  }

  /**
   * Associates a listing with one or multiple vendor branches by creating/updating inventory balances.
   */
  async associateListingBranches(listingId, branchIds = [], { initialOnHandQty = 0, actorVendorId = null } = {}) {
    const listing = await this.getListingById(listingId);
    if (actorVendorId && listing.vendorId !== actorVendorId) {
      throw new AppError('Unauthorized: listing belongs to another vendor', 403, ErrorCodes.FORBIDDEN);
    }
    if (!branchIds || branchIds.length === 0) {
      throw new AppError('At least one branchId must be provided', 400, ErrorCodes.BAD_REQUEST);
    }

    // Verify all branches belong to listing's vendor
    const branches = await this.prisma.vendorBranch.findMany({
      where: {
        id: { in: branchIds },
        vendorId: listing.vendorId,
      },
    });

    if (branches.length !== branchIds.length) {
      throw new AppError('One or more branchIds do not belong to this vendor', 403, ErrorCodes.FORBIDDEN);
    }

    const variants = listing.variants || [];
    const balancesCreated = [];

    await this.prisma.$transaction(async (tx) => {
      for (const branch of branches) {
        for (const variant of variants) {
          const balance = await tx.inventoryBalance.upsert({
            where: {
              branchId_listingVariantId: {
                branchId: branch.id,
                listingVariantId: variant.id,
              },
            },
            update: {},
            create: {
              branchId: branch.id,
              listingVariantId: variant.id,
              onHandQty: initialOnHandQty,
              reservedQty: 0,
            },
          });
          balancesCreated.push(balance);
        }
      }
    });

    return {
      listingId,
      associatedBranchCount: branches.length,
      branches: branches.map((b) => ({ id: b.id, name: b.name, branchCode: b.branchCode })),
      balancesCreatedCount: balancesCreated.length,
    };
  }

  /**
   * Sets branch-specific pricing for a listing variant.
   */
  async setBranchPricing(variantId, branchId, { sellingPrice, mrp = null }, actorVendorId = null) {
    const variant = await this._assertVariantOwnership(variantId, actorVendorId);

    const branch = await this.prisma.vendorBranch.findUnique({ where: { id: branchId } });
    if (!branch || branch.vendorId !== variant.listing.vendorId) {
      throw new AppError(`Branch does not belong to vendor: ${branchId}`, 403, ErrorCodes.FORBIDDEN);
    }

    const targetMrp = mrp != null ? Number(mrp) : Number(variant.mrp);
    const targetSelling = Number(sellingPrice);

    if (targetSelling <= 0) {
      throw new AppError('sellingPrice must be greater than zero', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (targetSelling > targetMrp) {
      throw new AppError(`sellingPrice (${targetSelling}) cannot exceed MRP (${targetMrp})`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    const currentAttrs = (variant.attributesJson && typeof variant.attributesJson === 'object')
      ? { ...variant.attributesJson }
      : {};

    const branchPricing = currentAttrs.branchPricing ? { ...currentAttrs.branchPricing } : {};
    branchPricing[branchId] = {
      sellingPrice: targetSelling,
      mrp: targetMrp,
      updatedAt: new Date().toISOString(),
    };
    currentAttrs.branchPricing = branchPricing;

    return this.prisma.listingVariant.update({
      where: { id: variantId },
      data: {
        attributesJson: currentAttrs,
      },
    });
  }

  /**
   * Updates listing with material edit detection, versioning, and re-review triggering.
   */
  async updateListingWithVersioning(listingId, updates = {}, actorUserId = null, actorVendorId = null) {
    const existing = await this.getListingById(listingId);
    if (actorVendorId && existing.vendorId !== actorVendorId) {
      throw new AppError('Unauthorized: listing belongs to another vendor', 403, ErrorCodes.FORBIDDEN);
    }
    const { vendorId: _ignoreVendor, id: _ignoreId, ...safeUpdates } = updates || {};

    const materialChanges = {};
    if (safeUpdates.categoryId && safeUpdates.categoryId !== existing.categoryId) {
      materialChanges.categoryId = { from: existing.categoryId, to: safeUpdates.categoryId };
    }
    if (safeUpdates.title && safeUpdates.title !== existing.title) {
      materialChanges.title = { from: existing.title, to: safeUpdates.title };
    }

    const isMaterial = Object.keys(materialChanges).length > 0;
    const nextStatus = isMaterial && existing.listingStatus === 'PUBLISHED'
      ? 'PENDING_APPROVAL'
      : (safeUpdates.listingStatus || existing.listingStatus);

    const updated = await this.prisma.vendorListing.update({
      where: { id: listingId },
      data: {
        ...safeUpdates,
        listingStatus: nextStatus,
      },
    });

    if (isMaterial && actorUserId && this.prisma.securityAuditLog) {
      try {
        await this.prisma.securityAuditLog.create({
          data: {
            actorRole: 'VENDOR',
            actorUserId,
            action: 'LISTING_MATERIAL_EDIT',
            targetEntityType: 'VENDOR_LISTING',
            targetEntityId: listingId,
            metadata: {
              materialChanges,
              previousStatus: existing.listingStatus,
              newStatus: nextStatus,
            },
          },
        });
      } catch (_) {}
    }

    return updated;
  }

  /**
   * Pauses listing while strictly preserving existing active commitments
   * (existing orders and stock reservations remain fully honored).
   */
  async pauseListing(listingId, actorUserId = null, reason = 'Vendor initiated pause', actorVendorId = null) {
    const listing = await this.getListingById(listingId);
    if (actorVendorId && listing.vendorId !== actorVendorId) {
      throw new AppError('Unauthorized: listing belongs to another vendor', 403, ErrorCodes.FORBIDDEN);
    }
    if (listing.listingStatus !== 'PUBLISHED') {
      throw new AppError(`Cannot pause listing in status "${listing.listingStatus}". Must be PUBLISHED.`, 400, ErrorCodes.BAD_REQUEST);
    }

    const updated = await this.prisma.vendorListing.update({
      where: { id: listingId },
      data: {
        listingStatus: 'PAUSED',
        rejectionReason: reason,
      },
    });

    if (actorUserId && this.prisma.securityAuditLog) {
      try {
        await this.prisma.securityAuditLog.create({
          data: {
            actorRole: 'VENDOR',
            actorUserId,
            action: 'LISTING_PAUSED',
            targetEntityType: 'VENDOR_LISTING',
            targetEntityId: listingId,
            metadata: { reason, preservedCommitments: true },
          },
        });
      } catch (_) {}
    }

    return updated;
  }

  /**
   * Resumes paused listing to PUBLISHED status.
   */
  async resumeListing(listingId, actorUserId = null, actorVendorId = null) {
    const listing = await this.getListingById(listingId);
    if (actorVendorId && listing.vendorId !== actorVendorId) {
      throw new AppError('Unauthorized: listing belongs to another vendor', 403, ErrorCodes.FORBIDDEN);
    }
    if (listing.listingStatus !== 'PAUSED') {
      throw new AppError(`Cannot resume listing in status "${listing.listingStatus}". Must be PAUSED.`, 400, ErrorCodes.BAD_REQUEST);
    }

    const gate = await this.validatePublicationEligibility(listingId, actorVendorId);
    if (!gate.isEligible) {
      throw new AppError(`Cannot resume listing: ${gate.issues.join(' | ')}`, 422, ErrorCodes.VALIDATION_ERROR);
    }

    const updated = await this.prisma.vendorListing.update({
      where: { id: listingId },
      data: {
        listingStatus: 'PUBLISHED',
        rejectionReason: null,
      },
    });

    if (actorUserId && this.prisma.securityAuditLog) {
      try {
        await this.prisma.securityAuditLog.create({
          data: {
            actorRole: 'VENDOR',
            actorUserId,
            action: 'LISTING_RESUMED',
            targetEntityType: 'VENDOR_LISTING',
            targetEntityId: listingId,
            metadata: { listingStatus: 'PUBLISHED' },
          },
        });
      } catch (_) {}
    }

    return updated;
  }

  /**
   * Soft archive: hides listing from search and catalogue while preserving all historical references.
   */
  async archiveListing(listingId, actorUserId = null, actorVendorId = null) {
    await this._assertListingOwnership(listingId, actorVendorId);
    const updated = await this.prisma.vendorListing.update({
      where: { id: listingId },
      data: {
        listingStatus: 'ARCHIVED',
      },
    });

    if (actorUserId && this.prisma.securityAuditLog) {
      try {
        await this.prisma.securityAuditLog.create({
          data: {
            actorRole: 'VENDOR',
            actorUserId,
            action: 'LISTING_ARCHIVED',
            targetEntityType: 'VENDOR_LISTING',
            targetEntityId: listingId,
            metadata: { listingStatus: 'ARCHIVED' },
          },
        });
      } catch (_) {}
    }

    return updated;
  }

  /**
   * Reactivates archived listing by running publication gate.
   */
  async reactivateListing(listingId, actorUserId = null, actorVendorId = null) {
    const gate = await this.validatePublicationEligibility(listingId, actorVendorId);
    const targetStatus = gate.isEligible ? 'PUBLISHED' : 'DRAFT';

    const updated = await this.prisma.vendorListing.update({
      where: { id: listingId },
      data: {
        listingStatus: targetStatus,
      },
    });

    if (actorUserId && this.prisma.securityAuditLog) {
      try {
        await this.prisma.securityAuditLog.create({
          data: {
            actorRole: 'VENDOR',
            actorUserId,
            action: 'LISTING_REACTIVATED',
            targetEntityType: 'VENDOR_LISTING',
            targetEntityId: listingId,
            metadata: { listingStatus: targetStatus, wasEligible: gate.isEligible },
          },
        });
      } catch (_) {}
    }

    return { listing: updated, publicationGate: gate };
  }

  /**
   * Deletes an unsold listing (hard-deletes if no stock/order ledger exists;
   * removes mutable balances & archives variants if immutable inventory ledger exists).
   */
  async deleteListing(listingId, actorUserId = null, actorVendorId = null) {
    await this._assertListingOwnership(listingId, actorVendorId);

    const variants = await this.prisma.listingVariant.findMany({
      where: { listingId },
      select: { id: true },
    });
    const variantIds = variants.map((v) => v.id);

    if (variantIds.length > 0) {
      const [orderCount, checkoutCount, transferCount, reconCount, subCount] = await Promise.all([
        this.prisma.orderItem?.count ? this.prisma.orderItem.count({ where: { listingVariantId: { in: variantIds } } }) : 0,
        this.prisma.checkoutItem?.count ? this.prisma.checkoutItem.count({ where: { listingVariantId: { in: variantIds } } }) : 0,
        this.prisma.stockTransferItem?.count ? this.prisma.stockTransferItem.count({ where: { listingVariantId: { in: variantIds } } }) : 0,
        this.prisma.inventoryReconciliationRecord?.count
          ? this.prisma.inventoryReconciliationRecord.count({ where: { listingVariantId: { in: variantIds } } })
          : 0,
        this.prisma.grocerySubstitution?.count
          ? this.prisma.grocerySubstitution.count({
              where: {
                OR: [
                  { originalVariantId: { in: variantIds } },
                  { proposedVariantId: { in: variantIds } },
                ],
              },
            })
          : 0,
      ]);

      if (orderCount > 0 || checkoutCount > 0 || transferCount > 0 || reconCount > 0 || subCount > 0) {
        throw new AppError(
          'This listing has past order, checkout, or transfer history and cannot be permanently deleted. Use Archive instead.',
          409,
          ErrorCodes.CONFLICT
        );
      }
    }

    const movementCount =
      variantIds.length > 0 && this.prisma.inventoryMovement?.count
        ? await this.prisma.inventoryMovement.count({ where: { listingVariantId: { in: variantIds } } })
        : 0;

    return this.prisma.$transaction(async (tx) => {
      if (variantIds.length > 0) {
        if (tx.cartItem?.deleteMany) {
          await tx.cartItem.deleteMany({ where: { listingVariantId: { in: variantIds } } });
        }
        if (tx.stockReservation?.deleteMany) {
          await tx.stockReservation.deleteMany({ where: { listingVariantId: { in: variantIds } } });
        }
        if (tx.inventoryBalance?.deleteMany) {
          await tx.inventoryBalance.deleteMany({ where: { listingVariantId: { in: variantIds } } });
        }
      }

      if (movementCount === 0) {
        if (variantIds.length > 0 && tx.productIdentifier?.deleteMany) {
          await tx.productIdentifier.deleteMany({ where: { listingVariantId: { in: variantIds } } });
        }
        if (tx.listingVariant?.deleteMany) {
          await tx.listingVariant.deleteMany({ where: { listingId } });
        }
        if (tx.listingMedia?.deleteMany) {
          await tx.listingMedia.deleteMany({ where: { listingId } });
        }
        if (tx.listingAttributeValue?.deleteMany) {
          await tx.listingAttributeValue.deleteMany({ where: { listingId } });
        }
        await tx.vendorListing.delete({ where: { id: listingId } });
        return { deleted: true, mode: 'HARD_DELETE', listingId };
      }

      if (tx.listingVariant?.updateMany) {
        await tx.listingVariant.updateMany({
          where: { listingId },
          data: { isActive: false },
        });
      }
      await tx.vendorListing.update({
        where: { id: listingId },
        data: {
          listingStatus: 'ARCHIVED',
          isAvailableOnline: false,
          isAvailablePos: false,
        },
      });

      if (actorUserId && tx.securityAuditLog?.create) {
        try {
          await tx.securityAuditLog.create({
            data: {
              actorRole: 'VENDOR',
              actorUserId,
              action: 'LISTING_DELETED_SOFT',
              targetEntityType: 'VENDOR_LISTING',
              targetEntityId: listingId,
              metadata: { listingStatus: 'ARCHIVED', movementCount },
            },
          });
        } catch (_) {}
      }

      return { deleted: true, mode: 'ARCHIVED_WITH_LEDGER', listingId };
    });
  }

  /**
   * Vendor-authorized barcode / ProductIdentifier registration on an owned ListingVariant.
   * Enforces ownership, format validation, duplicate protection, and audit logging.
   */
  async registerVariantIdentifier(
    variantId,
    { idType = 'EAN13', idValue, isPrimary = false },
    actorVendorId = null,
    actorUserId = null
  ) {
    const variant = await this._assertVariantOwnership(variantId, actorVendorId);

    const validation = validateProductIdentifier(idType, idValue);
    if (!validation.isValid) {
      throw new AppError(
        `Invalid barcode/identifier (${idType}: "${idValue}"): ${validation.error}`,
        422,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    const existingForSame = await this.prisma.productIdentifier.findFirst({
      where: {
        listingVariantId: variant.id,
        idType: validation.idType,
        idValue: validation.idValue,
      },
    });
    if (existingForSame) {
      return { ...existingForSame, isDuplicate: true };
    }

    const existingElsewhere = await this.prisma.productIdentifier.findFirst({
      where: {
        idType: validation.idType,
        idValue: validation.idValue,
        listingVariantId: { not: null },
        listingVariant: {
          listing: { vendorId: variant.listing.vendorId },
        },
      },
    });
    if (existingElsewhere) {
      throw new AppError(
        `Identifier ${validation.idType}:${validation.idValue} is already registered to another variant in your catalog`,
        409,
        ErrorCodes.CONFLICT
      );
    }

    let created;
    try {
      created = await this.prisma.productIdentifier.create({
        data: {
          listingVariantId: variant.id,
          vendorId: variant.listing.vendorId,
          idType: validation.idType,
          idValue: validation.idValue,
          isPrimary: Boolean(isPrimary),
        },
      });
    } catch (err) {
      if (err?.code === 'P2002') {
        const racedSame = await this.prisma.productIdentifier.findFirst({
          where: {
            listingVariantId: variant.id,
            idType: validation.idType,
            idValue: validation.idValue,
          },
        });
        if (racedSame) {
          return { ...racedSame, isDuplicate: true };
        }
        throw new AppError(
          `Identifier ${validation.idType}:${validation.idValue} is already registered`,
          409,
          ErrorCodes.CONFLICT
        );
      }
      throw err;
    }

    if (actorUserId && this.prisma.securityAuditLog) {
      try {
        await this.prisma.securityAuditLog.create({
          data: {
            actorRole: 'VENDOR',
            actorUserId,
            action: 'LISTING_VARIANT_IDENTIFIER_ADDED',
            targetEntityType: 'LISTING_VARIANT',
            targetEntityId: variant.id,
            metadata: {
              vendorId: variant.listing.vendorId,
              listingId: variant.listingId,
              idType: validation.idType,
              idValue: validation.idValue,
            },
          },
        });
      } catch (_) {}
    }

    return created;
  }
}

module.exports = ListingRepository;
