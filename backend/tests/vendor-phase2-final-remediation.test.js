const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const PaymentController = require('../src/modules/payments/payment.controller');
const PaymentService = require('../src/modules/payments/payment.service');
const CorePaymentService = require('../src/services/PaymentService');
const OrderService = require('../src/modules/orders/order.service');
const FulfilmentRepository = require('../src/repositories/FulfilmentRepository');
const ListingRepository = require('../src/repositories/ListingRepository');
const FinanceController = require('../src/modules/finance/finance.controller');

const {
  adjustStockSchema,
  createTransferSchema,
  importBatchSchema,
  reconciliationAuditSchema,
} = require('../src/modules/inventory/inventory.validation');
const { registerPayoutAccountSchema } = require('../src/modules/finance/finance.validation');
const { adjudicateReturnSchema } = require('../src/modules/returns/return.validation');

// =========================================================================
// PRIORITY 1: FAIL-CLOSED CASHFREE WEBHOOK SIGNATURE VERIFICATION
// =========================================================================

test('Priority 1: PaymentController.handleWebhook fails closed when rawBody, signature, or timestamp is missing', async () => {
  const controller = new PaymentController({
    processWebhook: async () => ({ success: true }),
  });

  const runController = async (reqOverrides) => {
    let forwardedErr = null;
    const req = {
      path: '/webhooks/cashfree',
      headers: {},
      body: { gatewayProvider: 'MOCK', data: { order: { order_id: 'ord_1' } } },
      rawBody: null,
      ...reqOverrides,
    };
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };
    await controller.handleWebhook(req, res, (err) => {
      forwardedErr = err;
    });
    return { res, forwardedErr };
  };

  // Missing rawBody
  const missingBody = await runController({
    headers: { 'x-webhook-signature': 'sig', 'x-webhook-timestamp': String(Math.floor(Date.now() / 1000)) },
    rawBody: null,
  });
  assert.equal(missingBody.forwardedErr?.statusCode, 401);

  // Missing signature even when req.body.gatewayProvider='MOCK'
  const missingSig = await runController({
    headers: { 'x-webhook-timestamp': String(Math.floor(Date.now() / 1000)) },
    rawBody: Buffer.from('{}'),
  });
  assert.equal(missingSig.forwardedErr?.statusCode, 401);

  // Missing timestamp on /webhooks/cashfree
  const missingTs = await runController({
    headers: { 'x-webhook-signature': 'sig' },
    rawBody: Buffer.from('{}'),
  });
  assert.equal(missingTs.forwardedErr?.statusCode, 401);
});

test('Priority 1: PaymentService.processWebhook fails closed for CASHFREE on missing signature/rawBody/secret/invalid sig', async () => {
  const prevSecret = process.env.CASHFREE_SECRET_KEY;
  const prevWebhookSecret = process.env.CASHFREE_WEBHOOK_SECRET;
  delete process.env.CASHFREE_SECRET_KEY;
  delete process.env.CASHFREE_WEBHOOK_SECRET;

  try {
    const core = new CorePaymentService({ prisma: {} });
    const service = new PaymentService({ corePaymentService: core });

    // Missing signature & rawBody
    await assert.rejects(
      () =>
        service.processWebhook({
          gatewayProvider: 'CASHFREE',
          eventId: 'evt-1',
          eventType: 'PAYMENT_SUCCESS_WEBHOOK',
          payload: {},
        }),
      (err) => err.statusCode === 401
    );

    // Unconfigured secret MUST fail closed even in non-production
    const rawBody = JSON.stringify({ data: { order: { order_id: 'ord_1' } } });
    const ts = Math.floor(Date.now() / 1000).toString();
    await assert.rejects(
      () =>
        service.processWebhook({
          gatewayProvider: 'CASHFREE',
          eventId: 'evt-2',
          eventType: 'PAYMENT_SUCCESS_WEBHOOK',
          payload: {},
          rawBody,
          signature: 'fake-sig',
          timestamp: ts,
        }),
      (err) => err.statusCode === 401
    );

    // Invalid signature with configured secret MUST reject 401
    process.env.CASHFREE_SECRET_KEY = 'cf_test_secret_123';
    await assert.rejects(
      () =>
        service.processWebhook({
          gatewayProvider: 'CASHFREE',
          eventId: 'evt-3',
          eventType: 'PAYMENT_SUCCESS_WEBHOOK',
          payload: {},
          rawBody,
          signature: 'invalid-base64-sig',
          timestamp: ts,
        }),
      (err) => err.statusCode === 401
    );

    // Valid signature passes verification
    const validSig = crypto.createHmac('sha256', 'cf_test_secret_123').update(`${ts}${rawBody}`).digest('base64');
    assert.equal(
      core.verifyWebhookSignature({
        gatewayProvider: 'CASHFREE',
        rawBody,
        signature: validSig,
        timestamp: ts,
      }),
      true
    );
  } finally {
    if (prevSecret !== undefined) process.env.CASHFREE_SECRET_KEY = prevSecret;
    else delete process.env.CASHFREE_SECRET_KEY;
    if (prevWebhookSecret !== undefined) process.env.CASHFREE_WEBHOOK_SECRET = prevWebhookSecret;
    else delete process.env.CASHFREE_WEBHOOK_SECRET;
  }
});

