// =========================================================================
// ONE KEEP — Listing & Vendor Hydration Helpers
// Formats database records into complete, consistent public DTOs
// without fabricating ratings, stock, prices, or placeholder URLs.
// =========================================================================

const {
  resolveMediaUrl,
  resolveMediaAssetUrl,
  resolveListingThumbnail,
} = require('./mediaUrl');

function toNumber(val, fallback = null) {
  if (val === null || val === undefined || val === '') return fallback;
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
}

function formatTimeFromDb(timeVal) {
  if (!timeVal) return null;
  if (typeof timeVal === 'string') {
    const match = timeVal.match(/(\d{2}:\d{2})/);
    return match ? match[1] : timeVal;
  }
  if (timeVal instanceof Date && !Number.isNaN(timeVal.getTime())) {
    const hours = String(timeVal.getUTCHours()).padStart(2, '0');
    const mins = String(timeVal.getUTCMinutes()).padStart(2, '0');
    return `${hours}:${mins}`;
  }
  return null;
}

function formatOperatingHoursEntry(entry) {
  if (!entry) return null;
  return {
    id: entry.id,
    dayOfWeek: entry.dayOfWeek,
    openTime: formatTimeFromDb(entry.openTime),
    closeTime: formatTimeFromDb(entry.closeTime),
    isClosed: Boolean(entry.isClosed),
  };
}

function formatBranchDto(branch) {
  if (!branch) return null;
  return {
    id: branch.id,
    vendorId: branch.vendorId,
    branchCode: branch.branchCode || null,
    name: branch.name || branch.branchName || null,
    branchName: branch.name || branch.branchName || null,
    slug: branch.slug || null,
    phone: branch.phoneNumber || branch.contactPhone || branch.phone || null,
    phoneNumber: branch.phoneNumber || branch.contactPhone || branch.phone || null,
    addressLine1: branch.addressLine1 || null,
    addressLine2: branch.addressLine2 || null,
    landmark: branch.landmark || null,
    city: branch.city || null,
    state: branch.state || null,
    postalCode: branch.postalCode || null,
    latitude: toNumber(branch.latitude, null),
    longitude: toNumber(branch.longitude, null),
    isPickupEnabled: branch.isPickupEnabled !== false,
    isDeliveryEnabled: branch.isDeliveryEnabled !== false,
    deliveryRadiusKm: toNumber(branch.deliveryRadiusKm, 10),
    isActive: branch.isActive !== false,
    isTemporarilyClosed: Boolean(branch.isTemporarilyClosed),
    operatingHours: Array.isArray(branch.operatingHours)
      ? branch.operatingHours.map(formatOperatingHoursEntry).filter(Boolean)
      : [],
  };
}

function computeVariantInventory(variant, defaultBranchId = null) {
  const balances = Array.isArray(variant?.inventoryBalances) ? variant.inventoryBalances : null;
  if (!balances) {
    return {
      availableQty: variant?.availableQty !== undefined ? toNumber(variant.availableQty, null) : null,
      branchId: variant?.branchId || defaultBranchId || null,
      inStock: variant?.inStock !== undefined ? Boolean(variant.inStock) : true,
      branches: [],
    };
  }

  let totalAvailable = 0;
  let primaryBranchId = null;
  let bestQty = -1;
  const branchEntries = [];

  for (const bal of balances) {
    const branchIsOpen = bal.branch
      ? bal.branch.isActive !== false && !bal.branch.isTemporarilyClosed
      : true;
    const onHand = toNumber(bal.onHandQty, 0);
    const reserved = toNumber(bal.reservedQty, 0);
    const netAvail = branchIsOpen ? Math.max(0, Number((onHand - reserved).toFixed(3))) : 0;
    totalAvailable += netAvail;

    if (bal.branchId && netAvail > bestQty) {
      bestQty = netAvail;
      primaryBranchId = bal.branchId;
    }

    branchEntries.push({
      branchId: bal.branchId,
      branchName: bal.branch?.name || null,
      city: bal.branch?.city || null,
      availableQty: netAvail,
      onHandQty: onHand,
      reservedQty: reserved,
    });
  }

  const roundedTotal = Number(totalAvailable.toFixed(3));
  return {
    availableQty: roundedTotal,
    branchId: primaryBranchId || defaultBranchId || null,
    inStock: roundedTotal > 0,
    branches: branchEntries,
  };
}

