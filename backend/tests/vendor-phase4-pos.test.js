const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Prisma } = require('@prisma/client');

const PosService = require('../src/modules/pos/pos.service');
const PosController = require('../src/modules/pos/pos.controller');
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
const REG_1 = '33333333-3333-4333-8333-333333333333';
const SHIFT_1 = '44444444-4444-4444-8444-444444444444';
const VAR_1 = '55555555-5555-4555-8555-555555555555';
const USER_1 = '66666666-6666-4666-8666-666666666666';

test('Phase 4: Barcode lookup, split-tender reconciliation, cash change, atomic stock deduction, and GST invoice', async () => {
  let stockOnHand = new Prisma.Decimal('10.000');
  let stockDamaged = new Prisma.Decimal('0.000');
  const movements = [];
  const drawerMovements = [];
  const invoices = [];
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
          id: 'sale-1',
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
      findUnique: async () => ({ onHandQty: stockOnHand, reservedQty: 0, transferReservedQty: 0, damagedQty: stockDamaged }),
      updateMany: async ({ data }) => {
        stockOnHand = data.onHandQty;
        return { count: 1 };
      },
    },
    inventoryMovement: {
      create: async ({ data }) => {
        movements.push(data);
        return data;
      },
    },
    posDrawerMovement: {
      create: async ({ data }) => {
        drawerMovements.push(data);
        return data;
      },
    },
    vendor: {
      findUnique: async () => ({ id: VENDOR_1, gstin: '27AAACW1234F1Z5' }),
    },
    invoice: {
      findFirst: async () => null,
      create: async ({ data }) => {
        invoices.push(data);
        const s = salesByIdem.get('pos-idem-1');
        if (s) s.invoice = data;
        return data;
      },
    },
    $executeRaw: async () => 1,
    $transaction: async (fn) => fn(mockPrisma),
  };

  const service = new PosService({ prisma: mockPrisma });

  // 1. Barcode lookup
  const lookup = await service.lookupProducts({ vendorId: VENDOR_1, branchId: BRANCH_1, barcode: '8901234567890' });
  assert.equal(lookup.items.length, 1);
  assert.equal(lookup.items[0].sellableQty, 10);

  // 2. Cashier (>10% discount) blocked 403
  await assert.rejects(
    () =>
      service.createSale(
        {
          registerId: REG_1,
          shiftId: SHIFT_1,
          branchId: BRANCH_1,
          items: [{ listingVariantId: VAR_1, quantity: 2 }],
          discount: { type: 'PERCENTAGE', value: 20, reason: 'Unauthorized override' },
          tenders: [{ paymentMethod: 'CASH', amount: '168.00' }],
          idempotencyKey: 'pos-idem-bad-disc',
        },
        { vendorId: VENDOR_1, userId: USER_1, role: 'CASHIER_POS' }
      ),
    (e) => e.statusCode === 403
  );

  // 3. Mismatched split tender sum rejected 422
  await assert.rejects(
    () =>
      service.createSale(
        {
          registerId: REG_1,
          shiftId: SHIFT_1,
          branchId: BRANCH_1,
          items: [{ listingVariantId: VAR_1, quantity: 2 }], // 200 + 10 tax = 210.00
          tenders: [{ paymentMethod: 'CASH', amount: '100.00' }],
          idempotencyKey: 'pos-idem-mismatch',
        },
        { vendorId: VENDOR_1, userId: USER_1, role: 'CASHIER_POS' }
      ),
    (e) => e.statusCode === 422
  );

  // 4. Valid split tender (CASH 110 with 150 given -> 40 change + CARD 100) completes sale, deducts 2, issues GST invoice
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
  assert.equal(drawerMovements.length, 2); // CASH_SALE 150 + CASH_CHANGE 40
  assert.equal(invoices.length, 1);
  assert.equal(invoices[0].documentType, 'TAX_INVOICE');

  // 5. Duplicate idempotencyKey returns existing sale without deducting stock again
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