// =========================================================================
// PRIORITY 2: STRICT GROCERY SUBSTITUTION POLICY & ATOMIC STOCK RESERVATION
// =========================================================================

test('Priority 2: proposeGrocerySubstitution enforces exact canonical product + exact same price + atomic reservation', async () => {
  const createdReservations = [];
  const updatedBalances = [];

  const buildService = ({ origListing, propListing, propPrice, availableQty = 10 }) => {
    let balReserved = 1;
    const mockPrisma = {
      vendorOrder: {
        findFirst: async () => ({
          id: 'vo-1',
          vendorId: 'v-1',
          branchId: 'br-1',
          items: [{ id: 'oi-1', listingVariantId: 'var-orig', unitPrice: '60.00', quantity: '2' }],
        }),
      },
      listingVariant: {
        findUnique: async ({ where }) => {
          if (where.id === 'var-orig') {
            return { id: 'var-orig', isActive: true, sellingPrice: '60.00', listing: origListing };
          }
          return { id: 'var-prop', isActive: true, sellingPrice: String(propPrice), listing: propListing };
        },
      },
      inventoryBalance: {
        findUnique: async () => ({
          branchId: 'br-1',
          listingVariantId: 'var-prop',
          onHandQty: availableQty + balReserved,
          reservedQty: balReserved,
          transferReservedQty: 0,
          damagedQty: 0,
        }),
        update: async ({ data }) => {
          balReserved = Number(data.reservedQty);
          updatedBalances.push(balReserved);
          return { reservedQty: data.reservedQty };
        },
      },
      stockReservation: {
        create: async ({ data }) => {
          createdReservations.push(data);
          return { id: 'res-1', ...data };
        },
      },
      grocerySubstitution: {
        create: async ({ data }) => ({ id: 'sub-1', ...data }),
      },
      $transaction: async (fn) => fn(mockPrisma),
    };

    const service = new OrderService({ prisma: mockPrisma, orderRepo: {} });
    service.prisma = mockPrisma;
    return service;
  };

  // 1. Category-only match WITHOUT canonical catalogProductId must NOT auto-approve
  const nonCanonicalService = buildService({
    origListing: { vendorId: 'v-1', categoryId: 'cat-1', catalogProductId: null },
    propListing: { vendorId: 'v-1', categoryId: 'cat-1', catalogProductId: null },
    propPrice: '60.00',
  });
  const nonCanonicalRes = await nonCanonicalService.proposeGrocerySubstitution({
    vendorId: 'v-1',
    vendorOrderId: 'vo-1',
    orderItemId: 'oi-1',
    proposedVariantId: 'var-prop',
    changedByUserId: 'u-1',
  });
  assert.equal(nonCanonicalRes.status, 'PENDING_APPROVAL');

  // 2. Canonical match with lower price (-10.00) must NOT auto-approve
  const lowerPriceService = buildService({
    origListing: { vendorId: 'v-1', categoryId: 'cat-1', catalogProductId: 'cp-1' },
    propListing: { vendorId: 'v-1', categoryId: 'cat-1', catalogProductId: 'cp-1' },
    propPrice: '50.00',
  });
  const lowerRes = await lowerPriceService.proposeGrocerySubstitution({
    vendorId: 'v-1',
    vendorOrderId: 'vo-1',
    orderItemId: 'oi-1',
    proposedVariantId: 'var-prop',
    changedByUserId: 'u-1',
  });
  assert.equal(lowerRes.status, 'PENDING_APPROVAL');
  assert.equal(lowerRes.priceDifference, '-10.00');

  // 3. Exact canonical match + exact same price (0.00) auto-approves & reserves stock with 5-min TTL
  createdReservations.length = 0;
  updatedBalances.length = 0;
  const exactService = buildService({
    origListing: { vendorId: 'v-1', categoryId: 'cat-1', catalogProductId: 'cp-1' },
    propListing: { vendorId: 'v-1', categoryId: 'cat-1', catalogProductId: 'cp-1' },
    propPrice: '60.00',
    availableQty: 5,
  });
  const exactRes = await exactService.proposeGrocerySubstitution({
    vendorId: 'v-1',
    vendorOrderId: 'vo-1',
    orderItemId: 'oi-1',
    proposedVariantId: 'var-prop',
    changedByUserId: 'u-1',
  });
  assert.equal(exactRes.status, 'AUTO_APPROVED');
  assert.equal(exactRes.priceDifference, '0.00');
  assert.equal(createdReservations.length, 1);
  assert.equal(Number(createdReservations[0].quantity), 2);
  assert.equal(updatedBalances[0], 3); // 1 + 2

  // 4. Pack-size/unit mismatch prevents AUTO_APPROVED even with matching canonical product & price
  const unitMismatchService = buildService({
    origListing: { vendorId: 'v-1', categoryId: 'cat-1', catalogProductId: 'cp-1' },
    propListing: { vendorId: 'v-1', categoryId: 'cat-1', catalogProductId: 'cp-1' },
    propPrice: '60.00',
  });
  const origFindUnique = unitMismatchService.prisma.listingVariant.findUnique;
  unitMismatchService.prisma.listingVariant.findUnique = async (args) => {
    const res = await origFindUnique(args);
    return args.where.id === 'var-orig'
      ? { ...res, quantityUnit: 'KG', attributesJson: { packSize: '1kg' } }
      : { ...res, quantityUnit: 'UNIT', attributesJson: { packSize: '500g' } };
  };
  const mismatchRes = await unitMismatchService.proposeGrocerySubstitution({
    vendorId: 'v-1',
    vendorOrderId: 'vo-1',
    orderItemId: 'oi-1',
    proposedVariantId: 'var-prop',
    changedByUserId: 'u-1',
  });
  assert.equal(mismatchRes.status, 'PENDING_APPROVAL');

  // 5. Declining a pending substitution releases its StockReservation & decrements reservedQty
  let releasedId = null;
  let decrementedQty = null;
  const fulfilRepo = new FulfilmentRepository({
    grocerySubstitution: {
      findUnique: async () => ({
        id: 'sub-pending-1',
        orderItemId: 'oi-1',
        proposedVariantId: 'var-prop',
        status: 'PENDING_APPROVAL',
        orderItem: { vendorOrderId: 'vo-1', quantity: 2, totalAmount: { gt: () => false } },
      }),
      update: async () => ({}),
    },
    orderItem: {
      update: async () => ({}),
    },
    stockReservation: {
      findFirst: async () => ({
        id: 'res-99',
        branchId: 'br-1',
        listingVariantId: 'var-prop',
        quantity: 2,
        reservationStatus: 'PENDING',
        expiresAt: new Date(Date.now() + 60000),
      }),
      update: async ({ where, data }) => {
        if (data.reservationStatus === 'RELEASED') releasedId = where.id;
        return {};
      },
    },
    inventoryBalance: {
      updateMany: async ({ data }) => {
        decrementedQty = data.reservedQty?.decrement;
        return { count: 1 };
      },
    },
  });
  await fulfilRepo.recordCustomerSubstitutionDecision({ substitutionId: 'sub-pending-1', approved: false });
  assert.equal(releasedId, 'res-99');
  assert.equal(decrementedQty, 2);

  // 6. Insufficient stock rejects 422 and creates no reservation
  createdReservations.length = 0;
  const lowStockService = buildService({
    origListing: { vendorId: 'v-1', categoryId: 'cat-1', catalogProductId: 'cp-1' },
    propListing: { vendorId: 'v-1', categoryId: 'cat-1', catalogProductId: 'cp-1' },
    propPrice: '60.00',
    availableQty: 1, // needs 2
  });
  await assert.rejects(
    () =>
      lowStockService.proposeGrocerySubstitution({
        vendorId: 'v-1',
        vendorOrderId: 'vo-1',
        orderItemId: 'oi-1',
        proposedVariantId: 'var-prop',
        changedByUserId: 'u-1',
      }),
    (err) => err.statusCode === 422
  );
  assert.equal(createdReservations.length, 0);
});

