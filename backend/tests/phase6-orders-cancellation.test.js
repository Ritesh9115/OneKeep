// =========================================================================
// WYNKIE — Phase 6 Priority 5 Test Suite
// Authoritative Order Details, Itemized Receipt, Policy-Based Cancellation,
// Prepaid Stock Restoration, Invoice Ownership Guard, and Honest Refunds.
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const OrderService = require('../src/modules/orders/order.service');
const OrderController = require('../src/modules/orders/order.controller');
const OrderRepository = require('../src/repositories/OrderRepository');
const InventoryRepository = require('../src/repositories/InventoryRepository');
const InvoiceService = require('../src/services/InvoiceService');

function createOrderHarness() {
  const state = {
    customerOrders: new Map(),
    vendorOrders: new Map(),
    statusHistory: [],
    paymentIntents: [],
    refunds: new Map(),
    stockReservations: new Map(),
    inventoryBalances: new Map(),
    inventoryMovements: [],
    doorstepPodQrs: [],
    shipments: [],
    invoices: [],
    creditNotes: [],
    notifications: [],
    outboxEvents: [],
    executedUpdates: [],
  };

  const prisma = {
    customerOrder: {
      findUnique: async ({ where }) => {
        const ord = state.customerOrders.get(where.id);
        if (!ord) return null;
        return {
          ...ord,
          vendorOrders: Array.from(state.vendorOrders.values())
            .filter((vo) => vo.customerOrderId === ord.id)
            .map((vo) => ({
              ...vo,
              statusHistory: state.statusHistory.filter((h) => h.vendorOrderId === vo.id),
            })),
          paymentIntents: state.paymentIntents.filter((pi) => pi.customerOrderId === ord.id),
        };
      },
      findMany: async ({ where }) => {
        return Array.from(state.customerOrders.values())
          .filter((o) => !where?.userId || o.userId === where.userId)
          .map((ord) => ({
            ...ord,
            vendorOrders: Array.from(state.vendorOrders.values()).filter((vo) => vo.customerOrderId === ord.id),
            paymentIntents: state.paymentIntents.filter((pi) => pi.customerOrderId === ord.id),
          }));
      },
      count: async ({ where }) => {
        return Array.from(state.customerOrders.values()).filter((o) => !where?.userId || o.userId === where.userId)
          .length;
      },
      update: async ({ where, data }) => {
        const ord = state.customerOrders.get(where.id);
        if (!ord) throw new Error('Order not found');
        Object.assign(ord, data);
        state.executedUpdates.push({ model: 'customerOrder', id: where.id, data });
        return { ...ord };
      },
    },
    vendorOrder: {
      findUnique: async ({ where }) => {
        const vo = state.vendorOrders.get(where.id);
        if (!vo) return null;
        const parent = state.customerOrders.get(vo.customerOrderId) || null;
        return {
          ...vo,
          customerOrder: parent ? { id: parent.id, userId: parent.userId } : null,
        };
      },
      update: async ({ where, data }) => {
        const vo = state.vendorOrders.get(where.id);
        if (!vo) throw new Error('VendorOrder not found');
        Object.assign(vo, data);
        state.executedUpdates.push({ model: 'vendorOrder', id: where.id, data });
        return { ...vo };
      },
    },
    orderStatusHistory: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
        state.statusHistory.push(rec);
        return rec;
      },
    },
    vendorOrderStatusHistory: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
        state.statusHistory.push(rec);
        return rec;
      },
    },
    orderItem: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const vo of state.vendorOrders.values()) {
          if (vo.id === where.vendorOrderId) {
            for (const it of vo.items || []) {
              if (!where.itemStatus?.in || where.itemStatus.in.includes(it.itemStatus || 'PENDING')) {
                it.itemStatus = data.itemStatus;
                count += 1;
              }
            }
          }
        }
        return { count };
      },
    },
    stockReservation: {
      findMany: async ({ where }) => {
        return Array.from(state.stockReservations.values()).filter((r) => {
          if (where.checkoutSessionId && r.checkoutSessionId !== where.checkoutSessionId) return false;
          if (where.branchId && r.branchId !== where.branchId) return false;
          if (where.reservationStatus?.in && !where.reservationStatus.in.includes(r.reservationStatus)) return false;
          return true;
        });
      },
      findUnique: async ({ where }) => state.stockReservations.get(where.id) || null,
      updateMany: async ({ where, data }) => {
        const rec = state.stockReservations.get(where.id);
        if (!rec) return { count: 0 };
        if (where.reservationStatus && rec.reservationStatus !== where.reservationStatus) {
          return { count: 0 };
        }
        Object.assign(rec, data);
        return { count: 1 };
      },
    },
    inventoryBalance: {
      findUnique: async ({ where }) => {
        const key = `${where.branchId_listingVariantId.branchId}:${where.branchId_listingVariantId.listingVariantId}`;
        return state.inventoryBalances.get(key) || null;
      },
    },
    inventoryMovement: {
      create: async ({ data }) => {
        const mv = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
        state.inventoryMovements.push(mv);
        return mv;
      },
    },
    $executeRaw: async (strings, ...values) => {
      const sqlText = Array.isArray(strings) ? strings.join('?') : String(strings);
      if (sqlText.includes('UPDATE stock_reservations') && sqlText.includes('CONSUMED')) {
        const [resIdArg] = values;
        const rec = state.stockReservations.get(resIdArg);
        if (!rec || rec.reservationStatus !== 'CONSUMED') return 0;
        rec.reservationStatus = 'RELEASED_CANCELLED';
        return 1;
      }
      if (sqlText.includes('UPDATE stock_reservations') && sqlText.includes('PENDING')) {
        const [resIdArg] = values;
        const rec = state.stockReservations.get(resIdArg);
        if (!rec || !['PENDING', 'ACTIVE', 'ORDER_COMMITTED'].includes(rec.reservationStatus)) return 0;
        rec.reservationStatus = 'RELEASED_CANCELLED';
        return 1;
      }
      // Handle InventoryRepository restockConsumedReservation & cancelReservation SQL updates in mock
      if (sqlText.includes('on_hand_qty = on_hand_qty +')) {
        const [qty, branchId, variantId] = values;
        const key = `${branchId}:${variantId}`;
        const bal = state.inventoryBalances.get(key);
        if (!bal) return 0;
        bal.onHandQty = Number(bal.onHandQty) + Number(qty);
        return 1;
      }
      if (sqlText.includes('reserved_qty -')) {
        const [qty, branchId, variantId] = values;
        const key = `${branchId}:${variantId}`;
        const bal = state.inventoryBalances.get(key);
        if (!bal) return 0;
        bal.reservedQty = Math.max(0, Number(bal.reservedQty) - Number(qty));
        return 1;
      }
      return 1;
    },
    doorstepPodQr: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const qr of state.doorstepPodQrs) {
          if (qr.customerOrderId === where.customerOrderId && qr.status === where.status) {
            Object.assign(qr, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    paymentIntent: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const pi of state.paymentIntents) {
          if (pi.customerOrderId === where.customerOrderId && where.status?.in?.includes(pi.status)) {
            pi.status = data.status;
            count += 1;
          }
        }
        return { count };
      },
    },
    refund: {
      findMany: async ({ where }) => {
        const ids = where.vendorOrderId?.in || [];
        return Array.from(state.refunds.values()).filter((r) => ids.includes(r.vendorOrderId));
      },
      findUnique: async ({ where }) => {
        if (where.id) return state.refunds.get(where.id) || null;
        if (where.idempotencyKey) {
          return (
            Array.from(state.refunds.values()).find((r) => r.idempotencyKey === where.idempotencyKey) || null
          );
        }
        return null;
      },
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const rec = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.refunds.set(id, rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const rec = state.refunds.get(where.id);
        if (!rec) throw new Error('Refund not found');
        Object.assign(rec, data, { updatedAt: new Date() });
        return { ...rec };
      },
    },
    shipment: {
      findMany: async ({ where }) => {
        const ids = where.vendorOrderId?.in || [];
        return state.shipments.filter((s) => ids.includes(s.vendorOrderId));
      },
    },
    invoice: {
      findFirst: async ({ where }) => state.invoices.find((i) => i.vendorOrderId === where.vendorOrderId) || null,
      findMany: async ({ where }) => {
        const ids = where.vendorOrderId?.in || [];
        return state.invoices.filter((i) => ids.includes(i.vendorOrderId));
      },
    },
    creditNote: {
      findMany: async ({ where }) => {
        const ids = where.vendorOrderId?.in || [];
        return state.creditNotes.filter((c) => ids.includes(c.vendorOrderId));
      },
    },
    userNotification: {
      create: async ({ data }) => {
        const n = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
        state.notifications.push(n);
        return n;
      },
    },
    transactionalOutboxEvent: {
      create: async ({ data }) => {
        const ev = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
        state.outboxEvents.push(ev);
        return ev;
      },
    },
    $transaction: async (fn) => fn(prisma),
  };

  return { state, prisma };
}

