// =========================================================================
// ONE KEEP — Canonical Catalog & Brand Repository
// Manages Brands, Canonical Products, Variants, and Barcode Identifiers
// =========================================================================

const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const { validateProductIdentifier } = require('../shared/utils/product-identifiers');

class CatalogRepository {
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
  // 1. BRAND MANAGEMENT
  // -------------------------------------------------------------------------

  async createBrand({
    name,
    slug,
    logoMediaId = null,
    websiteUrl = null,
    countryOfOrigin = 'IN',
    isVerified = false,
  }) {
    if (!name || !slug) {
      throw new AppError('name and slug are required for brand creation', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.brand.create({
      data: {
        name,
        slug,
        logoMediaId,
        websiteUrl,
        countryOfOrigin,
        isVerified,
      },
    });
  }

  async getBrands({ search = null, limit = 50, offset = 0 } = {}) {
    const where = {};
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { slug: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [brands, total] = await Promise.all([
      this.prisma.brand.findMany({
        where,
        take: parseInt(limit, 10),
        skip: parseInt(offset, 10),
        orderBy: { name: 'asc' },
      }),
      this.prisma.brand.count({ where }),
    ]);

    return { brands, total };
  }

  async getBrandById(id) {
    const brand = await this.prisma.brand.findUnique({
      where: { id },
      include: {
        products: {
          take: 20,
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!brand) {
      throw new AppError(`Brand not found: ${id}`, 404, ErrorCodes.NOT_FOUND);
    }
    return brand;
  }

  // -------------------------------------------------------------------------
  // 2. CANONICAL PRODUCT MANAGEMENT
  // -------------------------------------------------------------------------

  async createCatalogProduct({
    categoryId,
    brandId = null,
    canonicalTitle = null,
    name = null,
    slug,
    description = null,
    verticalType = 'PRODUCT',
    isActive = true,
    isCanonicalVerified = false,
    primaryMediaId = null,
  }) {
    const resolvedTitle = canonicalTitle || name;
    if (!categoryId || !resolvedTitle || !slug) {
      throw new AppError('categoryId, canonicalTitle (or name), and slug are required for catalog product', 400, ErrorCodes.BAD_REQUEST);
    }

    const category = await this.prisma.category.findUnique({ where: { id: categoryId } });
    if (!category) {
      throw new AppError(`Category not found: ${categoryId}`, 404, ErrorCodes.NOT_FOUND);
    }

    return this.prisma.catalogProduct.create({
      data: {
        categoryId,
        brandId,
        canonicalTitle: resolvedTitle,
        slug,
        description,
        verticalType,
        isActive,
        isCanonicalVerified,
        primaryMediaId,
      },
      include: {
        category: true,
        brand: true,
        variants: true,
      },
    });
  }

  async getCatalogProducts({
    categoryId = null,
    brandId = null,
    search = null,
    isActive = true,
    limit = 50,
    offset = 0,
  } = {}) {
    const where = {};
    if (isActive !== null) where.isActive = isActive;
    if (categoryId) where.categoryId = categoryId;
    if (brandId) where.brandId = brandId;
    if (search) {
      where.OR = [
        { canonicalTitle: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [products, total] = await Promise.all([
      this.prisma.catalogProduct.findMany({
        where,
        take: parseInt(limit, 10),
        skip: parseInt(offset, 10),
        orderBy: { canonicalTitle: 'asc' },
        include: {
          category: true,
          brand: true,
          variants: {
            include: {
              productIdentifiers: true,
            },
          },
          productMedia: {
            include: {
              mediaAsset: true,
            },
            orderBy: { displayOrder: 'asc' },
          },
        },
      }),
      this.prisma.catalogProduct.count({ where }),
    ]);

    return { products, total };
  }

  async getCatalogProductById(id) {
    const product = await this.prisma.catalogProduct.findUnique({
      where: { id },
      include: {
        category: true,
        brand: true,
        variants: {
          include: {
            productIdentifiers: true,
          },
        },
        productMedia: {
          include: {
            mediaAsset: true,
          },
          orderBy: { displayOrder: 'asc' },
        },
      },
    });

    if (!product) {
      throw new AppError(`Catalog product not found: ${id}`, 404, ErrorCodes.NOT_FOUND);
    }
    return product;
  }

  // -------------------------------------------------------------------------
  // 3. CANONICAL VARIANTS & IDENTIFIERS
  // -------------------------------------------------------------------------

  async createCatalogVariant(catalogProductId, {
    variantName,
    skuCanonical = null,
    skuCode = null,
    attributesJson = {},
    primaryMediaId = null,
    isActive = true,
  }) {
    const resolvedSku = skuCanonical || skuCode;
    if (!catalogProductId || !variantName || !resolvedSku) {
      throw new AppError('catalogProductId, variantName, and skuCanonical are required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.catalogVariant.create({
      data: {
        catalogProductId,
        variantName,
        skuCanonical: resolvedSku,
        attributesJson,
        primaryMediaId,
        isActive,
      },
      include: {
        productIdentifiers: true,
      },
    });
  }

  /**
   * Register a barcode or product identifier (EAN, UPC, GTIN, ISBN, BARCODE).
   * Enforces check-digit validation for GS1 and ISBN formats, while distinguishing
   * generic internal BARCODE.
   */
  async addProductIdentifier({
    catalogVariantId = null,
    listingVariantId = null,
    idType,
    idValue,
  }) {
    if (!catalogVariantId && !listingVariantId) {
      throw new AppError('Either catalogVariantId or listingVariantId must be provided', 400, ErrorCodes.BAD_REQUEST);
    }
    if (!idType || !idValue) {
      throw new AppError('idType and idValue are required', 400, ErrorCodes.BAD_REQUEST);
    }

    const validation = validateProductIdentifier(idType, idValue);
    if (!validation.isValid) {
      throw new AppError(
        `Invalid product identifier (${idType}: "${idValue}"): ${validation.error}`,
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    return this.prisma.productIdentifier.create({
      data: {
        catalogVariantId,
        listingVariantId,
        idType: validation.idType,
        idValue: validation.idValue,
      },
    });
  }

  async lookupCatalogByBarcode(barcode) {
    const trimmed = String(barcode || '').trim();
    if (!trimmed) {
      throw new AppError('Barcode value is required', 400, ErrorCodes.BAD_REQUEST);
    }
    return this.prisma.productIdentifier.findMany({
      where: {
        idValue: trimmed,
        catalogVariantId: { not: null },
      },
      include: {
        catalogVariant: {
          include: {
            product: {
              include: {
                brand: true,
                category: true,
              },
            },
          },
        },
      },
      take: 5,
    });
  }
}

module.exports = CatalogRepository;
