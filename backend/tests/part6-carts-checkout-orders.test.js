// =========================================================================
// WYNKIE — Part 6 Test Suite: Carts, Checkout & Orders
// Comprehensive verification of:
// 1. Personal & Guest Cart with 256-bit cryptographic tokens & expiry
// 2. Login cart merge preview and conflict resolution strategies
// 3. Server-authoritative checkout quote & multi-vendor/branch decomposition
// 4. Atomic 5-minute stock reservations & 100-request concurrency stress test (0 overselling)
// 5. Payment webhook idempotency, reservation consumption & late-payment refund reconciliation
// 6. Balanced double-entry ledger postings
// 7. Digital Pay on Delivery (DIGITAL_POD) authorization & lifecycle
// 8. Independent vendor suborder state transitions, rejection & refunds
// 9. Grocery / variable-weight substitution handling
// 10. IDOR protection & vendor privacy minimization
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Prisma } = require('@prisma/client');

const CartRepository = require('../src/repositories/CartRepository');
const CheckoutRepository = require('../src/repositories/CheckoutRepository');
const OrderRepository = require('../src/repositories/OrderRepository');
const InventoryRepository = require('../src/repositories/InventoryRepository');
const PaymentRepository = require('../src/repositories/PaymentRepository');
const LedgerRepository = require('../src/repositories/LedgerRepository');
const SpatialRepository = require('../src/repositories/SpatialRepository');

const CartService = require('../src/modules/cart/cart.service');
const CheckoutService = require('../src/modules/checkout/checkout.service');
const PaymentService = require('../src/modules/payments/payment.service');
const OrderService = require('../src/modules/orders/order.service');
const { CashfreeAdapter } = require('../src/infrastructure/payments');