describe('WYNKIE Phase 6 — Priority 5: Orders, Invoices, Receipts & Policy Cancellation', () => {
  let harness;
  let orderService;
  let inventoryRepo;
  let orderRepo;

  const userA = '11111111-1111-4111-8111-111111111111';
  const userB = '22222222-2222-4222-8222-222222222222';
  const orderId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const voId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const vendorId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const branchId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const variantId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const sessionId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  const resId = '99999999-9999-4999-8999-999999999999';

  beforeEach(() => {
    harness = createOrderHarness();
    inventoryRepo = new InventoryRepository(harness.prisma);
    orderRepo = new OrderRepository(harness.prisma);
    orderService = new OrderService({
      prisma: harness.prisma,
      orderRepo,
      inventoryRepo,
    });
  });

  function seedOrder({
    orderStatus = 'CONFIRMED',
    paymentStatus = 'PAID',
    fulfillmentStatus = 'PENDING_ACCEPTANCE',
    reservationStatus = 'CONSUMED',
    placedMinutesAgo = 2,
    cancellationWindowMinutes = 15,
    intentStatus = 'SUCCEEDED',
  } = {}) {
    const placedAt = new Date(Date.now() - placedMinutesAgo * 60 * 1000);
    harness.state.customerOrders.set(orderId, {
      id: orderId,
      orderNumber: 'ORD-20261111-9001',
      userId: userA,
      checkoutSessionId: sessionId,
      orderStatus,
      paymentStatus,
      subtotalAmount: '450.00',
      vendorDiscountAmount: '25.00',
      platformCouponDiscount: '30.00',
      discountAmount: '55.00',
      couponCodeSnapshot: 'WYNKIE30',
      deliveryFeeAmount: '20.00',
      packagingFeeAmount: '10.00',
      platformFeeAmount: '5.00',
      taxAmount: '22.50',
      totalAmount: '452.50',
      currency: 'INR',
      shippingAddressSnapshot: {
        recipientName: 'Riya Sharma',
        recipientPhone: '9876543210',
        addressLabel: 'Home',
        addressLine1: '42 MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
      },
      placedAt,
      createdAt: placedAt,
    });

    harness.state.vendorOrders.set(voId, {
      id: voId,
      customerOrderId: orderId,
      vendorId,
      branchId,
      vendorOrderNumber: 'VO-20261111-9001',
      fulfillmentStatus,
      paymentStatus: intentStatus === 'SUCCEEDED' ? 'PAID' : 'COLLECTION_DUE',
      subtotalAmount: '450.00',
      deliveryFeeAmount: '20.00',
      packagingFeeAmount: '10.00',
      taxAmount: '22.50',
      discountAmount: '55.00',
      totalAmount: '452.50',
      currency: 'INR',
      createdAt: placedAt,
      vendor: {
        id: vendorId,
        tradeName: 'Fresh Basket Store',
        legalName: 'Fresh Basket Retail Pvt Ltd',
        slug: 'fresh-basket',
        primaryContactPhone: '9800001111',
        logoMedia: { url: 'https://cdn.example.com/vendor-logo.jpg' },
      },
      branch: {
        id: branchId,
        name: 'Indiranagar Branch',
        city: 'Bengaluru',
        phoneNumber: '08040001111',
        isPickupEnabled: true,
        isDeliveryEnabled: true,
      },
      policySnapshot: {
        cancellationWindowMinutes,
      },
      items: [
        {
          id: 'item-1',
          listingVariantId: variantId,
          itemTitleSnapshot: 'Full Cream Fresh Milk 1L',
          vendorSkuSnapshot: 'MILK-1L',
          quantity: 2,
          unitPrice: '225.00',
          taxAmount: '22.50',
          discountAmount: '0.00',
          totalAmount: '450.00',
          itemStatus: 'PENDING',
          listingVariant: {
            id: variantId,
            variantTitle: '1 Litre Pack',
            listing: {
              id: 'lst-1',
              title: 'Full Cream Fresh Milk',
              slug: 'full-cream-fresh-milk',
              listingType: 'PRODUCT',
              media: [{ mediaAsset: { url: 'https://cdn.example.com/milk.jpg' } }],
            },
          },
        },
      ],
    });

    harness.state.paymentIntents.push({
      id: 'pi-1',
      customerOrderId: orderId,
      gatewayProvider: intentStatus === 'SUCCEEDED' ? 'CASHFREE' : 'INTERNAL_DIGITAL_POD',
      paymentMethodType: intentStatus === 'SUCCEEDED' ? 'UPI' : 'DIGITAL_POD',
      status: intentStatus,
      amount: '452.50',
      currency: 'INR',
      capturedAt: intentStatus === 'SUCCEEDED' ? placedAt : null,
      createdAt: placedAt,
    });

    harness.state.inventoryBalances.set(`${branchId}:${variantId}`, {
      branchId,
      listingVariantId: variantId,
      onHandQty: reservationStatus === 'CONSUMED' ? 8 : 10,
      reservedQty: reservationStatus === 'CONSUMED' ? 0 : 2,
      transferReservedQty: 0,
      damagedQty: 0,
    });

    harness.state.stockReservations.set(resId, {
      id: resId,
      checkoutSessionId: sessionId,
      branchId,
      listingVariantId: variantId,
      quantity: 2,
      reservationStatus,
    });
  }

  it('rejects malformed non-UUID order IDs with 400 VALIDATION_ERROR in OrderController', async () => {
    const controller = new OrderController(orderService);
    let capturedErr = null;
    await controller.getCustomerOrder(
      { auth: { userId: userA }, params: { id: 'not-a-uuid' } },
      {},
      (err) => {
        capturedErr = err;
      }
    );
    assert.ok(capturedErr);
    assert.strictEqual(capturedErr.statusCode, 400);
    assert.strictEqual(capturedErr.errorCode, 'VALIDATION_ERROR');
  });

  it('enforces strict user ownership on order details, itemized receipt, cancellation, and auto-generated invoice', async () => {
    seedOrder({ fulfillmentStatus: 'ACCEPTED' });
    const invoiceService = new InvoiceService({ prisma: harness.prisma });

    await assert.rejects(
      () => orderService.getCustomerOrderById({ userId: userB, orderId }),
      (err) => err.statusCode === 403
    );

    await assert.rejects(
      () => orderService.getCustomerOrderReceipt({ userId: userB, orderId }),
      (err) => err.statusCode === 403
    );

    await assert.rejects(
      () => orderService.cancelCustomerOrder({ userId: userB, orderId, reason: 'Unauthorized attempt' }),
      (err) => err.statusCode === 403
    );

    await assert.rejects(
      () => invoiceService.getInvoiceByVendorOrderId(voId, { userId: userB }),
      (err) => err.statusCode === 403
    );
  });

  it('hydrates full order detail, sanitized tracking (without OTP hash), pricing breakdown, and receipt', async () => {
    seedOrder({ fulfillmentStatus: 'IN_TRANSIT' });
    harness.state.shipments.push({
      id: 'shp-1',
      vendorOrderId: voId,
      shipmentNumber: 'SHP-1001',
      carrierCode: 'WYNKIE_LOCAL',
      trackingNumber: 'TRK-9988',
      status: 'IN_TRANSIT',
      deliveryTasks: [
        {
          id: 'dt-1',
          taskNumber: 'TSK-1',
          providerName: 'Wynkie Express',
          taskStatus: 'DISPATCHED',
          driverName: 'Arjun',
          driverPhone: '9999888877',
          otpHash: 'SECRET_OTP_HASH_MUST_NOT_LEAK',
          trackingEvents: [
            {
              id: 'ev-1',
              status: 'PICKED_UP',
              description: 'Rider picked up bag from store',
              eventTimestamp: new Date(),
            },
          ],
        },
      ],
    });

    const detail = await orderService.getCustomerOrderById({ userId: userA, orderId });
    assert.strictEqual(detail.vendorOrders[0].items[0].thumbnailUrl, 'https://cdn.example.com/milk.jpg');
    assert.strictEqual(detail.vendorOrders[0].items[0].listingSlug, 'full-cream-fresh-milk');
    assert.strictEqual(detail.pricingBreakdown.totalAmount, 452.5);
    assert.strictEqual(detail.pricingBreakdown.platformCouponDiscount, 30);
    assert.strictEqual(detail.cancellationEligibility.eligible, false);
    assert.strictEqual(detail.cancellationEligibility.cutoffReason, 'ALREADY_DISPATCHED');
    assert.strictEqual(detail.vendorOrders[0].shipments[0].deliveryTasks[0].otpHash, undefined);
    assert.ok(detail.timeline.length >= 2);

    const receipt = await orderService.getCustomerOrderReceipt({ userId: userA, orderId });
    assert.strictEqual(receipt.receiptNumber, 'RCPT-ORD-20261111-9001');
    assert.strictEqual(receipt.vendorSections[0].items[0].title, 'Full Cream Fresh Milk 1L');
    assert.strictEqual(receipt.pricingBreakdown.totalAmount, 452.5);
  });

  it('allows pre-acceptance cancellation on prepaid order, restocks CONSUMED stock, and queues honest INITIATED refund', async () => {
    seedOrder({
      orderStatus: 'CONFIRMED',
      paymentStatus: 'PAID',
      fulfillmentStatus: 'PENDING_ACCEPTANCE',
      reservationStatus: 'CONSUMED',
      placedMinutesAgo: 3,
    });

    const res = await orderService.cancelCustomerOrder({
      userId: userA,
      orderId,
      reason: 'Ordered by mistake',
    });

    assert.strictEqual(res.success, true);
    assert.strictEqual(res.orderStatus, 'CANCELLED');
    // Must never falsely mark REFUNDED without verified provider confirmation
    assert.strictEqual(res.paymentStatus, 'REFUND_PENDING');
    assert.strictEqual(res.refundQueued, true);
    assert.strictEqual(res.refundState.refunds.length, 1);
    assert.strictEqual(res.refundState.refunds[0].status, 'INITIATED');

    // Consumed stock (onHand was 8 after capture) must be restocked back to 10
    const bal = harness.state.inventoryBalances.get(`${branchId}:${variantId}`);
    assert.strictEqual(bal.onHandQty, 10);
    assert.strictEqual(harness.state.stockReservations.get(resId).reservationStatus, 'RELEASED_CANCELLED');
    assert.ok(
      harness.state.inventoryMovements.some((m) => m.movementType === 'RESERVATION_RELEASE_CANCELLED')
    );

    // Notification & outbox recorded
    assert.strictEqual(harness.state.notifications.length, 1);
    assert.strictEqual(harness.state.notifications[0].notificationType, 'ORDER_CANCELLED');
    assert.strictEqual(harness.state.outboxEvents.length, 1);
    assert.strictEqual(harness.state.outboxEvents[0].eventType, 'ORDER_CANCELLED');
  });

  it('allows pre-acceptance cancellation on Digital POD order, releases held stock, invalidates POD QR, and marks payment CANCELLED', async () => {
    seedOrder({
      orderStatus: 'CONFIRMED_PENDING_POD_PAYMENT',
      paymentStatus: 'COLLECTION_DUE',
      fulfillmentStatus: 'PENDING_ACCEPTANCE',
      reservationStatus: 'ORDER_COMMITTED',
      intentStatus: 'AUTHORIZED_PENDING_POD_DELIVERY',
    });
    harness.state.doorstepPodQrs.push({
      id: 'qr-1',
      customerOrderId: orderId,
      status: 'ACTIVE',
    });

    const res = await orderService.cancelCustomerOrder({
      userId: userA,
      orderId,
      reason: 'Need to update delivery address',
    });

    assert.strictEqual(res.orderStatus, 'CANCELLED');
    assert.strictEqual(res.paymentStatus, 'CANCELLED');
    assert.strictEqual(res.refundQueued, false);
    assert.strictEqual(harness.state.doorstepPodQrs[0].status, 'INVALIDATED');
    assert.strictEqual(harness.state.paymentIntents[0].status, 'CANCELLED');

    const bal = harness.state.inventoryBalances.get(`${branchId}:${variantId}`);
    assert.strictEqual(bal.reservedQty, 0);
    assert.strictEqual(harness.state.stockReservations.get(resId).reservationStatus, 'RELEASED_CANCELLED');
  });

  it('rejects cancellation once vendor has accepted/packed or when cancellation window expired', async () => {
    // Case 1: Vendor accepted / preparing
    seedOrder({ fulfillmentStatus: 'PREPARING', placedMinutesAgo: 1 });
    await assert.rejects(
      () => orderService.cancelCustomerOrder({ userId: userA, orderId, reason: 'Too late' }),
      (err) => err.statusCode === 400 && err.details?.cutoffReason === 'VENDOR_ALREADY_ACCEPTED'
    );

    // Case 2: Cancellation window expired
    seedOrder({ fulfillmentStatus: 'PENDING_ACCEPTANCE', placedMinutesAgo: 30, cancellationWindowMinutes: 15 });
    await assert.rejects(
      () => orderService.cancelCustomerOrder({ userId: userA, orderId, reason: 'Window passed' }),
      (err) => err.statusCode === 400 && err.details?.cutoffReason === 'CANCELLATION_WINDOW_EXPIRED'
    );
  });
});