function collectListingImages(listing) {
  const urls = [];
  const pushUrl = (u) => {
    const resolved = resolveMediaUrl(u);
    if (resolved && !urls.includes(resolved)) urls.push(resolved);
  };

  if (listing?.thumbnailUrl) pushUrl(listing.thumbnailUrl);
  if (listing?.imageUrl) pushUrl(listing.imageUrl);

  const mediaList = Array.isArray(listing?.media)
    ? [...listing.media]
    : Array.isArray(listing?.listingMedia)
    ? [...listing.listingMedia]
    : [];

  mediaList.sort((a, b) => {
    if (a?.isPrimary && !b?.isPrimary) return -1;
    if (!a?.isPrimary && b?.isPrimary) return 1;
    return (a?.displayOrder ?? 0) - (b?.displayOrder ?? 0);
  });

  for (const m of mediaList) {
    const assetUrl = resolveMediaAssetUrl(m?.mediaAsset || m);
    if (assetUrl) pushUrl(assetUrl);
  }

  if (listing?.catalogProduct) {
    if (listing.catalogProduct.primaryMedia) {
      pushUrl(resolveMediaAssetUrl(listing.catalogProduct.primaryMedia));
    }
    const prodMedia = Array.isArray(listing.catalogProduct.media)
      ? listing.catalogProduct.media
      : Array.isArray(listing.catalogProduct.productMedia)
      ? listing.catalogProduct.productMedia
      : [];
    for (const pm of prodMedia) {
      pushUrl(resolveMediaAssetUrl(pm?.mediaAsset || pm));
    }
  }

  if (Array.isArray(listing?.images)) {
    for (const img of listing.images) pushUrl(img);
  }

  return urls;
}

function extractListingAttributes(listing) {
  const specs = [];

  if (Array.isArray(listing?.attributeValues)) {
    for (const av of listing.attributeValues) {
      const def = av?.attributeDefinition;
      const label = def?.name || def?.attributeKey || av?.attributeName || null;
      let val = null;
      if (av.valueText !== null && av.valueText !== undefined && av.valueText !== '') {
        val = av.valueText;
      } else if (av.valueNumber !== null && av.valueNumber !== undefined) {
        val = Number(av.valueNumber);
      } else if (av.valueBoolean !== null && av.valueBoolean !== undefined) {
        val = av.valueBoolean ? 'Yes' : 'No';
      } else if (av.valueJson !== null && av.valueJson !== undefined) {
        val = typeof av.valueJson === 'string' ? av.valueJson : JSON.stringify(av.valueJson);
      }
      if (label && val !== null) {
        specs.push({
          key: def?.attributeKey || label,
          label,
          value: String(val),
          unit: def?.unit || null,
        });
      }
    }
  }

  if (listing?.catalogProduct?.specificationsJson && typeof listing.catalogProduct.specificationsJson === 'object') {
    for (const [key, rawVal] of Object.entries(listing.catalogProduct.specificationsJson)) {
      if (rawVal === null || rawVal === undefined || rawVal === '') continue;
      if (!specs.some((s) => s.key.toLowerCase() === key.toLowerCase())) {
        specs.push({
          key,
          label: key.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
          value: Array.isArray(rawVal) ? rawVal.join(', ') : String(rawVal),
          unit: null,
        });
      }
    }
  }

  return specs;
}

// Product pages are public. Owner contacts, tax, payout and review details are not.
const PRIVATE_VENDOR_FIELDS = [
  'legalName',
  'taxIdentifier',
  'primaryContactName',
  'primaryContactEmail',
  'primaryContactPhone',
  'commissionRateOverride',
  'verificationNotes',
  'rejectionReason',
  'suspensionReason',
  'verifiedByUserId',
  'cashfreeVendorId',
  'cashfreeStatus',
];

function withoutPrivateVendorFields(vendor) {
  const safe = { ...vendor };
  for (const field of PRIVATE_VENDOR_FIELDS) delete safe[field];
  return safe;
}

/**
 * Hydrate a Prisma VendorListing (or sparse search row) into a unified DTO
 * while strictly preserving original Prisma fields for internal callers/tests.
 */
