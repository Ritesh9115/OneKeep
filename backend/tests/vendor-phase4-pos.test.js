const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Prisma } = require('@prisma/client');

const PosService = require('../src/modules/pos/pos.service');
const PosController = require('../src/modules/pos/pos.controller');
const posRouter = require('../src/modules/pos/pos.routes');
const InvoiceService = require('../src/services/InvoiceService');
const CashfreeAdapter = require('../src/infrastructure/payments/cashfree.adapter');
const {
  createRegisterSchema,
  openShiftSchema,
  drawerMovementSchema,
  closeShiftSchema,
  createPosSaleSchema,
  createPosReturnSchema,
} = require('../src/modules/pos/pos.validation');

const VENDOR_1 = '11111111-1111-4111-8111-111111111111';
const BRANCH_1 = '22222222-2222-4222-8222-222222222222';
const BRANCH_2 = '22222222-2222-4222-8222-222222222299';
const REG_1 = '33333333-3333-4333-8333-333333333333';
const SHIFT_1 = '44444444-4444-4444-8444-444444444444';
const VAR_1 = '55555555-5555-4555-8555-555555555555';
const USER_1 = '66666666-6666-4666-8666-666666666666';
const USER_UNASSIGNED = '77777777-7777-4777-8777-777777777777';

/**
 * Validates any Prisma select/data keys against the real generated Prisma DMMF schema
 * so tests fail immediately if code references non-existent columns (e.g. Vendor.gstin).
 */
function assertPrismaFieldsExist(modelName, obj) {
  if (!obj || typeof obj !== 'object') return;
  const model = Prisma.dmmf.datamodel.models.find((m) => m.name === modelName);
  assert.ok(model, `Prisma model ${modelName} must exist in generated DMMF`);
  const validFields = new Set(model.fields.map((f) => f.name));
  for (const key of Object.keys(obj)) {
    assert.ok(validFields.has(key), `Invalid Prisma field "${modelName}.${key}" — not in schema.prisma!`);
  }
}

test('Phase 4 Priority 1 & 6: Generated Prisma DMMF schema contract check', () => {
  const vendorModel = Prisma.dmmf.datamodel.models.find((m) => m.name === 'Vendor');
  const vendorFields = new Set(vendorModel.fields.map((f) => f.name));
  assert.equal(vendorFields.has('taxIdentifier'), true);
  assert.equal(vendorFields.has('gstin'), false);

  const movModel = Prisma.dmmf.datamodel.models.find((m) => m.name === 'InventoryMovement');
  const movFields = new Set(movModel.fields.map((f) => f.name));
  assert.equal(movFields.has('balanceAfterOnHand'), true);
  assert.equal(movFields.has('balanceAfterReserved'), true);
  assert.equal(movFields.has('balanceBefore'), false);
  assert.equal(movFields.has('balanceAfter'), false);

  const invLineModel = Prisma.dmmf.datamodel.models.find((m) => m.name === 'InvoiceLine');
  const orderItemField = invLineModel.fields.find((f) => f.name === 'orderItemId');
  assert.equal(Boolean(orderItemField.isRequired), false);
  assert.equal(invLineModel.fields.some((f) => f.name === 'posSaleItemId'), true);

  const cnLineModel = Prisma.dmmf.datamodel.models.find((m) => m.name === 'CreditNoteLine');
  assert.equal(cnLineModel.fields.some((f) => f.name === 'posReturnItemId'), true);

  const tenderModel = Prisma.dmmf.datamodel.models.find((m) => m.name === 'PosTender');
  const tenderFields = new Set(tenderModel.fields.map((f) => f.name));
  assert.equal(tenderFields.has('currency'), true);
  assert.equal(tenderFields.has('expiresAt'), true);

  const retModel = Prisma.dmmf.datamodel.models.find((m) => m.name === 'PosReturn');
  const retFields = new Set(retModel.fields.map((f) => f.name));
  assert.equal(retFields.has('gatewayRefundId'), true);
  assert.equal(retFields.has('externalRefundRef'), true);
});