test('Phase 4: UPI webhook signature fail-closed, Shift drawer math, Returns disposition, and Zod schemas', async () => {
  const prevSecret = process.env.CASHFREE_SECRET_KEY;
  process.env.CASHFREE_SECRET_KEY = 'cf_pos_secret_123';

  try {
    // 1. Fail-closed UPI webhook missing signature/rawBody rejects 401
    const controller = new PosController(new PosService({ prisma: {} }));
    let err401 = null;
    await controller.handleUpiWebhook(
      { headers: {}, rawBody: null, body: {} },
      {},
      (err) => {
        err401 = err;
      }
    );
    assert.equal(err401?.statusCode, 401);

    // 2. Valid Cashfree UPI webhook completes pending sale
    let tenderStatus = 'PENDING';
    let saleStatus = 'PENDING_PAYMENT';
    const mockUpiPrisma = {
      posTender: {
        findFirst: async () => ({
          id: 'td-upi-1',
          posSaleId: 'sale-upi-1',
          paymentMethod: 'UPI',
          status: tenderStatus,
          sale: { id: 'sale-upi-1', status: saleStatus, vendorId: VENDOR_1, branchId: BRANCH_1, shiftId: SHIFT_1, cashierUserId: USER_1, items: [], tenders: [] },
        }),
        update: async ({ data }) => {
          tenderStatus = data.status;
          return { id: 'td-upi-1', status: tenderStatus };
        },
      },
      posSale: {
        update: async ({ data }) => {
          saleStatus = data.status;
          return { id: 'sale-upi-1', saleNumber: 'POS-UPI-1', status: saleStatus, vendorId: VENDOR_1, branchId: BRANCH_1, shiftId: SHIFT_1, cashierUserId: USER_1, subtotalAmount: '100.00', taxAmount: '0.00', totalAmount: '100.00', items: [], tenders: [] };
        },
      },
      vendor: { findUnique: async () => ({ id: VENDOR_1, gstin: null }) },
      invoice: { findFirst: async () => null, create: async () => ({}) },
      $executeRaw: async () => 1,
      $transaction: async (fn) => fn(mockUpiPrisma),
    };
    const upiService = new PosService({ prisma: mockUpiPrisma });
    const rawBody = JSON.stringify({ data: { order: { order_id: 'POS_UPI_1' }, payment: { cf_payment_id: '999', payment_status: 'SUCCESS' } } });
    const ts = Math.floor(Date.now() / 1000).toString();
    const sig = crypto.createHmac('sha256', 'cf_pos_secret_123').update(`${ts}${rawBody}`).digest('base64');

    const upiRes = await upiService.verifyPosUpiWebhook({
      gatewayOrderId: 'POS_UPI_1',
      gatewayPaymentId: '999',
      rawBody,
      signature: sig,
      timestamp: ts,
    });
    assert.equal(upiRes.status, 'COMPLETED');
    assert.equal(tenderStatus, 'VERIFIED');

    // 3. Shift drawer reconciliation math & variance review
    const mockShiftPrisma = {
      posShift: {
        findUnique: async () => ({
          id: SHIFT_1,
          vendorId: VENDOR_1,
          branchId: BRANCH_1,
          cashierUserId: USER_1,
          status: 'OPEN',
          drawerMovements: [
            { movementType: 'OPENING_FLOAT', amount: '1000.00' },
            { movementType: 'CASH_SALE', amount: '500.00' },
            { movementType: 'CASH_CHANGE', amount: '50.00' },
            { movementType: 'CASH_REFUND', amount: '100.00' },
            { movementType: 'CASH_DROP', amount: '200.00' },
            { movementType: 'ADJUSTMENT', amount: '25.00' },
          ],
          sales: [],
        }),
        update: async ({ data }) => ({ id: SHIFT_1, ...data }),
      },
    };
    const shiftService = new PosService({ prisma: mockShiftPrisma });
    const summary = await shiftService.getShiftSummary(SHIFT_1, VENDOR_1);
    // 1000 + 500 - 50 - 100 - 200 + 25 = 1175.00
    assert.equal(summary.reconciliation.expectedClosingCash, '1175.00');

    const closeWithVariance = await shiftService.closeShift({
      vendorId: VENDOR_1,
      branchId: BRANCH_1,
      shiftId: SHIFT_1,
      actualCountedCash: '1150.00',
      actorUserId: USER_1,
      actorRole: 'CASHIER_POS',
    });
    assert.equal(closeWithVariance.shift.status, 'VARIANCE_REVIEW');
    assert.equal(closeWithVariance.shift.cashVariance.toString(), '-25');

    // 4. Return disposition: DAMAGED item must NOT restore sellable onHandQty
    let onHandAfterReturn = new Prisma.Decimal('8.000');
    let damagedAfterReturn = new Prisma.Decimal('0.000');
    const mockRetPrisma = {
      posReturn: {
        findUnique: async ({ where }) =>
          where.id ? { id: 'ret-1', returnNumber: 'POSRET-1', items: [], creditNote: {} } : null,
        create: async ({ data }) => ({
          id: 'ret-1',
          ...data,
          items: data.items.create.map((it, idx) => ({ id: `ri-${idx + 1}`, ...it })),
        }),
      },
      posSale: {
        findUnique: async () => ({
          id: 'sale-1',
          vendorId: VENDOR_1,
          branchId: BRANCH_1,
          shiftId: SHIFT_1,
          status: 'COMPLETED',
          items: [{ id: 'si-1', listingVariantId: VAR_1, quantity: 2, returnedQuantity: 0, totalAmount: '210.00', taxAmount: '10.00' }],
          invoice: { id: 'inv-1', vendorGstinSnapshot: null },
        }),
      },
      posSaleItem: { update: async () => ({}) },
      inventoryBalance: {
        findUnique: async () => ({ onHandQty: onHandAfterReturn, damagedQty: damagedAfterReturn }),
        update: async ({ data }) => {
          if (data.onHandQty) onHandAfterReturn = data.onHandQty;
          if (data.damagedQty) damagedAfterReturn = data.damagedQty;
          return {};
        },
      },
      inventoryMovement: { create: async () => ({}) },
      posDrawerMovement: { create: async () => ({}) },
      creditNote: { create: async () => ({}) },
      $transaction: async (fn) => fn(mockRetPrisma),
    };
    const retService = new PosService({ prisma: mockRetPrisma });
    await retService.processPosReturn(
      {
        posSaleId: 'sale-1',
        refundMethod: 'CASH',
        reason: 'Broken seal',
        items: [{ posSaleItemId: 'si-1', quantity: 1, disposition: 'DAMAGED' }],
        idempotencyKey: 'ret-idem-1',
      },
      { vendorId: VENDOR_1, branchId: BRANCH_1, userId: USER_1, role: 'CASHIER_POS' }
    );
    assert.equal(onHandAfterReturn.toString(), '8');
    assert.equal(damagedAfterReturn.toString(), '1');

    // 5. Real Zod schemas validate Phase 4 payloads
    assert.equal(createRegisterSchema.safeParse({ branchId: BRANCH_1, registerCode: 'REG-1', registerName: 'Main Till' }).success, true);
    assert.equal(openShiftSchema.safeParse({ registerId: REG_1, branchId: BRANCH_1, openingFloat: '1000.00' }).success, true);
    assert.equal(drawerMovementSchema.safeParse({ movementType: 'CASH_DROP', amount: '500.00', reason: 'Safe drop', idempotencyKey: 'drop-1' }).success, true);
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
        refundMethod: 'CASH',
        reason: 'Customer return',
        items: [{ posSaleItemId: VAR_1, quantity: 1, disposition: 'RESTOCKABLE' }],
        idempotencyKey: 'ret-schema-1',
      }).success,
      true
    );
  } finally {
    if (prevSecret !== undefined) process.env.CASHFREE_SECRET_KEY = prevSecret;
    else delete process.env.CASHFREE_SECRET_KEY;
  }
});
