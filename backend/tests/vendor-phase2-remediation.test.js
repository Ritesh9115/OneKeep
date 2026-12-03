const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const OrderController = require('../src/modules/orders/order.controller');
const OrderService = require('../src/modules/orders/order.service');
const PaymentService = require('../src/modules/payments/payment.service');
const FinanceController = require('../src/modules/finance/finance.controller');
const ListingRepository = require('../src/repositories/ListingRepository');
const {
  requireActiveUser,
  requireVendorScope,
  requireVendorRole,
} = require('../src/middleware/auth/authorize');

async function dispatch(app, { method = 'GET', url, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const req = new http.IncomingMessage(null);
    req.method = method;
    req.url = url;
    req.headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    req.body = body;
    const res = new http.ServerResponse(req);
    let raw = '';
    res.write = (c) => {
      raw += Buffer.isBuffer(c) ? c.toString('utf8') : String(c);
      return true;
    };
    res.end = (c) => {
      if (c) raw += Buffer.isBuffer(c) ? c.toString('utf8') : String(c);
      resolve({ status: res.statusCode, json: async () => (raw ? JSON.parse(raw) : {}) });
    };
    app.handle(req, res, (err) => err && reject(err));
  });
}

function authHeader({ userId = 'u-1', roles = ['CUSTOMER'], isCoreAdmin = false, vendorScopes = [] } = {}) {
  return {
    'x-test-auth': JSON.stringify({
      userId,
      roles,
      platformRoles: roles,
      isCoreAdmin,
      aal: 'aal1',
      user: { id: userId, isActive: true, isSuspended: false },
      vendorScopes,
    }),
  };
}

test('Priority 1 Digital POD: ignores client mockProviderConfirmation over HTTP and rejects amount/suborder mismatches', async () => {
  const suborderId = '11111111-1111-4111-8111-111111111111';
  let ledgerPostCount = 0;

  const mockPrisma = {
    vendorOrder: {
      findUnique: async () => ({
        id: suborderId,
        vendorId: 'v-1',
        branchId: 'b-1',
        totalAmount: 450,
        currency: 'INR',
        paymentStatus: 'PENDING',
        fulfillmentStatus: 'IN_TRANSIT',
        customerOrder: { userId: 'u-cust', vendorOrders: [] },
        deliveryTasks: [{ assignedRiderId: 'u-rider' }],
      }),
    },
    $transaction: async (fn) => fn(mockPrisma),
  };

  const mockPaymentRepo = {
    getActivePodQrForSuborder: async () => ({
      id: 'qr-db-1',
      qrCodeId: 'qr-1',
      vendorOrderId: suborderId,
      amount: 450,
      currency: 'INR',
      gatewayProvider: 'CASHFREE',
      status: 'ACTIVE',
    }),
  };

  const paymentService = new PaymentService({
    prisma: mockPrisma,
    paymentRepo: mockPaymentRepo,
    ledgerRepo: {
      postOrderPaymentLedger: async () => {
        ledgerPostCount++;
      },
    },
    cashfreeAdapter: {
      getOrderStatus: async () => ({ orderStatus: 'ACTIVE', orderAmount: 450 }),
    },
  });

  const controller = new OrderController({ prisma: mockPrisma }, paymentService);
  const app = express();
  app.use((req, _res, next) => {
    req.auth = req.headers['x-test-auth'] ? JSON.parse(req.headers['x-test-auth']) : null;
    next();
  });
  app.post('/api/v1/orders/suborders/:id/verify-pod-payment', (req, res, next) =>
    controller.verifyPodPayment(req, res, next)
  );
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ code: err.errorCode || 'ERR', message: err.message });
  });

  // Customer sends forged mockProviderConfirmation: { isPaid: true } -> MUST remain unpaid
  const custRes = await dispatch(app, {
    method: 'POST',
    url: `/api/v1/orders/suborders/${suborderId}/verify-pod-payment`,
    headers: authHeader({ userId: 'u-cust' }),
    body: { mockProviderConfirmation: { isPaid: true, gatewayTransactionId: 'forged-tx' } },
  });
  assert.equal(custRes.status, 200);
  const custJson = await custRes.json();
  assert.equal(custJson.data.isPaid, false);
  assert.equal(ledgerPostCount, 0);

  // Unassigned rider rejected with 403
  const unassignedRes = await dispatch(app, {
    method: 'POST',
    url: `/api/v1/orders/suborders/${suborderId}/verify-pod-payment`,
    headers: authHeader({ userId: 'u-other-rider' }),
    body: {},
  });
  assert.equal(unassignedRes.status, 403);

  // Mismatched QR amount rejected with 400
  const badAmountService = new PaymentService({
    prisma: mockPrisma,
    paymentRepo: {
      getActivePodQrForSuborder: async () => ({
        id: 'qr-bad',
        qrCodeId: 'qr-bad',
        vendorOrderId: suborderId,
        amount: 100,
        currency: 'INR',
        gatewayProvider: 'CASHFREE',
      }),
    },
  });
  await assert.rejects(() => badAmountService.verifyPodPayment({ suborderId }), /amount mismatch/i);
});