test('Phase 4: Split-tender sale, Vendor.taxIdentifier GST invoice+lines, Double-entry Ledger, and Idempotency', async () => {
  let stockOnHand = new Prisma.Decimal('10.000');
  const movements = [];
  const drawerMovements = [];
  const invoices = [];
  const ledgerRows = [];
  const salesByIdem = new Map();

  const mockPrisma = {
    productIdentifier: {
      findMany: async () => [{ listingVariantId: VAR_1, idType: 'EAN', idValue: '8901234567890' }],
    },
    listingVariant: {
      findMany: async () => [
        {
          id: VAR_1,
          listingId: 'list-1',
          variantTitle: '500g Pack',
          vendorSku: 'SKU-500G',
          sellingPrice: new Prisma.Decimal('100.00'),
          mrp: new Prisma.Decimal('120.00'),
          attributesJson: { taxRate: 0.05, hsnCode: '1006' },
          listing: { id: 'list-1', title: 'Basmati Rice', vendorId: VENDOR_1, catalogProduct: { hsnCode: '1006', taxRate: '0.05' } },
          productIdentifiers: [{ idType: 'EAN', idValue: '8901234567890' }],
          inventoryBalances: [{ onHandQty: stockOnHand, reservedQty: 0, transferReservedQty: 0, damagedQty: 0 }],
        },
      ],
    },
    posRegister: {
      findUnique: async () => ({ id: REG_1, vendorId: VENDOR_1, branchId: BRANCH_1, isActive: true, assignedUserIdsJson: [USER_1] }),
    },
    posShift: {
      findUnique: async () => ({ id: SHIFT_1, vendorId: VENDOR_1, branchId: BRANCH_1, registerId: REG_1, status: 'OPEN', cashierUserId: USER_1 }),
    },
    posSale: {
      findUnique: async ({ where }) => {
        if (where.idempotencyKey) return salesByIdem.get(where.idempotencyKey) || null;
        return Array.from(salesByIdem.values()).find((s) => s.id === where.id) || null;
      },
      create: async ({ data }) => {
        const rec = {
          id: data.id || 'sale-1',
          ...data,
          items: (data.items?.create || []).map((it, idx) => ({ id: `si-${idx + 1}`, ...it })),
          tenders: (data.tenders?.create || []).map((t, idx) => ({ id: `td-${idx + 1}`, ...t })),
          invoice: null,
        };
        salesByIdem.set(data.idempotencyKey, rec);
        return rec;
      },
    },
    inventoryBalance: {
      findUnique: async () => ({ onHandQty: stockOnHand, reservedQty: 0, transferReservedQty: 0, damagedQty: 0 }),
      updateMany: async ({ data }) => {
        stockOnHand = data.onHandQty;
        return { count: 1 };
      },
    },
    inventoryMovement: {
      create: async ({ data }) => {
        assertPrismaFieldsExist('InventoryMovement', data);
        movements.push(data);
        return data;
      },
    },
    posDrawerMovement: {
      create: async ({ data }) => {
        assertPrismaFieldsExist('PosDrawerMovement', data);
        drawerMovements.push(data);
        return data;
      },
    },
    vendor: {
      findUnique: async ({ select }) => {
        assertPrismaFieldsExist('Vendor', select);
        return { id: VENDOR_1, taxIdentifier: '27AAACW1234F1Z5' };
      },
    },
    invoice: {
      findMany: async () => [],
      create: async ({ data }) => {
        const { lines, ...invHeader } = data;
        assertPrismaFieldsExist('Invoice', invHeader);
        for (const l of lines?.create || []) assertPrismaFieldsExist('InvoiceLine', l);
        invoices.push(data);
        const s = salesByIdem.get('pos-idem-1');
        if (s) s.invoice = data;
        return data;
      },
    },
    vendorLedgerEntry: {
      findFirst: async ({ where }) =>
        ledgerRows.find((r) => r.vendorId === where.vendorId && r.referenceType === where.referenceType && r.referenceId === where.referenceId) || null,
      createMany: async ({ data }) => {
        for (const row of data) assertPrismaFieldsExist('VendorLedgerEntry', row);
        ledgerRows.push(...data);
        return { count: data.length };
      },
    },
    $transaction: async (fn) => fn(mockPrisma),
  };

  const service = new PosService({ prisma: mockPrisma });

  const saleRes = await service.createSale(
    {
      registerId: REG_1,
      shiftId: SHIFT_1,
      branchId: BRANCH_1,
      items: [{ listingVariantId: VAR_1, quantity: 2 }],
      tenders: [
        { paymentMethod: 'CASH', amount: '110.00', cashReceived: '150.00' },
        { paymentMethod: 'CARD', amount: '100.00', externalTerminalRef: 'EDC-TERM-991' },
      ],
      idempotencyKey: 'pos-idem-1',
    },
    { vendorId: VENDOR_1, userId: USER_1, role: 'CASHIER_POS' }
  );

  assert.equal(saleRes.isDuplicate, false);
  assert.equal(saleRes.sale.status, 'COMPLETED');
  assert.equal(stockOnHand.toString(), '8');
  assert.equal(movements.length, 1);
  assert.equal(drawerMovements.length, 2);
  assert.equal(invoices.length, 1);
  assert.equal(invoices[0].documentType, 'TAX_INVOICE');
  assert.equal(invoices[0].lines.create.length, 1);

  // Double-entry ledger balance check: SUM(DEBIT) === SUM(CREDIT)
  const debits = ledgerRows.filter((r) => r.entryType === 'DEBIT').reduce((s, r) => s + Number(r.amount), 0);
  const credits = ledgerRows.filter((r) => r.entryType === 'CREDIT').reduce((s, r) => s + Number(r.amount), 0);
  assert.equal(debits, 210);
  assert.equal(credits, 210);

  // Duplicate sale idempotencyKey
  const dupRes = await service.createSale(
    {
      registerId: REG_1,
      shiftId: SHIFT_1,
      branchId: BRANCH_1,
      items: [{ listingVariantId: VAR_1, quantity: 2 }],
      tenders: [{ paymentMethod: 'CASH', amount: '210.00' }],
      idempotencyKey: 'pos-idem-1',
    },
    { vendorId: VENDOR_1, userId: USER_1, role: 'CASHIER_POS' }
  );
  assert.equal(dupRes.isDuplicate, true);
  assert.equal(stockOnHand.toString(), '8');
});

