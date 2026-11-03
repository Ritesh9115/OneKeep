// =========================================================================
// WYNKIE — Part 9 Test Suite: Restaurant Menus & Kitchen Order Tickets (MOD-09)
// Validates:
// 1. Digital Menus & Branch Timezone Availability
// 2. Restaurant Menu Items, Dietary Classification & Allergen Declarations
// 3. Dynamic Modifier Groups, Selection Bounds & Decimal Pricing
// 4. Instant 86ing (Out-of-Stock Protection) & Redis Cache Invalidation
// 5. Part 6 Checkout Integration & Historical Snapshot Immutability
// 6. Gapless Sequential KOT Numbering & Concurrency Protection
// 7. Kitchen Order Tickets (KOT) Lifecycle & Kitchen Display System (KDS)
// 8. Part 8 Delivery Readiness Gate Integration (Multi-Station KOT)
// 9. HTTP Controllers & Route RBAC Integration
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Prisma } = require('@prisma/client');

const RestaurantRepository = require('../src/repositories/RestaurantRepository');
const RestaurantService = require('../src/services/RestaurantService');
const OrderRepository = require('../src/repositories/OrderRepository');
const CartRepository = require('../src/repositories/CartRepository');
const CheckoutRepository = require('../src/repositories/CheckoutRepository');
const DeliveryTaskRepository = require('../src/repositories/DeliveryTaskRepository');
const DeliveryService = require('../src/services/DeliveryService');
const RestaurantController = require('../src/modules/restaurant/restaurant.controller');

/**
 * Creates high-fidelity in-memory harness for Restaurant and KOT operations
 */
