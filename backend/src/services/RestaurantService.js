// =========================================================================
// WYNKIE — Restaurant Application Service (Part 9 / MOD-09)
// Orchestrates restaurant digital menus, dietary & allergen declarations,
// instant 86ing, Redis cache invalidation, and Kitchen Order Tickets (KOT)
// =========================================================================

const RestaurantRepository = require('../repositories/RestaurantRepository');
const OrderRepository = require('../repositories/OrderRepository');
const { CacheService } = require('../infrastructure/cache/cache.service');
const { emailService } = require('../infrastructure/email/email.service');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

class RestaurantService {
  /**
   * @param {Object} [deps]
   * @param {RestaurantRepository} [deps.restaurantRepo]
   * @param {OrderRepository} [deps.orderRepo]
   * @param {CacheService} [deps.cacheService]
   * @param {Object} [deps.emailService]
   */
  constructor({
    restaurantRepo = null,
    orderRepo = null,
    cacheService = null,
    emailService: emailSvc = null,
  } = {}) {
    this.orderRepo = orderRepo || new OrderRepository();
    this.restaurantRepo = restaurantRepo || new RestaurantRepository(null, this.orderRepo);
    this.cacheService = cacheService || new CacheService();
    this.emailService = emailSvc || emailService;
  }

  // =========================================================================
  // 1. DIGITAL RESTAURANT MENUS
  // =========================================================================

  /**
   * Create a digital restaurant menu for a specific branch.
   */
  async createMenu(params) {
    const menu = await this.restaurantRepo.createMenu(params);

    // Invalidate branch menu cache
    await this._invalidateBranchMenusCache(params.branchId);

    return menu;
  }

  /** Places to order food from, for the shop app. */
  async listRestaurants() {
    const cacheKey = 'restaurant:public:branches';
    const cached = await this.cacheService.get(cacheKey);
    if (cached) return cached;
    const branches = await this.restaurantRepo.listBranchesWithMenus();
    await this.cacheService.set(cacheKey, branches, 60);
    return branches;
  }

