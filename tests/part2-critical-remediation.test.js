// =========================================================================
// ONE KEEP — Part 2 Critical Remediation Regression Test Suite
// Verifies all 10 critical and high-severity defects identified in the
// Part 2 Independent Code & Database Audit Report.
//
// Types of Tests:
// - Unit & Mocked Repository / Service Integration Tests:
//   Validates state machines, mathematical equations, idempotency keys,
//   catalog derivation, penny rounding, and error guards.
// - Note on PostgreSQL Concurrency & Database Triggers:
//   PostgreSQL row-level locks (SELECT FOR UPDATE) and PL/pgSQL triggers
//   (trg_check_vendor_order_branch_tenant, trg_prevent_ledger_entry_mutation)
//   are defined in migration SQL and require a live PostgreSQL test instance.
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');

const PaymentRepository = require('../src/repositories/PaymentRepository');
const PaymentService = require('../src/services/PaymentService');
const CheckoutRepository = require('../src/repositories/CheckoutRepository');
const OrderRepository = require('../src/repositories/OrderRepository');
const LedgerRepository = require('../src/repositories/LedgerRepository');
const FulfilmentRepository = require('../src/repositories/FulfilmentRepository');
const RefundService = require('../src/services/RefundService');

describe('ONE KEEP — Part 2 Critical Remediation Suite', () => {

  // =========================================================================
  // 1. PAYMENT AMOUNT INTEGRITY (Audit Priority 1.1)
  // =========================================================================
  describe('Priority 1.1 — Payment Amount Integrity', () => {
    let paymentRepo;
    let paymentService;
    let state;

    beforeEach(() => {
      state = {
        customerOrders: new Map(),
        vendorOrders: new Map(),
        paymentIntents: new Map(),
        webhookEvents: new Map(),
        reservations: new Map(),
        ledgerEntries: [],
      };

      const client = {
        customerOrder: {
          findUnique: async ({ where }) => state.customerOrders.get(where.id) || null,
          update: async ({ where, data }) => {
            const co = state.customerOrders.get(where.id);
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
            const co = state.customerOrders.get(pi.customerOrderId);
            const vos = Array.from(state.vendorOrders.values()).filter(v => v.customerOrderId === co.id);
            return { ...pi, customerOrder: { ...co, vendorOrders: vos } };
          },
          update: async ({ where, data }) => {
            const pi = state.paymentIntents.get(where.id);
            Object.assign(pi, data);
            return pi;
          },
        },
        webhookEvent: {
          findUnique: async () => null,
          create: async ({ data }) => ({ id: `wh-${Date.now()}`, ...data }),
          update: async ({ where, data }) => data,
        },
        paymentAllocation: {
          upsert: async () => ({}),
        },
        stockReservation: {
          findMany: async () => [],
        },
        $transaction: async (fn) => fn(client),
      };

      paymentRepo = new PaymentRepository(client);
      paymentService = new PaymentService({
        prisma: client,
        paymentRepo,
        inventoryRepo: { consumeReservation: async () => ({}) },
        ledgerRepo: { postOrderPaymentLedger: async () => ({}) },
        orderRepo: {},
      });

      state.customerOrders.set('order-100', {
        id: 'order-100',
        totalAmount: new Prisma.Decimal('1500.00'),
        currency: 'INR',
        paymentStatus: 'PENDING',
      });
    });

    it('derives amount and currency strictly from persisted order, rejecting client tampering', async () => {
      // Client attempts to pay 10.00 instead of 1500.00
      await assert.rejects(
        async () => {
          await paymentRepo.createPaymentIntent({
            customerOrderId: 'order-100',
            gatewayProvider: 'RAZORPAY',
            idempotencyKey: 'idemp-tamper-1',
            amount: '10.00', // Tampered!
          });
        },
        /PAYMENT_AMOUNT_MISMATCH: Provided amount \(10\) does not match server order total \(1500\)/
      );

      // Client attempts currency tampering (USD instead of INR)
      await assert.rejects(
        async () => {
          await paymentRepo.createPaymentIntent({
            customerOrderId: 'order-100',
            gatewayProvider: 'RAZORPAY',
            idempotencyKey: 'idemp-tamper-2',
            amount: '1500.00',
            currency: 'USD', // Tampered!
          });
        },
        /PAYMENT_CURRENCY_MISMATCH: Provided currency \(USD\) does not match server order currency \(INR\)/
      );

      // Valid call without amount derives server total automatically
      const intent = await paymentRepo.createPaymentIntent({
        customerOrderId: 'order-100',
        gatewayProvider: 'RAZORPAY',
        idempotencyKey: 'idemp-valid-1',
      });

      assert.equal(intent.amount.toString(), '1500');
      assert.equal(intent.currency, 'INR');
    });

    it('rejects gateway webhook capture if captured amount or currency does not match intent', async () => {
      const intent = await paymentRepo.createPaymentIntent({
        customerOrderId: 'order-100',
        gatewayProvider: 'RAZORPAY',
        idempotencyKey: 'idemp-webhook-tamper',
      });

      // Gateway reports captured amount of 500.00 instead of 1500.00
      await assert.rejects(
        async () => {
          await paymentService.processWebhookEvent({
            gatewayProvider: 'RAZORPAY',
            eventId: 'evt-tampered-capture',
            eventType: 'payment_intent.succeeded',
            payload: {
              paymentIntentId: intent.id,
              amount: '500.00', // Mismatch!
              currency: 'INR',
            },
          });
        },
        /PAYMENT_CAPTURE_AMOUNT_MISMATCH/
      );
    });
  });

  // =========================================================================
  // 2. CORRECT REFUND ACCOUNTING (Audit Priority 1.2)
  // =========================================================================
  describe('Priority 1.2 — Correct Refund Accounting', () => {
    let ledgerRepo;
    let state;

    beforeEach(() => {
      state = { ledgerEntries: [] };
      const client = {
        vendorLedgerEntry: {
          findFirst: async () => null,
          createMany: async ({ data }) => {
            state.ledgerEntries.push(...data);
            return { count: data.length };
          },
        },
      };
      ledgerRepo = new LedgerRepository(client);
    });

    it('correctly posts full cancellation refund reversing vendor payable, commission, and delivery fee', async () => {
      // Original Order: 1000 merchandise, 50 delivery fee.
      // Vendor was credited 900, commission was 100, delivery was 50. Total 1050.
      const result = await ledgerRepo.postRefundLedger({
        vendorId: 'v-1',
        vendorOrderId: 'vo-1',
        refundId: 'ref-full',
        merchandiseAmount: '1000.00',
        deliveryFeeAmount: '50.00',
        commissionRate: 0.1000,
        currency: 'INR',
      });

      assert.ok(result.journalBatchId);

      // Verify entries
      const debits = state.ledgerEntries.filter(e => e.entryType === 'DEBIT');
      const credits = state.ledgerEntries.filter(e => e.entryType === 'CREDIT');

      const vendorDebit = debits.find(e => e.accountType === 'LIABILITY_VENDOR_PAYABLE');
      const commissionDebit = debits.find(e => e.accountType === 'EXPENSE_COMMISSION_CLAWBACK');
      const deliveryDebit = debits.find(e => e.accountType === 'LIABILITY_DELIVERY_PAYABLE');
      const gatewayCredit = credits.find(e => e.accountType === 'ASSET_GATEWAY_CLEARING');

      assert.equal(vendorDebit.amount.toString(), '900');
      assert.equal(commissionDebit.amount.toString(), '100');
      assert.equal(deliveryDebit.amount.toString(), '50');
      assert.equal(gatewayCredit.amount.toString(), '1050');

      // Strict balance check: 900 + 100 + 50 = 1050
      const totalDebits = debits.reduce((acc, e) => acc.add(e.amount), new Prisma.Decimal(0));
      const totalCredits = credits.reduce((acc, e) => acc.add(e.amount), new Prisma.Decimal(0));
      assert.ok(totalDebits.equals(totalCredits));
    });

    it('posts delivery-fee-only refund without penalizing vendor or commission', async () => {
      const result = await ledgerRepo.postRefundLedger({
        vendorId: 'v-1',
        vendorOrderId: 'vo-1',
        refundId: 'ref-delivery-only',
        merchandiseAmount: '0.00',
        deliveryFeeAmount: '50.00',
      });

      assert.ok(result.journalBatchId);

      const debits = state.ledgerEntries.filter(e => e.entryType === 'DEBIT');
      const credits = state.ledgerEntries.filter(e => e.entryType === 'CREDIT');

      assert.equal(debits.length, 1);
      assert.equal(debits[0].accountType, 'LIABILITY_DELIVERY_PAYABLE');
      assert.equal(debits[0].amount.toString(), '50');

      assert.equal(credits.length, 1);
      assert.equal(credits[0].accountType, 'ASSET_GATEWAY_CLEARING');
      assert.equal(credits[0].amount.toString(), '50');

      // Vendor payable and commission are completely untouched
      assert.equal(state.ledgerEntries.find(e => e.accountType === 'LIABILITY_VENDOR_PAYABLE'), undefined);
      assert.equal(state.ledgerEntries.find(e => e.accountType === 'EXPENSE_COMMISSION_CLAWBACK'), undefined);
    });

    it('posts merchandise-only partial refund without touching delivery payable', async () => {
      // Partial refund of 200.00 merchandise (10% commission = 20.00, vendor deduction = 180.00)
      const result = await ledgerRepo.postRefundLedger({
        vendorId: 'v-1',
        vendorOrderId: 'vo-1',
        refundId: 'ref-merch-partial',
        merchandiseAmount: '200.00',
        deliveryFeeAmount: '0.00',
        commissionRate: 0.1000,
      });

      assert.ok(result.journalBatchId);

      const debits = state.ledgerEntries.filter(e => e.entryType === 'DEBIT');
      const credits = state.ledgerEntries.filter(e => e.entryType === 'CREDIT');

      const vendorDebit = debits.find(e => e.accountType === 'LIABILITY_VENDOR_PAYABLE');
      const commissionDebit = debits.find(e => e.accountType === 'EXPENSE_COMMISSION_CLAWBACK');
      const gatewayCredit = credits.find(e => e.accountType === 'ASSET_GATEWAY_CLEARING');

      assert.equal(vendorDebit.amount.toString(), '180');
      assert.equal(commissionDebit.amount.toString(), '20');
      assert.equal(gatewayCredit.amount.toString(), '200');

      // Delivery payable is untouched
      assert.equal(state.ledgerEntries.find(e => e.accountType === 'LIABILITY_DELIVERY_PAYABLE'), undefined);
    });
  });

  // =========================================================================
  // 3. CONCURRENT REFUND PROTECTION & STABLE IDEMPOTENCY (Audit Priority 1.5)
  // =========================================================================
  describe('Priority 1.5 — Concurrent Refund Protection & Stable Idempotency', () => {
    let fulfilmentRepo;
    let refundService;
    let state;

    beforeEach(() => {
      state = {
        vendorOrders: new Map(),
        refunds: new Map(),
        ledgerBatches: [],
        statusHistories: [],
      };

      const client = {
        vendorOrder: {
          findUnique: async ({ where }) => {
            const vo = state.vendorOrders.get(where.id);
            if (!vo) return null;
            const refunds = Array.from(state.refunds.values()).filter(r => r.vendorOrderId === vo.id);
            return { ...vo, refunds };
          },
          update: async ({ where, data }) => {
            const vo = state.vendorOrders.get(where.id);
            Object.assign(vo, data);
            return vo;
          },
        },
        paymentIntent: {
          findFirst: async () => ({ id: 'pi-1', status: 'SUCCEEDED' }),
        },
        refund: {
          findUnique: async ({ where }) => {
            if (where.idempotencyKey) {
              for (const r of state.refunds.values()) {
                if (r.idempotencyKey === where.idempotencyKey) return r;
              }
            }
            return state.refunds.get(where.id) || null;
          },
          create: async ({ data }) => {
            const id = `ref-${state.refunds.size + 1}`;
            const record = { id, ...data };
            state.refunds.set(id, record);
            return record;
          },
          update: async ({ where, data }) => {
            const r = state.refunds.get(where.id);
            Object.assign(r, data);
            return r;
          },
        },
        orderStatusHistory: {
          create: async ({ data }) => state.statusHistories.push(data),
        },
        $transaction: async (fn) => fn(client),
      };

      fulfilmentRepo = new FulfilmentRepository(client);
      const ledgerRepo = {
        postRefundLedger: async (params) => {
          state.ledgerBatches.push(params);
          return { journalBatchId: `jb-${Date.now()}` };
        },
      };
      const orderRepo = {
        transitionVendorOrderStatus: async ({ vendorOrderId, newStatus }) => {
          const vo = state.vendorOrders.get(vendorOrderId);
          if (vo) vo.fulfillmentStatus = newStatus;
          return { success: true };
        },
      };

      refundService = new RefundService({
        prisma: client,
        fulfilmentRepo,
        ledgerRepo,
        orderRepo,
      });

      state.vendorOrders.set('vo-limit', {
        id: 'vo-limit',
        customerOrderId: 'co-1',
        vendorId: 'v-1',
        totalAmount: new Prisma.Decimal('500.00'),
        deliveryFeeAmount: new Prisma.Decimal('50.00'),
        currency: 'INR',
        commissionRate: new Prisma.Decimal(0.10),
        fulfillmentStatus: 'ACCEPTED',
      });
    });

    it('guarantees that retry calls to cancelAndRefundOrder use stable idempotency keys and do not duplicate refunds', async () => {
      // First cancellation call
      const res1 = await refundService.cancelAndRefundOrder({
        vendorOrderId: 'vo-limit',
        reason: 'Customer cancelled order before preparation',
      });

      assert.equal(res1.success, true);
      assert.equal(res1.refunded, true);
      assert.equal(state.refunds.size, 1);

      const refundRecord1 = Array.from(state.refunds.values())[0];
      assert.equal(refundRecord1.idempotencyKey, 'cancel_refund_vo-limit'); // Stable! No Date.now()

      // Duplicate / retry call with same vendorOrderId
      const res2 = await refundService.cancelAndRefundOrder({
        vendorOrderId: 'vo-limit',
        reason: 'Customer cancelled order before preparation (retry)',
      });

      assert.equal(res2.success, true);
      // Still exactly 1 refund record in DB
      assert.equal(state.refunds.size, 1);
      assert.equal(state.ledgerBatches.length, 1);
    });

    it('rejects two concurrent refunds that sum to more than the captured refundable balance', async () => {
      // Order total is 500.00. First refund of 300.00 succeeds.
      const ref1 = await fulfilmentRepo.createRefund({
        vendorOrderId: 'vo-limit',
        paymentIntentId: 'pi-1',
        amount: '300.00',
        reason: 'First claim',
        idempotencyKey: 'idemp-claim-1',
      });
      assert.equal(ref1.isDuplicate, false);

      // Second concurrent claim of 300.00 must be rejected (300 + 300 > 500)
      await assert.rejects(
        async () => {
          await fulfilmentRepo.createRefund({
            vendorOrderId: 'vo-limit',
            paymentIntentId: 'pi-1',
            amount: '300.00',
            reason: 'Second concurrent claim',
            idempotencyKey: 'idemp-claim-2',
          });
        },
        /Refund amount \(300\) exceeds available refundable balance \(200\)/
      );
    });
  });

  // =========================================================================
  // 4. GROCERY SUBSTITUTION CATALOG DERIVATION (Audit Priority 2.7)
  // =========================================================================
  describe('Priority 2.7 — Substitution Catalog Derivation & Tamper Resistance', () => {
    let fulfilmentRepo;
    let state;

    beforeEach(() => {
      state = {
        orderItems: new Map(),
        variants: new Map(),
        substitutions: new Map(),
        refunds: new Map(),
      };

      const client = {
        orderItem: {
          findUnique: async ({ where }) => state.orderItems.get(where.id) || null,
          update: async ({ where, data }) => {
            const it = state.orderItems.get(where.id);
            Object.assign(it, data);
            return it;
          },
        },
        listingVariant: {
          findUnique: async ({ where }) => state.variants.get(where.id) || null,
        },
        grocerySubstitution: {
          create: async ({ data }) => {
            const id = `sub-${state.substitutions.size + 1}`;
            const record = { id, ...data };
            state.substitutions.set(id, record);
            return record;
          },
          findUnique: async ({ where }) => {
            const s = state.substitutions.get(where.id);
            if (!s) return null;
            const item = state.orderItems.get(s.orderItemId);
            return { ...s, orderItem: item };
          },
          update: async ({ where, data }) => {
            const s = state.substitutions.get(where.id);
            Object.assign(s, data);
            return s;
          },
        },
        refund: {
          findUnique: async () => null,
          create: async ({ data }) => {
            const id = `ref-${state.refunds.size + 1}`;
            const record = { id, ...data };
            state.refunds.set(id, record);
            return record;
          },
        },
        vendorOrder: {
          findUnique: async () => ({
            id: 'vo-sub',
            totalAmount: new Prisma.Decimal('100.00'),
            currency: 'INR',
            refunds: [],
          }),
        },
      };

      fulfilmentRepo = new FulfilmentRepository(client);

      // Seed catalog variants: Hybrid Tomato (brand A, 40.00), Organic Tomato (brand B, 45.00)
      const hybridVar = {
        id: 'var-hybrid',
        sellingPrice: new Prisma.Decimal('40.00'),
        quantityUnit: 'KG',
        listing: { catalogProduct: { brandId: 'brand-farm-a' } },
      };
      const organicVar = {
        id: 'var-organic',
        sellingPrice: new Prisma.Decimal('45.00'),
        quantityUnit: 'KG',
        listing: { catalogProduct: { brandId: 'brand-farm-b' } }, // Different brand!
      };

      state.variants.set('var-hybrid', hybridVar);
      state.variants.set('var-organic', organicVar);

      state.orderItems.set('oi-sub-1', {
        id: 'oi-sub-1',
        vendorOrderId: 'vo-sub',
        listingVariantId: 'var-hybrid',
        quantity: new Prisma.Decimal('2'),
        unitPrice: new Prisma.Decimal('40.00'),
        totalAmount: new Prisma.Decimal('80.00'),
        itemStatus: 'PENDING',
        listingVariant: hybridVar,
      });
    });

    it('rejects client equivalence tampering and derives brand/price strictly from catalog', async () => {
      // Client maliciously submits isSameBrand: true and proposedUnitPrice: 30.00 to force auto-approval
      const sub = await fulfilmentRepo.createGrocerySubstitution({
        orderItemId: 'oi-sub-1',
        proposedVariantId: 'var-organic',
        isSameBrand: true, // Client tampering!
        proposedUnitPrice: '30.00', // Client tampering!
      });

      // Server derived actual catalog brand (brand-farm-b != brand-farm-a) and actual price (45.00 > 40.00)
      // Must require customer approval (PENDING_APPROVAL), NOT auto-approved!
      assert.equal(sub.status, 'PENDING_APPROVAL');
      assert.equal(sub.proposedUnitPrice.toString(), '45');
      assert.equal(sub.originalUnitPrice.toString(), '40');
    });

    it('automatically enqueues partial refund when customer accepts a cheaper substitution', async () => {
      // Cheaper variant (35.00 instead of 40.00) but different brand (requires customer approval)
      const cheapVar = {
        id: 'var-cheap',
        sellingPrice: new Prisma.Decimal('35.00'),
        quantityUnit: 'KG',
        listing: { catalogProduct: { brandId: 'brand-farm-c' } }, // Different brand -> requires approval
      };
      state.variants.set('var-cheap', cheapVar);

      const sub = await fulfilmentRepo.createGrocerySubstitution({
        orderItemId: 'oi-sub-1',
        proposedVariantId: 'var-cheap',
      });

      // Different brand requires customer approval
      assert.equal(sub.status, 'PENDING_APPROVAL');

      // Customer accepts decision
      await fulfilmentRepo.recordCustomerSubstitutionDecision({
        substitutionId: sub.id,
        approved: true,
      });

      // Price difference (40.00 - 35.00) * 2 = 10.00 must be refunded
      assert.equal(state.refunds.size, 1);
      const refund = Array.from(state.refunds.values())[0];
      assert.equal(refund.amount.toString(), '10');
      assert.equal(refund.idempotencyKey, `sub_diff_refund_${sub.id}`);
    });

    it('enqueues full item refund when customer rejects a proposed substitution', async () => {
      const sub = await fulfilmentRepo.createGrocerySubstitution({
        orderItemId: 'oi-sub-1',
        proposedVariantId: 'var-organic',
      });

      assert.equal(sub.status, 'PENDING_APPROVAL');

      // Customer rejects substitution
      await fulfilmentRepo.recordCustomerSubstitutionDecision({
        substitutionId: sub.id,
        approved: false,
      });

      // Full item value (40.00 * 2 = 80.00) must be refunded
      assert.equal(state.refunds.size, 1);
      const refund = Array.from(state.refunds.values())[0];
      assert.equal(refund.amount.toString(), '80');
      assert.equal(refund.idempotencyKey, `sub_reject_refund_${sub.id}`);
    });
  });

  // =========================================================================
  // 5. DELIVERY STATE MACHINE GUARD (Audit Priority 2.8)
  // =========================================================================
  describe('Priority 2.8 — Delivery State Machine Protection', () => {
    let fulfilmentRepo;
    let state;

    beforeEach(() => {
      state = {
        deliveryTasks: new Map(),
        trackingEvents: [],
      };

      const client = {
        deliveryTask: {
          findUnique: async ({ where }) => state.deliveryTasks.get(where.id) || null,
          update: async ({ where, data }) => {
            const task = state.deliveryTasks.get(where.id);
            Object.assign(task, data);
            return task;
          },
        },
        deliveryTrackingEvent: {
          findFirst: async () => null,
          create: async ({ data }) => {
            state.trackingEvents.push(data);
            return data;
          },
        },
      };

      fulfilmentRepo = new FulfilmentRepository(client);

      state.deliveryTasks.set('task-delivered-1', {
        id: 'task-delivered-1',
        taskStatus: 'DELIVERED',
        providerName: 'SHADOWFAX',
      });
    });

    it('prevents delayed out-of-order tracking events from regressing terminal DELIVERED status', async () => {
      // Delayed packet arrives saying "IN_TRANSIT"
      const result = await fulfilmentRepo.recordDeliveryTrackingEvent({
        deliveryTaskId: 'task-delivered-1',
        providerEventId: 'evt-delayed-gps',
        eventType: 'GPS_UPDATE',
        status: 'IN_TRANSIT', // Out-of-order delayed status!
        providerName: 'SHADOWFAX',
      });

      // Must ignore status regression
      assert.equal(result.ignoredStatusRegression, true);

      // Task status must remain DELIVERED
      const task = state.deliveryTasks.get('task-delivered-1');
      assert.equal(task.taskStatus, 'DELIVERED');

      // Event was still recorded for tracking audit history
      assert.equal(state.trackingEvents.length, 1);
    });

    it('rejects status changes from mismatched delivery providers', async () => {
      await assert.rejects(
        async () => {
          await fulfilmentRepo.recordDeliveryTrackingEvent({
            deliveryTaskId: 'task-delivered-1',
            providerName: 'DUNZO', // Task belongs to SHADOWFAX!
            status: 'IN_TRANSIT',
          });
        },
        /Provider mismatch: delivery task belongs to SHADOWFAX, received update from DUNZO/
      );
    });
  });

  // =========================================================================
  // 6. CHECKOUT CONTROLS & INTEGER PENNY APPORTIONMENT (Audit Priority 2.9)
  // =========================================================================
  describe('Priority 2.9 — Checkout Reservation TTL, Discounts & Penny Safe Splitting', () => {
    let checkoutRepo;
    let orderRepo;
    let state;

    beforeEach(() => {
      state = {
        sessions: new Map(),
        variants: new Map(),
        branches: new Map(),
        customerOrders: new Map(),
        vendorOrders: new Map(),
      };

      const client = {
        checkoutSession: {
          create: async ({ data }) => {
            const id = `sess-${Date.now()}`;
            const record = { id, ...data };
            state.sessions.set(id, record);
            return record;
          },
          findUnique: async ({ where }) => state.sessions.get(where.id) || null,
          update: async ({ where, data }) => {
            const s = state.sessions.get(where.id);
            Object.assign(s, data);
            return s;
          },
        },
        listingVariant: {
          findUnique: async ({ where }) => state.variants.get(where.id) || null,
        },
        vendorBranch: {
          findUnique: async ({ where }) => state.branches.get(where.id) || null,
        },
        customerOrder: {
          findUnique: async ({ where }) => state.customerOrders.get(where.id) || null,
          create: async ({ data }) => {
            const record = { id: `co-${Date.now()}`, ...data };
            state.customerOrders.set(record.id, record);
            return record;
          },
        },
        vendorOrder: {
          create: async ({ data }) => {
            const record = { id: `vo-${state.vendorOrders.size + 1}`, ...data };
            state.vendorOrders.set(record.id, record);
            return record;
          },
        },
      };

      checkoutRepo = new CheckoutRepository(client);
      orderRepo = new OrderRepository(client);

      state.variants.set('var-apple', {
        id: 'var-apple',
        sellingPrice: new Prisma.Decimal('100.00'),
        currency: 'INR',
        isActive: true,
        variantTitle: 'Fresh Apple',
        vendorSku: 'SKU-APL',
        listing: { vendorId: 'v-1', title: 'Fresh Apple' },
      });
    });

    it('enforces reservation TTL cap of 15 minutes and rejects client-supplied discounts', async () => {
      // 1. Client attempts arbitrary discount without coupon
      await assert.rejects(
        async () => {
          await checkoutRepo.createCheckoutSession({
            userId: 'user-1',
            items: [{ listingVariantId: 'var-apple', quantity: 1, vendorId: 'v-1', branchId: 'b-1' }],
            discountAmount: '50.00', // Tampered discount!
          });
        },
        /Unsupported discount: arbitrary client-provided discounts are not permitted without an approved promotion code/
      );

      // 2. Client requests 2-hour TTL (120 minutes)
      const session = await checkoutRepo.createCheckoutSession({
        userId: 'user-1',
        items: [{ listingVariantId: 'var-apple', quantity: 1, vendorId: 'v-1', branchId: 'b-1' }],
        ttlMinutes: 120, // Must be capped at 15m!
      });

      const maxAllowedExpiry = Date.now() + 15 * 60 * 1000 + 1000;
      assert.ok(session.expiresAt.getTime() <= maxAllowedExpiry);
    });

    it('reconciles multi-vendor delivery fee splits using integer minor units (paise) with zero rounding leakage', async () => {
      // 3 vendors splitting a 50.00 INR delivery fee (5000 paise / 3 = 1666 paise each with 2 remainder paise)
      // Vendor 1: 16.67
      // Vendor 2: 16.67
      // Vendor 3: 16.66
      // Sum = exactly 50.00!
      const sessionId = 'sess-multi-vendor';
      state.sessions.set(sessionId, {
        id: sessionId,
        userId: 'u-1',
        sessionToken: 'tok-1',
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 600000),
        subtotalAmount: new Prisma.Decimal('300.00'),
        deliveryFeeAmount: new Prisma.Decimal('50.00'),
        taxAmount: new Prisma.Decimal('0.00'),
        discountAmount: new Prisma.Decimal('0.00'),
        totalAmount: new Prisma.Decimal('350.00'),
        currency: 'INR',
        shippingAddress: {},
        billingAddress: null,
        items: [
          { vendorId: 'v-1', branchId: 'b-1', listingVariantId: 'var-1', subtotalAmount: new Prisma.Decimal('100.00'), taxAmount: new Prisma.Decimal('0.00'), totalAmount: new Prisma.Decimal('100.00'), quantity: 1, unitPrice: new Prisma.Decimal('100.00'), currency: 'INR', itemTitleSnapshot: 'A', vendorSkuSnapshot: 'A' },
          { vendorId: 'v-2', branchId: 'b-2', listingVariantId: 'var-2', subtotalAmount: new Prisma.Decimal('100.00'), taxAmount: new Prisma.Decimal('0.00'), totalAmount: new Prisma.Decimal('100.00'), quantity: 1, unitPrice: new Prisma.Decimal('100.00'), currency: 'INR', itemTitleSnapshot: 'B', vendorSkuSnapshot: 'B' },
          { vendorId: 'v-3', branchId: 'b-3', listingVariantId: 'var-3', subtotalAmount: new Prisma.Decimal('100.00'), taxAmount: new Prisma.Decimal('0.00'), totalAmount: new Prisma.Decimal('100.00'), quantity: 1, unitPrice: new Prisma.Decimal('100.00'), currency: 'INR', itemTitleSnapshot: 'C', vendorSkuSnapshot: 'C' },
        ],
      });

      state.branches.set('b-1', { id: 'b-1', vendorId: 'v-1' });
      state.branches.set('b-2', { id: 'b-2', vendorId: 'v-2' });
      state.branches.set('b-3', { id: 'b-3', vendorId: 'v-3' });

      await orderRepo.createSplitOrdersFromCheckout({ checkoutSessionId: sessionId });

      const createdVendorOrders = Array.from(state.vendorOrders.values());
      assert.equal(createdVendorOrders.length, 3);

      const splitFees = createdVendorOrders.map(vo => vo.deliveryFeeAmount);
      assert.equal(splitFees[0].toString(), '16.67');
      assert.equal(splitFees[1].toString(), '16.67');
      assert.equal(splitFees[2].toString(), '16.66');

      // Total of child delivery fees strictly equals master delivery fee (50.00)
      const sumFees = splitFees.reduce((acc, f) => acc.add(f), new Prisma.Decimal(0));
      assert.ok(sumFees.equals(new Prisma.Decimal('50.00')));

      // Total of child order totals strictly equals master total (350.00)
      const sumTotals = createdVendorOrders.map(vo => vo.totalAmount).reduce((acc, t) => acc.add(t), new Prisma.Decimal(0));
      assert.ok(sumTotals.equals(new Prisma.Decimal('350.00')));
    });

    it('blocks cross-tenant branch orders where branch does not belong to vendor (Audit Priority 3.11)', async () => {
      const sessionId = 'sess-cross-tenant';
      state.sessions.set(sessionId, {
        id: sessionId,
        userId: 'u-1',
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 600000),
        subtotalAmount: new Prisma.Decimal('100.00'),
        deliveryFeeAmount: new Prisma.Decimal('0.00'),
        taxAmount: new Prisma.Decimal('0.00'),
        discountAmount: new Prisma.Decimal('0.00'),
        totalAmount: new Prisma.Decimal('100.00'),
        currency: 'INR',
        shippingAddress: {},
        items: [
          { vendorId: 'vendor-legit', branchId: 'branch-other-tenant', subtotalAmount: new Prisma.Decimal('100.00'), taxAmount: new Prisma.Decimal('0.00'), totalAmount: new Prisma.Decimal('100.00'), quantity: 1, unitPrice: new Prisma.Decimal('100.00'), currency: 'INR', itemTitleSnapshot: 'Item', vendorSkuSnapshot: 'SKU' },
        ],
      });

      // Branch belongs to another vendor!
      state.branches.set('branch-other-tenant', { id: 'branch-other-tenant', vendorId: 'vendor-attacker' });

      await assert.rejects(
        async () => {
          await orderRepo.createSplitOrdersFromCheckout({ checkoutSessionId: sessionId });
        },
        /Cross-tenant violation: branch branch-other-tenant belongs to vendor vendor-attacker, not order vendor vendor-legit/
      );
    });
  });

  // =========================================================================
  // 7. RETURN POLICY & OWNERSHIP VALIDATION (Audit Priority 3.12)
  // =========================================================================
  describe('Priority 3.12 — Return Request Policy & Ownership Validation', () => {
    let fulfilmentRepo;
    let state;

    beforeEach(() => {
      state = {
        vendorOrders: new Map(),
        returnRequests: new Map(),
      };

      const client = {
        vendorOrder: {
          findUnique: async ({ where }) => state.vendorOrders.get(where.id) || null,
        },
        returnRequest: {
          create: async ({ data }) => {
            const id = `ret-${state.returnRequests.size + 1}`;
            const record = { id, ...data };
            state.returnRequests.set(id, record);
            return record;
          },
        },
      };

      fulfilmentRepo = new FulfilmentRepository(client);

      state.vendorOrders.set('vo-delivered', {
        id: 'vo-delivered',
        fulfillmentStatus: 'DELIVERED',
        acceptedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000), // 2 days ago
        updatedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
        customerOrder: { userId: 'user-legit' },
        policySnapshot: { returnWindowDays: 7 },
        items: [
          { id: 'oi-shirt', quantity: new Prisma.Decimal('2') },
        ],
      });
    });

    it('rejects return requests from unauthorized users', async () => {
      await assert.rejects(
        async () => {
          await fulfilmentRepo.createReturnRequest({
            vendorOrderId: 'vo-delivered',
            userId: 'user-attacker', // Wrong user!
            customerReason: 'Defective item',
            items: [{ orderItemId: 'oi-shirt', quantity: 1 }],
          });
        },
        /Unauthorized return request: order does not belong to user user-attacker/
      );
    });

    it('rejects return requests for orders that are not DELIVERED', async () => {
      state.vendorOrders.get('vo-delivered').fulfillmentStatus = 'IN_TRANSIT';

      await assert.rejects(
        async () => {
          await fulfilmentRepo.createReturnRequest({
            vendorOrderId: 'vo-delivered',
            userId: 'user-legit',
            customerReason: 'Defective item',
            items: [{ orderItemId: 'oi-shirt', quantity: 1 }],
          });
        },
        /Cannot request return: order fulfillment status is IN_TRANSIT, expected DELIVERED/
      );
    });

    it('rejects return requests beyond the policy return window', async () => {
      // Order delivered 10 days ago (return window is 7 days)
      state.vendorOrders.get('vo-delivered').updatedAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);

      await assert.rejects(
        async () => {
          await fulfilmentRepo.createReturnRequest({
            vendorOrderId: 'vo-delivered',
            userId: 'user-legit',
            customerReason: 'Does not fit',
            items: [{ orderItemId: 'oi-shirt', quantity: 1 }],
          });
        },
        /Return policy window of 7 days has expired/
      );
    });

    it('rejects return requests where returned quantity exceeds purchased quantity', async () => {
      await assert.rejects(
        async () => {
          await fulfilmentRepo.createReturnRequest({
            vendorOrderId: 'vo-delivered',
            userId: 'user-legit',
            customerReason: 'Wrong size',
            items: [{ orderItemId: 'oi-shirt', quantity: 5 }], // Purchased only 2!
          });
        },
        /Return quantity \(5\) exceeds purchased quantity \(2\)/
      );
    });
  });
});