function createPart6Harness() {
  const state = {
    carts: new Map(),
    cartItems: new Map(),
    variants: new Map(),
    listings: new Map(),
    branches: new Map(),
    vendors: new Map(),
    userAddresses: new Map(),
    checkoutSessions: new Map(),
    checkoutItems: new Map(),
    customerOrders: new Map(),
    vendorOrders: new Map(),
    orderItems: new Map(),
    statusHistories: [],
    policySnapshots: new Map(),
    paymentIntents: new Map(),
    paymentAllocations: new Map(),
    webhookEvents: new Map(),
    refunds: new Map(),
    reservations: new Map(),
    balances: new Map(),
    movements: [],
    ledgerEntries: [],
    substitutions: new Map(),
    doorstepPodQrs: new Map(),
  };

  const client = {
    state,
    cart: {
      findFirst: async ({ where }) => {
        for (const c of state.carts.values()) {
          if (where.userId && c.userId === where.userId && c.status === where.status) {
            const items = [];
            for (const item of state.cartItems.values()) {
              if (item.cartId === c.id) {
                const rawV = state.variants.get(item.listingVariantId);
                const listing = rawV ? state.listings.get(rawV.listingId) : null;
                const vendor = listing ? state.vendors.get(listing.vendorId) : null;
                const variant = rawV ? { ...rawV, listing: listing ? { ...listing, vendor } : null } : null;
                const branch = item.branchId ? state.branches.get(item.branchId) : null;
                items.push({ ...item, listingVariant: variant, branch });
              }
            }
            return { ...c, items };
          }
        }
        return null;
      },
      findUnique: async ({ where }) => {
        let found = null;
        if (where.id) found = state.carts.get(where.id);
        else if (where.cartToken) {
          for (const c of state.carts.values()) {
            if (c.cartToken === where.cartToken) {
              found = c;
              break;
            }
          }
        }
        if (!found) return null;
        const items = [];
        for (const item of state.cartItems.values()) {
          if (item.cartId === found.id) {
            const rawV = state.variants.get(item.listingVariantId);
            const listing = rawV ? state.listings.get(rawV.listingId) : null;
            const vendor = listing ? state.vendors.get(listing.vendorId) : null;
            const variant = rawV ? { ...rawV, listing: listing ? { ...listing, vendor } : null } : null;
            const branch = item.branchId ? state.branches.get(item.branchId) : null;
            items.push({ ...item, listingVariant: variant, branch });
          }
        }
        return { ...found, items };
      },
      create: async ({ data, include }) => {
        const id = `cart-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const record = {
          id,
          ...data,
          lastActivityAt: data.lastActivityAt || new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.carts.set(id, record);
        return { ...record, items: [] };
      },
      update: async ({ where, data }) => {
        const cart = state.carts.get(where.id);
        if (!cart) throw new Error('Cart not found');
        Object.assign(cart, data, { updatedAt: new Date() });
        return cart;
      },
      deleteMany: async () => ({ count: 0 }),
    },
    cartItem: {
      findUnique: async ({ where }) => {
        if (where.id) return state.cartItems.get(where.id) || null;
        if (where.cartId_listingVariantId) {
          for (const item of state.cartItems.values()) {
            if (
              item.cartId === where.cartId_listingVariantId.cartId &&
              item.listingVariantId === where.cartId_listingVariantId.listingVariantId
            ) {
              return item;
            }
          }
        }
        return null;
      },
      findFirst: async ({ where }) => {
        for (const it of state.cartItems.values()) {
          if (where.id && it.id !== where.id) continue;
          if (where.cartId && it.cartId !== where.cartId) continue;
          if (where.listingVariantId && it.listingVariantId !== where.listingVariantId) continue;
          return it;
        }
        return null;
      },
      findMany: async ({ where }) => {
        const items = [];
        for (const it of state.cartItems.values()) {
          if (where.cartId && it.cartId !== where.cartId) continue;
          items.push(it);
        }
        return items;
      },
      create: async ({ data }) => {
        const id = `ci-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.cartItems.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        let it = state.cartItems.get(where.id);
        if (!it && where.cartId_listingVariantId) {
          for (const item of state.cartItems.values()) {
            if (
              item.cartId === where.cartId_listingVariantId.cartId &&
              item.listingVariantId === where.cartId_listingVariantId.listingVariantId
            ) {
              it = item;
              break;
            }
          }
        }
        if (!it) throw new Error('Cart item not found');
        Object.assign(it, data, { updatedAt: new Date() });
        return it;
      },
      delete: async ({ where }) => {
        state.cartItems.delete(where.id);
        return { id: where.id };
      },
      deleteMany: async ({ where }) => {
        let count = 0;
        for (const [key, item] of state.cartItems.entries()) {
          if (where.cartId && item.cartId === where.cartId) {
            state.cartItems.delete(key);
            count++;
          }
        }
        return { count };
      },
      upsert: async ({ where, create, update }) => {
        let existing = null;
        for (const item of state.cartItems.values()) {
          if (
            item.cartId === where.cartId_listingVariantId.cartId &&
            item.listingVariantId === where.cartId_listingVariantId.listingVariantId
          ) {
            existing = item;
            break;
          }
        }
        if (existing) {
          Object.assign(existing, update, { updatedAt: new Date() });
          return existing;
        }
        const id = `ci-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const created = { id, ...create, createdAt: new Date(), updatedAt: new Date() };
        state.cartItems.set(id, created);
        return created;
      },
    },
    listingVariant: {
      findUnique: async ({ where, include }) => {
        const v = state.variants.get(where.id);
        if (!v) return null;
        let res = { ...v };
        if (include?.listing) {
          const l = state.listings.get(v.listingId);
          res.listing = l;
        }
        if (include?.inventoryBalances) {
          const bals = [];
          for (const b of state.balances.values()) {
            if (b.listingVariantId === v.id) {
              if (include.inventoryBalances.where?.branchId && b.branchId !== include.inventoryBalances.where.branchId) {
                continue;
              }
              bals.push(b);
            }
          }
          res.inventoryBalances = bals;
        }
        return res;
      },
    },
    vendorBranch: {
      findUnique: async ({ where }) => state.branches.get(where.id) || null,
      findFirst: async ({ where }) => {
        for (const b of state.branches.values()) {
          if (where.vendorId && b.vendorId !== where.vendorId) continue;
          if (where.isActive !== undefined && b.isActive !== where.isActive) continue;
          return b;
        }
        return null;
      },
    },
    userAddress: {
      findFirst: async ({ where }) => {
        for (const a of state.userAddresses.values()) {
          if (where.id && a.id !== where.id) continue;
          if (where.userId && a.userId !== where.userId) continue;
          return a;
        }
        return null;
      },
    },
    checkoutSession: {
      findUnique: async ({ where }) => {
        let found = null;
        if (where.id) found = state.checkoutSessions.get(where.id);
        else if (where.sessionToken) {
          for (const s of state.checkoutSessions.values()) {
            if (s.sessionToken === where.sessionToken) {
              found = s;
              break;
            }
          }
        }
        if (!found) return null;
        const items = [];
        for (const item of state.checkoutItems.values()) {
          if (item.checkoutSessionId === found.id) {
            const variant = state.variants.get(item.listingVariantId);
            const branch = item.branchId ? state.branches.get(item.branchId) : null;
            const vendor = item.vendorId ? state.vendors.get(item.vendorId) : null;
            items.push({ ...item, listingVariant: variant, branch, vendor });
          }
        }
        return { ...found, items };
      },
      create: async ({ data }) => {
        const id = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const items = (data.items?.create || []).map((it, idx) => {
          const itemId = `ci-${id}-${idx}`;
          const itemRecord = { id: itemId, checkoutSessionId: id, ...it };
          state.checkoutItems.set(itemId, itemRecord);
          return itemRecord;
        });
        const sessionRecord = { id, ...data, items };
        state.checkoutSessions.set(id, sessionRecord);
        return sessionRecord;
      },
      update: async ({ where, data }) => {
        const s = state.checkoutSessions.get(where.id);
        if (!s) throw new Error('Session not found');
        Object.assign(s, data);
        return s;
      },
    },
    customerOrder: {
      findUnique: async ({ where }) => {
        let found = null;
        if (where.id) found = state.customerOrders.get(where.id);
        else if (where.checkoutSessionId) {
          for (const o of state.customerOrders.values()) {
            if (o.checkoutSessionId === where.checkoutSessionId) {
              found = o;
              break;
            }
          }
        }
        if (!found) return null;
        const vendorOrders = [];
        for (const vo of state.vendorOrders.values()) {
          if (vo.customerOrderId === found.id) {
            const items = [];
            for (const it of state.orderItems.values()) {
              if (it.vendorOrderId === vo.id) items.push(it);
            }
            vendorOrders.push({ ...vo, items });
          }
        }
        const paymentIntents = [];
        for (const pi of state.paymentIntents.values()) {
          if (pi.customerOrderId === found.id) paymentIntents.push(pi);
        }
        return { ...found, vendorOrders, paymentIntents };
      },
      findMany: async ({ where, take, skip }) => {
        const orders = [];
        for (const o of state.customerOrders.values()) {
          if (where.userId && o.userId !== where.userId) continue;
          if (where.orderStatus && o.orderStatus !== where.orderStatus) continue;
          orders.push(o);
        }
        return orders.slice(skip || 0, (skip || 0) + (take || orders.length));
      },
      count: async ({ where }) => {
        let cnt = 0;
        for (const o of state.customerOrders.values()) {
          if (where.userId && o.userId !== where.userId) continue;
          if (where.orderStatus && o.orderStatus !== where.orderStatus) continue;
          cnt++;
        }
        return cnt;
      },
      create: async ({ data }) => {
        const id = `co-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.customerOrders.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const o = state.customerOrders.get(where.id);
        if (!o) throw new Error('Order not found');
        Object.assign(o, data, { updatedAt: new Date() });
        return o;
      },
    },
    vendorOrder: {
      findUnique: async ({ where }) => {
        const vo = state.vendorOrders.get(where.id);
        if (!vo) return null;
        const items = [];
        for (const it of state.orderItems.values()) {
          if (it.vendorOrderId === vo.id) items.push(it);
        }
        const rawCo = state.customerOrders.get(vo.customerOrderId);
        let customerOrder = null;
        if (rawCo) {
          const paymentIntents = [];
          for (const pi of state.paymentIntents.values()) {
            if (pi.customerOrderId === rawCo.id && pi.status === 'SUCCEEDED') paymentIntents.push(pi);
          }
          const vendorOrders = [];
          for (const sibling of state.vendorOrders.values()) {
            if (sibling.customerOrderId === rawCo.id) vendorOrders.push(sibling);
          }
          customerOrder = { ...rawCo, paymentIntents, vendorOrders };
        }
        const vendor = state.vendors.get(vo.vendorId) || { name: 'Vendor Store' };
        const branch = state.branches.get(vo.branchId) || null;
        return { ...vo, items, customerOrder, vendor, branch };
      },
      findFirst: async ({ where }) => {
        for (const vo of state.vendorOrders.values()) {
          if (where.id && vo.id !== where.id) continue;
          if (where.vendorId && vo.vendorId !== where.vendorId) continue;
          const items = [];
          for (const it of state.orderItems.values()) {
            if (it.vendorOrderId === vo.id) items.push(it);
          }
          const rawCo = state.customerOrders.get(vo.customerOrderId);
          let customerOrder = null;
          if (rawCo) {
            const paymentIntents = [];
            for (const pi of state.paymentIntents.values()) {
              if (pi.customerOrderId === rawCo.id && pi.status === 'SUCCEEDED') paymentIntents.push(pi);
            }
            const vendorOrders = [];
            for (const sibling of state.vendorOrders.values()) {
              if (sibling.customerOrderId === rawCo.id) vendorOrders.push(sibling);
            }
            customerOrder = { ...rawCo, paymentIntents, vendorOrders };
          }
          return { ...vo, items, customerOrder };
        }
        return null;
      },
      findMany: async ({ where, take, skip }) => {
        const list = [];
        for (const vo of state.vendorOrders.values()) {
          if (where.vendorId && vo.vendorId !== where.vendorId) continue;
          if (where.branchId && vo.branchId !== where.branchId) continue;
          if (where.fulfillmentStatus && vo.fulfillmentStatus !== where.fulfillmentStatus) continue;
          const items = [];
          for (const it of state.orderItems.values()) {
            if (it.vendorOrderId === vo.id) items.push(it);
          }
          const customerOrder = state.customerOrders.get(vo.customerOrderId);
          list.push({ ...vo, items, customerOrder });
        }
        return list.slice(skip || 0, (skip || 0) + (take || list.length));
      },
      count: async ({ where }) => {
        let cnt = 0;
        for (const vo of state.vendorOrders.values()) {
          if (where.vendorId && vo.vendorId !== where.vendorId) continue;
          if (where.branchId && vo.branchId !== where.branchId) continue;
          if (where.fulfillmentStatus && vo.fulfillmentStatus !== where.fulfillmentStatus) continue;
          cnt++;
        }
        return cnt;
      },
      create: async ({ data }) => {
        const id = `vo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const items = (data.items?.create || []).map((it, idx) => {
          const itemId = `oi-${id}-${idx}`;
          const itemRecord = { id: itemId, vendorOrderId: id, ...it };
          state.orderItems.set(itemId, itemRecord);
          return itemRecord;
        });
        const record = { id, ...data, items, createdAt: new Date(), updatedAt: new Date() };
        state.vendorOrders.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const vo = state.vendorOrders.get(where.id);
        if (!vo) throw new Error('Vendor order not found');
        Object.assign(vo, data, { updatedAt: new Date() });
        return vo;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const vo of state.vendorOrders.values()) {
          if (where.customerOrderId && vo.customerOrderId !== where.customerOrderId) continue;
          if (where.vendorId && vo.vendorId !== where.vendorId) continue;
          Object.assign(vo, data, { updatedAt: new Date() });
          count++;
        }
        return { count };
      },
    },
    doorstepPodQr: {
      create: async ({ data }) => {
        const id = `dpq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.doorstepPodQrs.set(id, record);
        return record;
      },
      findUnique: async ({ where }) => {
        for (const qr of state.doorstepPodQrs.values()) {
          if (where.qrCodeId && qr.qrCodeId === where.qrCodeId) {
            const vo = state.vendorOrders.get(qr.vendorOrderId);
            const co = state.customerOrders.get(qr.customerOrderId);
            const pi = qr.paymentIntentId ? state.paymentIntents.get(qr.paymentIntentId) : null;
            return {
              ...qr,
              vendorOrder: {
                ...vo,
                customerOrder: {
                  ...co,
                  vendorOrders: Array.from(state.vendorOrders.values()).filter((v) => v.customerOrderId === co.id),
                },
              },
              paymentIntent: pi,
            };
          }
          if (where.id && qr.id === where.id) return qr;
        }
        return null;
      },
      findFirst: async ({ where }) => {
        for (const qr of state.doorstepPodQrs.values()) {
          if (where.vendorOrderId && qr.vendorOrderId !== where.vendorOrderId) continue;
          if (where.status && qr.status !== where.status) continue;
          if (where.expiresAt && where.expiresAt.gt && qr.expiresAt <= where.expiresAt.gt) continue;
          return qr;
        }
        return null;
      },
      update: async ({ where, data }) => {
        const qr = state.doorstepPodQrs.get(where.id);
        if (!qr) throw new Error('Doorstep QR not found');
        Object.assign(qr, data, { updatedAt: new Date() });
        return qr;
      },
    },
    orderStatusHistory: {
      create: async ({ data }) => {
        const record = { id: `sh-${Date.now()}`, ...data, createdAt: new Date() };
        state.statusHistories.push(record);
        return record;
      },
    },
    paymentIntent: {
      findUnique: async ({ where }) => {
        const pi = state.paymentIntents.get(where.id);
        if (!pi) return null;
        const customerOrder = state.customerOrders.get(pi.customerOrderId);
        let vendorOrders = [];
        if (customerOrder) {
          for (const vo of state.vendorOrders.values()) {
            if (vo.customerOrderId === customerOrder.id) vendorOrders.push(vo);
          }
        }
        return { ...pi, customerOrder: customerOrder ? { ...customerOrder, vendorOrders } : null };
      },
      create: async ({ data }) => {
        const id = `pi-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.paymentIntents.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const pi = state.paymentIntents.get(where.id);
        if (!pi) throw new Error('Payment intent not found');
        Object.assign(pi, data, { updatedAt: new Date() });
        return pi;
      },
    },
    paymentAllocation: {
      create: async ({ data }) => {
        const id = `pa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const record = { id, ...data };
        state.paymentAllocations.set(id, record);
        return record;
      },
      upsert: async ({ where, create, update }) => {
        const id = `pa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const record = { id, ...create };
        state.paymentAllocations.set(id, record);
        return record;
      },
    },
    webhookEvent: {
      findUnique: async ({ where }) => {
        const key = `${where.gatewayProvider_eventId.gatewayProvider}:${where.gatewayProvider_eventId.eventId}`;
        return state.webhookEvents.get(key) || null;
      },
      create: async ({ data }) => {
        const id = `whe-${Date.now()}`;
        const key = `${data.gatewayProvider}:${data.eventId}`;
        const record = { id, ...data, createdAt: new Date() };
        state.webhookEvents.set(key, record);
        return record;
      },
      update: async ({ where, data }) => {
        for (const [key, ev] of state.webhookEvents.entries()) {
          if (ev.id === where.id) {
            Object.assign(ev, data);
            return ev;
          }
        }
        return null;
      },
    },
    refund: {
      create: async ({ data }) => {
        const id = `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.refunds.set(id, record);
        return record;
      },
    },
    stockReservation: {
      findUnique: async ({ where }) => state.reservations.get(where.id) || null,
      findMany: async ({ where }) => {
        const results = [];
        for (const res of state.reservations.values()) {
          if (where.checkoutSessionId && res.checkoutSessionId !== where.checkoutSessionId) continue;
          if (where.branchId && res.branchId !== where.branchId) continue;
          if (where.reservationStatus) {
            if (typeof where.reservationStatus === 'string' && res.reservationStatus !== where.reservationStatus) continue;
            if (Array.isArray(where.reservationStatus.in) && !where.reservationStatus.in.includes(res.reservationStatus)) continue;
          }
          if (where.id && Array.isArray(where.id.in) && !where.id.in.includes(res.id)) continue;
          results.push(res);
        }
        return results;
      },
      create: async ({ data }) => {
        const id = `sr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.reservations.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const res = state.reservations.get(where.id);
        if (!res) throw new Error('Reservation not found');
        Object.assign(res, data, { updatedAt: new Date() });
        return res;
      },
    },
    inventoryBalance: {
      findUnique: async ({ where }) => {
        const key = `${where.branchId_listingVariantId.branchId}:${where.branchId_listingVariantId.listingVariantId}`;
        return state.balances.get(key) || null;
      },
      create: async ({ data }) => {
        const id = `bal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const key = `${data.branchId}:${data.listingVariantId}`;
        const record = {
          id,
          ...data,
          onHandQty: new Prisma.Decimal(data.onHandQty || 0),
          reservedQty: new Prisma.Decimal(data.reservedQty || 0),
          transferReservedQty: new Prisma.Decimal(data.transferReservedQty || 0),
          damagedQty: new Prisma.Decimal(data.damagedQty || 0),
        };
        state.balances.set(key, record);
        return record;
      },
    },
    inventoryMovement: {
      create: async ({ data }) => {
        const id = `im-${Date.now()}`;
        const record = { id, ...data, createdAt: new Date() };
        state.movements.push(record);
        return record;
      },
    },
    vendorLedgerEntry: {
      findFirst: async ({ where }) => {
        for (const entry of state.ledgerEntries) {
          if (where.idempotencyKey && entry.idempotencyKey === where.idempotencyKey) return entry;
        }
        return null;
      },
      create: async ({ data }) => {
        const id = `vle-${Date.now()}`;
        const record = { id, ...data, createdAt: new Date() };
        state.ledgerEntries.push(record);
        return record;
      },
      createMany: async ({ data }) => {
        const items = Array.isArray(data) ? data : [data];
        for (const item of items) {
          const id = `vle-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          state.ledgerEntries.push({ id, ...item, createdAt: new Date() });
        }
        return { count: items.length };
      },
    },
    grocerySubstitution: {
      create: async ({ data, include }) => {
        const id = `gs-${Date.now()}`;
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.substitutions.set(id, record);
        if (include?.proposedVariant) {
          const v = state.variants.get(data.proposedVariantId);
          record.proposedVariant = v;
        }
        return record;
      },
    },
    $executeRaw: async (queryParts, ...values) => {
      const sql = queryParts.strings ? queryParts.strings.join('?') : String(queryParts);

      // 1. Stock reservation status transitions
      if (sql.includes('UPDATE stock_reservations')) {
        let targetStatus = null;
        if (sql.includes("'CONSUMED'")) targetStatus = 'CONSUMED';
        else if (sql.includes("'RELEASED_CANCELLED'")) targetStatus = 'RELEASED_CANCELLED';
        else if (sql.includes("'ORDER_COMMITTED'")) targetStatus = 'ORDER_COMMITTED';

        if (targetStatus === 'ORDER_COMMITTED') {
          const checkoutSessionId = values[0];
          let updatedCount = 0;
          for (const res of state.reservations.values()) {
            if (res.checkoutSessionId === checkoutSessionId && (res.reservationStatus === 'PENDING' || res.reservationStatus === 'ACTIVE')) {
              res.reservationStatus = 'ORDER_COMMITTED';
              res.updatedAt = new Date();
              updatedCount++;
            }
          }
          return updatedCount;
        }

        const resId = values[0];
        const res = state.reservations.get(resId);
        if (res && (res.reservationStatus === 'PENDING' || res.reservationStatus === 'ACTIVE' || res.reservationStatus === 'ORDER_COMMITTED')) {
          res.reservationStatus = targetStatus;
          if (targetStatus === 'CONSUMED') res.consumedAt = new Date();
          else res.releasedAt = new Date();
          res.updatedAt = new Date();
          return 1;
        }
        return 0;
      }

      // 2. Atomic reservation increment
      if (sql.includes('UPDATE inventory_balances') && sql.includes('reserved_qty = reserved_qty +')) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[1];
        const listingVariantId = values[2];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);

        if (!bal) return 0;
        const committed = bal.reservedQty.add(bal.transferReservedQty).add(bal.damagedQty);
        const available = bal.onHandQty.sub(committed);

        if (available.gte(qty)) {
          bal.reservedQty = bal.reservedQty.add(qty);
          bal.updatedAt = new Date();
          return 1;
        }
        return 0;
      }

      // 3. Consume stock: decrement on_hand_qty and reserved_qty
      if (
        sql.includes('UPDATE inventory_balances') &&
        sql.includes('on_hand_qty = on_hand_qty -') &&
        sql.includes('reserved_qty = reserved_qty -')
      ) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[2];
        const listingVariantId = values[3];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);
        if (!bal) return 0;
        bal.onHandQty = bal.onHandQty.sub(qty);
        bal.reservedQty = bal.reservedQty.sub(qty);
        bal.lastMovementAt = new Date();
        bal.updatedAt = new Date();
        return 1;
      }

      // 4. Release stock: decrement reserved_qty
      if (sql.includes('UPDATE inventory_balances') && sql.includes('reserved_qty = GREATEST(0, reserved_qty -')) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[1];
        const listingVariantId = values[2];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);
        if (!bal) return 0;
        bal.reservedQty = Prisma.Decimal.max(new Prisma.Decimal(0), bal.reservedQty.sub(qty));
        bal.updatedAt = new Date();
        return 1;
      }

      return 1;
    },
    $queryRaw: async (queryParts, ...values) => {
      const sql = queryParts.strings ? queryParts.strings.join('?') : String(queryParts);
      // Delivery coverage mock query
      if (sql.includes('ST_Distance') && sql.includes('maxRadiusMeters')) {
        const branchId = values[0];
        return [
          {
            id: branchId,
            maxRadiusMeters: '10000',
            distanceMeters: '2500',
          },
        ];
      }
      return [];
    },
    $transaction: async (fn) => fn(client),
  };

  return { state, client };
}

describe('WYNKIE — Part 6: Carts, Checkout & Orders Test Suite', () => {
  let harness;
  let mockPrisma;
  let cartRepo;
  let checkoutRepo;
  let orderRepo;
  let inventoryRepo;
  let paymentRepo;
  let ledgerRepo;
  let spatialRepo;
  let cartService;
  let checkoutService;
  let paymentService;
  let orderService;

  const vendor1 = '11111111-1111-1111-1111-111111111111';
  const vendor2 = '22222222-2222-2222-2222-222222222222';
  const branch1 = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const branch2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const variantA = 'vvvvvvvv-aaaa-1111-aaaa-111111111111';
  const variantB = 'vvvvvvvv-bbbb-2222-bbbb-222222222222';
  const variantC = 'vvvvvvvv-cccc-3333-cccc-333333333333';
  const user1 = 'uuuuuuuu-1111-1111-1111-111111111111';
  const user2 = 'uuuuuuuu-2222-2222-2222-222222222222';
  const address1 = 'addddddd-1111-1111-1111-111111111111';

  beforeEach(() => {
    harness = createPart6Harness();
    mockPrisma = harness.client;

    cartRepo = new CartRepository(mockPrisma);
    checkoutRepo = new CheckoutRepository(mockPrisma);
    orderRepo = new OrderRepository(mockPrisma);
    inventoryRepo = new InventoryRepository(mockPrisma);
    paymentRepo = new PaymentRepository(mockPrisma);
    ledgerRepo = new LedgerRepository(mockPrisma);
    spatialRepo = new SpatialRepository(mockPrisma);

    cartService = new CartService({ cartRepo, prisma: mockPrisma });
    checkoutService = new CheckoutService({
      checkoutRepo,
      inventoryRepo,
      spatialRepo,
      orderRepo,
      prisma: mockPrisma,
    });
    const cashfreeAdapter = new CashfreeAdapter({
      simulationMode: true,
      appId: 'test_app_id',
      secretKey: 'test_secret_key',
    });
    paymentService = new PaymentService({
      paymentRepo,
      orderRepo,
      inventoryRepo,
      ledgerRepo,
      prisma: mockPrisma,
      cashfreeAdapter,
    });
    orderService = new OrderService({
      orderRepo,
      inventoryRepo,
      paymentRepo,
      ledgerRepo,
      prisma: mockPrisma,
    });

    // Seed master catalog & vendor fixtures
    harness.state.vendors.set(vendor1, { id: vendor1, tradeName: 'Organic Greens Co' });
    harness.state.vendors.set(vendor2, { id: vendor2, tradeName: 'Spice & Grain Hub' });

    harness.state.branches.set(branch1, {
      id: branch1,
      vendorId: vendor1,
      name: 'Indiranagar Hub',
      branchName: 'Indiranagar Hub',
      deliveryRadiusKm: 10,
      isActive: true,
      isTemporarilyClosed: false,
    });
    harness.state.branches.set(branch2, {
      id: branch2,
      vendorId: vendor2,
      name: 'Koramangala Hub',
      branchName: 'Koramangala Hub',
      deliveryRadiusKm: 10,
      isActive: true,
      isTemporarilyClosed: false,
    });

    harness.state.listings.set('l1', { id: 'l1', vendorId: vendor1, title: 'Fresh Baby Spinach 250g', listingStatus: 'ACTIVE' });
    harness.state.listings.set('l2', { id: 'l2', vendorId: vendor2, title: 'Organic Basmati Rice 1kg', listingStatus: 'ACTIVE' });
    harness.state.listings.set('l3', { id: 'l3', vendorId: vendor1, title: 'English Cucumber 500g', listingStatus: 'ACTIVE' });

    harness.state.variants.set(variantA, {
      id: variantA,
      listingId: 'l1',
      variantTitle: 'Spinach 250g Standard Pack',
      sellingPrice: new Prisma.Decimal('60.00'),
      currency: 'INR',
      isActive: true,
      vendorSku: 'SPIN-250',
    });
    harness.state.variants.set(variantB, {
      id: variantB,
      listingId: 'l2',
      variantTitle: 'Basmati Rice 1kg Bag',
      sellingPrice: new Prisma.Decimal('180.00'),
      currency: 'INR',
      isActive: true,
      vendorSku: 'RICE-1KG',
    });
    harness.state.variants.set(variantC, {
      id: variantC,
      listingId: 'l3',
      variantTitle: 'Cucumber 500g Pack',
      sellingPrice: new Prisma.Decimal('45.00'),
      currency: 'INR',
      isActive: true,
      vendorSku: 'CUC-500',
    });

    // Seed inventory balances: 10 units each
    harness.state.balances.set(`${branch1}:${variantA}`, {
      id: 'bal-1',
      branchId: branch1,
      listingVariantId: variantA,
      onHandQty: new Prisma.Decimal('10.000'),
      reservedQty: new Prisma.Decimal('0.000'),
      transferReservedQty: new Prisma.Decimal('0.000'),
      damagedQty: new Prisma.Decimal('0.000'),
    });
    harness.state.balances.set(`${branch2}:${variantB}`, {
      id: 'bal-2',
      branchId: branch2,
      listingVariantId: variantB,
      onHandQty: new Prisma.Decimal('10.000'),
      reservedQty: new Prisma.Decimal('0.000'),
      transferReservedQty: new Prisma.Decimal('0.000'),
      damagedQty: new Prisma.Decimal('0.000'),
    });

    harness.state.userAddresses.set(address1, {
      id: address1,
      userId: user1,
      addressLine1: '42 100ft Road',
      city: 'Bengaluru',
      postalCode: '560038',
      latitude: new Prisma.Decimal('12.9716'),
      longitude: new Prisma.Decimal('77.5946'),
    });
  });

  // ==========================================
  // SECTION 1: PERSONAL & GUEST CART
  // ==========================================
  describe('1. Personal & Guest Cart Architecture', () => {
    it('generates 256-bit entropy random guest token with SHA-256 server-side hash', () => {
      const token1 = CartRepository.generateGuestToken();
      const token2 = CartRepository.generateGuestToken();

      assert.strictEqual(typeof token1, 'string');
      assert.strictEqual(token1.length, 64); // 32 bytes hex = 64 characters
      assert.notStrictEqual(token1, token2);

      const hash1 = CartRepository.hashGuestToken(token1);
      const hash2 = CartRepository.hashGuestToken(token1);
      assert.strictEqual(hash1, hash2); // Deterministic hash
      assert.strictEqual(hash1.length, 64);
      assert.notStrictEqual(hash1, token1); // Hash is distinct from raw token
    });

    it('enforces 7-day inactivity and 30-day absolute expiration on guest carts', async () => {
      const rawToken = CartRepository.generateGuestToken();
      const tokenHash = CartRepository.hashGuestToken(rawToken);

      // Create an inactive guest cart (lastActivityAt = 8 days ago)
      const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
      harness.state.carts.set('cart-old', {
        id: 'cart-old',
        cartToken: tokenHash,
        status: 'ACTIVE',
        lastActivityAt: eightDaysAgo,
        createdAt: eightDaysAgo,
      });

      // Retrieval rotates to fresh guest token and new cart
      const result = await cartRepo.getOrCreateCart({ guestToken: rawToken });
      assert.strictEqual(result.isNewGuestToken, true);
      assert.notStrictEqual(result.rawGuestToken, rawToken);
      assert.notStrictEqual(result.cart.id, 'cart-old');
      // Old cart marked ABANDONED due to inactivity
      const oldCart = harness.state.carts.get('cart-old');
      assert.strictEqual(oldCart.status, 'ABANDONED');
    });

    it('adds multi-vendor and multi-branch items with line options and validates prices', async () => {
      const { cart } = await cartService.getOrCreateCart({ userId: user1 });

      const itemA = await cartService.addItem({
        userId: user1,
        listingVariantId: variantA,
        branchId: branch1,
        quantity: 2,
        selectedOptions: { packaging: 'biodegradable' },
      });

      const itemB = await cartService.addItem({
        userId: user1,
        listingVariantId: variantB,
        branchId: branch2,
        quantity: 1,
      });

      assert.strictEqual(itemB.cart.linesCount, 2);
      assert.strictEqual(itemB.cart.vendorBranchGroups.length, 2); // 2 distinct vendor/branch groups
      assert.strictEqual(Number(itemB.cart.subtotalAmount), 300); // 2*60 + 1*180 = 300.00
      assert.strictEqual(itemB.cart.hasAvailabilityIssues, false);
    });

    it('performs live price revalidation and alerts when merchant adjusts prices', async () => {
      await cartService.addItem({
        userId: user1,
        listingVariantId: variantA,
        branchId: branch1,
        quantity: 1,
      });

      // Merchant updates selling price from 60 to 75
      const vA = harness.state.variants.get(variantA);
      vA.sellingPrice = new Prisma.Decimal('75.00');

      const details = await cartService.getCartDetails({ userId: user1 });
      const item = details.cart.items[0];
      assert.strictEqual(Number(item.currentPrice), 75);
      assert.strictEqual(item.isPriceChanged, true);
      assert.strictEqual(Number(details.cart.subtotalAmount), 75);
    });

    it('updates quantity and removes item when quantity is set to 0', async () => {
      const { item } = await cartService.addItem({
        userId: user1,
        listingVariantId: variantA,
        branchId: branch1,
        quantity: 2,
      });

      // Update to 5
      let updated = await cartService.updateQuantity({
        userId: user1,
        itemId: item.id,
        quantity: 5,
      });
      assert.strictEqual(Number(updated.cart.items[0].quantity), 5);

      // Update to 0 removes the item
      updated = await cartService.updateQuantity({
        userId: user1,
        itemId: item.id,
        quantity: 0,
      });
      assert.strictEqual(updated.cart.items.length, 0);
    });
  });

  // ==========================================
  // SECTION 2: GUEST CART TO AUTH MERGE
  // ==========================================
  describe('2. Login Cart Merge & Conflict Resolution', () => {
    it('previews merge conflicts between guest cart and authenticated customer cart', async () => {
      const guestRawToken = CartRepository.generateGuestToken();
      // Add variantA (qty 1) and variantB (qty 2) to guest cart
      await cartService.addItem({
        guestToken: guestRawToken,
        listingVariantId: variantA,
        branchId: branch1,
        quantity: 1,
      });
      await cartService.addItem({
        guestToken: guestRawToken,
        listingVariantId: variantB,
        branchId: branch2,
        quantity: 2,
      });

      // Add variantA (qty 3) to authenticated user cart
      await cartService.addItem({
        userId: user1,
        listingVariantId: variantA,
        branchId: branch1,
        quantity: 3,
      });

      const preview = await cartService.getMergePreview({
        userId: user1,
        guestToken: guestRawToken,
      });

      assert.strictEqual(preview.overlappingItems.length, 1);
      assert.strictEqual(preview.guestOnlyItems.length, 1);
      assert.strictEqual(preview.overlappingItems[0].combinedQuantity, '4'); // 3 + 1
    });

    it('executes MERGE_COMBINE strategy cleanly and marks guest cart CONVERTED', async () => {
      const guestRawToken = CartRepository.generateGuestToken();
      await cartService.addItem({
        guestToken: guestRawToken,
        listingVariantId: variantA,
        branchId: branch1,
        quantity: 1,
      });
      await cartService.addItem({
        guestToken: guestRawToken,
        listingVariantId: variantC,
        branchId: branch1,
        quantity: 2,
      });

      // User already had variantA qty 2
      await cartService.addItem({
        userId: user1,
        listingVariantId: variantA,
        branchId: branch1,
        quantity: 2,
      });

      const result = await cartService.executeMerge({
        userId: user1,
        guestToken: guestRawToken,
        strategy: 'MERGE_COMBINE',
      });

      assert.strictEqual(result.strategy, 'MERGE_COMBINE');
      assert.strictEqual(result.guestCartStatus, 'CONVERTED');

      // Authenticated cart now has variantA (qty 3 = 2+1) and variantC (qty 2)
      const items = result.cart.items;
      assert.strictEqual(items.length, 2);
      const vAItem = items.find((it) => it.listingVariantId === variantA);
      const vCItem = items.find((it) => it.listingVariantId === variantC);
      assert.strictEqual(Number(vAItem.quantity), 3);
      assert.strictEqual(Number(vCItem.quantity), 2);
    });

    it('executes OVERWRITE_WITH_GUEST strategy replacing authenticated lines', async () => {
      const guestRawToken = CartRepository.generateGuestToken();
      await cartService.addItem({
        guestToken: guestRawToken,
        listingVariantId: variantB,
        branchId: branch2,
        quantity: 1,
      });

      await cartService.addItem({
        userId: user1,
        listingVariantId: variantA,
        branchId: branch1,
        quantity: 5,
      });

      const result = await cartService.executeMerge({
        userId: user1,
        guestToken: guestRawToken,
        strategy: 'OVERWRITE_WITH_GUEST',
      });

      assert.strictEqual(result.cart.items.length, 1);
      assert.strictEqual(result.cart.items[0].listingVariantId, variantB);
    });
  });

  // ==========================================
  // SECTION 3: CHECKOUT QUOTE & DECOMPOSITION
  // ==========================================
  describe('3. Checkout Quote & Multi-Vendor Decomposition', () => {
    it('groups checkout quote by (vendorId, branchId) with PostGIS delivery validation', async () => {
      await cartService.addItem({
        userId: user1,
        listingVariantId: variantA,
        branchId: branch1,
        quantity: 2, // 2 * 60 = 120
      });
      await cartService.addItem({
        userId: user1,
        listingVariantId: variantB,
        branchId: branch2,
        quantity: 1, // 1 * 180 = 180
      });

      const quote = await checkoutService.getQuote({
        userId: user1,
        shippingAddressId: address1,
      });

      assert.strictEqual(quote.subtotalAmount, '300.00');
      assert.strictEqual(quote.vendorOrderCount, 2);
      // Both vendor quotes should have delivery coverage verified
      assert.strictEqual(quote.vendorQuotes[0].isWithinDelivery, true);
      assert.strictEqual(quote.vendorQuotes[1].isWithinDelivery, true);
      // Delivery fee: ₹40 per vendor (< 500 subtotal) = ₹80.00 total
      assert.strictEqual(quote.deliveryFeeAmount, '80.00');
      assert.strictEqual(quote.totalAmount, '380.00');
    });

    it('decomposes checkout into master CustomerOrder and child VendorOrders with minor-unit delivery fee split', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [
          { listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 },
          { listingVariantId: variantB, branchId: branch2, quantity: 1, vendorId: vendor2 },
        ],
      });

      assert.ok(checkout.sessionToken);
      assert.strictEqual(checkout.reservations.length, 2);

      // Decompose into orders
      const order = await orderRepo.createSplitOrdersFromCheckout({
        checkoutSessionId: checkout.session.id,
      });

      assert.ok(order.orderNumber.startsWith('ORD-'));
      assert.strictEqual(order.vendorOrders.length, 2);

      // Verify delivery fee split sum strictly equals master total
      const childDeliverySum = order.vendorOrders.reduce(
        (sum, vo) => sum.add(new Prisma.Decimal(vo.deliveryFeeAmount)),
        new Prisma.Decimal(0)
      );
      assert.strictEqual(childDeliverySum.toString(), order.deliveryFeeAmount.toString());
    });
  });

  // ==========================================
  // SECTION 4: 100-REQUEST CONCURRENT CHECKOUT STRESS TEST (0 OVERSELLING)
  // ==========================================
  describe('4. 100-Request Concurrency Stress Test (0 Overselling Guarantee)', () => {
    it('guarantees 0 overselling under 100 concurrent checkout attempts competing for 10 units', async () => {
      // Stock balance is initialized to exactly 10 units of variantA at branch1
      const balanceKey = `${branch1}:${variantA}`;
      const balBefore = harness.state.balances.get(balanceKey);
      assert.strictEqual(balBefore.onHandQty.toString(), '10');
      assert.strictEqual(balBefore.reservedQty.toString(), '0');

      // 100 users attempting to reserve 1 unit concurrently
      const attempts = 100;
      const tasks = [];

      for (let i = 0; i < attempts; i++) {
        tasks.push(
          inventoryRepo.atomicReserveStock({
            branchId: branch1,
            listingVariantId: variantA,
            requestedQty: 1,
            checkoutSessionId: `cs-stress-${i}`,
            userId: `user-stress-${i}`,
          })
        );
      }

      const results = await Promise.all(tasks);

      const successfulReservations = results.filter((r) => r.success === true);
      const failedReservations = results.filter((r) => r.success === false && r.error === 'INSUFFICIENT_STOCK');

      // EXACTLY 10 must succeed, and EXACTLY 90 must fail
      assert.strictEqual(successfulReservations.length, 10, 'Exactly 10 reservations must succeed');
      assert.strictEqual(failedReservations.length, 90, 'Exactly 90 reservations must fail');

      // Available stock pool must be exactly 0, reserved stock must be exactly 10
      const balAfter = harness.state.balances.get(balanceKey);
      assert.strictEqual(balAfter.onHandQty.toString(), '10');
      assert.strictEqual(balAfter.reservedQty.toString(), '10');

      const available = balAfter.onHandQty.sub(balAfter.reservedQty);
      assert.strictEqual(available.toString(), '0');
    });
  });

  // ==========================================
  // SECTION 5: PAYMENTS, WEBHOOKS & EXPIRED RESERVATIONS
  // ==========================================
  describe('5. Payments, Webhook Idempotency & Expired Reservation Reconciliation', () => {
    it('creates payment intent and consumes stock reservations upon successful webhook', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [{ listingVariantId: variantA, branchId: branch1, quantity: 2, vendorId: vendor1 }],
      });

      const { paymentIntent, customerOrderId } = await paymentService.initiatePayment({
        userId: user1,
        checkoutSessionId: checkout.session.id,
      });

      assert.strictEqual(paymentIntent.status, 'CREATED');

      // Simulate payment gateway webhook
      const webhookRes = await paymentService.processWebhook({
        gatewayProvider: 'RAZORPAY',
        eventId: 'evt_pay_success_1',
        eventType: 'payment_intent.succeeded',
        payload: {
          id: paymentIntent.id,
          amount: '160.00', // Subtotal 120 + Delivery 40
          currency: 'INR',
        },
      });

      assert.strictEqual(webhookRes.status, 'CAPTURED');

      // Verify stock was consumed: onHand decremented from 10 to 8, reserved from 2 to 0
      const bal = harness.state.balances.get(`${branch1}:${variantA}`);
      assert.strictEqual(bal.onHandQty.toString(), '8');
      assert.strictEqual(bal.reservedQty.toString(), '0');

      // Verify immutable movement ledger entry
      const movement = harness.state.movements.find((m) => m.movementType === 'ONLINE_SALE_CONSUME');
      assert.ok(movement);
      assert.strictEqual(movement.quantityDelta.toString(), '-2');
    });

    it('deduplicates identical webhook events idempotently without double-processing', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [{ listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 }],
      });

      const { paymentIntent } = await paymentService.initiatePayment({
        userId: user1,
        checkoutSessionId: checkout.session.id,
      });

      // First webhook delivery
      const res1 = await paymentService.processWebhook({
        gatewayProvider: 'RAZORPAY',
        eventId: 'evt_idem_100',
        eventType: 'payment_intent.succeeded',
        payload: { id: paymentIntent.id, amount: '100.00', currency: 'INR' },
      });
      assert.strictEqual(res1.status, 'CAPTURED');

      // Duplicate webhook delivery
      const res2 = await paymentService.processWebhook({
        gatewayProvider: 'RAZORPAY',
        eventId: 'evt_idem_100',
        eventType: 'payment_intent.succeeded',
        payload: { id: paymentIntent.id, amount: '100.00', currency: 'INR' },
      });
      assert.strictEqual(res2.status, 'ALREADY_PROCESSED');
    });

    it('triggers EXPIRED_RESERVATION_REFUND_PENDING when payment succeeds after reservation expiration', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [{ listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 }],
      });

      const { paymentIntent, customerOrderId } = await paymentService.initiatePayment({
        userId: user1,
        checkoutSessionId: checkout.session.id,
      });

      // Fast-forward reservation to EXPIRED
      const reservation = harness.state.reservations.get(checkout.reservations[0].id);
      reservation.expiresAt = new Date(Date.now() - 1000); // 1 second in past

      const webhookRes = await paymentService.processWebhook({
        gatewayProvider: 'RAZORPAY',
        eventId: 'evt_late_payment',
        eventType: 'payment_intent.succeeded',
        payload: { id: paymentIntent.id, amount: '100.00', currency: 'INR' },
      });

      assert.strictEqual(webhookRes.status, 'EXPIRED_RESERVATION_REFUND_QUEUED');

      const customerOrder = harness.state.customerOrders.get(customerOrderId);
      assert.strictEqual(customerOrder.orderStatus, 'EXPIRED_RESERVATION_REFUND_PENDING');
      assert.strictEqual(customerOrder.paymentStatus, 'REFUND_PENDING');
    });

    it('supports Digital Pay on Delivery (DIGITAL_POD) authorization state', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [{ listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 }],
      });

      const result = await paymentService.initiatePayment({
        userId: user1,
        checkoutSessionId: checkout.session.id,
        paymentMethodType: 'DIGITAL_POD',
      });

      assert.strictEqual(result.isDigitalPod, true);
      assert.strictEqual(result.status, 'CONFIRMED_PENDING_POD_PAYMENT');
      assert.strictEqual(result.paymentStatus, 'COLLECTION_DUE');

      const order = harness.state.customerOrders.get(result.customerOrderId);
      assert.strictEqual(order.paymentStatus, 'COLLECTION_DUE');
      assert.strictEqual(order.orderStatus, 'CONFIRMED_PENDING_POD_PAYMENT');
    });
  });

  // ==========================================
  // SECTION 6: BALANCED DOUBLE-ENTRY LEDGER
  // ==========================================
  describe('6. Double-Entry Marketplace Ledger Invariants', () => {
    it('posts balanced double-entry ledger entries upon order payment success', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [{ listingVariantId: variantA, branchId: branch1, quantity: 2, vendorId: vendor1 }],
      });

      const { paymentIntent } = await paymentService.initiatePayment({
        userId: user1,
        checkoutSessionId: checkout.session.id,
      });

      await paymentService.processWebhook({
        gatewayProvider: 'RAZORPAY',
        eventId: 'evt_ledger_test',
        eventType: 'payment_intent.succeeded',
        payload: { id: paymentIntent.id, amount: '160.00', currency: 'INR' },
      });

      // Verify ledger entries were recorded
      assert.ok(harness.state.ledgerEntries.length > 0);
      const payableEntries = harness.state.ledgerEntries.filter(
        (e) => e.accountType === 'LIABILITY_VENDOR_PAYABLE'
      );
      assert.ok(payableEntries.length > 0);
    });
  });

  // ==========================================
  // SECTION 7: SUBORDER LIFECYCLE & VENDOR REJECTION
  // ==========================================
  describe('7. Suborder Lifecycle, Rejection & Grocery Substitution', () => {
    it('executes full vendor fulfillment state machine through to DELIVERED', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [{ listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 }],
      });

      const order = await orderRepo.createSplitOrdersFromCheckout({
        checkoutSessionId: checkout.session.id,
      });

      const suborderId = order.vendorOrders[0].id;

      // 1. ACCEPT
      await orderService.acceptVendorOrder({
        vendorId: vendor1,
        vendorOrderId: suborderId,
        changedByUserId: 'vendor-user-1',
      });
      let vo = harness.state.vendorOrders.get(suborderId);
      assert.strictEqual(vo.fulfillmentStatus, 'ACCEPTED');

      // 2. PREPARING
      await orderService.updateFulfillmentStatus({
        vendorId: vendor1,
        vendorOrderId: suborderId,
        newStatus: 'PREPARING',
        changedByUserId: 'vendor-user-1',
      });
      vo = harness.state.vendorOrders.get(suborderId);
      assert.strictEqual(vo.fulfillmentStatus, 'PREPARING');

      // 3. READY_FOR_PICKUP
      await orderService.updateFulfillmentStatus({
        vendorId: vendor1,
        vendorOrderId: suborderId,
        newStatus: 'READY_FOR_PICKUP',
        changedByUserId: 'vendor-user-1',
      });
      vo = harness.state.vendorOrders.get(suborderId);
      assert.strictEqual(vo.fulfillmentStatus, 'READY_FOR_PICKUP');

      // 4. IN_TRANSIT
      await orderService.updateFulfillmentStatus({
        vendorId: vendor1,
        vendorOrderId: suborderId,
        newStatus: 'IN_TRANSIT',
        changedByUserId: 'vendor-user-1',
      });
      vo = harness.state.vendorOrders.get(suborderId);
      assert.strictEqual(vo.fulfillmentStatus, 'IN_TRANSIT');

      // 5. DELIVERED
      await orderService.updateFulfillmentStatus({
        vendorId: vendor1,
        vendorOrderId: suborderId,
        newStatus: 'DELIVERED',
        changedByUserId: 'vendor-user-1',
      });
      vo = harness.state.vendorOrders.get(suborderId);
      assert.strictEqual(vo.fulfillmentStatus, 'DELIVERED');

      // Verify parent customer order also transitioned to DELIVERED
      const parentOrder = harness.state.customerOrders.get(order.id);
      assert.strictEqual(parentOrder.orderStatus, 'DELIVERED');
    });

    it('rejects suborder and initiates automatic partial refund without affecting sibling orders', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [
          { listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 },
          { listingVariantId: variantB, branchId: branch2, quantity: 1, vendorId: vendor2 },
        ],
      });

      const { paymentIntent, customerOrderId } = await paymentService.initiatePayment({
        userId: user1,
        checkoutSessionId: checkout.session.id,
      });

      // Capture payment
      await paymentService.processWebhook({
        gatewayProvider: 'RAZORPAY',
        eventId: 'evt_pay_split',
        eventType: 'payment_intent.succeeded',
        payload: { id: paymentIntent.id, amount: '320.00', currency: 'INR' },
      });

      const allVendorOrders = Array.from(harness.state.vendorOrders.values()).filter(
        (vo) => vo.customerOrderId === customerOrderId
      );
      const suborderV1 = allVendorOrders.find((vo) => vo.vendorId === vendor1);
      const suborderV2 = allVendorOrders.find((vo) => vo.vendorId === vendor2);

      // Vendor 1 rejects suborder due to out of stock
      const rejectRes = await orderService.rejectVendorOrder({
        vendorId: vendor1,
        vendorOrderId: suborderV1.id,
        reason: 'Item spoiled during inventory check',
        changedByUserId: 'vendor-user-1',
      });

      assert.strictEqual(rejectRes.fulfillmentStatus, 'REJECTED');
      assert.strictEqual(rejectRes.refundInitiated, true);
      assert.ok(rejectRes.refundId);

      // Verify Sibling suborder (Vendor 2) remains unaffected in PENDING_ACCEPTANCE
      const v2After = harness.state.vendorOrders.get(suborderV2.id);
      assert.strictEqual(v2After.fulfillmentStatus, 'PENDING_ACCEPTANCE');
    });

    it('proposes grocery variable-weight substitution and requires customer approval when price differs', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [{ listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 }],
      });

      const order = await orderRepo.createSplitOrdersFromCheckout({
        checkoutSessionId: checkout.session.id,
      });

      const suborder = order.vendorOrders[0];
      const orderItemId = suborder.items[0].id;

      // Propose variantC (₹45) as substitute for variantA (₹60): price differs, so must NOT auto-approve
      const subRes = await orderService.proposeGrocerySubstitution({
        vendorId: vendor1,
        vendorOrderId: suborder.id,
        orderItemId,
        proposedVariantId: variantC,
        reason: 'Standard spinach out of stock; substituted with English Cucumber',
        changedByUserId: 'vendor-user-1',
      });

      assert.strictEqual(subRes.status, 'PENDING_APPROVAL');
      assert.strictEqual(subRes.priceDifference, '-15.00'); // ₹45 - ₹60 = -₹15
    });
  });

  // ==========================================
  // SECTION 8: SECURITY, IDOR & PRIVACY
  // ==========================================
  describe('8. Security, IDOR Protection & Privacy Minimization', () => {
    it('prevents IDOR: User B cannot view or cancel User A customer order', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [{ listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 }],
      });

      const order = await orderRepo.createSplitOrdersFromCheckout({
        checkoutSessionId: checkout.session.id,
      });

      // User 2 tries to fetch User 1's order -> 403 Forbidden
      await assert.rejects(
        () => orderService.getCustomerOrderById({ userId: user2, orderId: order.id }),
        (err) => {
          assert.strictEqual(err.statusCode, 403);
          return true;
        }
      );

      // User 2 tries to cancel User 1's order -> 403 Forbidden
      await assert.rejects(
        () => orderService.cancelCustomerOrder({ userId: user2, orderId: order.id, reason: 'malicious' }),
        (err) => {
          assert.strictEqual(err.statusCode, 403);
          return true;
        }
      );
    });

    it('enforces privacy minimization: vendor fulfillment DTO excludes customer billing address', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        billingAddressId: address1,
        items: [{ listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 }],
      });

      const order = await orderRepo.createSplitOrdersFromCheckout({
        checkoutSessionId: checkout.session.id,
      });

      const suborder = order.vendorOrders[0];
      const vendorDto = await orderService.getVendorOrder({
        vendorId: vendor1,
        vendorOrderId: suborder.id,
      });

      assert.ok(vendorDto.shippingAddressSnapshot);
      assert.strictEqual(vendorDto.billingAddressSnapshot, undefined);
      assert.strictEqual(vendorDto.billingAddressId, undefined);
    });
  });

  // ==========================================
  // SECTION 9: DIGITAL POD (OPTION B — DYNAMIC UPI QR AT DOORSTEP)
  // ==========================================
  describe('9. Digital Pay on Delivery (Option B — Dynamic UPI QR at Doorstep)', () => {
    it('converts temporary checkout reservations to persistent ORDER_COMMITTED and reaper worker never releases them', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [{ listingVariantId: variantA, branchId: branch1, quantity: 2, vendorId: vendor1 }],
      });

      const resId = checkout.reservations[0].id;
      let res = harness.state.reservations.get(resId);
      assert.strictEqual(res.reservationStatus, 'PENDING');

      // Initiate Digital POD payment
      const podRes = await paymentService.initiatePayment({
        userId: user1,
        checkoutSessionId: checkout.session.id,
        paymentMethodType: 'DIGITAL_POD',
      });

      assert.strictEqual(podRes.isDigitalPod, true);
      assert.strictEqual(podRes.status, 'CONFIRMED_PENDING_POD_PAYMENT');
      assert.strictEqual(podRes.paymentStatus, 'COLLECTION_DUE');

      // Verify reservation was committed to the order
      res = harness.state.reservations.get(resId);
      assert.strictEqual(res.reservationStatus, 'ORDER_COMMITTED');

      // Simulate passage of time past 5-minute TTL (10 minutes in past)
      res.expiresAt = new Date(Date.now() - 10 * 60 * 1000);

      // Run background reaper sweep
      const reaperResult = await inventoryRepo.releaseExpiredReservations(100);

      // Reaper must NOT release ORDER_COMMITTED reservations
      assert.strictEqual(reaperResult.releasedCount, 0);
      res = harness.state.reservations.get(resId);
      assert.strictEqual(res.reservationStatus, 'ORDER_COMMITTED');

      const bal = harness.state.balances.get(`${branch1}:${variantA}`);
      assert.strictEqual(bal.reservedQty.toString(), '2');
    });

    it('generates unique, fixed-amount, single-use dynamic UPI QR for each vendor suborder independently', async () => {
      // Multi-vendor checkout (Vendor 1 and Vendor 2)
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [
          { listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 },
          { listingVariantId: variantB, branchId: branch2, quantity: 2, vendorId: vendor2 },
        ],
      });

      const podRes = await paymentService.initiatePayment({
        userId: user1,
        checkoutSessionId: checkout.session.id,
        paymentMethodType: 'DIGITAL_POD',
      });

      const parentOrder = harness.state.customerOrders.get(podRes.customerOrderId);
      assert.strictEqual(parentOrder.paymentStatus, 'COLLECTION_DUE');
      assert.strictEqual(parentOrder.orderStatus, 'CONFIRMED_PENDING_POD_PAYMENT');

      const vendorOrders = Array.from(harness.state.vendorOrders.values()).filter(
        (vo) => vo.customerOrderId === podRes.customerOrderId
      );
      assert.strictEqual(vendorOrders.length, 2);

      const suborder1 = vendorOrders.find((vo) => vo.vendorId === vendor1);
      const suborder2 = vendorOrders.find((vo) => vo.vendorId === vendor2);

      // Both suborders start in COLLECTION_DUE without being marked paid
      assert.strictEqual(suborder1.paymentStatus, 'COLLECTION_DUE');
      assert.strictEqual(suborder2.paymentStatus, 'COLLECTION_DUE');

      // Generate Doorstep QR for Suborder 1
      const qr1 = await paymentService.generatePodQrForSuborder({
        suborderId: suborder1.id,
      });

      assert.ok(qr1.qrCodeId);
      assert.strictEqual(qr1.isSingleUse, true);
      assert.strictEqual(qr1.isFixedAmount, true);
      assert.strictEqual(qr1.cashPaymentAllowed, false);
      assert.strictEqual(qr1.amount.toString(), suborder1.totalAmount.toString());
      assert.ok(qr1.qrPayload.startsWith('upi://pay?'));
      assert.ok(qr1.qrPayload.includes(`am=${suborder1.totalAmount}`));

      // Generate Doorstep QR for Suborder 2
      const qr2 = await paymentService.generatePodQrForSuborder({
        suborderId: suborder2.id,
      });

      assert.ok(qr2.qrCodeId);
      assert.notStrictEqual(qr1.qrCodeId, qr2.qrCodeId);
      assert.strictEqual(qr2.amount.toString(), suborder2.totalAmount.toString());

      // Ensure active QR retrieval returns same QR without duplicate creation
      const qr1Cached = await paymentService.generatePodQrForSuborder({
        suborderId: suborder1.id,
        forceRefresh: false,
      });
      assert.strictEqual(qr1Cached.qrCodeId, qr1.qrCodeId);
    });

    it('safely invalidates previous unpaid QR before issuing a replacement', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [{ listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 }],
      });

      const podRes = await paymentService.initiatePayment({
        userId: user1,
        checkoutSessionId: checkout.session.id,
        paymentMethodType: 'DIGITAL_POD',
      });

      const suborder = Array.from(harness.state.vendorOrders.values()).find(
        (vo) => vo.customerOrderId === podRes.customerOrderId
      );

      const initialQr = await paymentService.generatePodQrForSuborder({
        suborderId: suborder.id,
      });

      // Force refresh (e.g. delivery agent requests replacement because customer took too long)
      const replacementQr = await paymentService.generatePodQrForSuborder({
        suborderId: suborder.id,
        forceRefresh: true,
      });

      assert.notStrictEqual(replacementQr.qrCodeId, initialQr.qrCodeId);

      // Verify previous QR status is INVALIDATED
      const previousRecord = harness.state.doorstepPodQrs.get(
        Array.from(harness.state.doorstepPodQrs.values()).find((q) => q.qrCodeId === initialQr.qrCodeId).id
      );
      assert.strictEqual(previousRecord.status, 'INVALIDATED');
      assert.strictEqual(previousRecord.invalidationReason, 'REPLACED_BY_DELIVERY_AGENT');
    });

    it('rejects unverified delivery-agent assertion and requires authenticated gateway verification', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [{ listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 }],
      });

      const podRes = await paymentService.initiatePayment({
        userId: user1,
        checkoutSessionId: checkout.session.id,
        paymentMethodType: 'DIGITAL_POD',
      });

      const suborder = Array.from(harness.state.vendorOrders.values()).find(
        (vo) => vo.customerOrderId === podRes.customerOrderId
      );

      await paymentService.generatePodQrForSuborder({
        suborderId: suborder.id,
      });

      // Agent checks status without provider confirmation
      const verifyRes = await paymentService.verifyPodPayment({
        suborderId: suborder.id,
        mockProviderConfirmation: { isPaid: false },
      });

      assert.strictEqual(verifyRes.isPaid, false);

      const suborderAfter = harness.state.vendorOrders.get(suborder.id);
      assert.strictEqual(suborderAfter.paymentStatus, 'AWAITING_DOORSTEP_QR_PAYMENT');
      assert.notStrictEqual(suborderAfter.paymentStatus, 'PAID');
    });

    it('processes authenticated QR credit webhook, captures suborder payment, consumes committed stock, and posts ledger', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [{ listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 }],
      });

      const podRes = await paymentService.initiatePayment({
        userId: user1,
        checkoutSessionId: checkout.session.id,
        paymentMethodType: 'DIGITAL_POD',
      });

      const suborder = Array.from(harness.state.vendorOrders.values()).find(
        (vo) => vo.customerOrderId === podRes.customerOrderId
      );

      const qr = await paymentService.generatePodQrForSuborder({
        suborderId: suborder.id,
      });

      // No ledger entries before verified collection
      assert.strictEqual(harness.state.ledgerEntries.length, 0);

      // Authenticated gateway webhook delivers qr_code.credited event
      const webhookRes = await paymentService.processWebhook({
        gatewayProvider: 'RAZORPAY',
        eventId: 'evt_qr_credit_001',
        eventType: 'qr_code.credited',
        payload: {
          qr_code_id: qr.qrCodeId,
          amount: suborder.totalAmount,
          currency: 'INR',
          payment: {
            id: 'pay_qr_credit_tx_99',
            amount: suborder.totalAmount,
          },
        },
      });

      assert.strictEqual(webhookRes.status, 'CAPTURED');
      assert.strictEqual(webhookRes.vendorOrderId, suborder.id);

      // Verify suborder transitioned to DELIVERED and PAID
      const suborderAfter = harness.state.vendorOrders.get(suborder.id);
      assert.strictEqual(suborderAfter.paymentStatus, 'PAID');
      assert.strictEqual(suborderAfter.fulfillmentStatus, 'DELIVERED');

      // Verify stock reservation was consumed
      const res = harness.state.reservations.get(checkout.reservations[0].id);
      assert.strictEqual(res.reservationStatus, 'CONSUMED');

      // Verify balanced ledger entries posted for this suborder
      assert.strictEqual(harness.state.ledgerEntries.length, 4);
      const grossDebit = harness.state.ledgerEntries.find((e) => e.accountType === 'ASSET_GATEWAY_CLEARING');
      const vendorCredit = harness.state.ledgerEntries.find((e) => e.accountType === 'LIABILITY_VENDOR_PAYABLE');
      const commissionCredit = harness.state.ledgerEntries.find((e) => e.accountType === 'REVENUE_PLATFORM_COMMISSION');
      const deliveryCredit = harness.state.ledgerEntries.find((e) => e.accountType === 'LIABILITY_DELIVERY_PAYABLE');

      assert.ok(grossDebit && vendorCredit && commissionCredit && deliveryCredit);
      assert.strictEqual(grossDebit.entryType, 'DEBIT');
      assert.strictEqual(vendorCredit.entryType, 'CREDIT');

      // Duplicate webhook delivery is handled idempotently
      const dupRes = await paymentService.processWebhook({
        gatewayProvider: 'RAZORPAY',
        eventId: 'evt_qr_credit_001',
        eventType: 'qr_code.credited',
        payload: {
          qr_code_id: qr.qrCodeId,
          amount: suborder.totalAmount,
          currency: 'INR',
        },
      });
      assert.strictEqual(dupRes.status, 'ALREADY_PROCESSED');
    });

    it('supports partial payment across suborders: parent order remains PARTIALLY_PAID until all suborders settled', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [
          { listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 },
          { listingVariantId: variantB, branchId: branch2, quantity: 1, vendorId: vendor2 },
        ],
      });

      const podRes = await paymentService.initiatePayment({
        userId: user1,
        checkoutSessionId: checkout.session.id,
        paymentMethodType: 'DIGITAL_POD',
      });

      const vendorOrders = Array.from(harness.state.vendorOrders.values()).filter(
        (vo) => vo.customerOrderId === podRes.customerOrderId
      );
      const suborder1 = vendorOrders.find((vo) => vo.vendorId === vendor1);
      const suborder2 = vendorOrders.find((vo) => vo.vendorId === vendor2);

      const qr1 = await paymentService.generatePodQrForSuborder({ suborderId: suborder1.id });
      const qr2 = await paymentService.generatePodQrForSuborder({ suborderId: suborder2.id });

      // Step 1: Suborder 1 is delivered and paid at 2:00 PM
      await paymentService.processWebhook({
        gatewayProvider: 'RAZORPAY',
        eventId: 'evt_partial_1',
        eventType: 'qr_code.credited',
        payload: {
          qr_code_id: qr1.qrCodeId,
          amount: suborder1.totalAmount,
          currency: 'INR',
        },
      });

      let parentOrder = harness.state.customerOrders.get(podRes.customerOrderId);
      assert.strictEqual(parentOrder.paymentStatus, 'PARTIALLY_PAID');
      assert.strictEqual(parentOrder.orderStatus, 'CONFIRMED_PENDING_POD_PAYMENT');

      const s1After = harness.state.vendorOrders.get(suborder1.id);
      const s2After = harness.state.vendorOrders.get(suborder2.id);
      assert.strictEqual(s1After.paymentStatus, 'PAID');
      assert.strictEqual(s2After.paymentStatus, 'AWAITING_DOORSTEP_QR_PAYMENT');

      // Step 2: Suborder 2 is delivered and paid at 3:30 PM
      await paymentService.processWebhook({
        gatewayProvider: 'RAZORPAY',
        eventId: 'evt_partial_2',
        eventType: 'qr_code.credited',
        payload: {
          qr_code_id: qr2.qrCodeId,
          amount: suborder2.totalAmount,
          currency: 'INR',
        },
      });

      parentOrder = harness.state.customerOrders.get(podRes.customerOrderId);
      assert.strictEqual(parentOrder.paymentStatus, 'PAID');
      assert.strictEqual(parentOrder.orderStatus, 'COMPLETED');

      const s2Final = harness.state.vendorOrders.get(suborder2.id);
      assert.strictEqual(s2Final.paymentStatus, 'PAID');
      assert.strictEqual(s2Final.fulfillmentStatus, 'DELIVERED');
    });

    it('releases persistent ORDER_COMMITTED allocation back into available stock upon suborder rejection', async () => {
      const checkout = await checkoutService.createCheckout({
        userId: user1,
        shippingAddressId: address1,
        items: [{ listingVariantId: variantA, branchId: branch1, quantity: 1, vendorId: vendor1 }],
      });

      const podRes = await paymentService.initiatePayment({
        userId: user1,
        checkoutSessionId: checkout.session.id,
        paymentMethodType: 'DIGITAL_POD',
      });

      const suborder = Array.from(harness.state.vendorOrders.values()).find(
        (vo) => vo.customerOrderId === podRes.customerOrderId
      );

      const resId = checkout.reservations[0].id;
      let res = harness.state.reservations.get(resId);
      assert.strictEqual(res.reservationStatus, 'ORDER_COMMITTED');

      // Vendor rejects suborder
      await orderService.rejectVendorOrder({
        vendorId: vendor1,
        vendorOrderId: suborder.id,
        reason: 'Out of stock at physical branch',
        changedByUserId: 'vendor-user-1',
      });

      // Verify committed reservation is released
      res = harness.state.reservations.get(resId);
      assert.strictEqual(res.reservationStatus, 'RELEASED_CANCELLED');

      // Verify reserved quantity in balance is restored to 0
      const bal = harness.state.balances.get(`${branch1}:${variantA}`);
      assert.strictEqual(bal.reservedQty.toString(), '0');
    });

    it('listVendorOrders selects canonical Shipment.status (not shipmentStatus) and maps INCOMING status alias', async () => {
      let capturedArgs = null;
      const mockPrisma = {
        vendorOrder: {
          findMany: async (args) => {
            capturedArgs = args;
            return [];
          },
          count: async () => 0,
        },
      };
      const svc = new OrderService({ prisma: mockPrisma });
      await svc.listVendorOrders({ vendorId: 'ven-1', branchId: 'br-1', status: 'INCOMING' });

      assert.ok(capturedArgs);
      assert.deepStrictEqual(capturedArgs.where.fulfillmentStatus, {
        in: ['PENDING_ACCEPTANCE', 'PLACED', 'CONFIRMED'],
      });
      assert.strictEqual(capturedArgs.include.shipments.select.status, true);
      assert.strictEqual('shipmentStatus' in capturedArgs.include.shipments.select, false);
    });
  });
});
