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

      const result = await this.restaurantService.updateKotStatus({
        kotId: req.params.kotId,
        newStatus: parsed.data.newStatus,
        cancellationReason: parsed.data.cancellationReason,
        changedByUserId: req.user?.id || null,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = RestaurantController;