test('Priority 2 Delivery Boundaries: blocks vendor from generating 3PL POD QR or marking 3PL order DELIVERED', async () => {
  const suborderId = '22222222-2222-4222-8222-222222222222';
  const selfSuborderId = '33333333-3333-4333-8333-333333333333';

  const mockPrisma = {
    vendorOrder: {
      findUnique: async ({ where }) => ({
        id: where.id,
        vendorId: 'v-1',
        branchId: 'b-1',
        totalAmount: 250,
        currency: 'INR',
        paymentStatus: 'PENDING',
        customerOrder: { userId: 'u-cust' },
        deliveryTasks: where.id === suborderId ? [{ id: 'dt-1', assignedRiderId: 'u-rider' }] : [],
      }),
      findFirst: async ({ where }) => ({
        id: where.id,
        vendorId: 'v-1',
        branchId: 'b-1',
        customerOrderId: 'co-1',
        deliveryTasks: where.id === suborderId ? [{ id: 'dt-1', assignedRiderId: 'u-rider' }] : [],
      }),
    },
    customerOrder: {
      findUnique: async () => null,
    },
  };

  const orderService = new OrderService({
    prisma: mockPrisma,
    orderRepo: {
      transitionVendorOrderStatus: async ({ vendorOrderId, newStatus }) => ({ vendorOrderId, newStatus }),
    },
  });
  orderService.prisma = mockPrisma;

  const paymentService = new PaymentService({
    prisma: mockPrisma,
    paymentRepo: {
      getActivePodQrForSuborder: async () => ({
        qrCodeId: 'qr-self',
        qrPayload: 'upi://pay?am=250',
        amount: 250,
        currency: 'INR',
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 600_000),
      }),
    },
  });

  const controller = new OrderController(orderService, paymentService);
  const app = express();
  app.use((req, _res, next) => {
    req.auth = req.headers['x-test-auth'] ? JSON.parse(req.headers['x-test-auth']) : null;
    next();
  });
  app.post('/api/v1/orders/suborders/:id/pod-qr', (req, res, next) => controller.generatePodQr(req, res, next));
  app.post(
    '/api/v1/orders/suborders/:id/status',
    requireActiveUser,
    requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
    requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER', 'VENDOR_STAFF'),
    (req, res, next) => controller.updateSuborderStatus(req, res, next)
  );
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ code: err.errorCode || 'ERR', message: err.message });
  });

  const vendorHeaders = {
    ...authHeader({
      userId: 'u-vendor',
      vendorScopes: [{ vendorId: 'v-1', vendorRole: 'VENDOR_OWNER', vendorStatus: 'ACTIVE', isVerified: true, isAllBranches: true }],
    }),
    'x-vendor-id': 'v-1',
  };

  // Vendor blocked from generating 3PL POD QR
  const qr3pl = await dispatch(app, {
    method: 'POST',
    url: `/api/v1/orders/suborders/${suborderId}/pod-qr`,
    headers: vendorHeaders,
    body: {},
  });
  assert.equal(qr3pl.status, 403);

  // Vendor blocked from marking 3PL order DELIVERED
  const del3pl = await dispatch(app, {
    method: 'POST',
    url: `/api/v1/orders/suborders/${suborderId}/status`,
    headers: vendorHeaders,
    body: { newStatus: 'DELIVERED' },
  });
  assert.equal(del3pl.status, 403);

  // Merchant self-delivery retains QR generation and DELIVERED transition
  const qrSelf = await dispatch(app, {
    method: 'POST',
    url: `/api/v1/orders/suborders/${selfSuborderId}/pod-qr`,
    headers: vendorHeaders,
    body: {},
  });
  assert.equal(qrSelf.status, 200);

  const delSelf = await dispatch(app, {
    method: 'POST',
    url: `/api/v1/orders/suborders/${selfSuborderId}/status`,
    headers: vendorHeaders,
    body: { newStatus: 'DELIVERED' },
  });
  assert.equal(delSelf.status, 200);
});

