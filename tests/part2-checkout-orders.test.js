// =========================================================================
// ONE KEEP — Part 2 Test Suite: Checkout & Multi-Vendor Order Splitting
// Validates:
// 1. Server-side price calculation and purchase-time snapshots
// 2. Multi-vendor order splitting by (vendorId, branchId)
// 3. Platform commission calculation and net vendor payout
// 4. Return policy snapshot creation
// 5. Idempotent order placement from checkout session
// 6. Vendor order fulfillment status transitions and terminal states
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const CheckoutRepository = require('../src/repositories/CheckoutRepository');
const OrderRepository = require('../src/repositories/OrderRepository');
const CheckoutService = require('../src/services/CheckoutService');

function createCheckoutTestHarness() {
  const state = {
    variants: new Map(),
    carts: new Map(),
    cartItems: new Map(),
    checkoutSessions: new Map(),
    checkoutItems: new Map(),
    customerOrders: new Map(),
    vendorOrders: new Map(),
    orderItems: new Map(),
    statusHistories: [],
    policySnapshots: new Map(),
    reservations: new Map(),
    balances: new Map(),
    movements: [],
  };

  const client = {
    listingVariant: {
      findUnique: async ({ where }) => state.variants.get(where.id) || null,
    },
    cart: {
      findFirst: async ({ where }) => {
        for (const c of state.carts.values()) {
          if (where.userId && c.userId === where.userId && c.status === where.status) return { ...c, items: [] };
        }
        return null;
      },
      findUnique: async ({ where }) => {
        const c = state.carts.get(where.cartToken);
        return c ? { ...c, items: [] } : null;
      },
      create: async ({ data }) => {
        const id = `cart-${Date.now()}`;
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.carts.set(data.cartToken, record);
        return { ...record, items: [] };
      },
    },
    cartItem: {
      upsert: async ({ where, create, update }) => {
        const key = `${where.cartId_listingVariantId.cartId}:${where.cartId_listingVariantId.listingVariantId}`;
        const existing = state.cartItems.get(key);
        if (existing) {
          const updated = { ...existing, ...update };
          state.cartItems.set(key, updated);
          return updated;
        }
        const created = { id: `ci-${Date.now()}`, ...create };
        state.cartItems.set(key, created);
        return created;
      },
    },
    checkoutSession: {
      create: async ({ data }) => {
        const id = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const items = (data.items.create || []).map((item, idx) => ({
          id: `item-${id}-${idx}`,
          checkoutSessionId: id,
          ...item,
        }));
        const record = { id, ...data, items };
        state.checkoutSessions.set(id, record);
        for (const item of items) {
          state.checkoutItems.set(item.id, item);
        }
        return { ...record };
      },
      findUnique: async ({ where }) => {
        if (where.id) return state.checkoutSessions.get(where.id) || null;
        for (const s of state.checkoutSessions.values()) {
          if (s.sessionToken === where.sessionToken) return s;
        }
        return null;
      },
      update: async ({ where, data }) => {
        const s = state.checkoutSessions.get(where.id);
        if (!s) throw new Error('Not found');
        Object.assign(s, data);
        return s;
      },
    },
    customerOrder: {
      findUnique: async ({ where }) => {
        if (where.checkoutSessionId) {
          for (const o of state.customerOrders.values()) {
            if (o.checkoutSessionId === where.checkoutSessionId) return o;
          }
        }
        if (where.id) {
          const o = state.customerOrders.get(where.id);
          if (!o) return null;
          const vos = [];
          for (const vo of state.vendorOrders.values()) {
            if (vo.customerOrderId === o.id) {
              const items = [];
              for (const it of state.orderItems.values()) {
                if (it.vendorOrderId === vo.id) items.push(it);
              }
              vos.push({ ...vo, items, policySnapshot: state.policySnapshots.get(vo.id) });
            }
          }
          return { ...o, vendorOrders: vos };
        }
        return null;
      },
      create: async ({ data }) => {
        const id = `co-${Date.now()}`;
        const record = { id, ...data, createdAt: new Date() };
        state.customerOrders.set(id, record);
        return record;
      },
    },
    vendorOrder: {
      create: async ({ data }) => {
        const id = `vo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const items = (data.items.create || []).map((it, idx) => ({
          id: `oi-${id}-${idx}`,
          vendorOrderId: id,
          ...it,
        }));
        for (const it of items) state.orderItems.set(it.id, it);
        if (data.policySnapshot && data.policySnapshot.create) {
          state.policySnapshots.set(id, { id: `pol-${id}`, vendorOrderId: id, ...data.policySnapshot.create });
        }
        if (data.statusHistory && data.statusHistory.create) {
          state.statusHistories.push({ id: `sh-${Date.now()}`, vendorOrderId: id, ...data.statusHistory.create, createdAt: new Date() });
        }
        const record = { id, ...data, items };
        state.vendorOrders.set(id, record);
        return record;
      },
      findUnique: async ({ where }) => state.vendorOrders.get(where.id) || null,
      update: async ({ where, data }) => {
        const vo = state.vendorOrders.get(where.id);
        if (!vo) throw new Error('Vendor order not found');
        Object.assign(vo, data);
        return vo;
      },
    },
    orderStatusHistory: {
      create: async ({ data }) => {
        const record = { id: `sh-${Date.now()}`, ...data, createdAt: new Date() };
        state.statusHistories.push(record);
        return record;
      },
    },
    $transaction: async (fn) => fn(client),
  };

  return { state, client };
}

describe('ONE KEEP — Part 2: Checkout & Multi-Vendor Order Splitting', () => {
  let harness;
  let checkoutRepo;
  let orderRepo;

  beforeEach(() => {
    harness = createCheckoutTestHarness();
    checkoutRepo = new CheckoutRepository(harness.client);
    orderRepo = new OrderRepository(harness.client);

    // Seed mock listing variants belonging to 2 different vendors
    harness.state.variants.set('var-apple', {
      id: 'var-apple',
      variantTitle: 'Fresh Shimla Apples 1kg',
      sellingPrice: new Prisma.Decimal('150.00'),
      currency: 'INR',
      vendorSku: 'SKU-APL-01',
      isActive: true,
      listing: { title: 'Apples', vendorId: 'vendor-fresh-mart' },
    });

    harness.state.variants.set('var-bread', {
      id: 'var-bread',
      variantTitle: 'Multigrain Bread 400g',
      sellingPrice: new Prisma.Decimal('60.00'),
      currency: 'INR',
      vendorSku: 'SKU-BRD-01',
      isActive: true,
      listing: { title: 'Multigrain Bread', vendorId: 'vendor-bakers-hub' },
    });
  });

  it('calculates server-side totals and prevents tampering with client prices', async () => {
    const session = await checkoutRepo.createCheckoutSession({
      userId: 'user-alice',
      shippingAddressId: 'addr-home',
      deliveryFeeAmount: '40.00',
      items: [
        { listingVariantId: 'var-apple', quantity: 2, branchId: 'branch-fm-1' }, // 2 * 150 = 300
        { listingVariantId: 'var-bread', quantity: 1, branchId: 'branch-bh-1' }, // 1 * 60 = 60
      ],
    });

    // Subtotal: 300 + 60 = 360
    assert.equal(session.subtotalAmount.toString(), '360');
    // Total: 360 + 40 (delivery) = 400
    assert.equal(session.totalAmount.toString(), '400');
    assert.equal(session.items.length, 2);
    assert.equal(session.status, 'PENDING');
  });

  it('splits multi-vendor checkout into 1 customer order and 2 vendor orders with 10% commission', async () => {
    const session = await checkoutRepo.createCheckoutSession({
      userId: 'user-alice',
      shippingAddressId: 'addr-home',
      deliveryFeeAmount: '40.00',
      items: [
        { listingVariantId: 'var-apple', quantity: 2, branchId: 'branch-fm-1' },
        { listingVariantId: 'var-bread', quantity: 1, branchId: 'branch-bh-1' },
      ],
    });

    const customerOrder = await orderRepo.createSplitOrdersFromCheckout({
      checkoutSessionId: session.id,
    });

    assert.ok(customerOrder);
    assert.equal(customerOrder.totalAmount.toString(), '400');
    assert.equal(customerOrder.vendorOrders.length, 2);

    // Vendor 1 (Fresh Mart): Apples subtotal 300, split delivery 20 = 320
    const voApple = customerOrder.vendorOrders.find((vo) => vo.vendorId === 'vendor-fresh-mart');
    assert.ok(voApple);
    assert.equal(voApple.subtotalAmount.toString(), '300');
    assert.equal(voApple.deliveryFeeAmount.toString(), '20');
    assert.equal(voApple.totalAmount.toString(), '320');
    // Vendor payout = 300 - 30 = 270
    assert.equal(voApple.vendorPayoutAmount.toString(), '270');
    assert.equal(voApple.policySnapshot.returnWindowDays, 7);

    // Vendor 2 (Bakers Hub): Bread subtotal 60, split delivery 20 = 80
    const voBread = customerOrder.vendorOrders.find((vo) => vo.vendorId === 'vendor-bakers-hub');
    assert.ok(voBread);
    assert.equal(voBread.subtotalAmount.toString(), '60');
    assert.equal(voBread.commissionAmount.toString(), '6');
    // Vendor payout = 60 - 6 = 54
    assert.equal(voBread.vendorPayoutAmount.toString(), '54');

    // Checkout session marked COMPLETED
    const completedSession = await checkoutRepo.getCheckoutSessionByToken(session.sessionToken);
    assert.equal(completedSession.status, 'COMPLETED');
  });

  it('enforces idempotency on duplicate order creation from same checkout session', async () => {
    const session = await checkoutRepo.createCheckoutSession({
      userId: 'user-bob',
      items: [{ listingVariantId: 'var-apple', quantity: 1, branchId: 'branch-fm-1' }],
    });

    const order1 = await orderRepo.createSplitOrdersFromCheckout({ checkoutSessionId: session.id });
    const order2 = await orderRepo.createSplitOrdersFromCheckout({ checkoutSessionId: session.id });

    assert.equal(order1.id, order2.id);
  });

  it('enforces valid vendor order status state transitions', async () => {
    const session = await checkoutRepo.createCheckoutSession({
      userId: 'user-carol',
      items: [{ listingVariantId: 'var-bread', quantity: 1, branchId: 'branch-bh-1' }],
    });

    const customerOrder = await orderRepo.createSplitOrdersFromCheckout({ checkoutSessionId: session.id });
    const vendorOrderId = customerOrder.vendorOrders[0].id;

    // PENDING_ACCEPTANCE -> ACCEPTED (valid)
    const res1 = await orderRepo.transitionVendorOrderStatus({
      vendorOrderId,
      newStatus: 'ACCEPTED',
      reason: 'Merchant accepted',
    });
    assert.equal(res1.newStatus, 'ACCEPTED');

    // ACCEPTED -> PREPARING (valid)
    const res2 = await orderRepo.transitionVendorOrderStatus({
      vendorOrderId,
      newStatus: 'PREPARING',
      reason: 'Baking underway',
    });
    assert.equal(res2.newStatus, 'PREPARING');

    // PREPARING -> DELIVERED (invalid direct jump)
    await assert.rejects(
      async () => {
        await orderRepo.transitionVendorOrderStatus({
          vendorOrderId,
          newStatus: 'DELIVERED',
          reason: 'Bypassing dispatch',
        });
      },
      /Invalid vendor order transition from PREPARING to DELIVERED/
    );
  });
});