// =========================================================================
// PRIORITY 3: VENDOR-SCOPED BARCODE UNIQUENESS
// =========================================================================

test('Priority 3: registerVariantIdentifier sets vendorId on ProductIdentifier and migration scopes uniqueness by vendor_id', async () => {
  const createdRecords = [];
  const repo = new ListingRepository({
    listingVariant: {
      findUnique: async ({ where }) => ({
        id: where.id,
        listingId: 'l-1',
        listing: { id: 'l-1', vendorId: where.id === 'var-v2' ? 'vendor-2' : 'vendor-1' },
      }),
    },
    productIdentifier: {
      findFirst: async () => null,
      create: async ({ data }) => {
        createdRecords.push(data);
        return { id: `pi-${createdRecords.length}`, ...data };
      },
    },
  });

  await repo.registerVariantIdentifier('var-v1', { idType: 'EAN', idValue: '4006381333931' }, 'vendor-1', 'u-1');
  await repo.registerVariantIdentifier('var-v2', { idType: 'EAN', idValue: '4006381333931' }, 'vendor-2', 'u-2');

  assert.equal(createdRecords[0].vendorId, 'vendor-1');
  assert.equal(createdRecords[1].vendorId, 'vendor-2');

  const sql = fs.readFileSync(
    path.join(__dirname, '../prisma/migrations/20261203160000_product_identifier_uniqueness/migration.sql'),
    'utf8'
  );
  assert.match(sql, /ADD COLUMN IF NOT EXISTS "vendor_id" UUID/i);
  assert.match(sql, /uq_product_identifiers_vendor_type_val/);
  assert.match(sql, /HAVING COUNT\(\*\) > 1/i);
});