function createRestaurantHarness() {
  const state = {
    users: new Map(),
    vendors: new Map(),
    branches: new Map(),
    listings: new Map(),
    listingVariants: new Map(),
    menus: new Map(),
    menuItems: new Map(),
    modifierGroups: new Map(),
    modifierOptions: new Map(),
    customerOrders: new Map(),
    vendorOrders: new Map(),
    orderItems: new Map(),
    orderStatusHistory: [],
    kotSequenceCounters: new Map(),
    kitchenOrderTickets: new Map(),
    kotItems: [],
    carts: new Map(),
    cartItems: new Map(),
    checkoutSessions: new Map(),
    checkoutItems: new Map(),
    shipments: new Map(),
    deliveryTasks: new Map(),
    deliveryTrackingEvents: [],
  };

  const client = {
    user: {
      findUnique: async ({ where }) => state.users.get(where.id) || null,
      create: async ({ data }) => {
        const id = data.id || `usr-${crypto.randomUUID()}`;
        const record = { id, ...data };
        state.users.set(id, record);
        return record;
      },
    },
    vendor: {
      findUnique: async ({ where }) => state.vendors.get(where.id) || null,
    },
    vendorBranch: {
      findUnique: async ({ where }) => state.branches.get(where.id) || null,
    },
    vendorListing: {
      findUnique: async ({ where, include }) => {
        const listing = state.listings.get(where.id);
        if (!listing) return null;
        const res = { ...listing };
        if (include?.variants) {
          res.variants = Array.from(state.listingVariants.values()).filter((v) => v.listingId === listing.id);
        }
        return res;
      },
    },
    listingVariant: {
      findUnique: async ({ where, include }) => {
        const variant = state.listingVariants.get(where.id);
        if (!variant) return null;
        const res = { ...variant };
        if (include?.listing) {
          res.listing = state.listings.get(variant.listingId) || null;
        }
        return res;
      },
    },
    restaurantMenu: {
      findUnique: async ({ where, include }) => {
        const menu = state.menus.get(where.id);
        if (!menu) return null;
        const res = { ...menu };
        if (include?.branch) res.branch = state.branches.get(menu.branchId) || null;
        if (include?.items) {
          res.items = Array.from(state.menuItems.values())
            .filter((item) => item.menuId === menu.id)
            .map((item) => {
              const itemCopy = { ...item };
              itemCopy.listing = state.listings.get(item.listingId) || null;
              itemCopy.modifierGroups = Array.from(state.modifierGroups.values())
                .filter((g) => g.menuItemId === item.id)
                .map((g) => ({
                  ...g,
                  options: Array.from(state.modifierOptions.values()).filter((o) => o.modifierGroupId === g.id),
                }));
              return itemCopy;
            });
        }
        return res;
      },
      findMany: async ({ where, include }) => {
        let results = Array.from(state.menus.values());
        if (where?.branchId) results = results.filter((m) => m.branchId === where.branchId);
        if (where?.isActive !== undefined) results = results.filter((m) => m.isActive === where.isActive);
        return results;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.menus.set(id, record);
        return record;
      },
    },
    restaurantMenuItem: {
      findUnique: async ({ where, include }) => {
        const item = state.menuItems.get(where.id);
        if (!item) return null;
        const res = { ...item };
        if (include?.menu) {
          res.menu = state.menus.get(item.menuId) || null;
          if (include?.menu?.include?.branch && res.menu) {
            res.menu.branch = state.branches.get(res.menu.branchId) || null;
          }
        }
        if (include?.listing) {
          const l = state.listings.get(item.listingId);
          res.listing = l ? { ...l, variants: Array.from(state.listingVariants.values()).filter((v) => v.listingId === l.id) } : null;
        }
        if (include?.modifierGroups) {
          res.modifierGroups = Array.from(state.modifierGroups.values())
            .filter((g) => g.menuItemId === item.id)
            .map((g) => ({
              ...g,
              options: Array.from(state.modifierOptions.values()).filter((o) => o.modifierGroupId === g.id),
            }));
        }
        return res;
      },
      findFirst: async ({ where, include }) => {
        let found = null;
        for (const item of state.menuItems.values()) {
          if (where?.listingId && item.listingId !== where.listingId) continue;
          if (where?.menuId && item.menuId !== where.menuId) continue;
          found = item;
          break;
        }
        if (!found) return null;
        const res = { ...found };
        if (include?.modifierGroups) {
          res.modifierGroups = Array.from(state.modifierGroups.values())
            .filter((g) => g.menuItemId === found.id)
            .map((g) => ({
              ...g,
              options: Array.from(state.modifierOptions.values()).filter((o) => o.modifierGroupId === g.id),
            }));
        }
        return res;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.menuItems.set(id, record);
        return record;
      },
      update: async ({ where, data, include }) => {
        const item = state.menuItems.get(where.id);
        if (!item) throw new Error('RestaurantMenuItem not found');
        Object.assign(item, data);
        const res = { ...item };
        if (include?.menu) res.menu = state.menus.get(item.menuId) || null;
        return res;
      },
    },
    menuItemModifier: {
      findUnique: async ({ where, include }) => {
        const g = state.modifierGroups.get(where.id);
        if (!g) return null;
        const res = { ...g };
        if (include?.options) {
          res.options = Array.from(state.modifierOptions.values()).filter((o) => o.modifierGroupId === g.id);
        }
        return res;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.modifierGroups.set(id, record);
        return record;
      },
    },
    modifierOption: {
      findUnique: async ({ where, include }) => {
        const opt = state.modifierOptions.get(where.id);
        if (!opt) return null;
        const res = { ...opt };
        if (include?.modifierGroup) {
          const mg = state.modifierGroups.get(opt.modifierGroupId);
          res.modifierGroup = mg ? { ...mg, menuItem: state.menuItems.get(mg.menuItemId) } : null;
        }
        return res;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.modifierOptions.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const opt = state.modifierOptions.get(where.id);
        if (!opt) throw new Error('ModifierOption not found');
        Object.assign(opt, data);
        return { ...opt };
      },
    },
    kotSequenceCounter: {
      findUnique: async ({ where }) => {
        const key = `${where.branchId_businessDate.branchId}:${where.branchId_businessDate.businessDate}`;
        return state.kotSequenceCounters.get(key) || null;
      },
      upsert: async ({ where, create, update }) => {
        const key = `${where.branchId_businessDate.branchId}:${where.branchId_businessDate.businessDate}`;
        const existing = state.kotSequenceCounters.get(key);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const record = { ...create, updatedAt: new Date() };
        state.kotSequenceCounters.set(key, record);
        return record;
      },
    },
    kitchenOrderTicket: {
      findUnique: async ({ where, include }) => {
        let found = null;
        if (where.id) found = state.kitchenOrderTickets.get(where.id);
        if (where.kotNumber) {
          for (const k of state.kitchenOrderTickets.values()) {
            if (k.kotNumber === where.kotNumber) {
              found = k;
              break;
            }
          }
        }
        if (where.vendorOrderId_kitchenStation) {
          for (const k of state.kitchenOrderTickets.values()) {
            if (
              k.vendorOrderId === where.vendorOrderId_kitchenStation.vendorOrderId &&
              k.kitchenStation === where.vendorOrderId_kitchenStation.kitchenStation
            ) {
              found = k;
              break;
            }
          }
        }
        if (!found) return null;
        const res = { ...found };
        if (include?.items) res.items = state.kotItems.filter((i) => i.kotId === found.id);
        if (include?.vendorOrder) res.vendorOrder = state.vendorOrders.get(found.vendorOrderId) || null;
        if (include?.branch) res.branch = state.branches.get(found.branchId) || null;
        return res;
      },
      findMany: async ({ where, orderBy }) => {
        let results = Array.from(state.kitchenOrderTickets.values());
        if (where?.branchId) results = results.filter((k) => k.branchId === where.branchId);
        if (where?.vendorOrderId) results = results.filter((k) => k.vendorOrderId === where.vendorOrderId);
        if (where?.kitchenStation) results = results.filter((k) => k.kitchenStation === where.kitchenStation);
        if (where?.status?.notIn) results = results.filter((k) => !where.status.notIn.includes(k.status));
        if (where?.status && typeof where.status === 'string') results = results.filter((k) => k.status === where.status);

        if (orderBy) {
          const priorityRank = { URGENT: 3, VIP: 2, STANDARD: 1 };
          results.sort((a, b) => {
            const pDiff = (priorityRank[b.priority] || 1) - (priorityRank[a.priority] || 1);
            if (pDiff !== 0) return pDiff; // desc: higher rank first
            return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
          });
        }

        return results.map((k) => ({
          ...k,
          items: state.kotItems.filter((i) => i.kotId === k.id),
          vendorOrder: state.vendorOrders.get(k.vendorOrderId) || null,
        }));
      },
      count: async ({ where }) => {
        let results = Array.from(state.kitchenOrderTickets.values());
        if (where?.branchId) results = results.filter((k) => k.branchId === where.branchId);
        return results.length;
      },
      create: async ({ data, include }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          itemsCount: data.items?.create ? data.items.create.length : 0,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.kitchenOrderTickets.set(id, record);

        if (data.items?.create) {
          for (const itemData of data.items.create) {
            const itemId = crypto.randomUUID();
            state.kotItems.push({ id: itemId, kotId: id, ...itemData, createdAt: new Date() });
          }
        }

        const res = { ...record };
        if (include?.items) res.items = state.kotItems.filter((i) => i.kotId === id);
        if (include?.vendorOrder) res.vendorOrder = state.vendorOrders.get(record.vendorOrderId) || null;
        if (include?.branch) res.branch = state.branches.get(record.branchId) || null;
        return res;
      },
      update: async ({ where, data, include }) => {
        const kot = state.kitchenOrderTickets.get(where.id);
        if (!kot) throw new Error('KitchenOrderTicket not found');
        Object.assign(kot, data);
        const res = { ...kot };
        if (include?.items) res.items = state.kotItems.filter((i) => i.kotId === where.id);
        return res;
      },
    },
    kotItem: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const item of state.kotItems) {
          if (where.kotId && item.kotId === where.kotId) {
            Object.assign(item, data);
            count++;
          }
        }
        return { count };
      },
    },
    inventoryBalance: {
      findFirst: async () => null,
    },
    vendorOrder: {
      findUnique: async ({ where, include }) => {
        const vo = state.vendorOrders.get(where.id);
        if (!vo) return null;
        const res = { ...vo };
        if (include?.branch) res.branch = state.branches.get(vo.branchId) || null;
        if (include?.customerOrder) res.customerOrder = state.customerOrders.get(vo.customerOrderId) || null;
        if (include?.items) res.items = Array.from(state.orderItems.values()).filter((i) => i.vendorOrderId === vo.id);
        return res;
      },
      create: async ({ data, include }) => {
        const id = data.id || crypto.randomUUID();
        const record = { id, ...data, createdAt: new Date() };
        state.vendorOrders.set(id, record);
        if (data.items?.create) {
          for (const item of data.items.create) {
            const itemId = crypto.randomUUID();
            state.orderItems.set(itemId, { id: itemId, vendorOrderId: id, ...item });
          }
        }
        return record;
      },
      update: async ({ where, data }) => {
        const vo = state.vendorOrders.get(where.id);
        if (!vo) throw new Error('VendorOrder not found');
        Object.assign(vo, data);
        return { ...vo };
      },
    },
    customerOrder: {
      findUnique: async ({ where }) => state.customerOrders.get(where.id) || null,
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = { id, ...data, createdAt: new Date() };
        state.customerOrders.set(id, record);
        return record;
      },
    },
    orderItem: {
      findMany: async ({ where }) => {
        let items = Array.from(state.orderItems.values());
        if (where?.vendorOrderId) items = items.filter((i) => i.vendorOrderId === where.vendorOrderId);
        return items;
      },
    },
    orderStatusHistory: {
      create: async () => ({}),
    },
    cart: {
      findFirst: async ({ where }) => {
        for (const c of state.carts.values()) {
          if (where.userId && c.userId === where.userId && c.status === where.status) return { ...c };
        }
        return null;
      },
      findUnique: async ({ where }) => state.carts.get(where.id) || null,
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = { id, ...data, createdAt: new Date() };
        state.carts.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const c = state.carts.get(where.id);
        if (!c) throw new Error('Cart not found');
        Object.assign(c, data);
        return { ...c };
      },
    },
    cartItem: {
      findUnique: async ({ where }) => {
        for (const item of state.cartItems.values()) {
          if (
            where.cartId_listingVariantId &&
            item.cartId === where.cartId_listingVariantId.cartId &&
            item.listingVariantId === where.cartId_listingVariantId.listingVariantId
          ) {
            return { ...item };
          }
        }
        return null;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = { id, ...data, quantity: new Prisma.Decimal(data.quantity) };
        state.cartItems.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const item = state.cartItems.get(where.id);
        if (!item) throw new Error('CartItem not found');
        Object.assign(item, data);
        return { ...item };
      },
    },
    checkoutSession: {
      findUnique: async ({ where, include }) => {
        const s = state.checkoutSessions.get(where.id);
        if (!s) return null;
        const res = { ...s };
        if (include?.items) {
          res.items = Array.from(state.checkoutItems.values()).filter((i) => i.checkoutSessionId === s.id);
        }
        return res;
      },
      create: async ({ data, include }) => {
        const id = data.id || crypto.randomUUID();
        const record = { id, ...data, createdAt: new Date() };
        state.checkoutSessions.set(id, record);
        if (data.items?.create) {
          for (const item of data.items.create) {
            const itemId = crypto.randomUUID();
            state.checkoutItems.set(itemId, { id: itemId, checkoutSessionId: id, ...item });
          }
        }
        return record;
      },
      update: async ({ where, data }) => {
        const s = state.checkoutSessions.get(where.id);
        if (!s) throw new Error('CheckoutSession not found');
        Object.assign(s, data);
        return { ...s };
      },
    },
    deliveryTask: {
      findUnique: async ({ where }) => state.deliveryTasks.get(where.id) || null,
      create: async ({ data }) => {
        const id = data.id || `dt-${crypto.randomUUID()}`;
        const record = { id, ...data, createdAt: new Date() };
        state.deliveryTasks.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const t = state.deliveryTasks.get(where.id);
        if (!t) throw new Error('DeliveryTask not found');
        Object.assign(t, data);
        return { ...t };
      },
    },
    deliveryTrackingEvent: {
      create: async ({ data }) => {
        const id = `dte-${state.deliveryTrackingEvents.length + 1}`;
        const record = { id, ...data, createdAt: new Date() };
        state.deliveryTrackingEvents.push(record);
        return record;
      },
    },
    $transaction: async (fn) => fn(client),
  };

  return { state, client };
}