test('Priority 5 Finance Summary: computes real breakdown from VendorOrder, Ledger, Refund, and PayoutRequest', async () => {
  const mockPrisma = {
    vendorOrder: {
      findMany: async () => [
        {
          subtotalAmount: 1000,
          deliveryFeeAmount: 40,
          packagingFeeAmount: 10,
          taxAmount: 50,
          vendorDiscountAmount: 100,
          platformCouponDiscount: 50,
          commissionRate: 0.08,
          commissionAmount: 80,
          vendorPayoutAmount: 820,
        },
      ],
    },
    refund: {
      aggregate: async () => ({ _sum: { amount: 120 } }),
    },
  };

  const controller = new FinanceController();
  controller.settlementService = {
    prisma: mockPrisma,
    listPayoutRequests: async () => ({
      items: [
        { id: 'p-1', amount: 300, status: 'REQUESTED' },
        { id: 'p-2', amount: 400, status: 'SUCCEEDED' },
      ],
    }),
  };
  controller.reconciliationService = {
    prisma: mockPrisma,
    getVendorFinancialStatement: async () => ({
      netPayableBalance: '700.00',
      currency: 'INR',
      entries: [
        { accountType: 'REVENUE_PLATFORM_FEE', entryType: 'CREDIT', amount: '20.00' },
        { accountType: 'ADJUSTMENT_CREDIT', entryType: 'CREDIT', amount: '15.00' },
      ],
    }),
  };

  let out = null;
  const req = {
    id: 'req-fin',
    query: { vendorId: 'v-1' },
    headers: {},
    auth: {
      userId: 'u-v1',
      vendorScopes: [{ vendorId: 'v-1', vendorRole: 'VENDOR_OWNER', vendorStatus: 'ACTIVE', isVerified: true }],
    },
  };
  const res = {
    status: () => res,
    json: (payload) => {
      out = payload;
      return res;
    },
  };
  await controller.getVendorSummary(req, res, (err) => {
    throw err;
  });

  assert.equal(out.data.effectiveCommissionRate, 8);
  assert.equal(out.data.commissionConfigured, true);
  assert.equal(out.data.breakdown.grossSales, 1100);
  assert.equal(out.data.breakdown.vendorFundedDiscounts, 100);
  assert.equal(out.data.breakdown.platformFundedDiscounts, 50);
  assert.equal(out.data.breakdown.platformCommission, 80);
  assert.equal(out.data.breakdown.platformFees, 20);
  assert.equal(out.data.breakdown.refunds, 120);
  assert.equal(out.data.breakdown.adjustments, 15);
  assert.equal(out.data.breakdown.netPayable, 700);
  assert.equal(out.data.payoutTotals.pending, 300);
  assert.equal(out.data.payoutTotals.completed, 400);
});

test('Priority 6 Grocery Substitution: blocks cross-category / non-equivalent substitutions', async () => {
  const mockPrisma = {
    vendorOrder: {
      findFirst: async () => ({
        id: 'vo-1',
        vendorId: 'v-1',
        branchId: 'b-1',
        items: [{ id: 'oi-1', listingVariantId: 'var-orig', unitPrice: 60, quantity: 1 }],
      }),
    },
    listingVariant: {
      findUnique: async ({ where }) => {
        if (where.id === 'var-orig') {
          return {
            id: 'var-orig',
            isActive: true,
            sellingPrice: 60,
            listing: { vendorId: 'v-1', categoryId: 'cat-dairy', catalogProductId: 'cp-milk-1' },
          };
        }
        return {
          id: 'var-bad',
          isActive: true,
          sellingPrice: 50,
          listing: { vendorId: 'v-1', categoryId: 'cat-snacks', catalogProductId: 'cp-chips-1' },
        };
      },
    },
  };

  const service = new OrderService({ prisma: mockPrisma, orderRepo: {} });
  service.prisma = mockPrisma;

  await assert.rejects(
    () =>
      service.proposeGrocerySubstitution({
        vendorId: 'v-1',
        vendorOrderId: 'vo-1',
        orderItemId: 'oi-1',
        proposedVariantId: 'var-bad',
        changedByUserId: 'u-v1',
      }),
    /does not match the original canonical product/
  );
});

test('Priority 8 Barcode Concurrency: handles P2002 database unique constraint cleanly with 409 CONFLICT', async () => {
  let callCount = 0;
  const repo = new ListingRepository({
    listingVariant: {
      findUnique: async () => ({ id: 'var-1', listingId: 'l-1', listing: { id: 'l-1', vendorId: 'v-1' } }),
    },
    productIdentifier: {
      findFirst: async () => null,
      create: async () => {
        callCount++;
        const err = new Error('Unique constraint failed');
        err.code = 'P2002';
        throw err;
      },
    },
  });

  await assert.rejects(
    () =>
      repo.registerVariantIdentifier(
        'var-1',
        { idType: 'EAN', idValue: '4006381333931' },
        'v-1',
        'u-1'
      ),
    (err) => err.statusCode === 409
  );
  assert.equal(callCount, 1);
});
