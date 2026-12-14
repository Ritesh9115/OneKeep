// =========================================================================
// WYNKIE — Phase 6 Priority 7 Test Suite
// Appendix D Coupon Engine, Attribution, Group Cart Platform Fee Rules,
// Atomic Budget Reservation, Payment Capture Redemption & Safe Release.
// =========================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Prisma } = require('@prisma/client');

const { CouponService, evaluateCampaignForLines } = require('../src/modules/coupons/coupon.service');
const CouponController = require('../src/modules/coupons/coupon.controller');
const CouponRepository = require('../src/repositories/CouponRepository');
const CartService = require('../src/modules/cart/cart.service');
const CartRepository = require('../src/repositories/CartRepository');
const CheckoutService = require('../src/modules/checkout/checkout.service');
const CheckoutController = require('../src/modules/checkout/checkout.controller');
const CheckoutRepository = require('../src/repositories/CheckoutRepository');
const InventoryRepository = require('../src/repositories/InventoryRepository');
const PaymentRepository = require('../src/repositories/PaymentRepository');
const OrderRepository = require('../src/repositories/OrderRepository');
const LedgerRepository = require('../src/repositories/LedgerRepository');
const PaymentService = require('../src/services/PaymentService');
const OrderService = require('../src/modules/orders/order.service');