describe('Delivery Handover OTP Regeneration (Customer Order Endpoint)', () => {
  it('updates deliveryTask using canonical otpAttempts field (not otpAttemptCount) and verifies with hashHandoverOtp', async () => {
    const prevSecret = process.env.DELIVERY_OTP_SECRET;
    process.env.DELIVERY_OTP_SECRET = 'test_delivery_otp_secret_32_characters_minimum';

    try {
      const taskUpdates = [];
      const orderId = '11111111-1111-4111-8111-111111111111';
      const taskId = '22222222-2222-4222-8222-222222222222';
      const userId = '33333333-3333-4333-8333-333333333333';

      const mockPrisma = {
        customerOrder: {
          findUnique: async ({ where }) =>
            where.id === orderId ? { id: orderId, userId } : null,
        },
        deliveryTask: {
          findUnique: async ({ where }) =>
            where.id === taskId
              ? {
                  id: taskId,
                  taskNumber: 'TSK-OTP-9991',
                  taskStatus: 'OUT_FOR_DELIVERY',
                  isOtpVerified: false,
                  vendorOrder: { customerOrderId: orderId },
                  shipment: { vendorOrder: { customerOrderId: orderId } },
                }
              : null,
          update: async ({ where, data }) => {
            // Strictly reject invalid schema field name `otpAttemptCount`
            if (Object.prototype.hasOwnProperty.call(data, 'otpAttemptCount')) {
              throw new Error('Unknown argument `otpAttemptCount`. Did you mean `otpAttempts`?');
            }
            taskUpdates.push({ where, data });
            return { id: where.id, ...data };
          },
        },
      };

      const orderService = new OrderService({ prisma: mockPrisma });
      const controller = new OrderController(orderService);

      let responseStatus = null;
      let responseBody = null;
      const req = {
        auth: { userId },
        params: { id: orderId, taskId },
      };
      const res = {
        status(code) {
          responseStatus = code;
          return this;
        },
        json(payload) {
          responseBody = payload;
          return this;
        },
      };

      await controller.regenerateDeliveryHandoverOtp(req, res, (err) => {
        if (err) throw err;
      });

      assert.strictEqual(responseStatus, 200);
      assert.strictEqual(responseBody.success, true);
      assert.match(responseBody.data.handoverOtp, /^\d{6}$/);
      assert.strictEqual(taskUpdates.length, 1);
      assert.strictEqual(taskUpdates[0].data.otpAttempts, 0);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(taskUpdates[0].data, 'otpAttemptCount'), false);

      const { hashHandoverOtp } = require('../src/modules/delivery/deliveryOtp');
      assert.strictEqual(
        taskUpdates[0].data.otpHash,
        hashHandoverOtp(process.env.DELIVERY_OTP_SECRET, responseBody.data.handoverOtp)
      );
    } finally {
      if (prevSecret === undefined) {
        delete process.env.DELIVERY_OTP_SECRET;
      } else {
        process.env.DELIVERY_OTP_SECRET = prevSecret;
      }
    }
  });
});