describe('WYNKIE — Part 9: Restaurant Menus & Kitchen Order Tickets (MOD-09)', () => {
  let harness;
  let restaurantRepo;
  let orderRepo;
  let cartRepo;
  let checkoutRepo;
  let deliveryTaskRepo;
  let deliveryService;
  let restaurantService;
  let restaurantController;

  // Mock cache service for testing Redis invalidation
  let cacheStore;
  let mockCacheService;

  beforeEach(() => {
    harness = createRestaurantHarness();

    // Seed test vendor and branch
    harness.state.vendors.set('vendor-rest-1', {
      id: 'vendor-rest-1',
      businessName: 'Trattoria Roma',
      status: 'ACTIVE',
    });

    harness.state.branches.set('branch-rest-1', {
      id: 'branch-rest-1',
      vendorId: 'vendor-rest-1',
      branchCode: 'ROMA01',
      name: 'Trattoria Roma Indiranagar',
      timezone: 'Asia/Kolkata',
      isActive: true,
      isTemporarilyClosed: false,
    });

    // Seed vendor listing and variants
    harness.state.listings.set('listing-pizza-1', {
      id: 'listing-pizza-1',
      vendorId: 'vendor-rest-1',
      title: 'Margherita Pizza',
      listingStatus: 'ACTIVE',
    });

    harness.state.listingVariants.set('variant-pizza-1', {
      id: 'variant-pizza-1',
      listingId: 'listing-pizza-1',
      variantTitle: '12-inch Medium',
      sellingPrice: new Prisma.Decimal('350.00'),
      vendorSku: 'PIZZA-MARG-12',
      currency: 'INR',
      isActive: true,
    });

    // Setup Mock Cache Service
    cacheStore = new Map();
    mockCacheService = {
      get: async (key) => cacheStore.get(key) || null,
      set: async (key, val) => {
        cacheStore.set(key, val);
        return true;
      },
      del: async (key) => {
        cacheStore.delete(key);
        return true;
      },
      delByPattern: async (pattern) => {
        const prefix = pattern.replace('*', '');
        for (const k of cacheStore.keys()) {
          if (k.startsWith(prefix)) cacheStore.delete(k);
        }
        return true;
      },
      isAvailable: () => true,
    };

    orderRepo = new OrderRepository(harness.client);
    restaurantRepo = new RestaurantRepository(harness.client, orderRepo);
    cartRepo = new CartRepository(harness.client);
    checkoutRepo = new CheckoutRepository(harness.client);
    deliveryTaskRepo = new DeliveryTaskRepository(harness.client);
    deliveryService = new DeliveryService({
      shipmentRepo: null,
      deliveryTaskRepo,
      deliveryFeeRuleRepo: null,
      spatialRepo: null,
      orderRepo,
      logisticsAdapter: null,
      prisma: harness.client,
    });

    // Seed UUID records for controller tests
    const uuidBranchId = 'b1000000-0000-4000-a000-000000000001';
    const uuidVendorId = 'b1000000-0000-4000-a000-000000000002';
    const uuidListingId = 'b1000000-0000-4000-a000-000000000003';
    harness.state.vendors.set(uuidVendorId, {
      id: uuidVendorId,
      businessName: 'Trattoria Roma UUID',
      status: 'ACTIVE',
    });
    harness.state.branches.set(uuidBranchId, {
      id: uuidBranchId,
      vendorId: uuidVendorId,
      branchCode: 'ROMAUUID',
      name: 'Trattoria Roma UUID',
      timezone: 'Asia/Kolkata',
      isActive: true,
      isTemporarilyClosed: false,
    });
    harness.state.listings.set(uuidListingId, {
      id: uuidListingId,
      vendorId: uuidVendorId,
      title: 'UUID Margherita Pizza',
      listingStatus: 'ACTIVE',
    });
    harness.state.listingVariants.set('variant-pizza-uuid', {
      id: 'variant-pizza-uuid',
      listingId: uuidListingId,
      variantTitle: 'UUID 12-inch Medium',
      sellingPrice: new Prisma.Decimal('350.00'),
      vendorSku: 'PIZZA-UUID-12',
      currency: 'INR',
      isActive: true,
    });

    restaurantService = new RestaurantService({
      restaurantRepo,
      orderRepo,
      cacheService: mockCacheService,
    });

    restaurantController = new RestaurantController(restaurantService);
  });

  // =========================================================================
  // SECTION 1: DIGITAL RESTAURANT MENUS & TIMEZONE AVAILABILITY
  // =========================================================================
  describe('Section 1: Digital Menus & Branch Timezone Availability', () => {
    it('creates digital restaurant menu with meal type, operating hours, and days', async () => {
      const menu = await restaurantService.createMenu({
        branchId: 'branch-rest-1',
        menuName: 'Lunch Specials',
        slug: 'lunch-specials',
        description: 'Chef daily Italian lunch specials',
        mealType: 'LUNCH',
        startTime: '1970-01-01T12:00:00.000Z',
        endTime: '1970-01-01T15:30:00.000Z',
        daysOfWeek: [1, 2, 3, 4, 5], // Mon-Fri
        isActive: true,
      });

      assert.ok(menu.id);
      assert.strictEqual(menu.menuName, 'Lunch Specials');
      assert.strictEqual(menu.mealType, 'LUNCH');
      assert.strictEqual(menu.branchId, 'branch-rest-1');
      assert.strictEqual(menu.isActive, true);
    });

    it('rejects menu listing when branch timezone is not configured', async () => {
      harness.state.branches.set('branch-no-tz', {
        id: 'branch-no-tz',
        vendorId: 'vendor-rest-1',
        branchCode: 'NOTZ',
        name: 'No Timezone Branch',
        timezone: null, // missing timezone
        isActive: true,
      });

      await assert.rejects(
        async () => {
          await restaurantRepo.getMenusByBranch('branch-no-tz');
        },
        {
          name: 'AppError',
          message: /does not have a configured timezone/,
        }
      );
    });

    it('computes live operational availability based on branch timezone', async () => {
      const menu = await restaurantRepo.createMenu({
        branchId: 'branch-rest-1',
        menuName: 'All Day Dining',
        slug: 'all-day',
        mealType: 'ALL_DAY',
        daysOfWeek: [1, 2, 3, 4, 5, 6, 7], // Every day
        isActive: true,
      });

      const menus = await restaurantRepo.getMenusByBranch('branch-rest-1');
      assert.strictEqual(menus.length, 1);
      assert.strictEqual(menus[0].isCurrentlyAvailable, true);
      assert.strictEqual(menus[0].branchTimezone, 'Asia/Kolkata');
    });

    it('enforces branch isolation: menus of Vendor A are not accessible under Vendor B', async () => {
      harness.state.branches.set('branch-rest-2', {
        id: 'branch-rest-2',
        vendorId: 'vendor-other',
        branchCode: 'OTHER01',
        name: 'Other Vendor Branch',
        timezone: 'Asia/Kolkata',
        isActive: true,
      });

      await restaurantRepo.createMenu({
        branchId: 'branch-rest-1',
        menuName: 'Roma Menu',
        slug: 'roma-menu',
      });

      const menusVendor2 = await restaurantRepo.getMenusByBranch('branch-rest-2');
      assert.strictEqual(menusVendor2.length, 0);
    });
  });

  // =========================================================================
  // SECTION 2: MENU ITEMS, DIETARY FLAGS & ALLERGEN DECLARATIONS
  // =========================================================================
  describe('Section 2: Restaurant Menu Items, Dietary Classification & Allergen Declarations', () => {
    let menuId;

    beforeEach(async () => {
      const menu = await restaurantRepo.createMenu({
        branchId: 'branch-rest-1',
        menuName: 'Dinner Menu',
        slug: 'dinner-menu',
      });
      menuId = menu.id;
    });

    it('creates menu item with valid dietary classification and allergen declarations', async () => {
      const item = await restaurantRepo.addMenuItem({
        menuId,
        listingId: 'listing-pizza-1',
        sectionName: 'Wood-Fired Pizzas',
        dietaryType: 'VEG',
        allergens: ['MILK', 'GLUTEN'],
        isSpicy: false,
        preparationTimeMinutes: 20,
        packagingFee: '15.00',
        displayOrder: 1,
      });

      assert.ok(item.id);
      assert.strictEqual(item.dietaryType, 'VEG');
      assert.deepStrictEqual(item.allergensJson, ['MILK', 'GLUTEN']);
      assert.strictEqual(item.preparationTimeMinutes, 20);
      assert.strictEqual(item.isAvailable, true);
    });

    it('rejects invalid dietary classification (does not allow guessing)', async () => {
      await assert.rejects(
        async () => {
          await restaurantRepo.addMenuItem({
            menuId,
            listingId: 'listing-pizza-1',
            dietaryType: 'PESCATARIAN', // Invalid
          });
        },
        {
          name: 'AppError',
          message: /Invalid dietary type: PESCATARIAN/,
        }
      );
    });

    it('defaults unknown allergen declarations to UNKNOWN and rejects invalid allergen tags', async () => {
      // 1. Defaults to ['UNKNOWN'] if omitted
      const itemDefault = await restaurantRepo.addMenuItem({
        menuId,
        listingId: 'listing-pizza-1',
        dietaryType: 'VEGAN',
      });
      assert.deepStrictEqual(itemDefault.allergensJson, ['UNKNOWN']);

      // 2. Rejects unapproved allergen tag
      await assert.rejects(
        async () => {
          await restaurantRepo.addMenuItem({
            menuId,
            listingId: 'listing-pizza-1',
            allergens: ['MSG'], // Invalid tag
          });
        },
        {
          name: 'AppError',
          message: /Invalid allergen tag: MSG/,
        }
      );
    });

    it('strictly prevents cross-tenant menu items (menu branch vendor !== listing vendor)', async () => {
      harness.state.listings.set('listing-other-vendor', {
        id: 'listing-other-vendor',
        vendorId: 'unauthorized-vendor-uuid',
        title: 'Unauthorized Item',
      });

      await assert.rejects(
        async () => {
          await restaurantRepo.addMenuItem({
            menuId,
            listingId: 'listing-other-vendor',
          });
        },
        {
          name: 'AppError',
          message: /Cross-tenant violation/,
        }
      );
    });
  });

  // =========================================================================
  // SECTION 3: MODIFIERS, SELECTION BOUNDS & PRICE CALCULATIONS
  // =========================================================================
  describe('Section 3: Dynamic Modifier Groups, Selection Bounds & Decimal Pricing', () => {
    let menuItemId;

    beforeEach(async () => {
      const menu = await restaurantRepo.createMenu({
        branchId: 'branch-rest-1',
        menuName: 'A La Carte',
        slug: 'a-la-carte',
      });
      const item = await restaurantRepo.addMenuItem({
        menuId: menu.id,
        listingId: 'listing-pizza-1',
        dietaryType: 'VEG',
      });
      menuItemId = item.id;
    });

    it('creates required modifier group with selection bounds and options', async () => {
      const crustGroup = await restaurantRepo.addModifierGroup({
        menuItemId,
        groupName: 'Choice of Crust',
        minSelections: 1,
        maxSelections: 1,
        isRequired: true,
        options: [
          { optionName: 'Classic Hand Tossed', priceAdjustment: '0.00', isDefault: true },
          { optionName: 'Cheese Burst', priceAdjustment: '65.00' },
          { optionName: 'Thin Wheat Crust', priceAdjustment: '30.00' },
        ],
      });

      assert.strictEqual(crustGroup.groupName, 'Choice of Crust');
      assert.strictEqual(crustGroup.isRequired, true);
      assert.strictEqual(crustGroup.options.length, 3);
      assert.strictEqual(crustGroup.options[1].optionName, 'Cheese Burst');
      assert.strictEqual(Number(crustGroup.options[1].priceAdjustment), 65.00);
    });

    it('rejects invalid selection bounds (minSelections < 0 or maxSelections < minSelections)', async () => {
      await assert.rejects(
        async () => {
          await restaurantRepo.addModifierGroup({
            menuItemId,
            groupName: 'Invalid Group',
            minSelections: 2,
            maxSelections: 1, // max < min
          });
        },
        {
          name: 'AppError',
          message: /maxSelections \(1\) must be greater than or equal to minSelections \(2\)/,
        }
      );
    });

    it('computes exact Decimal final unit price server-side without floating point distortion', async () => {
      const crustGroup = await restaurantRepo.addModifierGroup({
        menuItemId,
        groupName: 'Crust',
        minSelections: 1,
        maxSelections: 1,
        isRequired: true,
        options: [
          { optionName: 'Cheese Burst', priceAdjustment: '65.50' },
        ],
      });

      const toppingGroup = await restaurantRepo.addModifierGroup({
        menuItemId,
        groupName: 'Extra Toppings',
        minSelections: 0,
        maxSelections: 3,
        isRequired: false,
        options: [
          { optionName: 'Extra Olives', priceAdjustment: '35.25' },
          { optionName: 'Jalapenos', priceAdjustment: '25.00' },
        ],
      });

      // Base price = 350.00, Cheese Burst = 65.50, Extra Olives = 35.25
      // Total unit price = 350.00 + 65.50 + 35.25 = 450.75
      const cheeseBurstId = crustGroup.options[0].id;
      const extraOlivesId = toppingGroup.options[0].id;

      const snapshot = await restaurantRepo.snapshotRestaurantItemPrice({
        menuItemId,
        variantId: 'variant-pizza-1',
        selectedOptionIds: [cheeseBurstId, extraOlivesId],
      });

      assert.strictEqual(snapshot.baseSellingPrice, '350.00');
      assert.strictEqual(snapshot.modifierTotal, '100.75');
      assert.strictEqual(snapshot.unitPrice, '450.75');
      assert.strictEqual(snapshot.itemOptionsSnapshot.modifierGroups.length, 2);
    });

    it('rejects modifier selection when minimum required selections are not satisfied', async () => {
      await restaurantRepo.addModifierGroup({
        menuItemId,
        groupName: 'Mandatory Crust',
        minSelections: 1,
        maxSelections: 1,
        isRequired: true,
        options: [{ optionName: 'Classic', priceAdjustment: '0.00' }],
      });

      await assert.rejects(
        async () => {
          await restaurantRepo.snapshotRestaurantItemPrice({
            menuItemId,
            variantId: 'variant-pizza-1',
            selectedOptionIds: [], // Empty selections for required group
          });
        },
        {
          name: 'AppError',
          message: /requires at least 1 selection/,
        }
      );
    });

    it('rejects modifier selection exceeding maximum selections', async () => {
      const group = await restaurantRepo.addModifierGroup({
        menuItemId,
        groupName: 'Beverage Choice',
        minSelections: 0,
        maxSelections: 1, // Only 1 allowed
        options: [
          { optionName: 'Coke', priceAdjustment: '40.00' },
          { optionName: 'Sprite', priceAdjustment: '40.00' },
        ],
      });

      const opt1 = group.options[0].id;
      const opt2 = group.options[1].id;

      await assert.rejects(
        async () => {
          await restaurantRepo.snapshotRestaurantItemPrice({
            menuItemId,
            variantId: 'variant-pizza-1',
            selectedOptionIds: [opt1, opt2], // Selected 2
          });
        },
        {
          name: 'AppError',
          message: /allows at most 1 selection/,
        }
      );
    });
  });

  // =========================================================================
  // SECTION 4: INSTANT 86ing & CACHE INVALIDATION
  // =========================================================================
  describe('Section 4: Instant 86ing (Out-of-Stock Protection) & Redis Cache Invalidation', () => {
    let menuId;
    let menuItemId;
    let optionId;

    beforeEach(async () => {
      const menu = await restaurantRepo.createMenu({
        branchId: 'branch-rest-1',
        menuName: 'Main Menu',
        slug: 'main-menu',
      });
      menuId = menu.id;

      const item = await restaurantRepo.addMenuItem({
        menuId,
        listingId: 'listing-pizza-1',
        dietaryType: 'VEG',
      });
      menuItemId = item.id;

      const group = await restaurantRepo.addModifierGroup({
        menuItemId,
        groupName: 'Cheese',
        options: [{ optionName: 'Burrata Cheese', priceAdjustment: '80.00' }],
      });
      optionId = group.options[0].id;

      // Seed cache entries
      await mockCacheService.set(`restaurant:menu:${menuId}:full`, { cached: true });
      await mockCacheService.set(`restaurant:branch:branch-rest-1:menus:active:basic`, { cached: true });
    });

    it('instantly 86es menu item and invalidates Redis cache across branch and menu scopes', async () => {
      const updated = await restaurantService.updateMenuItemAvailability(menuItemId, {
        isAvailable: false,
        outOfStockReason: 'Ran out of fresh mozzarella',
      });

      assert.strictEqual(updated.isAvailable, false);
      assert.strictEqual(updated.outOfStockReason, 'Ran out of fresh mozzarella');

      // Verify Redis cache keys were cleared
      const menuCache = await mockCacheService.get(`restaurant:menu:${menuId}:full`);
      const branchCache = await mockCacheService.get(`restaurant:branch:branch-rest-1:menus:active:basic`);
      assert.strictEqual(menuCache, null);
      assert.strictEqual(branchCache, null);
    });

    it('blocks cart addition for an 86ed restaurant menu item', async () => {
      await restaurantService.updateMenuItemAvailability(menuItemId, {
        isAvailable: false,
      });

      const cart = await harness.client.cart.create({ data: { userId: 'user-1', status: 'ACTIVE' } });

      await assert.rejects(
        async () => {
          await cartRepo.addItem({
            cartId: cart.id,
            listingVariantId: 'variant-pizza-1',
            quantity: 1,
          });
        },
        {
          name: 'AppError',
          message: /currently out of stock \(86ed\)/,
        }
      );
    });

    it('supports 86ing of individual modifier option without disabling the whole menu item', async () => {
      await restaurantService.updateModifierOptionAvailability(optionId, {
        isAvailable: false,
      });

      // Price snapshot without the 86ed option succeeds
      const validSnapshot = await restaurantRepo.snapshotRestaurantItemPrice({
        menuItemId,
        variantId: 'variant-pizza-1',
        selectedOptionIds: [],
      });
      assert.strictEqual(validSnapshot.unitPrice, '350.00');

      // Attempting to select the 86ed modifier option is strictly rejected
      await assert.rejects(
        async () => {
          await restaurantRepo.snapshotRestaurantItemPrice({
            menuItemId,
            variantId: 'variant-pizza-1',
            selectedOptionIds: [optionId],
          });
        },
        {
          name: 'AppError',
          message: /MODIFIER_UNAVAILABLE: Modifier option "Burrata Cheese"/,
        }
      );
    });

    it('restoring item to isAvailable: true allows cart addition and orders again', async () => {
      // 1. 86 the item
      await restaurantService.updateMenuItemAvailability(menuItemId, { isAvailable: false });

      // 2. Restore item
      await restaurantService.updateMenuItemAvailability(menuItemId, { isAvailable: true });

      const cart = await harness.client.cart.create({ data: { userId: 'user-1', status: 'ACTIVE' } });
      const added = await cartRepo.addItem({
        cartId: cart.id,
        listingVariantId: 'variant-pizza-1',
        quantity: 1,
      });

      assert.ok(added.id);
      assert.strictEqual(Number(added.quantity), 1);
    });
  });

  // =========================================================================
  // SECTION 5: CHECKOUT INTEGRATION & SNAPSHOT IMMUTABILITY
  // =========================================================================
  describe('Section 5: Part 6 Checkout Integration & Historical Snapshot Immutability', () => {
    let menuItemId;
    let optionId;

    beforeEach(async () => {
      const menu = await restaurantRepo.createMenu({
        branchId: 'branch-rest-1',
        menuName: 'Pizzeria',
        slug: 'pizzeria',
      });
      const item = await restaurantRepo.addMenuItem({
        menuId: menu.id,
        listingId: 'listing-pizza-1',
        dietaryType: 'VEG',
        allergens: ['MILK', 'GLUTEN'],
        packagingFee: '10.00',
      });
      menuItemId = item.id;

      const group = await restaurantRepo.addModifierGroup({
        menuItemId,
        groupName: 'Topping',
        options: [{ optionName: 'Parmesan', priceAdjustment: '40.00' }],
      });
      optionId = group.options[0].id;
    });

    it('preserves immutable itemOptionsSnapshot in order_items upon checkout completion', async () => {
      const snapshot = await restaurantRepo.snapshotRestaurantItemPrice({
        menuItemId,
        variantId: 'variant-pizza-1',
        selectedOptionIds: [optionId],
      });

      // Create checkout session with selectedOptions
      const session = await checkoutRepo.createCheckoutSession({
        userId: 'user-1',
        items: [
          {
            listingVariantId: 'variant-pizza-1',
            quantity: 2,
            vendorId: 'vendor-rest-1',
            branchId: 'branch-rest-1',
            selectedOptions: snapshot.itemOptionsSnapshot,
          },
        ],
      });

      // Split into customer order and vendor order
      const customerOrder = await orderRepo.createSplitOrdersFromCheckout({
        checkoutSessionId: session.id,
      });

      const vendorOrders = Array.from(harness.state.vendorOrders.values()).filter(
        (vo) => vo.customerOrderId === customerOrder.id
      );
      assert.strictEqual(vendorOrders.length, 1);

      const orderItem = Array.from(harness.state.orderItems.values()).find(
        (i) => i.vendorOrderId === vendorOrders[0].id
      );

      assert.ok(orderItem);
      assert.ok(orderItem.itemOptionsSnapshot);
      assert.strictEqual(orderItem.itemOptionsSnapshot.menuItemName, 'Margherita Pizza');
      assert.strictEqual(orderItem.itemOptionsSnapshot.unitPrice, '390.00'); // 350 + 40
      assert.deepStrictEqual(orderItem.itemOptionsSnapshot.allergens, ['MILK', 'GLUTEN']);

      // Subsequent changes to modifier option price in DB do NOT alter historical snapshot
      await harness.client.modifierOption.update({
        where: { id: optionId },
        data: { priceAdjustment: new Prisma.Decimal('100.00') },
      });

      // Historical snapshot remains preserved
      assert.strictEqual(orderItem.itemOptionsSnapshot.unitPrice, '390.00');
    });
  });

  // =========================================================================
  // SECTION 6: GAPLESS KOT NUMBERING & CONCURRENCY
  // =========================================================================
  describe('Section 6: Gapless Sequential KOT Numbering & Concurrency Protection', () => {
    it('generates sequential branch/day KOT numbers in format KOT-BRANCH-YYYYMMDD-0001', async () => {
      const num1 = await restaurantRepo.generateNextKotNumber('branch-rest-1', harness.client);
      const num2 = await restaurantRepo.generateNextKotNumber('branch-rest-1', harness.client);
      const num3 = await restaurantRepo.generateNextKotNumber('branch-rest-1', harness.client);

      assert.ok(num1.startsWith('KOT-ROMA01-'));
      assert.ok(num1.endsWith('-0001'));
      assert.ok(num2.endsWith('-0002'));
      assert.ok(num3.endsWith('-0003'));
    });

    it('concurrency test: simultaneous KOT generation produces unique, strictly sequential numbers without duplicates', async () => {
      // 10 concurrent requests generating KOT numbers for the branch
      const results = await Promise.all(
        Array.from({ length: 10 }).map(() =>
          restaurantRepo.generateNextKotNumber('branch-rest-1', harness.client)
        )
      );

      // Verify all 10 are unique
      const uniqueSet = new Set(results);
      assert.strictEqual(uniqueSet.size, 10);

      // Verify sequence starts at 0001 and ends at 0010
      const sequences = results.map((n) => parseInt(n.split('-').pop(), 10)).sort((a, b) => a - b);
      assert.deepStrictEqual(sequences, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    });
  });

  // =========================================================================
  // SECTION 7: KOT LIFECYCLE & KITCHEN DISPLAY SYSTEM (KDS)
  // =========================================================================
  describe('Section 7: Kitchen Order Tickets (KOT) Lifecycle & Kitchen Display System (KDS)', () => {
    let vendorOrderId;

    beforeEach(() => {
      vendorOrderId = 'vo-rest-1';
      harness.state.vendorOrders.set(vendorOrderId, {
        id: vendorOrderId,
        vendorOrderNumber: 'ORD-100-V1',
        customerOrderId: 'co-1',
        vendorId: 'vendor-rest-1',
        branchId: 'branch-rest-1',
        fulfillmentStatus: 'ACCEPTED',
      });

      harness.state.orderItems.set('oi-1', {
        id: 'oi-1',
        vendorOrderId,
        itemTitleSnapshot: 'Truffle Tagliatelle',
        quantity: new Prisma.Decimal(2),
        itemOptionsSnapshot: { dietaryType: 'VEG' },
      });
    });

    it('generates digital KOT when suborder is accepted and prevents duplicate generation idempotently', async () => {
      // 1. Initial generation
      const result1 = await restaurantService.generateKitchenOrderTicket({
        vendorOrderId,
        kitchenStation: 'MAIN_KITCHEN',
        priority: 'STANDARD',
        specialInstructions: 'Less salt on pasta',
      });

      assert.strictEqual(result1.isDuplicate, false);
      assert.ok(result1.kot.id);
      assert.strictEqual(result1.kot.kitchenStation, 'MAIN_KITCHEN');
      assert.strictEqual(result1.kot.status, 'QUEUED');
      assert.strictEqual(result1.kot.items.length, 1);
      assert.strictEqual(result1.kot.items[0].itemName, 'Truffle Tagliatelle');

      // 2. Duplicate generation attempt for same suborder and station returns existing KOT
      const result2 = await restaurantService.generateKitchenOrderTicket({
        vendorOrderId,
        kitchenStation: 'MAIN_KITCHEN',
      });

      assert.strictEqual(result2.isDuplicate, true);
      assert.strictEqual(result2.kot.id, result1.kot.id);
    });

    it('automatically generates KOT when OrderRepository transitions suborder status to ACCEPTED', async () => {
      const autoVoId = 'vo-auto-accept';
      harness.state.vendorOrders.set(autoVoId, {
        id: autoVoId,
        vendorOrderNumber: 'ORD-AUTO-V1',
        customerOrderId: 'co-auto',
        vendorId: 'vendor-rest-1',
        branchId: 'branch-rest-1',
        fulfillmentStatus: 'PENDING_ACCEPTANCE',
      });
      harness.state.orderItems.set('oi-auto-1', {
        id: 'oi-auto-1',
        vendorOrderId: autoVoId,
        itemTitleSnapshot: 'Margherita Pizza',
        quantity: new Prisma.Decimal(1),
        itemOptionsSnapshot: { dietaryType: 'VEG' },
      });

      // Vendor accepts order
      orderRepo.restaurantRepo = restaurantRepo;
      await orderRepo.transitionVendorOrderStatus({
        vendorOrderId: autoVoId,
        newStatus: 'ACCEPTED',
      });

      // Verify KOT was automatically created
      const kots = await restaurantRepo.getKotsByBranch('branch-rest-1');
      const autoKot = kots.kots.find((k) => k.vendorOrderId === autoVoId);
      assert.ok(autoKot, 'KOT must be automatically generated upon order acceptance');
      assert.strictEqual(autoKot.status, 'QUEUED');
      assert.strictEqual(autoKot.kitchenStation, 'MAIN_KITCHEN');
    });

    it('KDS feed queries active branch KOTs sorted by priority and FIFO', async () => {
      // Create a STANDARD KOT
      await restaurantService.generateKitchenOrderTicket({
        vendorOrderId,
        kitchenStation: 'MAIN_KITCHEN',
        priority: 'STANDARD',
      });

      // Create a second suborder with URGENT KOT
      harness.state.vendorOrders.set('vo-rest-urgent', {
        id: 'vo-rest-urgent',
        vendorOrderNumber: 'ORD-101-V1',
        customerOrderId: 'co-2',
        vendorId: 'vendor-rest-1',
        branchId: 'branch-rest-1',
        fulfillmentStatus: 'ACCEPTED',
      });
      await restaurantService.generateKitchenOrderTicket({
        vendorOrderId: 'vo-rest-urgent',
        kitchenStation: 'MAIN_KITCHEN',
        priority: 'URGENT',
      });

      const feed = await restaurantService.getKitchenDisplayFeed('branch-rest-1', { activeOnly: true });

      assert.strictEqual(feed.kots.length, 2);
      // URGENT ticket appears first in the KDS feed despite being created later
      assert.strictEqual(feed.kots[0].priority, 'URGENT');
      assert.strictEqual(feed.kots[1].priority, 'STANDARD');
    });

    it('executes valid KOT state machine: QUEUED -> IN_PREPARATION -> READY_FOR_HANDOVER', async () => {
      const { kot } = await restaurantService.generateKitchenOrderTicket({
        vendorOrderId,
      });

      // 1. Move to IN_PREPARATION
      const step1 = await restaurantService.updateKotStatus({
        kotId: kot.id,
        newStatus: 'IN_PREPARATION',
      });
      assert.strictEqual(step1.kot.status, 'IN_PREPARATION');
      assert.ok(step1.kot.preparationStartedAt);

      // 2. Move to READY_FOR_HANDOVER
      const step2 = await restaurantService.updateKotStatus({
        kotId: kot.id,
        newStatus: 'READY_FOR_HANDOVER',
      });
      assert.strictEqual(step2.kot.status, 'READY_FOR_HANDOVER');
      assert.ok(step2.kot.readyAt);

      // 3. Terminal state protection: READY_FOR_HANDOVER cannot regress to QUEUED
      await assert.rejects(
        async () => {
          await restaurantService.updateKotStatus({
            kotId: kot.id,
            newStatus: 'QUEUED',
          });
        },
        {
          name: 'AppError',
          message: /is in terminal state READY_FOR_HANDOVER/,
        }
      );
    });
  });

  // =========================================================================
  // SECTION 8: PART 8 DELIVERY READINESS GATE (MULTI-STATION KOT)
  // =========================================================================
  describe('Section 8: Part 8 Delivery Readiness Gate Integration (Multi-Station KOT)', () => {
    let vendorOrderId;

    beforeEach(() => {
      vendorOrderId = 'vo-multi-station';
      harness.state.vendorOrders.set(vendorOrderId, {
        id: vendorOrderId,
        vendorOrderNumber: 'ORD-MULTI-V1',
        customerOrderId: 'co-multi',
        vendorId: 'vendor-rest-1',
        branchId: 'branch-rest-1',
        fulfillmentStatus: 'ACCEPTED',
      });

      // Seed Part 8 Delivery Task in ASSIGNED status
      harness.state.deliveryTasks.set('task-multi', {
        id: 'task-multi',
        vendorOrderId,
        taskStatus: 'ASSIGNED',
        assignedRiderId: 'rider-1',
      });
    });

    it('single-station KOT: moving to READY_FOR_HANDOVER automatically transitions suborder to READY_FOR_PICKUP and unlocks rider pickup', async () => {
      const { kot } = await restaurantService.generateKitchenOrderTicket({
        vendorOrderId,
        kitchenStation: 'MAIN_KITCHEN',
      });

      // Before KOT is ready: rider cannot pickup suborder (Part 8 gate active)
      await assert.rejects(
        async () => {
          await deliveryService.updateDeliveryTaskStatus({
            taskId: 'task-multi',
            newStatus: 'PICKED_UP',
          });
        },
        {
          name: 'Error',
          message: /Cannot pick up package: Vendor has not marked the order as READY_FOR_PICKUP/,
        }
      );

      // Kitchen finishes food: KOT reaches READY_FOR_HANDOVER
      const updateResult = await restaurantService.updateKotStatus({
        kotId: kot.id,
        newStatus: 'IN_PREPARATION',
      });
      const finalResult = await restaurantService.updateKotStatus({
        kotId: kot.id,
        newStatus: 'READY_FOR_HANDOVER',
      });

      assert.strictEqual(finalResult.allKotsReady, true);
      assert.strictEqual(finalResult.suborderReadyForPickup, true);

      // Verify suborder automatically progressed to READY_FOR_PICKUP
      const vo = harness.state.vendorOrders.get(vendorOrderId);
      assert.strictEqual(vo.fulfillmentStatus, 'READY_FOR_PICKUP');

      // Rider pickup is now unlocked!
      const pickupResult = await deliveryService.updateDeliveryTaskStatus({
        taskId: 'task-multi',
        newStatus: 'PICKED_UP',
      });
      assert.strictEqual(pickupResult.task.taskStatus, 'PICKED_UP');
    });

    it('multi-station KOT: requires ALL stations (Kitchen + Bar) to be ready before unlocking suborder pickup', async () => {
      // Station 1: MAIN_KITCHEN
      const { kot: kitchenKot } = await restaurantService.generateKitchenOrderTicket({
        vendorOrderId,
        kitchenStation: 'MAIN_KITCHEN',
      });

      // Station 2: BAR
      const { kot: barKot } = await restaurantService.generateKitchenOrderTicket({
        vendorOrderId,
        kitchenStation: 'BAR',
      });

      // 1. Kitchen finishes first
      const kitchenReady = await restaurantService.updateKotStatus({
        kotId: kitchenKot.id,
        newStatus: 'READY_FOR_HANDOVER',
      });

      // Bar is still pending: suborder is NOT yet ready for pickup!
      assert.strictEqual(kitchenReady.allKotsReady, false);
      assert.strictEqual(kitchenReady.suborderReadyForPickup, false);
      assert.strictEqual(harness.state.vendorOrders.get(vendorOrderId).fulfillmentStatus, 'ACCEPTED');

      // Rider still blocked
      await assert.rejects(
        async () => {
          await deliveryService.updateDeliveryTaskStatus({
            taskId: 'task-multi',
            newStatus: 'PICKED_UP',
          });
        },
        {
          name: 'Error',
          message: /Cannot pick up package: Vendor has not marked the order as READY_FOR_PICKUP/,
        }
      );

      // 2. Bar finishes cocktail preparation
      const barReady = await restaurantService.updateKotStatus({
        kotId: barKot.id,
        newStatus: 'READY_FOR_HANDOVER',
      });

      // ALL stations ready: suborder now transitions to READY_FOR_PICKUP!
      assert.strictEqual(barReady.allKotsReady, true);
      assert.strictEqual(barReady.suborderReadyForPickup, true);
      assert.strictEqual(harness.state.vendorOrders.get(vendorOrderId).fulfillmentStatus, 'READY_FOR_PICKUP');

      // Rider pickup is now permitted!
      const pickup = await deliveryService.updateDeliveryTaskStatus({
        taskId: 'task-multi',
        newStatus: 'PICKED_UP',
      });
      assert.strictEqual(pickup.task.taskStatus, 'PICKED_UP');
    });
  });

  // =========================================================================
  // SECTION 9: HTTP CONTROLLERS & RBAC INTEGRATION
  // =========================================================================
  describe('Section 9: HTTP Controllers & Route RBAC Integration', () => {
    const uuidBranchId = 'b1000000-0000-4000-a000-000000000001';
    const uuidListingId = 'b1000000-0000-4000-a000-000000000003';
    const uuidSuborderId = 'b1000000-0000-4000-a000-000000000004';

    it('POST /api/v1/restaurants/menus creates menu via controller', async () => {
      const req = {
        id: 'req-menu-1',
        body: {
          branchId: uuidBranchId,
          menuName: 'Weekend Brunch',
          mealType: 'BRUNCH',
        },
      };
      let resData = null;
      let resStatus = 0;
      const res = {
        status: (s) => {
          resStatus = s;
          return {
            json: (d) => {
              resData = d;
            },
          };
        },
      };

      await restaurantController.createMenu(req, res, (err) => {
        if (err) throw err;
      });

      assert.strictEqual(resStatus, 201);
      assert.strictEqual(resData.success, true);
      assert.strictEqual(resData.data.menuName, 'Weekend Brunch');
    });

    it('GET /api/v1/restaurants/menus lists menus via controller', async () => {
      await restaurantService.createMenu({
        branchId: uuidBranchId,
        menuName: 'Tasting Menu',
        slug: 'tasting-menu',
      });

      const req = {
        id: 'req-list-menus',
        query: {
          branchId: uuidBranchId,
        },
      };
      let resData = null;
      let resStatus = 0;
      const res = {
        status: (s) => {
          resStatus = s;
          return {
            json: (d) => {
              resData = d;
            },
          };
        },
      };

      await restaurantController.listMenus(req, res, (err) => {
        if (err) throw err;
      });

      assert.strictEqual(resStatus, 200);
      assert.strictEqual(resData.success, true);
      assert.strictEqual(resData.data.length, 1);
    });

    it('PATCH /api/v1/restaurants/items/:id/availability toggles 86ing via controller', async () => {
      const menu = await restaurantService.createMenu({
        branchId: uuidBranchId,
        menuName: 'Bar Menu',
        slug: 'bar-menu',
      });
      const item = await restaurantService.addMenuItem({
        menuId: menu.id,
        listingId: uuidListingId,
        dietaryType: 'VEG',
      });

      const req = {
        id: 'req-86-item',
        params: { id: item.id },
        body: { isAvailable: false, outOfStockReason: 'Out of dough' },
      };
      let resData = null;
      let resStatus = 0;
      const res = {
        status: (s) => {
          resStatus = s;
          return {
            json: (d) => {
              resData = d;
            },
          };
        },
      };

      await restaurantController.updateItemAvailability(req, res, (err) => {
        if (err) throw err;
      });

      assert.strictEqual(resStatus, 200);
      assert.strictEqual(resData.success, true);
      assert.strictEqual(resData.data.isAvailable, false);
      assert.strictEqual(resData.data.outOfStockReason, 'Out of dough');
    });

    it('POST /api/v1/restaurants/orders/:suborderId/kot generates KOT via controller', async () => {
      harness.state.vendorOrders.set(uuidSuborderId, {
        id: uuidSuborderId,
        vendorOrderNumber: 'ORD-CTRL-V1',
        customerOrderId: 'co-ctrl',
        vendorId: 'b1000000-0000-4000-a000-000000000002',
        branchId: uuidBranchId,
        fulfillmentStatus: 'ACCEPTED',
      });

      const req = {
        id: 'req-kot-gen',
        params: { suborderId: uuidSuborderId },
        body: { kitchenStation: 'MAIN_KITCHEN', priority: 'URGENT' },
      };
      let resData = null;
      let resStatus = 0;
      const res = {
        status: (s) => {
          resStatus = s;
          return {
            json: (d) => {
              resData = d;
            },
          };
        },
      };

      await restaurantController.generateKot(req, res, (err) => {
        if (err) throw err;
      });

      assert.strictEqual(resStatus, 201);
      assert.strictEqual(resData.success, true);
      assert.strictEqual(resData.data.kot.kitchenStation, 'MAIN_KITCHEN');
      assert.strictEqual(resData.data.kot.priority, 'URGENT');
    });
  });
});
