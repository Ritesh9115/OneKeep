// =========================================================================
// ONE KEEP — Part 2 Test Suite: Payments, Webhooks & Reservation Race Safety
// Validates:
// 1. Payment intent initialization and positive amount rules
// 2. Idempotent webhook event ingestion via gatewayProvider + eventId
// 3. Payment success vs Reservation expiry race condition protection
// 4. Atomic reservation consumption on payment success
// 5. Automatic double-entry ledger posting on payment webhook capture
// 6. Reservation release on payment failure
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const PaymentRepository = require('../src/repositories/PaymentRepository');
const PaymentService = require('../src/services/PaymentService');

function createPaymentTestHarness() {
  const state = {
    customerOrders: new Map(),
    vendorOrders: new Map(),
    paymentIntents: new Map(),
    webhookEvents: new Map(),
    paymentAllocations: new Map(),
    reservations: new Map(),
    balances: new Map(),
    movements: [],
    ledgerEntries: [],
  };

  const client = {
    customerOrder: {
      findUnique: async ({ where }) => {
        const co = state.customerOrders.get(where.id);
        if (!co) return null;
        const vos = [];
        for (const vo of state.vendorOrders.values()) {
          if (vo.customerOrderId === co.id) vos.push(vo);
        }
        return { ...co, vendorOrders: vos };
      },
      update: async ({ where, data }) => {
        const co = state.customerOrders.get(where.id);
        if (!co) throw new Error('Order not found');
        Object.assign(co, data);
        return co;
      },
    },
    paymentIntent: {
      create: async ({ data }) => {
        const id = `pi-${Date.now()}`;
        const record = { id, ...data, createdAt: new Date() };
        state.paymentIntents.set(id, record);
        return record;
      },
      findUnique: async ({ where }) => {
        const pi = state.paymentIntents.get(where.id);
        if (!pi) return null;
        const co = await client.customerOrder.findUnique({ where: { id: pi.customerOrderId } });
        return { ...pi, customerOrder: co };
      },
      update: async ({ where, data }) => {
        const pi = state.paymentIntents.get(where.id);
        if (!pi) throw new Error('Intent not found');
        Object.assign(pi, data);
        return pi;
      },
    },
    webhookEvent: {
      findUnique: async ({ where }) => {
        const key = `${where.gatewayProvider_eventId.gatewayProvider}:${where.gatewayProvider_eventId.eventId}`;
        return state.webhookEvents.get(key) || null;
      },
      create: async ({ data }) => {
        const id = `wh-${Date.now()}`;
        const key = `${data.gatewayProvider}:${data.eventId}`;
        const record = { id, ...data, createdAt: new Date() };
        state.webhookEvents.set(key, record);
        state.webhookEvents.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const ev = state.webhookEvents.get(where.id);
        if (!ev) throw new Error('Webhook not found');
        Object.assign(ev, data);
        return ev;
      },
    },
    paymentAllocation: {
      upsert: async ({ where, create, update }) => {
        const key = `${where.paymentIntentId_vendorOrderId.paymentIntentId}:${where.paymentIntentId_vendorOrderId.vendorOrderId}`;
        const existing = state.paymentAllocations.get(key);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const created = { id: `pa-${Date.now()}`, ...create };
        state.paymentAllocations.set(key, created);
        return created;
      },
    },
    stockReservation: {
      findUnique: async ({ where }) => state.reservations.get(where.id) || null,
      findMany: async ({ where = {} }) => {
        const results = [];
        for (const r of state.reservations.values()) {
          if (where.checkoutSessionId && r.checkoutSessionId !== where.checkoutSessionId) continue;
          if (where.id?.in && !where.id.in.includes(r.id)) continue;
          results.push(r);
        }
        return results;
      },
      update: async ({ where, data }) => {
        const r = state.reservations.get(where.id);
        if (!r) throw new Error('Reservation not found');
        Object.assign(r, data);
        return r;
      },
    },
    vendorLedgerEntry: {
      findFirst: async () => null,
      createMany: async ({ data }) => {
        for (const item of data) {
          state.ledgerEntries.push({ id: `vle-${state.ledgerEntries.length + 1}`, ...item });
        }
        return { count: data.length };
      },
    },
    $transaction: async (fn) => fn(client),
  };

  return { state, client };
}