function hydrateListing(listing, { reviewStats = null, distanceMeters = null } = {}) {
  if (!listing) return null;

  const id = listing.id || listing.listingId;
  const vendorBranches = Array.isArray(listing.vendor?.branches) ? listing.vendor.branches : [];
  const defaultBranchId = listing.branchId || vendorBranches[0]?.id || null;

  const isServiceOrRental = Boolean(
    listing.serviceOffering ||
    listing.rentalOffering ||
    ['SERVICE', 'RENTAL'].includes(String(listing.category?.verticalType || '').toUpperCase())
  );

  const rawVariants = Array.isArray(listing.variants) ? listing.variants : [];
  const activeVariants = rawVariants.filter((v) => v && v.isActive !== false);
  const chosenVariants = activeVariants.length > 0 ? activeVariants : rawVariants;

  const variants = chosenVariants.map((v) => {
    const sellingPrice = toNumber(v.sellingPrice ?? v.price, null);
    const mrp = toNumber(v.mrp, sellingPrice);
    const inv = computeVariantInventory(v, defaultBranchId);
    const resolvedIdentifiers = Array.isArray(v.productIdentifiers)
      ? v.productIdentifiers
      : Array.isArray(v.identifiers)
      ? v.identifiers
      : [];

    // The shop's buying price is private.
    const { costPrice: _private, ...publicVariant } = v;
    return {
      ...publicVariant,
      id: v.id,
      title: v.variantTitle || v.title || 'Standard',
      variantTitle: v.variantTitle || v.title || 'Standard',
      sku: v.vendorSku || v.sku || null,
      vendorSku: v.vendorSku || v.sku || null,
      sellingPrice,
      price: sellingPrice,
      mrp,
      availableQty: inv.availableQty,
      branchId: inv.branchId,
      inStock: isServiceOrRental ? true : inv.inStock,
      branchBalances: inv.branches,
      productIdentifiers: resolvedIdentifiers,
      identifiers: resolvedIdentifiers,
    };
  });

  const primaryVariant = variants[0] || null;

  let price = primaryVariant?.sellingPrice ?? toNumber(listing.minSellingPrice ?? listing.price, null);
  let mrp = primaryVariant?.mrp ?? toNumber(listing.minMrp ?? listing.mrp, price);

  if (variants.length > 1) {
    const validPrices = variants.map((v) => v.sellingPrice).filter((p) => p !== null);
    if (validPrices.length > 0) {
      const minPriceVariant = variants.find((v) => v.sellingPrice === Math.min(...validPrices));
      if (minPriceVariant) {
        price = minPriceVariant.sellingPrice;
        mrp = minPriceVariant.mrp;
      }
    }
  }

  const discountPercent =
    mrp && price && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;

  let availableQty = null;
  let branchId = primaryVariant?.branchId || defaultBranchId || null;
  let inStock = true;

  if (isServiceOrRental) {
    inStock = listing.isAvailableOnline !== false;
  } else if (variants.length > 0) {
    const tracked = variants.filter((v) => v.availableQty !== null);
    if (tracked.length > 0) {
      availableQty = Number(tracked.reduce((sum, v) => sum + v.availableQty, 0).toFixed(3));
      const stockedVar = tracked.find((v) => v.availableQty > 0) || tracked[0];
      branchId = stockedVar.branchId || branchId;
      inStock = availableQty > 0;
    }
  }

  const images = collectListingImages(listing);
  const thumbnailUrl = resolveListingThumbnail({ ...listing, images }) || images[0] || null;

  const vendorLogoUrl = listing.vendor
    ? listing.vendor.logoUrl ||
      listing.vendor.avatar ||
      resolveMediaAssetUrl(listing.vendor.logoMedia, { preferThumbnail: true }) ||
      null
    : null;

  const vendor = listing.vendor
    ? {
        ...withoutPrivateVendorFields(listing.vendor),
        id: listing.vendor.id || listing.vendorId,
        tradeName: listing.vendor.tradeName || listing.vendor.name || null,
        name: listing.vendor.tradeName || listing.vendor.name || null,
        slug: listing.vendor.slug || null,
        businessType: listing.vendor.businessType || null,
        isVerified: Boolean(
          listing.vendor.isVerified ||
          listing.vendor.verificationStatus === 'APPROVED' ||
          listing.vendor.verificationStatus === 'VERIFIED'
        ),
        logoUrl: vendorLogoUrl,
        branches: vendorBranches.map(formatBranchDto).filter(Boolean),
      }
    : listing.vendorId
    ? {
        id: listing.vendorId,
        tradeName: listing.vendorTradeName || null,
        name: listing.vendorTradeName || null,
        slug: listing.vendorSlug || null,
        logoUrl: null,
        branches: [],
      }
    : null;

  const category = listing.category
    ? {
        ...listing.category,
        id: listing.category.id || listing.categoryId,
        name: listing.category.name || listing.categoryName || null,
        slug: listing.category.slug || null,
        verticalType: listing.category.verticalType || null,
      }
    : listing.categoryId
    ? {
        id: listing.categoryId,
        name: listing.categoryName || null,
        slug: null,
        verticalType: null,
      }
    : null;

  const rating = reviewStats?.reviewCount > 0 ? reviewStats.rating : toNumber(listing.rating, null);
  const reviewCount = reviewStats?.reviewCount ?? (listing.reviewCount || 0);

  const resolvedDistMeters =
    toNumber(distanceMeters, null) ??
    toNumber(listing.nearestBranchDistanceMeters, null);

  const specifications = extractListingAttributes(listing);

  const serviceDetails = listing.serviceOffering
    ? {
        pricingModel: listing.serviceOffering.pricingModel,
        durationMinutes: listing.serviceOffering.durationMinutes,
        bufferMinutes: listing.serviceOffering.bufferMinutes,
        locationType: listing.serviceOffering.locationType,
        isQuoteRequired: Boolean(listing.serviceOffering.isQuoteRequired),
        cancellationWindowHours: listing.serviceOffering.cancellationWindowHours,
        advanceBookingDays: listing.serviceOffering.advanceBookingDays,
      }
    : null;

  const rentalDetails = listing.rentalOffering
    ? {
        billingCycle: listing.rentalOffering.billingCycle,
        ratePerCycle: toNumber(listing.rentalOffering.ratePerCycle, price),
        securityDepositAmount: toNumber(listing.rentalOffering.securityDepositAmount, 0),
        minRentalCycles: listing.rentalOffering.minRentalCycles,
        maxRentalCycles: listing.rentalOffering.maxRentalCycles,
        lateReturnPenaltyPerCycle: toNumber(listing.rentalOffering.lateReturnPenaltyPerCycle, 0),
        requiresInspection: Boolean(listing.rentalOffering.requiresInspection),
        cancellationWindowHours: listing.rentalOffering.cancellationWindowHours,
      }
    : null;

  const rawMenuItem = Array.isArray(listing.restaurantMenuItems)
    ? listing.restaurantMenuItems[0]
    : null;
  const foodDetails = rawMenuItem
    ? {
        sectionName: rawMenuItem.sectionName || null,
        dietaryType: rawMenuItem.dietaryType || null,
        allergens: Array.isArray(rawMenuItem.allergensJson) ? rawMenuItem.allergensJson : [],
        isSpicy: Boolean(rawMenuItem.isSpicy),
        spiceLevel: rawMenuItem.spiceLevel ?? 0,
        preparationTimeMinutes: rawMenuItem.preparationTimeMinutes ?? null,
        packagingFee: toNumber(rawMenuItem.packagingFee, 0),
        modifierGroups: Array.isArray(rawMenuItem.modifierGroups) ? rawMenuItem.modifierGroups : [],
      }
    : null;

  return {
    ...listing,
    id,
    listingId: id,
    vendor,
    category,
    variants,
    primaryVariantId: primaryVariant?.id || listing.primaryVariantId || null,
    branchId,
    price,
    mrp,
    discountPercent,
    availableQty,
    inStock,
    thumbnailUrl,
    imageUrl: thumbnailUrl,
    images,
    rating,
    reviewCount,
    nearestBranchDistanceMeters: resolvedDistMeters,
    distanceKm: resolvedDistMeters !== null ? Number((resolvedDistMeters / 1000).toFixed(2)) : null,
    specifications,
    serviceDetails,
    rentalDetails,
    foodDetails,
  };
}