// =========================================================================
// PRIORITY 5: FINANCE LEDGER PAGINATION & RECONCILIATION (> 100 ROWS)
// =========================================================================

test('Priority 5: FinanceController.getVendorSummary aggregates >100 ledger entries and >100 payouts without truncation', async () => {
  // Deterministic 150 ledger entries: 100 platform fees of ₹10 each + 50 adjustments of ₹5 credit each
  // Note: entries 101..150 are AFTER the old 100-row cutoff!
  const allEntries = [];
  for (let i = 0; i < 100; i++) {
    allEntries.push({
      id: `le-${i}`,
      accountType: 'EXPENSE_GATEWAY_FEE',
      entryType: 'DEBIT',
      amount: '10.00',
    });
  }
  for (let i = 100; i < 150; i++) {
    allEntries.push({
      id: `le-${i}`,
      accountType: 'VENDOR_ADJUSTMENT',
      entryType: 'CREDIT',
      amount: '5.00',
    });
  }

  // Deterministic 125 payout requests: 100 completed of ₹100 + 25 pending of ₹40
  const allPayouts = [];
  for (let i = 0; i < 100; i++) {
    allPayouts.push({ id: `p-${i}`, amount: '100.00', status: 'COMPLETED' });
  }
  for (let i = 100; i < 125; i++) {
    allPayouts.push({ id: `p-${i}`, amount: '40.00', status: 'PENDING' });
  }

  const controller = new FinanceController({
    settlementService: {
      prisma: {
        vendorOrder: {
          findMany: async () => [
            {
              subtotalAmount: '20000.00',
              deliveryFeeAmount: '500.00',
              packagingFeeAmount: '100.00',
              taxAmount: '400.00',
              vendorDiscountAmount: '200.00',
              platformCouponDiscount: '100.00',
              commissionRate: '0.10',
              commissionAmount: '2000.00',
              vendorPayoutAmount: '18800.00',
            },
          ],
        },
        refund: {
          aggregate: async () => ({ _sum: { amount: '300.00' } }),
        },
        // Omit groupBy here to exercise the full pagination fallback path directly
        vendorLedgerEntry: {},
      },
      listPayoutRequests: async ({ limit, offset }) => ({
        items: allPayouts.slice(offset, offset + limit),
        total: allPayouts.length,
      }),
    },
    reconciliationService: {
      getVendorFinancialStatement: async (_vendorId, { limit, offset }) => ({
        netPayableBalance: '7500.00', // Authoritative LIABILITY_VENDOR_PAYABLE balance
        currency: 'INR',
        totalEntries: allEntries.length,
        entries: allEntries.slice(offset, offset + limit),
      }),
    },
  });

  const res = {
    statusCode: 200,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  };

  await controller.getVendorSummary(
    {
      auth: {
        userId: 'u-fin-1',
        vendorScopes: [{ vendorId: '11111111-1111-4111-8111-111111111111' }],
      },
      vendorScopeId: '11111111-1111-4111-8111-111111111111',
      query: {},
      headers: {},
      id: 'req-fin-1',
    },
    res,
    (err) => {
      throw err;
    }
  );

  assert.equal(res.statusCode, 200);
  const summary = res.body.data;
  assert.equal(summary.breakdown.platformFees, 1000); // 100 * 10
  assert.equal(summary.breakdown.adjustments, 250); // 50 * 5 (entries 100..149!)
  assert.equal(summary.breakdown.netPayable, 7500);
  assert.equal(summary.payoutTotals.completed, 10000); // 100 * 100
  assert.equal(summary.payoutTotals.pending, 1000); // 25 * 40 (payouts 100..124!)
});

