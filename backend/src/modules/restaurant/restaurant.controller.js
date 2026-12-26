// =========================================================================
// WYNKIE — Restaurant Express Controller (MOD-09)
// Handles digital menus, dietary & allergen declarations, instant 86ing,
// dynamic modifier customizations, and Kitchen Order Tickets (KOT)
// =========================================================================

const RestaurantService = require('../../services/RestaurantService');
const {
  uuidSchema,
  createMenuSchema,
  listMenusQuerySchema,
  addMenuItemSchema,
  updateItemAvailabilitySchema,
  addModifierGroupSchema,
  addModifierOptionSchema,
  updateOptionAvailabilitySchema,
  generateKotSchema,
  updateKotStatusSchema,
  kdsQuerySchema,
} = require('./restaurant.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class RestaurantController {
  constructor(restaurantService = null) {
    this.restaurantService = restaurantService || new RestaurantService();

    this.createMenu = this.createMenu.bind(this);
    this.listMenus = this.listMenus.bind(this);
    this.listRestaurants = this.listRestaurants.bind(this);
    this.updateMenuStatus = this.updateMenuStatus.bind(this);
    this.getMenu = this.getMenu.bind(this);
    this.addMenuItem = this.addMenuItem.bind(this);
    this.updateItemAvailability = this.updateItemAvailability.bind(this);
    this.addModifierGroup = this.addModifierGroup.bind(this);
    this.addModifierOption = this.addModifierOption.bind(this);
    this.updateOptionAvailability = this.updateOptionAvailability.bind(this);
    this.generateKot = this.generateKot.bind(this);
    this.getKitchenDisplayFeed = this.getKitchenDisplayFeed.bind(this);
    this.updateKotStatus = this.updateKotStatus.bind(this);
  }

  /**
   * Helper: Generate URL-safe slug from menu name
   */
  _generateSlug(name) {
    return name
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  _resolveVendorScope(req) {
    if (!req.auth) return null; // Direct unit tests without middleware
    if (req.auth.isCoreAdmin) return { isCoreAdminOverride: true, vendorId: req.vendorScopeId || null, isAllBranches: true, branchIds: [] };
    if (req.vendorScope) return req.vendorScope;
    const scopes = Array.isArray(req.auth.vendorScopes) ? req.auth.vendorScopes : [];
    const requested = req.vendorScopeId || req.headers?.['x-vendor-id'] || req.query?.vendorId || req.body?.vendorId || null;
    if (requested) {
      const matched = scopes.find((vs) => vs.vendorId === requested);
      if (!matched) {
        throw new AppError('Unauthorized: not a member of the requested vendor', 403, ErrorCodes.FORBIDDEN);
      }
      return matched;
    }
    if (scopes.length === 1) return scopes[0];
    throw new AppError('Vendor context required for restaurant operation', 403, ErrorCodes.FORBIDDEN);
  }

  async _assertEntityOwnership(req, { branchId = null, menuId = null, menuItemId = null, modifierGroupId = null, optionId = null, vendorOrderId = null, kotId = null } = {}) {
    const scope = this._resolveVendorScope(req);
    if (!scope || scope.isCoreAdminOverride) return;

    const prisma = this.restaurantService?.restaurantRepo?.prisma;
    if (!prisma) return;

    let resolvedVendorId = null;
    let resolvedBranchId = branchId;

    if (branchId && typeof prisma.vendorBranch?.findUnique === 'function') {
      const b = await prisma.vendorBranch.findUnique({ where: { id: branchId }, select: { vendorId: true } });
      if (b) resolvedVendorId = b.vendorId;
    } else if (menuId && typeof prisma.restaurantMenu?.findUnique === 'function') {
      const m = await prisma.restaurantMenu.findUnique({
        where: { id: menuId },
        include: { branch: { select: { id: true, vendorId: true } } },
      });
      if (m?.branch) {
        resolvedVendorId = m.branch.vendorId;
        resolvedBranchId = m.branch.id;
      }
    } else if (menuItemId && typeof prisma.restaurantMenuItem?.findUnique === 'function') {
      const item = await prisma.restaurantMenuItem.findUnique({
        where: { id: menuItemId },
        include: { menu: { include: { branch: { select: { id: true, vendorId: true } } } } },
      });
      if (item?.menu?.branch) {
        resolvedVendorId = item.menu.branch.vendorId;
        resolvedBranchId = item.menu.branch.id;
      }
    } else if (modifierGroupId && typeof prisma.menuItemModifier?.findUnique === 'function') {
      const grp = await prisma.menuItemModifier.findUnique({
        where: { id: modifierGroupId },
        include: { menuItem: { include: { menu: { include: { branch: { select: { id: true, vendorId: true } } } } } } },
      });
      if (grp?.menuItem?.menu?.branch) {
        resolvedVendorId = grp.menuItem.menu.branch.vendorId;
        resolvedBranchId = grp.menuItem.menu.branch.id;
      }
    } else if (optionId && typeof prisma.modifierOption?.findUnique === 'function') {
      const opt = await prisma.modifierOption.findUnique({
        where: { id: optionId },
        include: { modifierGroup: { include: { menuItem: { include: { menu: { include: { branch: { select: { id: true, vendorId: true } } } } } } } } },
      });
      if (opt?.modifierGroup?.menuItem?.menu?.branch) {
        resolvedVendorId = opt.modifierGroup.menuItem.menu.branch.vendorId;
        resolvedBranchId = opt.modifierGroup.menuItem.menu.branch.id;
      }
    } else if (vendorOrderId && typeof prisma.vendorOrder?.findUnique === 'function') {
      const vo = await prisma.vendorOrder.findUnique({
        where: { id: vendorOrderId },
        select: { vendorId: true, branchId: true },
      });
      if (vo) {
        resolvedVendorId = vo.vendorId;
        resolvedBranchId = vo.branchId;
      }
    } else if (kotId && typeof prisma.kitchenOrderTicket?.findUnique === 'function') {
      const kot = await prisma.kitchenOrderTicket.findUnique({
        where: { id: kotId },
        select: { vendorId: true, branchId: true },
      });
      if (kot) {
        resolvedVendorId = kot.vendorId;
        resolvedBranchId = kot.branchId;
      }
    }

    if (resolvedVendorId && resolvedVendorId !== scope.vendorId) {
      throw new AppError('Unauthorized: resource belongs to another vendor', 403, ErrorCodes.FORBIDDEN);
    }
    if (resolvedBranchId && !scope.isAllBranches && !scope.branchIds?.includes(resolvedBranchId)) {
      throw new AppError('Unauthorized: branch not within user authorized scope', 403, ErrorCodes.FORBIDDEN);
    }
  }

  /**
   * POST /api/v1/restaurants/menus (API-RES-01)
   * Create digital restaurant menu for a specific branch
   */
  async createMenu(req, res, next) {
    try {
      const parsed = createMenuSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      await this._assertEntityOwnership(req, { branchId: parsed.data.branchId });

      const slug = parsed.data.slug || `${this._generateSlug(parsed.data.menuName)}-${Date.now()}`;
      const menu = await this.restaurantService.createMenu({
        ...parsed.data,
        slug,
      });

      return res.status(201).json(formatSuccessResponse(menu, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/restaurants/menus (API-RES-02)
   * List digital menus for a specific branch
   */
  async listRestaurants(req, res, next) {
    try {
      const branches = await this.restaurantService.listRestaurants();
      return res.status(200).json(formatSuccessResponse(branches, req.id));
    } catch (err) {
      next(err);
    }
  }

  async listMenus(req, res, next) {
    try {
      const parsed = listMenusQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Validation failed: branchId is required', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const menus = await this.restaurantService.listMenus(parsed.data.branchId, {
        isActiveOnly: parsed.data.isActiveOnly,
        includeItems: parsed.data.includeItems,
      });

      return res.status(200).json(formatSuccessResponse(menus, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/restaurants/menus/:id (API-RES-03)
   * Retrieve a specific restaurant menu by UUID
   */
  async getMenu(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid menu ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const menu = await this.restaurantService.getMenuById(req.params.id);
      return res.status(200).json(formatSuccessResponse(menu, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/restaurants/menus/:id/items (API-RES-04)
   * Add a menu item linked to a vendor listing
   */
  async addMenuItem(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid menu ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = addMenuItemSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      await this._assertEntityOwnership(req, { menuId: req.params.id });

      const item = await this.restaurantService.addMenuItem({
        menuId: req.params.id,
        ...parsed.data,
      });

      return res.status(201).json(formatSuccessResponse(item, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/v1/restaurants/items/:id/availability (API-RES-05)
   * Instant 86ing: Mark menu item as out-of-stock or available
   */
  async updateItemAvailability(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid item ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = updateItemAvailabilitySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      await this._assertEntityOwnership(req, { menuItemId: req.params.id });

      const updated = await this.restaurantService.updateMenuItemAvailability(req.params.id, parsed.data);
      return res.status(200).json(formatSuccessResponse(updated, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/restaurants/items/:id/modifiers (API-RES-06)
   * Add a modifier group to a restaurant menu item
   */
  async addModifierGroup(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid item ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = addModifierGroupSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      await this._assertEntityOwnership(req, { menuItemId: req.params.id });

      const group = await this.restaurantService.addModifierGroup({
        menuItemId: req.params.id,
        ...parsed.data,
      });

      return res.status(201).json(formatSuccessResponse(group, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/restaurants/modifiers/:id/options (API-RES-07)
   * Add a modifier option to an existing group
   */
  async addModifierOption(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid modifier group ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = addModifierOptionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      await this._assertEntityOwnership(req, { modifierGroupId: req.params.id });

      const option = await this.restaurantService.addModifierOption({
        modifierGroupId: req.params.id,
        ...parsed.data,
      });

      return res.status(201).json(formatSuccessResponse(option, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/v1/restaurants/modifiers/options/:optionId/availability (API-RES-08)
   * Instant 86ing for an individual modifier option
   */
  async updateOptionAvailability(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.optionId);
      if (!paramCheck.success) {
        throw new AppError('Invalid option ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = updateOptionAvailabilitySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      await this._assertEntityOwnership(req, { optionId: req.params.optionId });

      const updated = await this.restaurantService.updateModifierOptionAvailability(req.params.optionId, parsed.data);
      return res.status(200).json(formatSuccessResponse(updated, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/restaurants/orders/:suborderId/kot (API-RES-09)
   * Generate sequential Kitchen Order Ticket (KOT) for an accepted suborder
   */
  async generateKot(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.suborderId);
      if (!paramCheck.success) {
        throw new AppError('Invalid suborder ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = generateKotSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      await this._assertEntityOwnership(req, { vendorOrderId: req.params.suborderId });

      const result = await this.restaurantService.generateKitchenOrderTicket({
        vendorOrderId: req.params.suborderId,
        ...parsed.data,
      });

      const statusCode = result.isDuplicate ? 200 : 201;
      return res.status(statusCode).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/restaurants/branches/:branchId/kots (API-RES-10)
   * Live kitchen display feed of active KOTs for a branch
   */
  async getKitchenDisplayFeed(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.branchId);
      if (!paramCheck.success) {
        throw new AppError('Invalid branch ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = kdsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const feed = await this.restaurantService.getKitchenDisplayFeed(req.params.branchId, parsed.data);
      return res.status(200).json(formatSuccessResponse(feed, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/v1/restaurants/kots/:kotId/status (API-RES-11)
   * Update KOT preparation status (QUEUED -> IN_PREPARATION -> READY_FOR_HANDOVER)
   */
  async updateKotStatus(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.kotId);
      if (!paramCheck.success) {
        throw new AppError('Invalid KOT ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = updateKotStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      await this._assertEntityOwnership(req, { kotId: req.params.kotId });

      const result = await this.restaurantService.updateKotStatus({
        kotId: req.params.kotId,
        newStatus: parsed.data.newStatus,
        cancellationReason: parsed.data.cancellationReason,
        changedByUserId: req.auth?.userId || req.user?.id || null,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/v1/restaurants/menus/:id/status (Phase 3C)
   * Pause or resume a branch menu
   */
  async updateMenuStatus(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid menu ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }
      if (typeof req.body?.isActive !== 'boolean') {
        throw new AppError('isActive boolean is required', 422, ErrorCodes.VALIDATION_ERROR);
      }
      await this._assertEntityOwnership(req, { menuId: req.params.id });
      const updated = await this.restaurantService.updateMenuStatus(req.params.id, req.body.isActive);
      return res.status(200).json(formatSuccessResponse(updated, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = RestaurantController;