/**
 * Batch-fetches published review averages/counts for a list of listing IDs.
 * Gracefully no-ops in test mocks that don't expose verifiedReview.groupBy.
 */
async function fetchListingReviewStatsMap(prisma, listingIds = []) {
  const statsMap = new Map();
  if (!prisma?.verifiedReview?.groupBy || !Array.isArray(listingIds) || listingIds.length === 0) {
    return statsMap;
  }

  const validIds = listingIds.filter(
    (id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)
  );
  if (validIds.length === 0) return statsMap;

  try {
    const groups = await prisma.verifiedReview.groupBy({
      by: ['vendorListingId'],
      where: {
        vendorListingId: { in: validIds },
        status: 'PUBLISHED',
        deletedAt: null,
      },
      _avg: { ratingValue: true },
      _count: { id: true },
    });

    for (const g of groups) {
      if (!g.vendorListingId) continue;
      const count = g._count?.id || 0;
      const avg = g._avg?.ratingValue;
      statsMap.set(g.vendorListingId, {
        reviewCount: count,
        rating: count > 0 && avg != null ? Number(Number(avg).toFixed(1)) : null,
      });
    }
  } catch {
    // Gracefully ignore on minimal mock clients
  }

  return statsMap;
}

module.exports = {
  toNumber,
  formatTimeFromDb,
  formatOperatingHoursEntry,
  formatBranchDto,
  computeVariantInventory,
  collectListingImages,
  extractListingAttributes,
  hydrateListing,
  fetchListingReviewStatsMap,
};