function createCouponFullHarness() {
  const userId = '11111111-1111-4111-8111-111111111111';
  const otherUserId = '22222222-2222-4222-8222-222222222222';
  const addressId = '33333333-3333-4333-8333-333333333333';
  const vendorAId = '44444444-4444-4444-8444-444444444441';
  const vendorBId = '44444444-4444-4444-8444-444444444442';
  const branchAId = '55555555-5555-4555-8555-555555555551';
  const branchBId = '55555555-5555-4555-8555-555555555552';
  const catGroceryId = '66666666-6666-4666-8666-666666666661';
  const catElecId = '66666666-6666-4666-8666-666666666662';
  const listingAId = '77777777-7777-4777-8777-777777777771';
  const listingBId = '77777777-7777-4777-8777-777777777772';
  const varAId = '88888888-8888-4888-8888-888888888881';
  const varBId = '88888888-8888-4888-8888-888888888882';
  const cartId = '99999999-9999-4999-8999-999999999991';
  const groupCartId = '99999999-9999-4999-8999-999999999992';

  const now = new Date();
  const past = new Date(now.getTime() - 3600_000);
  const future = new Date(now.getTime() + 7200_000);

  const state = {
    campaigns: new Map(),
    grants: new Map(),
    redemptions: new Map(),
    budgetLedgers: [],
    carts: new Map(),
    cartItems: new Map(),
    variants: new Map(),
    balances: new Map(),
    reservations: new Map(),
    sessions: new Map(),
    orders: new Map(),
    vendorOrders: new Map(),
    paymentIntents: new Map(),
    paymentEvents: new Map(),
    ledgerAccounts: new Map(),
    ledgerEntries: [],
    inventoryMovements: [],
    refunds: new Map(),
  };

  state.variants.set(varAId, {
    id: varAId,
    listingId: listingAId,
    variantTitle: 'Fresh Milk 1L',
    sellingPrice: new Prisma.Decimal('300.00'),
    mrp: new Prisma.Decimal('350.00'),
    currency: 'INR',
    isActive: true,
    listing: {
      id: listingAId,
      vendorId: vendorAId,
      categoryId: catGroceryId,
      title: 'Organic Milk Pack',
      listingStatus: 'ACTIVE',
      vendor: { id: vendorAId, tradeName: 'Fresh Dairy', legalName: 'Fresh Dairy Pvt Ltd' },
      media: [],
      catalogProduct: null,
    },
    inventoryBalances: [
      {
        branchId: branchAId,
        vendorId: vendorAId,
        onHandQty: new Prisma.Decimal('20.000'),
        reservedQty: new Prisma.Decimal('0.000'),
      },
    ],
  });

  state.variants.set(varBId, {
    id: varBId,
    listingId: listingBId,
    variantTitle: 'Artisan Coffee Beans',
    sellingPrice: new Prisma.Decimal('300.00'),
    mrp: new Prisma.Decimal('300.00'),
    currency: 'INR',
    isActive: true,
    listing: {
      id: listingBId,
      vendorId: vendorBId,
      categoryId: catElecId,
      title: 'Specialty Coffee',
      listingStatus: 'ACTIVE',
      vendor: { id: vendorBId, tradeName: 'Roastery Co', legalName: 'Roastery Co' },
      media: [],
      catalogProduct: null,
    },
    inventoryBalances: [
      {
        branchId: branchBId,
        vendorId: vendorBId,
        onHandQty: new Prisma.Decimal('20.000'),
        reservedQty: new Prisma.Decimal('0.000'),
      },
    ],
  });

  state.balances.set(`${branchAId}:${varAId}`, {
    id: 'bal-a',
    branchId: branchAId,
    vendorId: vendorAId,
    listingVariantId: varAId,
    onHandQty: new Prisma.Decimal('20.000'),
    reservedQty: new Prisma.Decimal('0.000'),
    transferReservedQty: new Prisma.Decimal('0.000'),
    damagedQty: new Prisma.Decimal('0.000'),
  });
  state.balances.set(`${branchBId}:${varBId}`, {
    id: 'bal-b',
    branchId: branchBId,
    vendorId: vendorBId,
    listingVariantId: varBId,
    onHandQty: new Prisma.Decimal('20.000'),
    reservedQty: new Prisma.Decimal('0.000'),
    transferReservedQty: new Prisma.Decimal('0.000'),
    damagedQty: new Prisma.Decimal('0.000'),
  });

  state.carts.set(cartId, {
    id: cartId,
    userId,
    cartType: 'PERSONAL',
    status: 'ACTIVE',
    appliedCouponCode: null,
    appliedCouponCampaignId: null,
    updatedAt: now,
  });
  state.cartItems.set('ci-1', {
    id: 'ci-1',
    cartId,
    listingVariantId: varAId,
    branchId: branchAId,
    quantity: new Prisma.Decimal('1.000'),
    addedPrice: new Prisma.Decimal('300.00'),
  });
  state.cartItems.set('ci-2', {
    id: 'ci-2',
    cartId,
    listingVariantId: varAId,
    branchId: branchAId,
    quantity: new Prisma.Decimal('1.000'),
    addedPrice: new Prisma.Decimal('300.00'),
  });

  state.carts.set(groupCartId, {
    id: groupCartId,
    userId,
    cartType: 'GROUP_CART',
    status: 'ACTIVE',
    appliedCouponCode: null,
    appliedCouponCampaignId: null,
    updatedAt: now,
  });
  state.cartItems.set('gi-1', {
    id: 'gi-1',
    cartId: groupCartId,
    listingVariantId: varAId,
    branchId: branchAId,
    quantity: new Prisma.Decimal('1.000'),
    addedPrice: new Prisma.Decimal('300.00'),
  });
  state.cartItems.set('gi-2', {
    id: 'gi-2',
    cartId: groupCartId,
    listingVariantId: varBId,
    branchId: branchBId,
    quantity: new Prisma.Decimal('1.000'),
    addedPrice: new Prisma.Decimal('300.00'),
  });

  state.campaigns.set('camp-plat', {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    code: 'SAVE100',
    name: 'Platform ₹100 Off',
    status: 'ACTIVE',
    fundingSource: 'ONE_KEEP',
    distributionMode: 'PROMO_CODE',
    discountType: 'FIXED_AMOUNT',
    fixedAmountPaise: 10000,
    percentageBasisPoints: null,
    maxDiscountPaise: 10000,
    minEligibleSubtotalPaise: 40000,
    stackWithVendorDiscount: true,
    eligibilityScopeType: 'EXPLICIT',
    vendorId: null,
    eligibleVendorIds: [vendorAId, vendorBId],
    eligibleCategoryIds: [],
    eligibleListingIds: [],
    customerCohort: 'ALL',
    maxRedemptions: 10,
    perCustomerLimit: 1,
    redemptionCount: 0,
    totalBudgetPaise: 20000,
    reservedBudgetPaise: 0,
    spentBudgetPaise: 0,
    termsVersion: 1,
    startsAt: past,
    endsAt: future,
    vendor: null,
  });

  state.campaigns.set('camp-vendor', {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
    code: 'VENDOR50',
    name: 'Fresh Dairy 20% Off',
    status: 'ACTIVE',
    fundingSource: 'VENDOR',
    distributionMode: 'PROMO_CODE',
    discountType: 'PERCENTAGE',
    fixedAmountPaise: null,
    percentageBasisPoints: 2000,
    maxDiscountPaise: 10000,
    minEligibleSubtotalPaise: 20000,
    stackWithVendorDiscount: true,
    eligibilityScopeType: 'EXPLICIT',
    vendorId: vendorAId,
    eligibleVendorIds: [vendorAId],
    eligibleCategoryIds: [],
    eligibleListingIds: [],
    customerCohort: 'ALL',
    maxRedemptions: null,
    perCustomerLimit: 2,
    redemptionCount: 0,
    totalBudgetPaise: null,
    reservedBudgetPaise: 0,
    spentBudgetPaise: 0,
    termsVersion: 1,
    startsAt: past,
    endsAt: future,
    vendor: { id: vendorAId, tradeName: 'Fresh Dairy', slug: 'fresh-dairy' },
  });

  state.campaigns.set('camp-new', {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
    code: 'FIRST50',
    name: 'New Customer Offer',
    status: 'ACTIVE',
    fundingSource: 'ONE_KEEP',
    distributionMode: 'PROMO_CODE',
    discountType: 'FIXED_AMOUNT',
    fixedAmountPaise: 5000,
    maxDiscountPaise: 5000,
    minEligibleSubtotalPaise: 10000,
    eligibilityScopeType: 'EXPLICIT',
    eligibleVendorIds: [vendorAId],
    customerCohort: 'NEW_CUSTOMERS',
    maxRedemptions: 10,
    perCustomerLimit: 1,
    redemptionCount: 0,
    totalBudgetPaise: 50000,
    reservedBudgetPaise: 0,
    spentBudgetPaise: 0,
    startsAt: past,
    endsAt: future,
  });

  const hydrateCart = (cart) => {
    if (!cart) return null;
    const items = Array.from(state.cartItems.values())
      .filter((ci) => ci.cartId === cart.id)
      .map((ci) => {
        const variant = state.variants.get(ci.listingVariantId);
        return {
          ...ci,
          listingVariant: {
            ...variant,
            inventoryBalances: variant?.inventoryBalances || [],
          },
        };
      });
    return { ...cart, items };
  };

  const findCampaignById = (id) =>
    Array.from(state.campaigns.values()).find((c) => c.id === id) || null;

  const prisma = {
    $transaction: async (fn) => fn(prisma),
    userAddress: {
      findFirst: async ({ where }) =>
        where.id === addressId && where.userId === userId
          ? {
              id: addressId,
              userId,
              addressLabel: 'Home',
              recipientName: 'Asha',
              recipientPhone: '9876543210',
              addressLine1: '12 Main St',
              city: 'Bengaluru',
              state: 'KA',
              postalCode: '560001',
              latitude: 12.9716,
              longitude: 77.5946,
            }
          : null,
    },
    listingVariant: {
      findUnique: async ({ where }) => state.variants.get(where.id) || null,
    },
    vendorBranch: {
      findFirst: async ({ where }) => ({ id: branchAId, vendorId: where?.vendorId || vendorAId }),
      findUnique: async ({ where }) =>
        where?.id === branchBId
          ? { id: branchBId, vendorId: vendorBId }
          : { id: branchAId, vendorId: vendorAId },
    },
    cart: {
      findUnique: async ({ where }) => hydrateCart(state.carts.get(where.id)),
      findFirst: async ({ where }) => {
        const c = Array.from(state.carts.values()).find(
          (x) => (!where?.userId || x.userId === where.userId) && (!where?.status || x.status === where.status)
        );
        return hydrateCart(c);
      },
      update: async ({ where, data }) => {
        const c = state.carts.get(where.id);
        Object.assign(c, data);
        return { ...c };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const c of state.carts.values()) {
          if ((!where?.id || c.id === where.id) && (!where?.status || c.status === where.status)) {
            Object.assign(c, data);
            count++;
          }
        }
        return { count };
      },
      create: async ({ data }) => {
        const created = { id: crypto.randomUUID(), ...data };
        state.carts.set(created.id, created);
        return created;
      },
    },
    cartItem: {
      findFirst: async ({ where }) =>
        Array.from(state.cartItems.values()).find(
          (ci) => (!where.id || ci.id === where.id) && (!where.cartId || ci.cartId === where.cartId)
        ) || null,
      delete: async ({ where }) => {
        const ex = state.cartItems.get(where.id);
        state.cartItems.delete(where.id);
        return ex;
      },
      deleteMany: async ({ where }) => {
        for (const [k, v] of state.cartItems.entries()) {
          if (v.cartId === where.cartId) state.cartItems.delete(k);
        }
        return { count: 1 };
      },
    },
    couponCampaign: {
      findFirst: async ({ where }) => {
        const targetCode = typeof where?.code === 'object' ? where.code.equals : where?.code;
        if (!targetCode) return null;
        return (
          Array.from(state.campaigns.values()).find(
            (c) => String(c.code || '').toUpperCase() === String(targetCode).toUpperCase()
          ) || null
        );
      },
      findUnique: async ({ where }) => findCampaignById(where.id),
      findMany: async ({ where }) =>
        Array.from(state.campaigns.values()).filter((c) => {
          if (where?.status && c.status !== where.status) return false;
          if (where?.startsAt?.lte && c.startsAt > where.startsAt.lte) return false;
          if (where?.endsAt?.gt && c.endsAt <= where.endsAt.gt) return false;
          return true;
        }),
      update: async ({ where, data }) => {
        const c = findCampaignById(where.id);
        Object.assign(c, data);
        return { ...c };
      },
    },
    couponGrant: {
      findFirst: async ({ where }) =>
        Array.from(state.grants.values()).find(
          (g) =>
            (!where?.campaignId || g.campaignId === where.campaignId) &&
            (!where?.userId || g.userId === where.userId) &&
            (!where?.status || g.status === where.status) &&
            (!where?.expiresAt?.gt || new Date(g.expiresAt) > where.expiresAt.gt)
        ) || null,
      findUnique: async ({ where }) => state.grants.get(where.id) || null,
      findMany: async ({ where }) =>
        Array.from(state.grants.values())
          .filter((g) => !where?.userId || g.userId === where.userId)
          .map((g) => ({ ...g, campaign: findCampaignById(g.campaignId) })),
      create: async ({ data }) => {
        const created = { id: crypto.randomUUID(), ...data };
        state.grants.set(created.id, created);
        return created;
      },
      update: async ({ where, data }) => {
        const g = state.grants.get(where.id);
        Object.assign(g, data);
        return { ...g };
      },
    },
    couponRedemption: {
      findUnique: async ({ where }) =>
        Array.from(state.redemptions.values()).find((r) => r.customerOrderId === where.customerOrderId) ||
        null,
      count: async ({ where }) =>
        Array.from(state.redemptions.values()).filter(
          (r) =>
            (!where?.campaignId || r.campaignId === where.campaignId) &&
            (!where?.userId || r.userId === where.userId) &&
            (!where?.status || r.status === where.status)
        ).length,
      create: async ({ data }) => {
        const created = { id: crypto.randomUUID(), ...data };
        state.redemptions.set(created.id, created);
        return created;
      },
    },
    campaignBudgetLedger: {
      findUnique: async ({ where }) =>
        state.budgetLedgers.find((l) => l.idempotencyKey === where.idempotencyKey) || null,
      create: async ({ data }) => {
        const entry = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        state.budgetLedgers.push(entry);
        return entry;
      },
    },
    checkoutSession: {
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const items = (data.items?.create || []).map((it, idx) => ({ id: `csi-${idx}`, ...it }));
        const rec = { id, status: 'PENDING', ...data, items };
        state.sessions.set(id, rec);
        return rec;
      },
      findUnique: async ({ where }) => {
        const s = state.sessions.get(where.id);
        if (!s) return null;
        return {
          ...s,
          shippingAddress: {
            id: addressId,
            recipientName: 'Asha',
            recipientPhone: '9876543210',
            addressLine1: '12 Main St',
            city: 'Bengaluru',
            state: 'KA',
            postalCode: '560001',
          },
          billingAddress: null,
        };
      },
      update: async ({ where, data }) => {
        const s = state.sessions.get(where.id);
        Object.assign(s, data);
        return { ...s };
      },
    },
    inventoryBalance: {
      findUnique: async ({ where }) => {
        const k = where?.branchId_listingVariantId
          ? `${where.branchId_listingVariantId.branchId}:${where.branchId_listingVariantId.listingVariantId}`
          : null;
        return state.balances.get(k) || null;
      },
      update: async ({ where, data }) => {
        const b = Array.from(state.balances.values()).find((x) => x.id === where.id);
        Object.assign(b, data);
        return { ...b };
      },
    },
    stockReservation: {
      create: async ({ data }) => {
        const r = { id: crypto.randomUUID(), ...data };
        state.reservations.set(r.id, r);
        return r;
      },
      findUnique: async ({ where }) => state.reservations.get(where.id) || null,
      findMany: async ({ where }) =>
        Array.from(state.reservations.values()).filter(
          (r) =>
            (!where?.checkoutSessionId || r.checkoutSessionId === where.checkoutSessionId) &&
            (!where?.orderId || r.orderId === where.orderId)
        ),
      update: async ({ where, data }) => {
        const r = state.reservations.get(where.id);
        Object.assign(r, data);
        return { ...r };
      },
    },
    inventoryMovement: {
      create: async ({ data }) => {
        const m = { id: crypto.randomUUID(), ...data };
        state.inventoryMovements.push(m);
        return m;
      },
    },
    customerOrder: {
      count: async ({ where }) =>
        Array.from(state.orders.values()).filter(
          (o) =>
            (!where?.userId || o.userId === where.userId) &&
            (!where?.orderStatus?.notIn || !where.orderStatus.notIn.includes(o.orderStatus))
        ).length,
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const vos = (data.vendorOrders?.create || []).map((vo) => {
          const voId = crypto.randomUUID();
          const row = {
            id: voId,
            customerOrderId: id,
            ...vo,
            policySnapshot: vo.policySnapshot?.create || { cancellationWindowMinutes: 15 },
            items: (vo.items?.create || []).map((it) => ({ id: crypto.randomUUID(), ...it })),
          };
          state.vendorOrders.set(voId, row);
          return row;
        });
        const rec = {
          id,
          createdAt: new Date(),
          ...data,
          vendorOrders: vos,
          statusHistory: [],
          paymentIntents: [],
        };
        state.orders.set(id, rec);
        return rec;
      },
      findUnique: async ({ where }) => {
        let o = null;
        if (where?.id) {
          o = state.orders.get(where.id) || null;
        } else if (where?.checkoutSessionId) {
          o =
            Array.from(state.orders.values()).find(
              (ord) => ord.checkoutSessionId === where.checkoutSessionId
            ) || null;
        }
        if (!o) return null;
        return {
          ...o,
          vendorOrders: Array.from(state.vendorOrders.values()).filter((vo) => vo.customerOrderId === o.id),
          paymentIntents: Array.from(state.paymentIntents.values()).filter((pi) => pi.customerOrderId === o.id),
        };
      },
      update: async ({ where, data }) => {
        const o = state.orders.get(where.id);
        Object.assign(o, data);
        return { ...o };
      },
    },
    vendorOrder: {
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const row = {
          id,
          ...data,
          policySnapshot: data.policySnapshot?.create || { cancellationWindowMinutes: 15 },
          items: (data.items?.create || []).map((it) => ({ id: crypto.randomUUID(), ...it })),
          statusHistory: data.statusHistory?.create ? [data.statusHistory.create] : [],
        };
        state.vendorOrders.set(id, row);
        return row;
      },
      findUnique: async ({ where }) => {
        const vo = state.vendorOrders.get(where.id);
        if (!vo) return null;
        const parent = state.orders.get(vo.customerOrderId) || null;
        return { ...vo, customerOrder: parent };
      },
      update: async ({ where, data }) => {
        const vo = state.vendorOrders.get(where.id);
        Object.assign(vo, data);
        return { ...vo };
      },
    },
    orderStatusHistory: {
      create: async ({ data }) => ({ id: crypto.randomUUID(), ...data }),
    },
    vendorOrderStatusHistory: {
      create: async ({ data }) => ({ id: crypto.randomUUID(), ...data }),
    },
    paymentIntent: {
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const pi = { id, ...data, allocations: [] };
        state.paymentIntents.set(id, pi);
        return pi;
      },
      findUnique: async ({ where }) => {
        const pi = state.paymentIntents.get(where.id);
        if (!pi) return null;
        const co = state.orders.get(pi.customerOrderId);
        return {
          ...pi,
          customerOrder: co
            ? {
                ...co,
                vendorOrders: Array.from(state.vendorOrders.values()).filter(
                  (vo) => vo.customerOrderId === co.id
                ),
              }
            : null,
        };
      },
      findFirst: async ({ where }) => {
        const found = Array.from(state.paymentIntents.values()).find((pi) =>
          (where?.OR || []).some(
            (clause) =>
              (clause.cashfreeOrderId && pi.cashfreeOrderId === clause.cashfreeOrderId) ||
              (clause.gatewayOrderId && pi.gatewayOrderId === clause.gatewayOrderId)
          )
        );
        if (!found) return null;
        return prisma.paymentIntent.findUnique({ where: { id: found.id } });
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const pi of state.paymentIntents.values()) {
          if (
            (!where?.customerOrderId || pi.customerOrderId === where.customerOrderId) &&
            (!where?.status?.in || where.status.in.includes(pi.status))
          ) {
            Object.assign(pi, data);
            count++;
          }
        }
        return { count };
      },
      update: async ({ where, data }) => {
        const pi = state.paymentIntents.get(where.id);
        Object.assign(pi, data);
        return { ...pi };
      },
    },
    paymentAllocation: {
      upsert: async ({ create }) => ({ id: crypto.randomUUID(), ...create }),
    },
    webhookEvent: {
      findUnique: async ({ where }) => {
        const k = where?.gatewayProvider_eventId
          ? `${where.gatewayProvider_eventId.gatewayProvider}:${where.gatewayProvider_eventId.eventId}`
          : null;
        return state.paymentEvents.get(k) || null;
      },
      create: async ({ data }) => {
        const ev = { id: crypto.randomUUID(), ...data };
        state.paymentEvents.set(`${data.gatewayProvider}:${data.eventId}`, ev);
        return ev;
      },
      update: async ({ where, data }) => {
        const ev = Array.from(state.paymentEvents.values()).find((x) => x.id === where.id);
        if (ev) Object.assign(ev, data);
        return ev;
      },
    },
    vendorLedgerEntry: {
      findFirst: async () => null,
      createMany: async ({ data }) => {
        state.ledgerEntries.push(...data);
        return { count: data.length };
      },
    },
    ledgerAccount: {
      findUnique: async ({ where }) =>
        Array.from(state.ledgerAccounts.values()).find(
          (a) => a.accountCode === where.accountCode
        ) || null,
      create: async ({ data }) => {
        const acc = { id: crypto.randomUUID(), ...data };
        state.ledgerAccounts.set(acc.id, acc);
        return acc;
      },
      update: async ({ where, data }) => {
        const acc = state.ledgerAccounts.get(where.id);
        Object.assign(acc, data);
        return acc;
      },
    },
    ledgerEntry: {
      create: async ({ data }) => {
        const e = { id: crypto.randomUUID(), ...data };
        state.ledgerEntries.push(e);
        return e;
      },
    },
    notification: { create: async ({ data }) => ({ id: crypto.randomUUID(), ...data }) },
    domainEventOutbox: { create: async ({ data }) => ({ id: crypto.randomUUID(), ...data }) },
    refund: {
      findUnique: async () => null,
      create: async ({ data }) => ({ id: crypto.randomUUID(), ...data }),
    },
  };

  return {
    state,
    prisma,
    ids: {
      userId,
      otherUserId,
      addressId,
      vendorAId,
      vendorBId,
      branchAId,
      branchBId,
      catGroceryId,
      catElecId,
      listingAId,
      listingBId,
      varAId,
      varBId,
      cartId,
      groupCartId,
    },
  };
}