  /**
   * List digital menus for a specific vendor branch with read-through caching.
   */
  async listMenus(branchId, { isActiveOnly = false, includeItems = false } = {}) {
    if (!branchId) {
      throw new AppError('branchId is required to list restaurant menus', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const cacheKey = `restaurant:branch:${branchId}:menus:${isActiveOnly ? 'active' : 'all'}:${includeItems ? 'with-items' : 'basic'}`;

    const cached = await this.cacheService.get(cacheKey);
    if (cached) {
      return cached;
    }

    const menus = await this.restaurantRepo.getMenusByBranch(branchId, {
      isActiveOnly,
      includeItems,
    });

    // Cache menu list for 5 minutes (300 seconds)
    await this.cacheService.set(cacheKey, menus, 300);

    return menus;
  }

  /**
   * Get a specific menu by UUID with read-through caching.
   */
  async getMenuById(id, { includeItems = true } = {}) {
    if (!id) {
      throw new AppError('Menu ID is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const cacheKey = `restaurant:menu:${id}:${includeItems ? 'full' : 'basic'}`;
    const cached = await this.cacheService.get(cacheKey);
    if (cached) {
      return cached;
    }

    const menu = await this.restaurantRepo.getMenuById(id, { includeItems });
    if (!menu) {
      throw new AppError(`Restaurant menu ${id} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    await this.cacheService.set(cacheKey, menu, 300);
    return menu;
  }

  // =========================================================================
  // 2. RESTAURANT MENU ITEMS & INSTANT 86ing
  // =========================================================================

  /**
   * Add a menu item linked to a vendor listing.
   */
  async addMenuItem(params) {
    const menuItem = await this.restaurantRepo.addMenuItem(params);

    // Invalidate menu cache
    await this.cacheService.del(`restaurant:menu:${params.menuId}:full`);
    await this.cacheService.del(`restaurant:menu:${params.menuId}:basic`);

    return menuItem;
  }

  /**
   * Retrieve a menu item by ID.
   */
  async getMenuItemById(id) {
    const item = await this.restaurantRepo.getMenuItemById(id);
    if (!item) {
      throw new AppError(`Restaurant menu item ${id} not found`, 404, ErrorCodes.NOT_FOUND);
    }
    return item;
  }

  /**
   * Instant 86ing: Mark a restaurant menu item as out-of-stock or available.
   * Immediately invalidates Redis caches across menu, branch, and listing scopes.
   */
  async updateMenuItemAvailability(id, { isAvailable, outOfStockReason = null }) {
    if (typeof isAvailable !== 'boolean') {
      throw new AppError('isAvailable must be a boolean', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const updated = await this.restaurantRepo.updateMenuItemAvailability(id, {
      isAvailable,
      outOfStockReason,
    });

    // 1. Invalidate menu caches
    if (updated.menuId) {
      await this.cacheService.del(`restaurant:menu:${updated.menuId}:full`);
      await this.cacheService.del(`restaurant:menu:${updated.menuId}:basic`);
    }

    // 2. Invalidate branch menus cache
    if (updated.menu && updated.menu.branchId) {
      await this._invalidateBranchMenusCache(updated.menu.branchId);
    }

    return updated;
  }

  // =========================================================================
  // 3. MODIFIER GROUPS & DYNAMIC OPTIONS
  // =========================================================================

  /**
   * Add a modifier group to a restaurant menu item.
   */
  async addModifierGroup(params) {
    const group = await this.restaurantRepo.addModifierGroup(params);

    // Fetch parent item to invalidate cache
    const item = await this.restaurantRepo.getMenuItemById(params.menuItemId);
    if (item && item.menuId) {
      await this.cacheService.del(`restaurant:menu:${item.menuId}:full`);
    }

    return group;
  }

  /**
   * Add a modifier option to a group.
   */
  async addModifierOption(params) {
    const option = await this.restaurantRepo.addModifierOption(params);

    const group = await this.restaurantRepo.prisma.menuItemModifier.findUnique({
      where: { id: params.modifierGroupId },
      include: { menuItem: true },
    });
    if (group && group.menuItem && group.menuItem.menuId) {
      await this.cacheService.del(`restaurant:menu:${group.menuItem.menuId}:full`);
    }

    return option;
  }

  /**
   * Instant 86ing for an individual modifier option.
   */
  async updateModifierOptionAvailability(id, { isAvailable }) {
    if (typeof isAvailable !== 'boolean') {
      throw new AppError('isAvailable must be a boolean', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const updated = await this.restaurantRepo.updateModifierOptionAvailability(id, { isAvailable });

    // Invalidate menu caches
    const menuId = updated?.modifierGroup?.menuItem?.menuId;
    if (menuId) {
      await this.cacheService.del(`restaurant:menu:${menuId}:full`);
    }

    return updated;
  }

  // =========================================================================
  // 4. KITCHEN ORDER TICKETS (KOT) & KITCHEN DISPLAY SYSTEM (KDS)
  // =========================================================================

  /**
   * Generate or retrieve a Kitchen Order Ticket for an accepted vendor suborder.
   */
  async generateKitchenOrderTicket({
    vendorOrderId,
    kitchenStation = 'MAIN_KITCHEN',
    priority = 'STANDARD',
    specialInstructions = null,
    stationItems = null,
  }) {
    if (!vendorOrderId) {
      throw new AppError('vendorOrderId is required to generate KOT', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.restaurantRepo.createKitchenOrderTicket({
      vendorOrderId,
      kitchenStation,
      priority,
      specialInstructions,
      stationItems,
    });
  }

  /**
   * Kitchen Display System feed for a specific branch.
   */
  async getKitchenDisplayFeed(branchId, filters = {}) {
    if (!branchId) {
      throw new AppError('branchId is required to access kitchen display', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.restaurantRepo.getKotsByBranch(branchId, filters);
  }

  /**
   * Retrieve a KOT by ID.
   */
  async getKotById(id) {
    if (!id) {
      throw new AppError('KOT ID is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const kot = await this.restaurantRepo.getKotById(id);
    if (!kot) {
      throw new AppError(`Kitchen Order Ticket ${id} not found`, 404, ErrorCodes.NOT_FOUND);
    }
    return kot;
  }

  /**
   * Pause or resume a branch menu (Phase 3C).
   */
  async updateMenuStatus(menuId, isActive) {
    if (!menuId || typeof isActive !== 'boolean') {
      throw new AppError('menuId and boolean isActive are required', 400, ErrorCodes.VALIDATION_ERROR);
    }
    const existing = await this.prisma.restaurantMenu.findUnique({ where: { id: menuId } });
    if (!existing) {
      throw new AppError(`Menu ${menuId} not found`, 404, ErrorCodes.NOT_FOUND);
    }
    const updated = await this.prisma.restaurantMenu.update({
      where: { id: menuId },
      data: { isActive },
    });
    await this._invalidateBranchMenusCache(existing.branchId);
    return updated;
  }

  /**
   * Update KOT preparation status.
   * When all KOTs for a suborder reach READY_FOR_HANDOVER, seamlessly transitions
   * the VendorOrder to READY_FOR_PICKUP to unlock Part 8 delivery instructions!
   */
  async updateKotStatus({ kotId, newStatus, cancellationReason = null, changedByUserId = null }) {
    if (!kotId || !newStatus) {
      throw new AppError('kotId and newStatus are required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const result = await this.restaurantRepo.updateKotStatus({
      kotId,
      newStatus,
      cancellationReason,
      orderRepo: this.orderRepo,
    });

    return result;
  }

  // =========================================================================
  // PRIVATE HELPERS
  // =========================================================================

  async _invalidateBranchMenusCache(branchId) {
    await this.cacheService.del(`restaurant:branch:${branchId}:menus:active:basic`);
    await this.cacheService.del(`restaurant:branch:${branchId}:menus:active:with-items`);
    await this.cacheService.del(`restaurant:branch:${branchId}:menus:all:basic`);
    await this.cacheService.del(`restaurant:branch:${branchId}:menus:all:with-items`);
    await this.cacheService.delByPattern(`restaurant:branch:${branchId}:*`);
  }
}

module.exports = RestaurantService;

