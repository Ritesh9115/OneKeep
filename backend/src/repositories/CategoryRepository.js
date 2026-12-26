// =========================================================================
// ONE KEEP — Category Repository
// Manages dynamic category taxonomy (max depth 3) and attribute definitions
// =========================================================================

const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { getPrismaClient } = require('../infrastructure/prisma/client');

class CategoryRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} [prisma]
   */
  constructor(prisma) {
    this._prisma = prisma;
  }

  get prisma() {
    return this._prisma || getPrismaClient();
  }

  /**
   * Create a new category adhering to max depth 3 constraint.
   */
  async createCategory({
    name,
    slug,
    parentId = null,
    verticalType = 'PRODUCT',
    displayOrder = 0,
    isEnabled = true,
    iconMediaId = null,
  }) {
    if (!name || !slug) {
      throw new AppError('name and slug are required for category creation', 400, ErrorCodes.BAD_REQUEST);
    }

    let calculatedDepth = 1;
    let resolvedVertical = verticalType;

    if (parentId) {
      const parent = await this.prisma.category.findUnique({
        where: { id: parentId },
      });
      if (!parent) {
        throw new AppError(`Parent category not found: ${parentId}`, 404, ErrorCodes.NOT_FOUND);
      }
      calculatedDepth = parent.depth + 1;
      if (calculatedDepth > 3) {
        throw new AppError('Category hierarchy depth cannot exceed 3 levels', 400, ErrorCodes.VALIDATION_ERROR);
      }
      resolvedVertical = parent.verticalType; // Inherit vertical type from root
    }

    return this.prisma.category.create({
      data: {
        name,
        slug,
        parentId,
        depth: calculatedDepth,
        verticalType: resolvedVertical,
        displayOrder,
        isEnabled,
        iconMediaId,
      },
      include: {
        parent: true,
        children: true,
      },
    });
  }

  /**
   * Update category fields.
   */
  async updateCategory(id, data) {
    const existing = await this.prisma.category.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError(`Category not found: ${id}`, 404, ErrorCodes.NOT_FOUND);
    }

    return this.prisma.category.update({
      where: { id },
      data,
      include: {
        parent: true,
        children: true,
      },
    });
  }

  /**
   * Retrieve category hierarchy tree (roots with nested children up to depth 3).
   */
  async getCategoryTree({ verticalType = null, onlyEnabled = true } = {}) {
    const where = {};
    if (onlyEnabled) where.isEnabled = true;
    if (verticalType) where.verticalType = verticalType;

    const allCategories = await this.prisma.category.findMany({
      where,
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      include: {
        attributeDefinitions: true,
      },
    });

    // Build nested tree structure
    const categoryMap = new Map();
    allCategories.forEach((cat) => {
      categoryMap.set(cat.id, { ...cat, children: [] });
    });

    const rootNodes = [];
    allCategories.forEach((cat) => {
      if (!cat.parentId) {
        rootNodes.push(categoryMap.get(cat.id));
      } else {
        const parent = categoryMap.get(cat.parentId);
        if (parent) {
          parent.children.push(categoryMap.get(cat.id));
        } else {
          rootNodes.push(categoryMap.get(cat.id)); // Orphan fallback
        }
      }
    });

    return rootNodes;
  }

  /**
   * Get category by ID with attribute definitions and ancestors.
   */
  async getCategoryById(id) {
    const category = await this.prisma.category.findUnique({
      where: { id },
      include: {
        parent: {
          include: {
            parent: true,
            attributeDefinitions: true,
          },
        },
        children: {
          where: { isEnabled: true },
          orderBy: { displayOrder: 'asc' },
        },
        attributeDefinitions: {
          orderBy: { displayOrder: 'asc' },
        },
      },
    });

    if (!category) {
      throw new AppError(`Category not found: ${id}`, 404, ErrorCodes.NOT_FOUND);
    }

    // Collect effective attribute definitions (inherited from parent + own)
    const inheritedDefs = [];
    if (category.parent && category.parent.attributeDefinitions) {
      inheritedDefs.push(...category.parent.attributeDefinitions);
    }
    if (category.parent && category.parent.parent && category.parent.parent.attributeDefinitions) {
      inheritedDefs.push(...category.parent.parent.attributeDefinitions);
    }

    const effectiveAttributes = [...inheritedDefs, ...(category.attributeDefinitions || [])];

    return {
      ...category,
      effectiveAttributes,
    };
  }

  /**
   * Define attribute requirements for a category.
   */
  async addAttributeDefinition(categoryId, {
    attributeKey,
    name,
    attributeType = 'TEXT',
    dataType = null,
    isRequired = false,
    isFilterEnabled = true,
    isFilterable = null,
    optionsJson = null,
    allowedValuesJson = null,
    displayOrder = 0,
  }) {
    const category = await this.prisma.category.findUnique({ where: { id: categoryId } });
    if (!category) {
      throw new AppError(`Category not found: ${categoryId}`, 404, ErrorCodes.NOT_FOUND);
    }

    const resolvedType = attributeType || dataType || 'TEXT';
    const resolvedFilter = isFilterable !== null ? isFilterable : isFilterEnabled;
    const resolvedOptions = optionsJson || allowedValuesJson || null;

    return this.prisma.categoryAttributeDefinition.upsert({
      where: {
        categoryId_attributeKey: {
          categoryId,
          attributeKey,
        },
      },
      update: {
        name,
        attributeType: resolvedType,
        isRequired,
        isFilterEnabled: resolvedFilter,
        optionsJson: resolvedOptions,
        displayOrder,
      },
      create: {
        categoryId,
        attributeKey,
        name,
        attributeType: resolvedType,
        isRequired,
        isFilterEnabled: resolvedFilter,
        optionsJson: resolvedOptions,
        displayOrder,
      },
    });
  }

  /**
   * Delete category with strict in-use protection.
   * If category has children, catalog products, or vendor listings, hard-delete is rejected.
   */
  async deleteCategory(id, actorUserId = null) {
    const category = await this.prisma.category.findUnique({ where: { id } });
    if (!category) {
      throw new AppError(`Category not found: ${id}`, 404, ErrorCodes.NOT_FOUND);
    }

    const [childCount, productCount, listingCount] = await Promise.all([
      this.prisma.category.count({ where: { parentId: id } }),
      this.prisma.catalogProduct.count({ where: { categoryId: id } }),
      this.prisma.vendorListing.count({ where: { categoryId: id } }),
    ]);

    if (childCount > 0 || productCount > 0 || listingCount > 0) {
      throw new AppError(
        `Cannot delete category "${category.name}". It is currently referenced by ${childCount} child categories, ${productCount} catalog products, and ${listingCount} vendor listings. Use soft-disable or category merge instead.`,
        409,
        ErrorCodes.CONFLICT
      );
    }

    const deleted = await this.prisma.category.delete({ where: { id } });

    if (actorUserId && this.prisma.securityAuditLog) {
      try {
        await this.prisma.securityAuditLog.create({
          data: {
            actorRole: 'ADMIN',
            actorUserId,
            action: 'CATEGORY_DELETED',
            targetEntityType: 'CATEGORY',
            targetEntityId: id,
            metadata: { categoryName: category.name, slug: category.slug },
          },
        });
      } catch (_) {}
    }

    return deleted;
  }

  /**
   * Soft-disable category, hiding it from new listing creation while preserving existing listings.
   */
  async softDisableCategory(id, actorUserId = null) {
    const updated = await this.updateCategory(id, { isEnabled: false });

    if (actorUserId && this.prisma.securityAuditLog) {
      try {
        await this.prisma.securityAuditLog.create({
          data: {
            actorRole: 'ADMIN',
            actorUserId,
            action: 'CATEGORY_SOFT_DISABLED',
            targetEntityType: 'CATEGORY',
            targetEntityId: id,
            metadata: { isEnabled: false },
          },
        });
      } catch (_) {}
    }

    return updated;
  }

  /**
   * Merges a source category into a target category:
   * Re-links all catalog products, listings, and child categories, then soft-disables the source.
   */
  async mergeCategories(sourceCategoryId, targetCategoryId, actorUserId = null) {
    if (sourceCategoryId === targetCategoryId) {
      throw new AppError('Source and target category cannot be the same', 400, ErrorCodes.BAD_REQUEST);
    }

    const [source, target] = await Promise.all([
      this.prisma.category.findUnique({ where: { id: sourceCategoryId } }),
      this.prisma.category.findUnique({ where: { id: targetCategoryId } }),
    ]);

    if (!source) {
      throw new AppError(`Source category not found: ${sourceCategoryId}`, 404, ErrorCodes.NOT_FOUND);
    }
    if (!target) {
      throw new AppError(`Target category not found: ${targetCategoryId}`, 404, ErrorCodes.NOT_FOUND);
    }

    return this.prisma.$transaction(async (tx) => {
      // Re-link catalog products
      const productsUpdated = await tx.catalogProduct.updateMany({
        where: { categoryId: sourceCategoryId },
        data: { categoryId: targetCategoryId },
      });

      // Re-link vendor listings
      const listingsUpdated = await tx.vendorListing.updateMany({
        where: { categoryId: sourceCategoryId },
        data: { categoryId: targetCategoryId },
      });

      // Re-link child categories
      const childrenUpdated = await tx.category.updateMany({
        where: { parentId: sourceCategoryId },
        data: { parentId: targetCategoryId },
      });

      // Soft-disable the source category
      const disabledSource = await tx.category.update({
        where: { id: sourceCategoryId },
        data: { isEnabled: false },
      });

      // Audit log
      if (actorUserId && tx.securityAuditLog) {
        try {
          await tx.securityAuditLog.create({
            data: {
              actorRole: 'ADMIN',
              actorUserId,
              action: 'CATEGORY_MERGED',
              targetEntityType: 'CATEGORY',
              targetEntityId: sourceCategoryId,
              metadata: {
                sourceCategoryId,
                sourceName: source.name,
                targetCategoryId,
                targetName: target.name,
                relinkedProducts: productsUpdated.count,
                relinkedListings: listingsUpdated.count,
                relinkedChildren: childrenUpdated.count,
              },
            },
          });
        } catch (_) {}
      }

      return {
        success: true,
        sourceCategory: disabledSource,
        targetCategory: target,
        relinkedProductsCount: productsUpdated.count,
        relinkedListingsCount: listingsUpdated.count,
        relinkedChildrenCount: childrenUpdated.count,
      };
    });
  }

  /**
   * District Admin proposes category changes (new node, renaming, hierarchy move).
   */
  async proposeCategoryChange({
    proposedByUserId,
    districtJurisdictionCode = null,
    name,
    slug,
    parentId = null,
    verticalType = 'PRODUCT',
    rationale = null,
  }) {
    if (!proposedByUserId || !name || !slug) {
      throw new AppError('proposedByUserId, name, and slug are required for category proposal', 400, ErrorCodes.BAD_REQUEST);
    }

    const proposal = {
      id: `prop-${require('crypto').randomUUID()}`,
      proposedByUserId,
      districtJurisdictionCode,
      name,
      slug,
      parentId,
      verticalType,
      rationale,
      status: 'PROPOSED',
      createdAt: new Date(),
    };

    if (this.prisma.securityAuditLog) {
      try {
        await this.prisma.securityAuditLog.create({
          data: {
            actorRole: 'ADMIN',
            actorUserId: proposedByUserId,
            action: 'CATEGORY_CHANGE_PROPOSED',
            targetEntityType: 'CATEGORY_PROPOSAL',
            targetEntityId: proposal.id,
            metadata: proposal,
          },
        });
      } catch (_) {}
    }

    return proposal;
  }

  /**
   * Vendor requests a missing category for their inventory.
   */
  async requestMissingCategory({
    vendorId,
    requestedByUserId,
    name,
    parentId = null,
    description = null,
  }) {
    if (!vendorId || !requestedByUserId || !name) {
      throw new AppError('vendorId, requestedByUserId, and name are required', 400, ErrorCodes.BAD_REQUEST);
    }

    const request = {
      id: `creq-${require('crypto').randomUUID()}`,
      vendorId,
      requestedByUserId,
      name,
      parentId,
      description,
      status: 'REQUESTED',
      createdAt: new Date(),
    };

    if (this.prisma.securityAuditLog) {
      try {
        await this.prisma.securityAuditLog.create({
          data: {
            actorRole: 'ADMIN',
            actorUserId: requestedByUserId,
            action: 'CATEGORY_REQUESTED_BY_VENDOR',
            targetEntityType: 'CATEGORY_REQUEST',
            targetEntityId: request.id,
            metadata: request,
          },
        });
      } catch (_) {}
    }

    return request;
  }

  /**
   * Core Admin approves category proposal / request, creating the category officially.
   */
  async approveCategoryProposal({
    proposalId,
    name,
    slug,
    parentId = null,
    verticalType = 'PRODUCT',
    adminUserId,
  }) {
    const category = await this.createCategory({
      name,
      slug,
      parentId,
      verticalType,
    });

    if (adminUserId && this.prisma.securityAuditLog) {
      try {
        await this.prisma.securityAuditLog.create({
          data: {
            actorRole: 'ADMIN',
            actorUserId: adminUserId,
            action: 'CATEGORY_PROPOSAL_APPROVED',
            targetEntityType: 'CATEGORY',
            targetEntityId: category.id,
            metadata: { proposalId, categoryId: category.id, name: category.name },
          },
        });
      } catch (_) {}
    }

    return category;
  }
}

module.exports = CategoryRepository;