describe('ONE KEEP — Part 2: Payments, Webhooks & Reservation Concurrency Safety', () => {
  let harness;
  let paymentRepo;
  let paymentService;
  let mockInventoryRepo;
  let mockLedgerRepo;

  beforeEach(() => {
    harness = createPaymentTestHarness();
    paymentRepo = new PaymentRepository(harness.client);

    // Mock inventory repo with atomic consume/cancel tracking
    mockInventoryRepo = {
      consumedReservations: [],
      cancelledReservations: [],
      consumeReservation: async ({ reservationId }) => {
        mockInventoryRepo.consumedReservations.push(reservationId);
        const r = harness.state.reservations.get(reservationId);
        if (r) r.reservationStatus = 'CONSUMED';
        return { success: true };
      },
      cancelReservation: async ({ reservationId }) => {
        mockInventoryRepo.cancelledReservations.push(reservationId);
        const r = harness.state.reservations.get(reservationId);
        if (r) r.reservationStatus = 'RELEASED_CANCELLED';
        return { success: true };
      },
    };

    // Mock ledger repo
    mockLedgerRepo = {
      postedOrders: [],
      postOrderPaymentLedger: async ({ vendorOrder }) => {
        mockLedgerRepo.postedOrders.push(vendorOrder.id);
        return { journalBatchId: `jb-${Date.now()}`, entryCount: 3 };
      },
    };

    mockOrderRepo = {
      cancelledOrders: [],
      transitionVendorOrderStatus: async ({ vendorOrderId, newStatus, reason }) => {
        mockOrderRepo.cancelledOrders.push({ vendorOrderId, newStatus, reason });
        const vo = harness.state.vendorOrders.get(vendorOrderId);
        if (vo) vo.fulfillmentStatus = newStatus;
        return { success: true, newStatus };
      },
    };

    mockFulfilmentRepo = {
      refundsCreated: [],
      createRefund: async (params) => {
        mockFulfilmentRepo.refundsCreated.push(params);
        return { isDuplicate: false, refund: { id: `ref-${Date.now()}`, ...params } };
      },
    };

    paymentService = new PaymentService({
      prisma: harness.client,
      paymentRepo,
      inventoryRepo: mockInventoryRepo,
      ledgerRepo: mockLedgerRepo,
      orderRepo: mockOrderRepo,
      fulfilmentRepo: mockFulfilmentRepo,
    });

    // Seed master customer order and child vendor order
    harness.state.customerOrders.set('co-1', {
      id: 'co-1',
      totalAmount: new Prisma.Decimal('300.00'),
      currency: 'INR',
      checkoutSessionId: 'sess-co-1',
      paymentStatus: 'PENDING',
      orderStatus: 'PLACED',
    });

    harness.state.vendorOrders.set('vo-1', {
      id: 'vo-1',
      customerOrderId: 'co-1',
      vendorId: 'vendor-fresh-mart',
      totalAmount: new Prisma.Decimal('300.00'),
      vendorPayoutAmount: new Prisma.Decimal('270.00'),
      commissionAmount: new Prisma.Decimal('30.00'),
      deliveryFeeAmount: new Prisma.Decimal('0.00'),
      currency: 'INR',
      fulfillmentStatus: 'PENDING_ACCEPTANCE',
    });
  });

  it('records webhook events idempotently and returns alreadyProcessed for duplicates', async () => {
    const payload = { id: 'evt_100', paymentIntentId: 'pi-dummy' };

    const first = await paymentRepo.recordWebhookEvent({
      gatewayProvider: 'RAZORPAY',
      eventId: 'evt_100',
      eventType: 'payment_intent.succeeded',
      payloadJson: payload,
    });
    assert.equal(first.isDuplicate, false);

    const second = await paymentRepo.recordWebhookEvent({
      gatewayProvider: 'RAZORPAY',
      eventId: 'evt_100',
      eventType: 'payment_intent.succeeded',
      payloadJson: payload,
    });
    assert.equal(second.isDuplicate, true);
  });

  it('atomically consumes reservations, updates order to PAID, and posts ledger entries on payment success with realistic webhook payload', async () => {
    // 1. Create intent
    const intent = await paymentRepo.createPaymentIntent({
      customerOrderId: 'co-1',
      gatewayProvider: 'RAZORPAY',
      idempotencyKey: 'idemp-pi-1',
      amount: '300.00',
    });

    // 2. Active reservation linked via checkoutSessionId (no internal reservation IDs in webhook)
    harness.state.reservations.set('res-active-1', {
      id: 'res-active-1',
      checkoutSessionId: 'sess-co-1',
      reservationStatus: 'ACTIVE',
    });

    // 3. Process webhook with realistic provider payload (no reservationIds provided)
    const result = await paymentService.processWebhookEvent({
      gatewayProvider: 'RAZORPAY',
      eventId: 'evt_success_1',
      eventType: 'payment_intent.succeeded',
      payload: {
        paymentIntentId: intent.id,
        gatewayTransactionId: 'txn_gateway_999',
        amount: '300.00',
        currency: 'INR',
      },
    });

    assert.equal(result.success, true);
    assert.equal(result.status, 'CAPTURED');

    // Customer order is PAID
    const order = await harness.client.customerOrder.findUnique({ where: { id: 'co-1' } });
    assert.equal(order.paymentStatus, 'PAID');

    // Reservation was resolved from DB and consumed
    assert.deepEqual(mockInventoryRepo.consumedReservations, ['res-active-1']);

    // Ledger was posted
    assert.deepEqual(mockLedgerRepo.postedOrders, ['vo-1']);
  });

  it('detects expired reservations on late payment and initiates safe refund workflow (Audit Priority 1.4)', async () => {
    const intent = await paymentRepo.createPaymentIntent({
      customerOrderId: 'co-1',
      gatewayProvider: 'RAZORPAY',
      idempotencyKey: 'idemp-pi-race',
      amount: '300.00',
    });

    // Reservation expired before payment webhook arrived
    harness.state.reservations.set('res-expired-1', {
      id: 'res-expired-1',
      checkoutSessionId: 'sess-co-1',
      reservationStatus: 'RELEASED_EXPIRED',
    });

    // Webhook succeeds with reconciliation outcome instead of crashing/abandoning funds
    const result = await paymentService.processWebhookEvent({
      gatewayProvider: 'RAZORPAY',
      eventId: 'evt_race_1',
      eventType: 'payment_intent.succeeded',
      payload: { paymentIntentId: intent.id, amount: '300.00', currency: 'INR' },
    });

    assert.equal(result.success, true);
    assert.equal(result.status, 'EXPIRED_RESERVATION_REFUND_QUEUED');
    assert.equal(result.refundInitiated, true);

    // Master order transitioned to EXPIRED_RESERVATION_REFUND_PENDING
    const order = await harness.client.customerOrder.findUnique({ where: { id: 'co-1' } });
    assert.equal(order.orderStatus, 'EXPIRED_RESERVATION_REFUND_PENDING');
    assert.equal(order.paymentStatus, 'REFUND_PENDING');

    // Vendor order transitioned to CANCELLED
    const cancelledTransition = mockOrderRepo.cancelledOrders.find((t) => t.vendorOrderId === 'vo-1');
    assert.ok(cancelledTransition);
    assert.equal(cancelledTransition.newStatus, 'CANCELLED');

    // Automated refund was enqueued with stable idempotency key
    assert.equal(mockFulfilmentRepo.refundsCreated.length, 1);
    assert.equal(mockFulfilmentRepo.refundsCreated[0].idempotencyKey, 'expired_reservation_refund_vo-1');
    assert.equal(mockFulfilmentRepo.refundsCreated[0].amount.toString(), '300');

    // Reservation was NOT consumed (prevent overselling)
    assert.equal(mockInventoryRepo.consumedReservations.length, 0);

    // Ledger order payout was NOT posted
    assert.equal(mockLedgerRepo.postedOrders.length, 0);
  });

  it('releases reservations immediately when payment attempt fails', async () => {
    const intent = await paymentRepo.createPaymentIntent({
      customerOrderId: 'co-1',
      gatewayProvider: 'RAZORPAY',
      idempotencyKey: 'idemp-pi-fail',
      amount: '300.00',
    });

    harness.state.reservations.set('res-to-cancel', {
      id: 'res-to-cancel',
      checkoutSessionId: 'sess-co-1',
      reservationStatus: 'ACTIVE',
    });

    const result = await paymentService.processWebhookEvent({
      gatewayProvider: 'RAZORPAY',
      eventId: 'evt_fail_1',
      eventType: 'payment_intent.failed',
      payload: { paymentIntentId: intent.id, error: 'Customer card declined' },
    });

    assert.equal(result.status, 'PAYMENT_FAILED');
    assert.deepEqual(mockInventoryRepo.cancelledReservations, ['res-to-cancel']);
  });
});