describe('WYNKIE Phase 6 — Priority 7: Coupon Engine & Appendix D Pricing Breakdown', () => {
  it('enforces inclusive startsAt, exclusive endsAt, targeting scopes, and non-stacking rules', () => {
    const start = new Date('2026-11-10T10:00:00Z');
    const end = new Date('2026-11-12T10:00:00Z');
    const campaign = {
      id: 'c1',
      code: 'GROCERY20',
      name: '20% Grocery',
      status: 'ACTIVE',
      fundingSource: 'ONE_KEEP',
      discountType: 'PERCENTAGE',
      percentageBasisPoints: 2000,
      maxDiscountPaise: 15000,
      minEligibleSubtotalPaise: 30000,
      stackWithVendorDiscount: false,
      eligibilityScopeType: 'EXPLICIT',
      eligibleCategoryIds: ['cat-groc'],
      eligibleVendorIds: [],
      eligibleListingIds: [],
      startsAt: start,
      endsAt: end,
    };

    const lines = [
      { listingId: 'l1', listingVariantId: 'v1', vendorId: 'vA', categoryId: 'cat-groc', subtotalPaise: 40000 },
      { listingId: 'l2', listingVariantId: 'v2', vendorId: 'vB', categoryId: 'cat-elec', subtotalPaise: 50000 },
    ];

    // Exact startsAt is inclusive
    const atStart = evaluateCampaignForLines({ campaign, lineDetails: lines, now: start });
    assert.equal(atStart.eligible, true);
    assert.equal(atStart.discountAmount, '80.00'); // 20% of ₹400 eligible grocery line ONLY
    assert.equal(atStart.lineAllocations[0].platformCouponDiscountPaise, 8000);
    assert.equal(atStart.lineAllocations[1].eligible, false);
    assert.equal(atStart.lineAllocations[1].totalDiscountPaise, 0);

    // Exact endsAt is EXCLUSIVE (expired)
    const atEnd = evaluateCampaignForLines({ campaign, lineDetails: lines, now: end });
    assert.equal(atEnd.eligible, false);
    assert.equal(atEnd.reasonCode, 'COUPON_EXPIRED');

    // stackWithVendorDiscount=false blocks when preCouponVendorDiscountPaise > 0
    const stackedLines = [
      { ...lines[0], preCouponVendorDiscountPaise: 1000 },
    ];
    const stackedRes = evaluateCampaignForLines({ campaign, lineDetails: stackedLines, now: start });
    assert.equal(stackedRes.eligible, false);
    assert.equal(stackedRes.reasonCode, 'CANNOT_STACK_WITH_VENDOR_DISCOUNT');
  });

  it('allocates exact-paise largest remainder cleanly across eligible lines without rounding loss', () => {
    const campaign = {
      id: 'c2',
      code: 'SPLIT100',
      name: '₹100 Split',
      status: 'ACTIVE',
      fundingSource: 'ONE_KEEP',
      discountType: 'FIXED_AMOUNT',
      fixedAmountPaise: 1000, // ₹10.00 across 3 equal ₹100 lines -> 334, 333, 333
      maxDiscountPaise: 1000,
      minEligibleSubtotalPaise: 10000,
      eligibilityScopeType: 'EXPLICIT',
      eligibleVendorIds: ['vA', 'vB', 'vC'],
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 60_000),
    };

    const res = evaluateCampaignForLines({
      campaign,
      lineDetails: [
        { listingId: 'l1', listingVariantId: 'v1', vendorId: 'vA', subtotalPaise: 10000 },
        { listingId: 'l2', listingVariantId: 'v2', vendorId: 'vB', subtotalPaise: 10000 },
        { listingId: 'l3', listingVariantId: 'v3', vendorId: 'vC', subtotalPaise: 10000 },
      ],
    });
    assert.equal(res.eligible, true);
    const allocs = res.lineAllocations.map((a) => a.platformCouponDiscountPaise);
    assert.equal(allocs.reduce((s, v) => s + v, 0), 1000);
    assert.deepEqual(allocs, [334, 333, 333]);
  });

  it('supports NEW_CUSTOMERS cohort check using countUserPriorOrders without crashing', async () => {
    const harness = createCouponFullHarness();
    const couponService = new CouponService({ prisma: harness.prisma });

    // User has 0 prior orders -> eligible
    const firstCheck = await couponService.validateCouponForUser({
      userId: harness.ids.userId,
      couponCode: 'FIRST50',
      cartId: harness.ids.cartId,
    });
    assert.equal(firstCheck.eligible, true);
    assert.equal(firstCheck.discountAmount, '50.00');

    // Simulate user has 1 prior non-cancelled order -> rejected
    harness.state.orders.set('ord-prev', {
      id: 'ord-prev',
      userId: harness.ids.userId,
      orderStatus: 'DELIVERED',
    });
    const secondCheck = await couponService.validateCouponForUser({
      userId: harness.ids.userId,
      couponCode: 'FIRST50',
      cartId: harness.ids.cartId,
    });
    assert.equal(secondCheck.eligible, false);
    assert.equal(secondCheck.reasonCode, 'COUPON_COHORT_INELIGIBLE');
  });

  it('never leaks internal campaign budgets or unreleased meta via CouponService or CheckoutController', async () => {
    const harness = createCouponFullHarness();
    const couponService = new CouponService({ prisma: harness.prisma });

    const { coupons } = await couponService.listAvailableCoupons({
      userId: harness.ids.userId,
      cartId: harness.ids.cartId,
    });
    assert.ok(coupons.length >= 2);
    for (const c of coupons) {
      assert.equal('totalBudgetPaise' in c, false);
      assert.equal('reservedBudgetPaise' in c, false);
      assert.equal('spentBudgetPaise' in c, false);
    }

    // Unauthenticated coupon validation fails with 401
    const controller = new CouponController(couponService);
    let caughtErr = null;
    await controller.validateCoupon(
      { auth: null, body: { couponCode: 'SAVE100' } },
      {},
      (err) => {
        caughtErr = err;
      }
    );
    assert.equal(caughtErr.statusCode, 401);

    // CheckoutController.getQuote strips internal _couponMeta
    const checkoutService = new CheckoutService({
      prisma: harness.prisma,
      spatialRepo: { verifyDeliveryCoverage: async () => ({ isWithinDelivery: true, distanceMeters: 1200 }) },
      deliveryFeeRuleRepo: {},
    });
    const checkoutController = new CheckoutController(checkoutService);
    let jsonPayload = null;
    await checkoutController.getQuote(
      {
        auth: { userId: harness.ids.userId },
        body: { cartId: harness.ids.cartId, shippingAddressId: harness.ids.addressId, couponCode: 'SAVE100' },
      },
      {
        status: () => ({
          json: (body) => {
            jsonPayload = body;
          },
        }),
      },
      (err) => {
        throw err;
      }
    );
    assert.equal(jsonPayload.success, true);
    assert.equal('_couponMeta' in jsonPayload.data, false);
  });

  it('auto-clears coupon cleanly with notice when cart subtotal drops below minimum after item removal', async () => {
    const harness = createCouponFullHarness();
    const cartService = new CartService({ prisma: harness.prisma });

    // Apply SAVE100 (min ₹400) on personal cart (2x ₹300 = ₹600)
    const applied = await cartService.applyCoupon({
      userId: harness.ids.userId,
      couponCode: 'SAVE100',
    });
    assert.equal(applied.cart.appliedCouponCode, 'SAVE100');
    assert.equal(applied.cart.platformCouponDiscount, 100);

    // Remove one item so subtotal drops to ₹300 (< ₹400 min) -> auto-cleared cleanly WITH notice
    const removed = await cartService.removeItem({
      userId: harness.ids.userId,
      itemId: 'ci-2',
    });
    assert.equal(removed.cart.appliedCouponCode, null);
    assert.equal(removed.cart.discountAmount, 0);
    assert.match(removed.cart.couponNotice, /SAVE100 was removed/i);
  });

  it('enforces Group Cart Platform Fee rules (vendor discount reduces fee base; platform coupon does NOT)', async () => {
    const harness = createCouponFullHarness();
    const checkoutService = new CheckoutService({
      prisma: harness.prisma,
      spatialRepo: { verifyDeliveryCoverage: async () => ({ isWithinDelivery: true, distanceMeters: 800 }) },
      deliveryFeeRuleRepo: {},
    });

    // 1. Personal cart -> platformFeeAmount must remain '0.00'
    const personalQuote = await checkoutService.getQuote({
      userId: harness.ids.userId,
      cartId: harness.ids.cartId,
      shippingAddressId: harness.ids.addressId,
      couponCode: 'SAVE100',
    });
    assert.equal(personalQuote.cartType, 'PERSONAL');
    assert.equal(personalQuote.platformFeeAmount, '0.00');
    assert.equal(personalQuote.platformCouponDiscount, '100.00');
    assert.equal(personalQuote.vendorDiscountAmount, '0.00');

    // 2. Group Cart (₹300 Dairy + ₹300 Coffee = ₹600 subtotal) + Platform Coupon SAVE100 (₹100)
    // Fee base MUST remain ₹600 -> 2% of ₹600 = ₹12.00!
    const groupPlatQuote = await checkoutService.getQuote({
      userId: harness.ids.userId,
      cartId: harness.ids.groupCartId,
      shippingAddressId: harness.ids.addressId,
      couponCode: 'SAVE100',
    });
    assert.equal(groupPlatQuote.cartType, 'GROUP_CART');
    assert.equal(groupPlatQuote.subtotalAmount, '600.00');
    assert.equal(groupPlatQuote.platformCouponDiscount, '100.00');
    assert.equal(groupPlatQuote.vendorDiscountAmount, '0.00');
    assert.equal(groupPlatQuote.platformFeeAmount, '12.00');

    // 3. Group Cart (₹600 subtotal) + Vendor Coupon VENDOR50 (20% of ₹300 Dairy = ₹60 vendor discount)
    // Fee base MUST drop to ₹600 - ₹60 = ₹540 -> 2% of ₹540 = ₹10.80!
    const groupVendorQuote = await checkoutService.getQuote({
      userId: harness.ids.userId,
      cartId: harness.ids.groupCartId,
      shippingAddressId: harness.ids.addressId,
      couponCode: 'VENDOR50',
    });
    assert.equal(groupVendorQuote.vendorDiscountAmount, '60.00');
    assert.equal(groupVendorQuote.platformCouponDiscount, '0.00');
    assert.equal(groupVendorQuote.platformFeeAmount, '10.80');
  });

  it('locks budget atomically at checkout, converts ONLY on verified payment, and releases safely on failure or unpaid cancel', async () => {
    const harness = createCouponFullHarness();
    const couponRepo = new CouponRepository(harness.prisma);
    const inventoryRepo = {
      atomicReserveStock: async ({ branchId, listingVariantId, quantity, checkoutSessionId, userId }) => {
        const res = {
          id: crypto.randomUUID(),
          branchId,
          listingVariantId,
          quantity,
          checkoutSessionId,
          userId,
          reservationStatus: 'ACTIVE',
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + 300_000),
        };
        harness.state.reservations.set(res.id, res);
        return { success: true, id: res.id, reservationId: res.id, expiresAt: res.expiresAt };
      },
      consumeReservation: async ({ reservationId, orderId }) => {
        const r = harness.state.reservations.get(reservationId);
        if (r) {
          r.reservationStatus = 'CONSUMED';
          r.status = 'CONSUMED';
          r.orderId = orderId;
        }
        return r;
      },
      cancelReservation: async ({ reservationId }) => {
        const r = harness.state.reservations.get(reservationId);
        if (r) {
          r.reservationStatus = 'CANCELLED';
          r.status = 'CANCELLED';
        }
        return r;
      },
    };
    const checkoutService = new CheckoutService({
      prisma: harness.prisma,
      couponRepo,
      inventoryRepo,
      spatialRepo: { verifyDeliveryCoverage: async () => ({ isWithinDelivery: true, distanceMeters: 800 }) },
      deliveryFeeRuleRepo: {},
    });
    const orderRepo = new OrderRepository(harness.prisma);
    const paymentRepo = new PaymentRepository(harness.prisma);
    const ledgerRepo = new LedgerRepository(harness.prisma);
    const paymentService = new PaymentService({
      prisma: harness.prisma,
      paymentRepo,
      inventoryRepo,
      ledgerRepo,
      orderRepo,
      couponRepo,
    });
    const orderService = new OrderService({
      prisma: harness.prisma,
      orderRepo,
      inventoryRepo,
      paymentRepo,
      ledgerRepo,
      couponRepo,
    });

    // Reject unverified arbitrary client discount without coupon
    await assert.rejects(
      () =>
        checkoutService.createCheckout({
          userId: harness.ids.userId,
          cartId: harness.ids.cartId,
          shippingAddressId: harness.ids.addressId,
          discountAmount: 50,
        }),
      /arbitrary client-provided discounts/i
    );

    // Create Checkout 1 with SAVE100 (budget total 20000 paise -> reserves 10000 paise)
    const checkout1 = await checkoutService.createCheckout({
      userId: harness.ids.userId,
      cartId: harness.ids.cartId,
      shippingAddressId: harness.ids.addressId,
      couponCode: 'SAVE100',
    });
    assert.equal(checkout1.session.appliedCouponCode, 'SAVE100');
    assert.ok(checkout1.session.appliedCouponGrantId);
    const camp1 = harness.state.campaigns.get('camp-plat');
    assert.equal(camp1.reservedBudgetPaise, 10000);
    assert.equal(camp1.spentBudgetPaise, 0);

    // Payment initiation + verification failure webhook releases reservation and preserves ACTIVE grant!
    const order1 = await orderRepo.createSplitOrdersFromCheckout({
      checkoutSessionId: checkout1.session.id,
      tx: harness.prisma,
    });
    const pi1 = await paymentRepo.createPaymentIntent({
      customerOrderId: order1.id,
      userId: harness.ids.userId,
      gatewayProvider: 'CASHFREE',
      amount: order1.totalAmount,
      tx: harness.prisma,
    });

    await paymentService.processWebhookEvent({
      gatewayProvider: 'CASHFREE',
      eventId: 'evt-fail-1',
      eventType: 'PAYMENT_FAILED_WEBHOOK',
      payload: { paymentIntentId: pi1.id, data: { payment: { payment_message: 'Declined' } } },
    });

    assert.equal(camp1.reservedBudgetPaise, 0);
    assert.equal(camp1.spentBudgetPaise, 0);
    assert.equal(harness.state.grants.get(checkout1.session.appliedCouponGrantId).status, 'ACTIVE');

    // Now create Checkout 2 with the same grant & succeed payment -> converts to SPENT & creates CouponRedemption
    const checkout2 = await checkoutService.createCheckout({
      userId: harness.ids.userId,
      cartId: harness.ids.cartId,
      shippingAddressId: harness.ids.addressId,
      couponCode: 'SAVE100',
    });
    assert.equal(camp1.reservedBudgetPaise, 10000);
    const order2 = await orderRepo.createSplitOrdersFromCheckout({
      checkoutSessionId: checkout2.session.id,
      tx: harness.prisma,
    });
    const pi2 = await paymentRepo.createPaymentIntent({
      customerOrderId: order2.id,
      userId: harness.ids.userId,
      gatewayProvider: 'CASHFREE',
      amount: order2.totalAmount,
      tx: harness.prisma,
    });

    await paymentService.processWebhookEvent({
      gatewayProvider: 'CASHFREE',
      eventId: 'evt-paid-2',
      eventType: 'PAYMENT_SUCCESS_WEBHOOK',
      payload: {
        paymentIntentId: pi2.id,
        gatewayTransactionId: 'cf-txn-2',
      },
      reservationIds: checkout2.reservations.map((r) => r.id),
    });

    // Idempotent duplicate webhook must not double-count redemptions or budget
    await paymentService.processWebhookEvent({
      gatewayProvider: 'CASHFREE',
      eventId: 'evt-paid-2',
      eventType: 'PAYMENT_SUCCESS_WEBHOOK',
      payload: { paymentIntentId: pi2.id },
      reservationIds: checkout2.reservations.map((r) => r.id),
    });

    assert.equal(camp1.reservedBudgetPaise, 0);
    assert.equal(camp1.spentBudgetPaise, 10000);
    assert.equal(camp1.redemptionCount, 1);
    assert.equal(harness.state.redemptions.size, 1);
    assert.equal(harness.state.grants.get(checkout2.session.appliedCouponGrantId).status, 'REDEEMED');

    // Paid customer cancellation MUST NOT restore redeemed coupon
    await orderService.cancelCustomerOrder({
      orderId: order2.id,
      userId: harness.ids.userId,
      reason: 'Paid cancel',
    });
    assert.equal(harness.state.grants.get(checkout2.session.appliedCouponGrantId).status, 'REDEEMED');

    // Cancel UNPAID order 3 with platform-funded FIRST50 releases uncommitted budget reservation cleanly
    harness.state.orders.delete(order1.id);
    harness.state.orders.delete(order2.id); // user has 0 prior orders for FIRST50
    const campNew = harness.state.campaigns.get('camp-new');
    const checkoutUnpaid = await checkoutService.createCheckout({
      userId: harness.ids.userId,
      cartId: harness.ids.cartId,
      shippingAddressId: harness.ids.addressId,
      couponCode: 'FIRST50',
    });
    assert.equal(campNew.reservedBudgetPaise, 5000);
    const orderUnpaid = await orderRepo.createSplitOrdersFromCheckout({
      checkoutSessionId: checkoutUnpaid.session.id,
      tx: harness.prisma,
    });
    await orderService.cancelCustomerOrder({
      orderId: orderUnpaid.id,
      userId: harness.ids.userId,
      reason: 'Changed mind',
    });
    assert.equal(campNew.reservedBudgetPaise, 0);
    assert.equal(
      harness.state.grants.get(checkoutUnpaid.session.appliedCouponGrantId).reservedAmountPaise,
      0
    );
    assert.equal(harness.state.grants.get(checkoutUnpaid.session.appliedCouponGrantId).status, 'ACTIVE');
  });

  it('persists vendor customerCohort (NEW_TO_STORE / NEW_CUSTOMERS) and rejects repeat store orders for NEW_TO_STORE', async () => {
    const harness = createCouponFullHarness();
    const vendorOrders = [];
    harness.prisma.vendorOrder = {
      ...(harness.prisma.vendorOrder || {}),
      count: async ({ where }) =>
        vendorOrders.filter(
          (vo) =>
            (!where?.vendorId || vo.vendorId === where.vendorId) &&
            (!where?.customerOrder?.userId || vo.userId === where.customerOrder.userId)
        ).length,
    };
    harness.prisma.couponCampaign.create = async ({ data }) => {
      const created = { id: 'camp-store-first', ...data, createdAt: new Date(), updatedAt: new Date() };
      harness.state.campaigns.set('camp-store-first', created);
      return created;
    };

    const couponService = new CouponService({ prisma: harness.prisma });
    const created = await couponService.createVendorCoupon(
      harness.ids.vendorAId,
      {
        code: 'STOREFIRST',
        name: 'First Store Order',
        discountType: 'PERCENTAGE',
        percentageBasisPoints: 1000,
        maxDiscountPaise: 15000,
        minEligibleSubtotalPaise: 10000,
        customerCohort: 'NEW_TO_STORE',
        startsAt: new Date(Date.now() - 60_000).toISOString(),
        endsAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      harness.ids.userId
    );
    assert.equal(created.customerCohort, 'NEW_TO_STORE');

    // User has an order at a DIFFERENT store (vendorBId), 0 at vendorAId -> eligible!
    vendorOrders.push({ vendorId: harness.ids.vendorBId, userId: harness.ids.userId });
    const eligibleRes = await couponService.validateCouponForUser({
      userId: harness.ids.userId,
      couponCode: 'STOREFIRST',
      cartId: harness.ids.cartId,
    });
    assert.equal(eligibleRes.eligible, true);

    // Once user has a prior order at vendorAId -> rejected!
    vendorOrders.push({ vendorId: harness.ids.vendorAId, userId: harness.ids.userId });
    const repeatRes = await couponService.validateCouponForUser({
      userId: harness.ids.userId,
      couponCode: 'STOREFIRST',
      cartId: harness.ids.cartId,
    });
    assert.equal(repeatRes.eligible, false);
    assert.equal(repeatRes.reasonCode, 'COUPON_COHORT_INELIGIBLE');
  });
});