test('Phase 4 Priority 2 & 3: Cashfree UPI QR, stock reservation, concurrent oversell block, and split-tender webhook gate', async () => {
  const prevSecret = process.env.CASHFREE_SECRET_KEY;
  process.env.CASHFREE_SECRET_KEY = 'cf_pos_secret_123';

  try {
    let availableUnits = 2;
    let reservedUnits = 0;
    const reservations = [];
    const sales = new Map();
    const tenders = [];

    const mockInventoryRepo = {
      atomicReserveStock: async ({ requestedQty, checkoutSessionId }) => {
        const q = Number(requestedQty);
        if (availableUnits - reservedUnits < q) return { success: false, error: 'INSUFFICIENT_STOCK' };
        reservedUnits += q;
        const r = { id: `res-${reservations.length + 1}`, checkoutSessionId, quantity: q, reservationStatus: 'PENDING', expiresAt: new Date(Date.now() + 300000) };
        reservations.push(r);
        return { success: true, reservationId: r.id };
      },
      consumeReservation: async ({ reservationId }) => {
        const r = reservations.find((x) => x.id === reservationId);
        if (!r || r.reservationStatus !== 'PENDING') throw new Error('Invalid reservation');
        r.reservationStatus = 'CONSUMED';
        availableUnits -= r.quantity;
        reservedUnits -= r.quantity;
        return { success: true };
      },
      cancelReservation: async ({ reservationId }) => {
        const r = reservations.find((x) => x.id === reservationId);
        if (r && r.reservationStatus === 'PENDING') {
          r.reservationStatus = 'RELEASED_CANCELLED';
          reservedUnits -= r.quantity;
        }
        return { success: true };
      },
    };

    const mockPrisma = {
      posRegister: { findUnique: async () => ({ id: REG_1, vendorId: VENDOR_1, branchId: BRANCH_1, isActive: true, assignedUserIdsJson: [USER_1] }) },
      posShift: { findUnique: async () => ({ id: SHIFT_1, vendorId: VENDOR_1, branchId: BRANCH_1, registerId: REG_1, status: 'OPEN', cashierUserId: USER_1 }) },
      vendor: { findUnique: async () => ({ id: VENDOR_1, taxIdentifier: null }) }, // Unregistered vendor -> BILL_OF_SUPPLY, 0 tax
      listingVariant: {
        findMany: async () => [{ id: VAR_1, listingId: 'l1', variantTitle: 'Pack', vendorSku: 'SKU1', sellingPrice: '100.00', attributesJson: { taxRate: 0.18 }, listing: { id: 'l1', title: 'Item', vendorId: VENDOR_1 } }],
      },
      posSale: {
        findUnique: async ({ where }) => {
          if (where.idempotencyKey) return Array.from(sales.values()).find((s) => s.idempotencyKey === where.idempotencyKey) || null;
          return sales.get(where.id) || null;
        },
        create: async ({ data }) => {
          const rec = {
            ...data,
            items: data.items.create.map((it, idx) => ({ id: `si-${idx}`, ...it })),
            tenders: data.tenders.create.map((t, idx) => {
              const td = { id: `td-${tenders.length + idx + 1}`, posSaleId: data.id, ...t };
              tenders.push(td);
              return td;
            }),
          };
          sales.set(rec.id, rec);
          return rec;
        },
        updateMany: async ({ where, data }) => {
          const s = sales.get(where.id);
          if (!s || s.status !== where.status) return { count: 0 };
          Object.assign(s, data);
          return { count: 1 };
        },
        update: async ({ where, data }) => {
          const s = sales.get(where.id);
          Object.assign(s, data);
          return s;
        },
      },
      posTender: {
        findFirst: async ({ where }) => {
          const t = tenders.find((x) => x.gatewayOrderId === where.gatewayOrderId);
          return t ? { ...t, sale: sales.get(t.posSaleId) } : null;
        },
        findMany: async ({ where }) => tenders.filter((x) => x.posSaleId === where.posSaleId),
        update: async ({ where, data }) => {
          const t = tenders.find((x) => x.id === where.id);
          Object.assign(t, data);
          return t;
        },
      },
      stockReservation: {
        findMany: async ({ where }) =>
          reservations.filter(
            (r) =>
              r.checkoutSessionId === where.checkoutSessionId &&
              (!where.reservationStatus?.in || where.reservationStatus.in.includes(r.reservationStatus))
          ),
      },
      invoice: { findMany: async () => [], create: async ({ data }) => data },
      $transaction: async (fn) => fn(mockPrisma),
    };

    const cfAdapter = new CashfreeAdapter({ simulationMode: true });
    const service = new PosService({ prisma: mockPrisma, cashfreeAdapter: cfAdapter, inventoryRepo: mockInventoryRepo });

    // 1. Concurrent two cashiers trying to reserve 2 units each when only 2 units exist
    const [r1, r2] = await Promise.allSettled([
      service.createSale(
        {
          registerId: REG_1,
          shiftId: SHIFT_1,
          branchId: BRANCH_1,
          items: [{ listingVariantId: VAR_1, quantity: 2 }],
          tenders: [{ paymentMethod: 'UPI', amount: '200.00' }],
          idempotencyKey: 'concurrent-upi-1',
        },
        { vendorId: VENDOR_1, userId: USER_1, role: 'CASHIER_POS' }
      ),
      service.createSale(
        {
          registerId: REG_1,
          shiftId: SHIFT_1,
          branchId: BRANCH_1,
          items: [{ listingVariantId: VAR_1, quantity: 2 }],
          tenders: [{ paymentMethod: 'UPI', amount: '200.00' }],
          idempotencyKey: 'concurrent-upi-2',
        },
        { vendorId: VENDOR_1, userId: USER_1, role: 'CASHIER_POS' }
      ),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled');
    const rejected = [r1, r2].filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.statusCode, 409);
    assert.equal(reservedUnits, 2);

    // Release failed/abandoned first sale reservation via EXPIRED webhook
    const winnerUpi = fulfilled[0].value.sale.tenders[0];
    const ts = Math.floor(Date.now() / 1000).toString();
    const expBody = JSON.stringify({ order_id: winnerUpi.gatewayOrderId });
    const expSig = crypto.createHmac('sha256', 'cf_pos_secret_123').update(`${ts}${expBody}`).digest('base64');
    const expRes = await service.verifyPosUpiWebhook({
      gatewayOrderId: winnerUpi.gatewayOrderId,
      amount: '200.00',
      currency: 'INR',
      rawBody: expBody,
      signature: expSig,
      timestamp: ts,
      status: 'EXPIRED',
    });
    assert.equal(expRes.status, 'PAYMENT_FAILED');
    assert.equal(reservedUnits, 0);

    // 2. Split-tender 2-UPI sale: first webhook stays PENDING_PAYMENT, second completes & consumes reservation
    const splitSale = await service.createSale(
      {
        registerId: REG_1,
        shiftId: SHIFT_1,
        branchId: BRANCH_1,
        items: [{ listingVariantId: VAR_1, quantity: 2 }],
        tenders: [
          { paymentMethod: 'UPI', amount: '100.00' },
          { paymentMethod: 'UPI', amount: '100.00' },
        ],
        idempotencyKey: 'split-upi-sale-1',
      },
      { vendorId: VENDOR_1, userId: USER_1, role: 'CASHIER_POS' }
    );

    const upi1 = splitSale.sale.tenders[0];
    const upi2 = splitSale.sale.tenders[1];
    assert.ok(upi1.qrPayload.startsWith('upi://pay?'));
    assert.ok(upi1.expiresAt instanceof Date);

    // Amount mismatch webhook fails 422
    const badAmtBody = JSON.stringify({ order_id: upi1.gatewayOrderId });
    const badAmtSig = crypto.createHmac('sha256', 'cf_pos_secret_123').update(`${ts}${badAmtBody}`).digest('base64');
    await assert.rejects(
      () => service.verifyPosUpiWebhook({ gatewayOrderId: upi1.gatewayOrderId, amount: 50, currency: 'INR', rawBody: badAmtBody, signature: badAmtSig, timestamp: ts }),
      (e) => e.statusCode === 422
    );

    // First UPI tender webhook does NOT complete the split sale while second UPI tender is PENDING
    const body1 = JSON.stringify({ order_id: upi1.gatewayOrderId });
    const sig1 = crypto.createHmac('sha256', 'cf_pos_secret_123').update(`${ts}${body1}`).digest('base64');
    const res1 = await service.verifyPosUpiWebhook({ gatewayOrderId: upi1.gatewayOrderId, gatewayPaymentId: 'cf-1', amount: '100.00', currency: 'INR', rawBody: body1, signature: sig1, timestamp: ts });
    assert.equal(res1.status, 'PENDING_PAYMENT');
    assert.equal(availableUnits, 2);

    // Second UPI tender webhook completes sale & consumes reservation
    const body2 = JSON.stringify({ order_id: upi2.gatewayOrderId });
    const sig2 = crypto.createHmac('sha256', 'cf_pos_secret_123').update(`${ts}${body2}`).digest('base64');
    const res2 = await service.verifyPosUpiWebhook({ gatewayOrderId: upi2.gatewayOrderId, gatewayPaymentId: 'cf-2', amount: '100.00', currency: 'INR', rawBody: body2, signature: sig2, timestamp: ts });
    assert.equal(res2.status, 'COMPLETED');
    assert.equal(availableUnits, 0);
    assert.equal(reservedUnits, 0);
  } finally {
    if (prevSecret !== undefined) process.env.CASHFREE_SECRET_KEY = prevSecret;
    else delete process.env.CASHFREE_SECRET_KEY;
  }
});

test('Phase 4 Priority 5, 6, 7, 8, 9: Returns, Atomic Exchange rollback, Invoice > 99999, Auth/Drawer guards, and >500 Reports', async () => {
  // 1. InvoiceService numbering > 99,999
  const invSvc = new InvoiceService({
    prisma: {
      $executeRaw: async () => 1,
      $queryRaw: async () => [{ invoiceNumber: 'PINV-2026-27-100000' }],
    },
  });
  const nextInv = await invSvc._generateNextInvoiceNumber(VENDOR_1, 'PINV', '2026-27');
  assert.equal(nextInv, 'PINV-2026-27-100001');

  // 2. Register assignment & Drawer guards
  const authService = new PosService({
    prisma: {
      posRegister: { findUnique: async () => ({ id: REG_1, vendorId: VENDOR_1, branchId: BRANCH_1, isActive: true, assignedUserIdsJson: [USER_1] }) },
      posShift: { findUnique: async () => ({ id: SHIFT_1, vendorId: VENDOR_1, branchId: BRANCH_1, status: 'OPEN' }) },
      posDrawerMovement: { findUnique: async () => null },
    },
  });
  await assert.rejects(
    () => authService.openShift({ vendorId: VENDOR_1, branchId: BRANCH_1, registerId: REG_1, cashierUserId: USER_UNASSIGNED, role: 'CASHIER_POS', openingFloat: 500 }),
    (e) => e.statusCode === 403
  );
  await assert.rejects(
    () => authService.recordDrawerMovement({ vendorId: VENDOR_1, branchId: BRANCH_1, shiftId: SHIFT_1, movementType: 'CASH_DROP', amount: -100, reason: 'Bad drop', performedByUserId: USER_1, actorRole: 'CASHIER_POS', idempotencyKey: 'k1' }),
    (e) => e.statusCode === 422
  );
  await assert.rejects(
    () => authService.recordDrawerMovement({ vendorId: VENDOR_1, branchId: BRANCH_1, shiftId: SHIFT_1, movementType: 'ADJUSTMENT', amount: 50, reason: 'Cashier adj', performedByUserId: USER_1, actorRole: 'CASHIER_POS', idempotencyKey: 'k2' }),
    (e) => e.statusCode === 403
  );

  // 3. CORE_ADMIN without AAL2 MFA blocked on POS routes
  const layer = posRouter.stack.find((l) => l.route?.path === '/reports');
  assert.ok(layer);
  let mfaErr = null;
  await new Promise((resolve) => {
    layer.route.stack[2].handle(
      { auth: { userId: USER_1, isCoreAdmin: true, aal: 'aal1' } },
      {},
      (err) => {
        mfaErr = err;
        resolve();
      }
    );
  });
  assert.equal(mfaErr?.statusCode, 403);

  // 4. Operational Reports > 500 sales pagination + refund netting
  const allMockSales = Array.from({ length: 550 }, (_, idx) => ({
    id: `s-${idx}`,
    totalAmount: '100.00',
    taxAmount: '5.00',
    discountAmount: '0.00',
    tenders: [{ paymentMethod: 'CASH', amount: '100.00', status: 'VERIFIED' }],
    items: [{ listingVariantId: VAR_1, skuSnapshot: 'SKU-1', itemTitleSnapshot: 'Rice', quantity: 1, totalAmount: '100.00' }],
  }));
  const reportService = new PosService({
    prisma: {
      posSale: {
        findMany: async ({ skip = 0, take = 500 }) => allMockSales.slice(skip, skip + take),
      },
      posReturn: {
        findMany: async () => [{ id: 'ret-1', refundMethod: 'CASH', totalAmount: '250.00' }],
      },
      posShift: { findMany: async () => [] },
      inventoryBalance: { findMany: async () => [] },
    },
  });
  const rep = await reportService.getOperationalReports({ vendorId: VENDOR_1, branchId: BRANCH_1 });
  assert.equal(rep.totals.salesCount, 550);
  assert.equal(rep.totals.grossSales, '55000.00');
  assert.equal(rep.totals.netSales, '54750.00');
  assert.equal(rep.byPaymentMethod.CASH, '54750.00');

  // 5. Real Zod schemas
  assert.equal(drawerMovementSchema.safeParse({ movementType: 'CASH_DROP', amount: '-50', reason: 'Neg', idempotencyKey: 'd1-neg' }).success, false);
  assert.equal(createRegisterSchema.safeParse({ branchId: BRANCH_1, registerCode: 'REG-1', registerName: 'Main Till' }).success, true);
  assert.equal(openShiftSchema.safeParse({ registerId: REG_1, branchId: BRANCH_1, openingFloat: '1000.00' }).success, true);
  assert.equal(closeShiftSchema.safeParse({ actualCountedCash: '1150.00' }).success, true);
  assert.equal(
    createPosSaleSchema.safeParse({
      registerId: REG_1,
      shiftId: SHIFT_1,
      branchId: BRANCH_1,
      items: [{ listingVariantId: VAR_1, quantity: 1 }],
      tenders: [{ paymentMethod: 'CASH', amount: '105.00', cashReceived: '110.00' }],
      idempotencyKey: 'sale-schema-1',
    }).success,
    true
  );
  assert.equal(
    createPosReturnSchema.safeParse({
      posSaleId: REG_1,
      branchId: BRANCH_1,
      refundMethod: 'CARD',
      externalRefundRef: 'EDC-REF-1',
      reason: 'Customer return',
      items: [{ posSaleItemId: VAR_1, quantity: 1, disposition: 'RESTOCKABLE' }],
      idempotencyKey: 'ret-schema-1',
    }).success,
    true
  );
});

test('Phase 4 Priority 5: Returns (UPI/Card/Cash/Disposition/Excess) and Atomic Exchange rollback', async () => {
  let onHand = new Prisma.Decimal('8.000');
  let damaged = new Prisma.Decimal('0.000');
  let returnedQty = 0;
  let saleStatus = 'COMPLETED';
  let committedReturns = [];
  const drawerMovs = [];
  const ledgerRows = [];

  const cfAdapter = new CashfreeAdapter({ simulationMode: true });

  const makeTx = (stateSnap) => ({
    posSale: {
      findUnique: async () => ({
        id: 'sale-ret-1',
        saleNumber: 'POS-RET-SRC',
        vendorId: VENDOR_1,
        branchId: BRANCH_1,
        shiftId: SHIFT_1,
        status: stateSnap.saleStatus,
        totalAmount: '200.00',
        walkInCustomerName: 'Walk-in',
        items: [{ id: 'si-1', listingVariantId: VAR_1, itemTitleSnapshot: 'Rice', unitPrice: '100.00', taxRate: '0.0000', quantity: 2, returnedQuantity: stateSnap.returnedQty, totalAmount: '200.00', taxAmount: '0.00' }],
        tenders: [{ id: 'td-upi', paymentMethod: 'UPI', status: 'VERIFIED', gatewayOrderId: 'POS_UPI_ORIG_1', amount: '200.00' }],
        invoice: { id: 'inv-1', vendorGstinSnapshot: 'UNREGISTERED' },
        returns: stateSnap.committedReturns,
      }),
      update: async ({ data }) => {
        stateSnap.saleStatus = data.status;
        return { id: 'sale-ret-1', status: stateSnap.saleStatus };
      },
    },
    posSaleItem: {
      update: async ({ data }) => {
        stateSnap.returnedQty += Number(data.returnedQuantity.increment);
        return {};
      },
    },
    posReturn: {
      findUnique: async ({ where }) =>
        where.id ? stateSnap.committedReturns.find((r) => r.id === where.id) || null : null,
      create: async ({ data }) => {
        const rec = {
          id: `ret-${stateSnap.committedReturns.length + 1}`,
          ...data,
          items: data.items.create.map((it, idx) => ({ id: `ri-${idx + 1}`, ...it })),
          creditNote: null,
        };
        stateSnap.committedReturns.push(rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const rec = stateSnap.committedReturns.find((r) => r.id === where.id);
        if (rec) Object.assign(rec, data);
        return rec;
      },
    },
    inventoryBalance: {
      findUnique: async () => ({ onHandQty: stateSnap.onHand, reservedQty: 0, transferReservedQty: 0, damagedQty: stateSnap.damaged }),
      update: async ({ data }) => {
        if (data.onHandQty?.increment) stateSnap.onHand = stateSnap.onHand.add(data.onHandQty.increment);
        if (data.damagedQty?.increment) stateSnap.damaged = stateSnap.damaged.add(data.damagedQty.increment);
        return {};
      },
    },
    inventoryMovement: {
      create: async ({ data }) => {
        assertPrismaFieldsExist('InventoryMovement', data);
        return data;
      },
    },
    posDrawerMovement: {
      create: async ({ data }) => {
        stateSnap.drawerMovs.push(data);
        return data;
      },
    },
    vendor: { findUnique: async () => ({ id: VENDOR_1, taxIdentifier: null }) },
    creditNote: {
      findMany: async () => [],
      create: async ({ data }) => {
        const { lines, ...cnHeader } = data;
        assertPrismaFieldsExist('CreditNote', cnHeader);
        for (const l of lines?.create || []) assertPrismaFieldsExist('CreditNoteLine', l);
        return data;
      },
    },
    vendorLedgerEntry: {
      findFirst: async () => null,
      createMany: async ({ data }) => {
        stateSnap.ledgerRows.push(...data);
        return { count: data.length };
      },
    },
    posShift: {
      findUnique: async () => ({ id: SHIFT_1, vendorId: VENDOR_1, branchId: BRANCH_1, registerId: REG_1, status: 'OPEN', cashierUserId: USER_1 }),
    },
    posRegister: {
      findUnique: async () => ({ id: REG_1, vendorId: VENDOR_1, branchId: BRANCH_1, isActive: true, assignedUserIdsJson: [USER_1] }),
    },
    listingVariant: {
      findMany: async () => [], // Forces replacementSale to fail 404
    },
  });

  const liveState = { onHand, damaged, returnedQty, saleStatus, committedReturns, drawerMovs, ledgerRows };
  const mockPrisma = {
    posReturn: { findUnique: async () => null },
    posSale: { findUnique: async () => null },
    $transaction: async (fn) => {
      // Snapshot & rollback on error to simulate real ACID transaction
      const snap = {
        onHand: liveState.onHand,
        damaged: liveState.damaged,
        returnedQty: liveState.returnedQty,
        saleStatus: liveState.saleStatus,
        committedReturns: [...liveState.committedReturns],
        drawerMovs: [...liveState.drawerMovs],
        ledgerRows: [...liveState.ledgerRows],
      };
      const res = await fn(makeTx(snap));
      Object.assign(liveState, snap);
      return res;
    },
  };

  const service = new PosService({ prisma: mockPrisma, cashfreeAdapter: cfAdapter });

  // 1. CARD refund requires externalRefundRef
  await assert.rejects(
    () =>
      service.processPosReturn(
        {
          posSaleId: 'sale-ret-1',
          refundMethod: 'CARD',
          reason: 'Card return missing ref',
          items: [{ posSaleItemId: 'si-1', quantity: 1, disposition: 'RESTOCKABLE' }],
          idempotencyKey: 'ret-card-missing',
        },
        { vendorId: VENDOR_1, branchId: BRANCH_1, userId: USER_1, role: 'CASHIER_POS' }
      ),
    (e) => e.statusCode === 422
  );

  // 2. UPI partial return (1 unit DAMAGED) calls Cashfree refund & does NOT restore onHandQty
  const upiRet = await service.processPosReturn(
    {
      posSaleId: 'sale-ret-1',
      refundMethod: 'UPI',
      reason: 'Damaged pack',
      items: [{ posSaleItemId: 'si-1', quantity: 1, disposition: 'DAMAGED' }],
      idempotencyKey: 'ret-upi-1',
    },
    { vendorId: VENDOR_1, branchId: BRANCH_1, userId: USER_1, role: 'CASHIER_POS' }
  );
  assert.ok(upiRet.posReturn.gatewayRefundId);
  assert.equal(liveState.onHand.toString(), '8');
  assert.equal(liveState.damaged.toString(), '1');
  assert.equal(liveState.saleStatus, 'PARTIALLY_RETURNED');

  // 3. Atomic exchange rollback when replacementSale fails
  await assert.rejects(
    () =>
      service.processPosExchange(
        {
          returnData: {
            posSaleId: 'sale-ret-1',
            refundMethod: 'CASH',
            reason: 'Exchange',
            items: [{ posSaleItemId: 'si-1', quantity: 1, disposition: 'RESTOCKABLE' }],
            idempotencyKey: 'exch-ret-fail',
          },
          replacementSale: {
            registerId: REG_1,
            shiftId: SHIFT_1,
            branchId: BRANCH_1,
            items: [{ listingVariantId: VAR_1, quantity: 1 }],
            tenders: [{ paymentMethod: 'CASH', amount: '100.00' }],
            idempotencyKey: 'exch-sale-fail',
          },
        },
        { vendorId: VENDOR_1, branchId: BRANCH_1, userId: USER_1, role: 'CASHIER_POS' }
      ),
    (e) => e.statusCode === 404
  );
  // Return from failed exchange must NOT be committed
  assert.equal(liveState.committedReturns.length, 1);
  assert.equal(liveState.onHand.toString(), '8');
  assert.equal(liveState.drawerMovs.length, 0);
});

test('Phase 4 Final Payment Remediation: Late UPI Payment Recovery (after expiresAt, after reaper, replenished stock, timeout/retry, ledger)', async () => {
  const prevSecret = process.env.CASHFREE_SECRET_KEY;
  process.env.CASHFREE_SECRET_KEY = 'cf_late_secret_123';

  try {
    const runLateScenario = async ({ reservationStatus, expiresAt, onHandAfterReplenish = 10 }) => {
      let onHand = onHandAfterReplenish;
      let reserved = reservationStatus === 'PENDING' ? 2 : 0;
      const outboxEvents = [];
      const ledgerRows = [];
      const tenderState = {
        id: '11111111-aaaa-4111-8111-111111111111',
        posSaleId: '22222222-bbbb-4222-8222-222222222222',
        paymentMethod: 'UPI',
        amount: '200.00',
        currency: 'INR',
        status: 'PENDING',
        gatewayOrderId: 'POS_UPI_LATE_1',
      };
      const saleState = {
        id: tenderState.posSaleId,
        saleNumber: 'POS-LATE-1',
        vendorId: VENDOR_1,
        branchId: BRANCH_1,
        status: 'PENDING_PAYMENT',
        items: [{ id: 'si-1', listingVariantId: VAR_1, quantity: 2 }],
        tenders: [tenderState],
      };
      const reservation = {
        id: '33333333-cccc-4333-8333-333333333333',
        checkoutSessionId: `pos_sale_${saleState.id}`,
        reservationStatus,
        expiresAt,
        quantity: 2,
      };

      const mockInventoryRepo = {
        cancelReservation: async () => {
          if (reservation.reservationStatus === 'PENDING') {
            reservation.reservationStatus = 'RELEASED_CANCELLED';
            reserved = 0;
          }
          return { success: true };
        },
        consumeReservation: async () => {
          throw new Error('consumeReservation must NEVER be called for expired/late UPI');
        },
      };

      const mockPrisma = {
        posTender: {
          findFirst: async () => ({ ...tenderState, sale: saleState }),
          findUnique: async () => ({ ...tenderState, sale: saleState }),
          update: async ({ data }) => Object.assign(tenderState, data),
        },
        posSale: {
          update: async ({ data }) => Object.assign(saleState, data),
        },
        stockReservation: {
          findMany: async () => [reservation],
        },
        vendorLedgerEntry: {
          findFirst: async ({ where }) =>
            ledgerRows.find((r) => r.referenceType === where.referenceType && r.referenceId === where.referenceId) || null,
          createMany: async ({ data }) => {
            ledgerRows.push(...data);
            return { count: data.length };
          },
        },
        transactionalOutboxEvent: {
          findUnique: async ({ where }) => outboxEvents.find((e) => e.idempotencyKey === where.idempotencyKey) || null,
          create: async ({ data }) => {
            const ev = { id: `ob-${outboxEvents.length + 1}`, ...data };
            outboxEvents.push(ev);
            return ev;
          },
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      let refundCalls = 0;
      let timeoutFirst = true;
      const cfAdapter = {
        createRefund: async ({ refundId, orderId, amountPaise }) => {
          refundCalls += 1;
          if (timeoutFirst) {
            timeoutFirst = false;
            throw new Error('Cashfree network timeout');
          }
          return { cfRefundId: `cf_${refundId}`, refundId, orderId, refundAmount: amountPaise / 100, refundStatus: 'SUCCESS' };
        },
        getRefundStatus: async () => {
          const err = new Error('Not found');
          err.status = 404;
          throw err;
        },
      };

      const service = new PosService({ prisma: mockPrisma, inventoryRepo: mockInventoryRepo, cashfreeAdapter: cfAdapter });
      const rawBody = JSON.stringify({ order_id: 'POS_UPI_LATE_1' });
      const ts = Math.floor(Date.now() / 1000).toString();
      const sig = crypto.createHmac('sha256', 'cf_late_secret_123').update(`${ts}${rawBody}`).digest('base64');

      // 1. Late webhook arrives -> does NOT complete sale, does NOT deduct unreserved stock!
      const res = await service.verifyPosUpiWebhook({
        gatewayOrderId: 'POS_UPI_LATE_1',
        gatewayPaymentId: 'cf-late-pay-1',
        amount: '200.00',
        currency: 'INR',
        rawBody,
        signature: sig,
        timestamp: ts,
      });

      assert.equal(res.status, 'PAYMENT_LATE_REFUND_PENDING');
      assert.equal(res.recoveryQueued, true);
      assert.equal(saleState.status, 'PAYMENT_LATE_REFUND_PENDING');
      assert.equal(onHand, onHandAfterReplenish);
      assert.equal(reserved, 0);
      assert.equal(outboxEvents.length, 1);

      // Clearing liability posted (NOT revenue)
      assert.equal(ledgerRows.some((r) => r.accountType === 'REVENUE_POS_SALES'), false);
      assert.equal(ledgerRows.some((r) => r.accountType === 'LIABILITY_CUSTOMER_REFUND_PAYABLE' && r.entryType === 'CREDIT'), true);

      // 2. Duplicate late-success webhook is idempotent
      const dupRes = await service.verifyPosUpiWebhook({
        gatewayOrderId: 'POS_UPI_LATE_1',
        gatewayPaymentId: 'cf-late-pay-1',
        amount: '200.00',
        currency: 'INR',
        rawBody,
        signature: sig,
        timestamp: ts,
      });
      assert.equal(dupRes.isDuplicate, true);
      assert.equal(outboxEvents.length, 1);

      // 3. Outbox recovery: first attempt times out, retry with same refundId succeeds
      const obPayload = outboxEvents[0].payload;
      await assert.rejects(() => service.processLateUpiRefundOutbox(obPayload), /timeout/);
      const okRefund = await service.processLateUpiRefundOutbox(obPayload);
      assert.equal(okRefund.status, 'REFUNDED');
      assert.equal(saleState.status, 'REFUNDED');
      assert.equal(tenderState.status, 'REFUNDED');
      assert.equal(refundCalls, 2);

      // Ledger balanced after refund settlement
      const debits = ledgerRows.filter((r) => r.entryType === 'DEBIT').reduce((s, r) => s + Number(r.amount), 0);
      const credits = ledgerRows.filter((r) => r.entryType === 'CREDIT').reduce((s, r) => s + Number(r.amount), 0);
      assert.equal(debits, credits);
    };

    // Expired by expiresAt before reaper ran
    await runLateScenario({ reservationStatus: 'PENDING', expiresAt: new Date(Date.now() - 60000), onHandAfterReplenish: 10 });
    // Released by reaper AND stock replenished to 50
    await runLateScenario({ reservationStatus: 'RELEASED_CANCELLED', expiresAt: new Date(Date.now() - 120000), onHandAfterReplenish: 50 });
    // Released by reaper AND insufficient stock (0)
    await runLateScenario({ reservationStatus: 'RELEASED_CANCELLED', expiresAt: new Date(Date.now() - 120000), onHandAfterReplenish: 0 });
  } finally {
    if (prevSecret !== undefined) process.env.CASHFREE_SECRET_KEY = prevSecret;
    else delete process.env.CASHFREE_SECRET_KEY;
  }
});

test('Phase 4 Final Payment Remediation: Async Cashfree POS Refund Lifecycle (PENDING -> Webhook SUCCESS/FAILED, Security, Reconciliation)', async () => {
  const prevSecret = process.env.CASHFREE_SECRET_KEY;
  process.env.CASHFREE_SECRET_KEY = 'cf_ref_secret_123';

  try {
    const createHarness = ({ initialCfStatus = 'PENDING' } = {}) => {
      let onHand = new Prisma.Decimal('8.000');
      let returnedQty = 0;
      let saleStatus = 'COMPLETED';
      const returns = [];
      const creditNotes = [];
      const ledgerRows = [];
      const movements = [];

      const mockPrisma = {
        posSale: {
          findUnique: async () => ({
            id: 'sale-async-1',
            saleNumber: 'POS-ASYNC-1',
            vendorId: VENDOR_1,
            branchId: BRANCH_1,
            shiftId: SHIFT_1,
            status: saleStatus,
            totalAmount: '100.00',
            walkInCustomerName: 'Walk-in',
            items: [{ id: 'si-1', listingVariantId: VAR_1, itemTitleSnapshot: 'Rice', unitPrice: '100.00', taxRate: '0.0000', quantity: 1, returnedQuantity: returnedQty, totalAmount: '100.00', taxAmount: '0.00' }],
            tenders: [{ id: 'td-upi', paymentMethod: 'UPI', status: 'VERIFIED', gatewayOrderId: 'POS_UPI_REF_1', amount: '100.00' }],
            invoice: { id: 'inv-1', vendorGstinSnapshot: 'UNREGISTERED' },
            returns,
          }),
          update: async ({ data }) => {
            saleStatus = data.status;
            return { id: 'sale-async-1', status: saleStatus };
          },
        },
        posSaleItem: {
          update: async ({ data }) => {
            if (data.returnedQuantity?.increment) returnedQty += Number(data.returnedQuantity.increment);
            if (data.returnedQuantity?.decrement) returnedQty = Math.max(0, returnedQty - Number(data.returnedQuantity.decrement));
            return {};
          },
        },
        posReturn: {
          findUnique: async ({ where }) => {
            const ret = where.idempotencyKey
              ? returns.find((r) => r.idempotencyKey === where.idempotencyKey) || null
              : returns.find((r) => r.id === where.id) || null;
            return ret ? { ...ret, sale: { tenders: [{ paymentMethod: 'UPI', gatewayOrderId: 'POS_UPI_REF_1' }] } } : null;
          },
          findFirst: async ({ where }) => {
            const ret = returns.find((r) => where.OR.some((c) => (c.returnNumber && r.returnNumber === c.returnNumber) || (c.gatewayRefundId && r.gatewayRefundId === c.gatewayRefundId)));
            return ret ? { ...ret, sale: { tenders: [{ gatewayOrderId: 'POS_UPI_REF_1' }] } } : null;
          },
          create: async ({ data }) => {
            const rec = { id: `ret-${returns.length + 1}`, ...data, items: data.items.create.map((it, idx) => ({ id: `ri-${idx + 1}`, ...it })), creditNote: null };
            returns.push(rec);
            return rec;
          },
          updateMany: async ({ where, data }) => {
            const r = returns.find((x) => x.id === where.id && where.status.in.includes(x.status));
            if (!r) return { count: 0 };
            Object.assign(r, data);
            return { count: 1 };
          },
          update: async ({ where, data }) => {
            const r = returns.find((x) => x.id === where.id);
            Object.assign(r, data);
            return r;
          },
        },
        inventoryBalance: {
          findUnique: async () => ({ onHandQty: onHand, reservedQty: 0, transferReservedQty: 0, damagedQty: 0 }),
          update: async ({ data }) => {
            if (data.onHandQty?.increment) onHand = onHand.add(data.onHandQty.increment);
            return {};
          },
        },
        inventoryMovement: {
          create: async ({ data }) => {
            movements.push(data);
            return data;
          },
        },
        vendor: { findUnique: async () => ({ id: VENDOR_1, taxIdentifier: null }) },
        creditNote: {
          findMany: async () => [],
          create: async ({ data }) => {
            creditNotes.push(data);
            return data;
          },
        },
        vendorLedgerEntry: {
          findFirst: async ({ where }) =>
            ledgerRows.find((r) => r.referenceType === where.referenceType && r.referenceId === where.referenceId) || null,
          createMany: async ({ data }) => {
            ledgerRows.push(...data);
            return { count: data.length };
          },
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const cfAdapter = {
        createRefund: async ({ refundId, orderId, amountPaise }) => ({
          cfRefundId: `cf_${refundId}`,
          refundId,
          orderId,
          refundAmount: amountPaise / 100,
          refundStatus: initialCfStatus,
        }),
        getRefundStatus: async ({ refundId, orderId }) => ({
          cfRefundId: `cf_${refundId}`,
          refundId,
          orderId,
          refundAmount: 100,
          refundStatus: 'SUCCESS',
        }),
      };

      return {
        service: new PosService({ prisma: mockPrisma, cashfreeAdapter: cfAdapter }),
        state: () => ({ onHand, returnedQty, saleStatus, returns, creditNotes, ledgerRows, movements }),
      };
    };

    // 1. PENDING refund: ZERO ledger reversal, ZERO credit note, ZERO restock until webhook confirms!
    const h1 = createHarness({ initialCfStatus: 'PENDING' });
    const pendingRes = await h1.service.processPosReturn(
      {
        posSaleId: 'sale-async-1',
        refundMethod: 'UPI',
        reason: 'Customer changed mind',
        items: [{ posSaleItemId: 'si-1', quantity: 1, disposition: 'RESTOCKABLE' }],
        idempotencyKey: 'async-ret-1',
      },
      { vendorId: VENDOR_1, branchId: BRANCH_1, userId: USER_1, role: 'CASHIER_POS' }
    );
    assert.equal(pendingRes.posReturn.status, 'PENDING_GATEWAY_REFUND');
    assert.equal(h1.state().ledgerRows.length, 0);
    assert.equal(h1.state().creditNotes.length, 0);
    assert.equal(h1.state().onHand.toString(), '8');

    // 2. Security checks: missing signature/rawBody -> 401; wrong amount/currency/orderId -> 422
    const controller = new PosController(h1.service);
    let err401 = null;
    await controller.handleRefundWebhook({ headers: {}, rawBody: null, body: {} }, {}, (e) => { err401 = e; });
    assert.equal(err401?.statusCode, 401);

    const ts = Math.floor(Date.now() / 1000).toString();
    const rawBody = JSON.stringify({ refund_id: pendingRes.posReturn.returnNumber });
    const sig = crypto.createHmac('sha256', 'cf_ref_secret_123').update(`${ts}${rawBody}`).digest('base64');

    await assert.rejects(
      () => h1.service.verifyPosRefundWebhook({ refundId: pendingRes.posReturn.returnNumber, amount: '50.00', currency: 'INR', status: 'SUCCESS', rawBody, signature: sig, timestamp: ts }),
      (e) => e.statusCode === 422
    );
    await assert.rejects(
      () => h1.service.verifyPosRefundWebhook({ refundId: pendingRes.posReturn.returnNumber, amount: '100.00', currency: 'USD', status: 'SUCCESS', rawBody, signature: sig, timestamp: ts }),
      (e) => e.statusCode === 422
    );

    // 3. Confirmed SUCCESS webhook: exactly one ledger reversal, one credit note, one restock!
    const whOk = await h1.service.verifyPosRefundWebhook({
      refundId: pendingRes.posReturn.returnNumber,
      cfRefundId: `cf_${pendingRes.posReturn.returnNumber}`,
      orderId: 'POS_UPI_REF_1',
      amount: '100.00',
      currency: 'INR',
      status: 'SUCCESS',
      rawBody,
      signature: sig,
      timestamp: ts,
    });
    assert.equal(whOk.status, 'COMPLETED');
    assert.equal(h1.state().ledgerRows.length, 2);
    assert.equal(h1.state().creditNotes.length, 1);
    assert.equal(h1.state().onHand.toString(), '9');

    // Duplicate SUCCESS webhook is idempotent
    const whDup = await h1.service.verifyPosRefundWebhook({
      refundId: pendingRes.posReturn.returnNumber,
      amount: '100.00',
      currency: 'INR',
      status: 'SUCCESS',
      rawBody,
      signature: sig,
      timestamp: ts,
    });
    assert.equal(whDup.isDuplicate, true);
    assert.equal(h1.state().ledgerRows.length, 2);
    assert.equal(h1.state().onHand.toString(), '9');

    // 4. Later FAILED webhook: marks FAILED, releases returnedQty, zero ledger/restock
    const h2 = createHarness({ initialCfStatus: 'PENDING' });
    const p2 = await h2.service.processPosReturn(
      {
        posSaleId: 'sale-async-1',
        refundMethod: 'UPI',
        reason: 'Bank rejected',
        items: [{ posSaleItemId: 'si-1', quantity: 1, disposition: 'RESTOCKABLE' }],
        idempotencyKey: 'async-ret-2',
      },
      { vendorId: VENDOR_1, branchId: BRANCH_1, userId: USER_1, role: 'CASHIER_POS' }
    );
    const rawFail = JSON.stringify({ refund_id: p2.posReturn.returnNumber });
    const sigFail = crypto.createHmac('sha256', 'cf_ref_secret_123').update(`${ts}${rawFail}`).digest('base64');
    const whFail = await h2.service.verifyPosRefundWebhook({
      refundId: p2.posReturn.returnNumber,
      amount: '100.00',
      currency: 'INR',
      status: 'FAILED',
      failureReason: 'NPCI timeout',
      rawBody: rawFail,
      signature: sigFail,
      timestamp: ts,
    });
    assert.equal(whFail.status, 'FAILED');
    assert.equal(h2.state().returnedQty, 0);
    assert.equal(h2.state().ledgerRows.length, 0);
    assert.equal(h2.state().onHand.toString(), '8');

    // 5. Server-side reconciliation when webhook missed
    const h3 = createHarness({ initialCfStatus: 'PENDING' });
    const p3 = await h3.service.processPosReturn(
      {
        posSaleId: 'sale-async-1',
        refundMethod: 'UPI',
        reason: 'Missed webhook',
        items: [{ posSaleItemId: 'si-1', quantity: 1, disposition: 'RESTOCKABLE' }],
        idempotencyKey: 'async-ret-3',
      },
      { vendorId: VENDOR_1, branchId: BRANCH_1, userId: USER_1, role: 'CASHIER_POS' }
    );
    const rec = await h3.service.reconcilePosRefundStatus(p3.posReturn.id, { vendorId: VENDOR_1, userId: USER_1 });
    assert.equal(rec.posReturn.status, 'COMPLETED');
    assert.equal(h3.state().onHand.toString(), '9');
  } finally {
    if (prevSecret !== undefined) process.env.CASHFREE_SECRET_KEY = prevSecret;
    else delete process.env.CASHFREE_SECRET_KEY;
  }
});

test('Phase 4: POS Register duplicate code returns 409 and Pause/Activate blocks pause while shift is OPEN', async () => {
  let registerActive = true;
  let openShift = { id: SHIFT_1, registerId: REG_1, status: 'OPEN' };
  const mockPrisma = {
    vendorBranch: {
      findFirst: async () => ({ id: BRANCH_1 }),
    },
    posRegister: {
      create: async () => {
        const err = new Error('Unique constraint failed');
        err.code = 'P2002';
        throw err;
      },
      findUnique: async () => ({
        id: REG_1,
        vendorId: VENDOR_1,
        branchId: BRANCH_1,
        registerCode: 'REG-01',
        registerName: 'Front Counter',
        isActive: registerActive,
      }),
      update: async ({ data }) => {
        registerActive = data.isActive;
        return {
          id: REG_1,
          vendorId: VENDOR_1,
          branchId: BRANCH_1,
          registerCode: 'REG-01',
          registerName: 'Front Counter',
          isActive: registerActive,
        };
      },
    },
    posShift: {
      findFirst: async () => openShift,
    },
  };

  const service = new PosService({ prisma: mockPrisma });

  await assert.rejects(
    () =>
      service.createRegister(VENDOR_1, {
        branchId: BRANCH_1,
        registerCode: 'reg-01',
        registerName: 'Front Counter',
      }),
    (err) => err.statusCode === 409 && /REG-01.*already exists/i.test(err.message)
  );

  await assert.rejects(
    () => service.updateRegisterStatus(VENDOR_1, REG_1, { branchId: BRANCH_1, isActive: false }),
    (err) => err.statusCode === 409 && /Close the active OPEN shift/i.test(err.message)
  );

  openShift = null;
  const paused = await service.updateRegisterStatus(VENDOR_1, REG_1, { branchId: BRANCH_1, isActive: false });
  assert.equal(paused.isActive, false);

  const resumed = await service.updateRegisterStatus(VENDOR_1, REG_1, { branchId: BRANCH_1, isActive: true });
  assert.equal(resumed.isActive, true);
});