// =========================================================================
// PRIORITY 6: REAL FRONTEND / BACKEND CONTRACT TESTS
// =========================================================================

test('Priority 6: Vendor frontend payloads validate cleanly against real backend Zod schemas', () => {
  const vendorId = '11111111-1111-4111-8111-111111111111';
  const branchId1 = '22222222-2222-4222-8222-222222222222';
  const branchId2 = '33333333-3333-4333-8333-333333333333';
  const variantId = '44444444-4444-4444-8444-444444444444';

  // 1. InventoryPage.jsx adjustStock payload
  const adjustPayload = {
    listingVariantId: variantId,
    adjustmentType: 'MANUAL_ADJUSTMENT',
    quantityDelta: 5,
    reason: 'Restocked morning batch',
  };
  assert.equal(adjustStockSchema.safeParse(adjustPayload).success, true);

  // 2. InventoryPage.jsx createTransfer payload
  const transferPayload = {
    sourceBranchId: branchId1,
    targetBranchId: branchId2,
    items: [{ listingVariantId: variantId, requestedQty: 3 }],
    notes: 'Rebalancing branch stock',
  };
  assert.equal(createTransferSchema.safeParse(transferPayload).success, true);

  // 3. InventoryPage.jsx previewImport payload
  const importPayload = {
    branchId: branchId1,
    fileName: 'stock-upload.csv',
    fileFormat: 'CSV',
    rows: [{ sku: 'MILK-1L', quantity: '24', action: 'SET_BALANCE', reason: 'CSV import stock-upload.csv' }],
  };
  assert.equal(importBatchSchema.safeParse(importPayload).success, true);

  // 4. inventoryService.submitReconciliationAudit payload
  const auditPayload = {
    branchId: branchId1,
    notes: 'Weekly cycle count',
    physicalCounts: [{ listingVariantId: variantId, countedQty: 18 }],
  };
  assert.equal(reconciliationAuditSchema.safeParse(auditPayload).success, true);

  // 5. FinancePage.jsx + financeService.registerPayoutAccount payload
  const payoutAccountPayload = {
    vendorId,
    accountHolderName: 'Sharma Retail Pvt Ltd',
    bankName: 'HDFC Bank',
    accountNumber: '50200012345678',
    ifscCode: 'HDFC0001234',
    upiId: 'sharmaretail@hdfcbank',
    isPrimary: true,
  };
  assert.equal(registerPayoutAccountSchema.safeParse(payoutAccountPayload).success, true);

  // 6. OrdersPage.jsx adjudicateReturn payload
  const adjudicatePayload = {
    decision: 'APPROVED',
    vendorResponse: 'Vendor approved return request',
  };
  assert.equal(adjudicateReturnSchema.safeParse(adjudicatePayload).success, true);
});
