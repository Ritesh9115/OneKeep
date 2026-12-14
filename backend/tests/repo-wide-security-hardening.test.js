const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const http = require('node:http');
const { Prisma } = require('@prisma/client');

const PaymentController = require('../src/modules/payments/payment.controller');
const DisputeService = require('../src/services/DisputeService');
const PaymentService = require('../src/services/PaymentService');
const InventoryRepository = require('../src/repositories/InventoryRepository');
const emailPreviewRoutes = require('../src/modules/system/email-preview.routes');
const { requireBranchScope } = require('../src/middleware/auth/authorize');

function signCashfree(rawBody, timestamp, secret) {
  return crypto.createHmac('sha256', secret).update(`${timestamp}${rawBody}`).digest('base64');
}

function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
  return res;
}

test('P0 4.1: Dispute webhook enforces Cashfree/Razorpay signature, timestamp replay window, idempotency & provider amount units', async () => {
  const prevCfSecret = process.env.CASHFREE_SECRET_KEY;
  const prevRzpSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  process.env.CASHFREE_SECRET_KEY = 'test_cashfree_dispute_secret_32_chars';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'test_razorpay_dispute_secret_32_chars';

  const seenEvents = new Set();
  const createdDisputes = [];
  const holdEntries = [];

  const mockPrisma = {
    $transaction: async (fn) => fn(mockPrisma),
    paymentIntent: {
      findFirst: async () => ({
        id: '11111111-1111-4111-8111-111111111111',
        vendorOrderId: 'vo-1',
        amount: new Prisma.Decimal('1000.00'),
        currency: 'INR',
        allocations: [],
      }),
    },
    vendorOrder: {
      findUnique: async () => ({ vendorId: 'v-1' }),
    },
    paymentDispute: {
      create: async ({ data }) => {
        createdDisputes.push(data);
        return { id: 'disp-1', ...data };
      },
    },
  };

  const disputeService = new DisputeService({
    prisma: mockPrisma,
    paymentRepo: {
      recordWebhookEvent: async ({ gatewayProvider, eventId }) => {
        const key = `${gatewayProvider}:${eventId}`;
        if (seenEvents.has(key)) return { isDuplicate: true, event: { id: 'evt-dup' } };
        seenEvents.add(key);
        return { isDuplicate: false, event: { id: `evt-${seenEvents.size}` } };
      },
      markWebhookProcessed: async () => {},
    },
    ledgerRepo: {
      postDisputeHoldLedger: async (entry) => {
        holdEntries.push(entry);
      },
    },
  });

  const corePaymentService = new PaymentService({ prisma: mockPrisma });
  const controller = new PaymentController({ corePaymentService });
  controller.disputeService = disputeService;

  try {
    // 1. Missing signature -> 401, no dispute/hold
    let err1 = null;
    await controller.handleDisputeWebhook(
      { headers: {}, body: { eventId: 'e1' }, rawBody: '{"eventId":"e1"}' },
      makeRes(),
      (e) => { err1 = e; }
    );
    assert.strictEqual(err1?.statusCode, 401);
    assert.strictEqual(createdDisputes.length, 0);

    // 2. Invalid signature -> 401
    const ts = String(Math.floor(Date.now() / 1000));
    const bodyObj = { eventId: 'e-cf-1', eventType: 'DISPUTE_CREATED', data: { order_id: 'ord-1', dispute_amount: 600 } };
    const rawBody = JSON.stringify(bodyObj);
    let err2 = null;
    await controller.handleDisputeWebhook(
      {
        headers: { 'x-webhook-signature': 'forged-sig', 'x-webhook-timestamp': ts },
        body: bodyObj,
        rawBody,
      },
      makeRes(),
      (e) => { err2 = e; }
    );
    assert.strictEqual(err2?.statusCode, 401);
    assert.strictEqual(createdDisputes.length, 0);

    // 3. Altered rawBody with valid signature for original -> 401
    const validSig = signCashfree(rawBody, ts, process.env.CASHFREE_SECRET_KEY);
    let err3 = null;
    await controller.handleDisputeWebhook(
      {
        headers: { 'x-webhook-signature': validSig, 'x-webhook-timestamp': ts },
        body: bodyObj,
        rawBody: rawBody.replace('600', '900'),
      },
      makeRes(),
      (e) => { err3 = e; }
    );
    assert.strictEqual(err3?.statusCode, 401);
    assert.strictEqual(createdDisputes.length, 0);

    // 4. Expired timestamp -> 401
    const oldTs = String(Math.floor((Date.now() - 10 * 60 * 1000) / 1000));
    const oldSig = signCashfree(rawBody, oldTs, process.env.CASHFREE_SECRET_KEY);
    let err4 = null;
    await controller.handleDisputeWebhook(
      {
        headers: { 'x-webhook-signature': oldSig, 'x-webhook-timestamp': oldTs },
        body: bodyObj,
        rawBody,
      },
      makeRes(),
      (e) => { err4 = e; }
    );
    assert.strictEqual(err4?.statusCode, 401);

    // 5. Valid Cashfree signed dispute (600 INR stays 600.00, NOT 6.00!)
    const res5 = makeRes();
    let err5 = null;
    await controller.handleDisputeWebhook(
      {
        headers: { 'x-webhook-signature': validSig, 'x-webhook-timestamp': ts },
        body: bodyObj,
        rawBody,
      },
      res5,
      (e) => { err5 = e; }
    );
    assert.strictEqual(err5, null);
    assert.strictEqual(res5.statusCode, 200);
    assert.strictEqual(createdDisputes.length, 1);
    assert.strictEqual(createdDisputes[0].amount.toString(), '600');
    assert.strictEqual(holdEntries.length, 1);

    // 6. Replay of same Cashfree event is idempotent (no second dispute or hold)
    const res6 = makeRes();
    await controller.handleDisputeWebhook(
      {
        headers: { 'x-webhook-signature': validSig, 'x-webhook-timestamp': ts },
        body: bodyObj,
        rawBody,
      },
      res6,
      () => {}
    );
    assert.strictEqual(res6.body?.data?.alreadyProcessed, true);
    assert.strictEqual(createdDisputes.length, 1);
    assert.strictEqual(holdEntries.length, 1);

    // 7. Valid Razorpay signed dispute (400 paise -> 4.00 INR, NOT 400.00!)
    const rzpBody = { eventId: 'e-rzp-1', eventType: 'DISPUTE_CREATED', data: { order_id: 'ord-1', amount: 400 } };
    const rzpRaw = JSON.stringify(rzpBody);
    const rzpSig = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(rzpRaw).digest('hex');
    const res7 = makeRes();
    let err7 = null;
    await controller.handleDisputeWebhook(
      { headers: { 'x-razorpay-signature': rzpSig }, body: rzpBody, rawBody: rzpRaw },
      res7,
      (e) => { err7 = e; }
    );
    assert.strictEqual(err7, null);
    assert.strictEqual(createdDisputes[1].amount.toString(), '4');
  } finally {
    if (prevCfSecret !== undefined) process.env.CASHFREE_SECRET_KEY = prevCfSecret;
    else delete process.env.CASHFREE_SECRET_KEY;
    if (prevRzpSecret !== undefined) process.env.RAZORPAY_WEBHOOK_SECRET = prevRzpSecret;
    else delete process.env.RAZORPAY_WEBHOOK_SECRET;
  }
});

test('P0 4.2: InventoryRepository enforces reservation ownership, expiry, session-order link & PAID status', async () => {
  let stateUpdated = false;
  const mockPrisma = {
    $transaction: async (fn) => fn(mockPrisma),
    stockReservation: {
      findUnique: async () => ({
        id: 'res-1',
        userId: 'user-owner',
        checkoutSessionId: 'cs-1',
        branchId: 'br-1',
        listingVariantId: 'var-1',
        quantity: new Prisma.Decimal('1.000'),
        reservationStatus: 'ACTIVE',
        expiresAt: new Date(Date.now() + 60000),
      }),
    },
    customerOrder: {
      findUnique: async ({ where }) => {
        if (where.id === 'ord-unpaid') {
          return { id: 'ord-unpaid', userId: 'user-owner', checkoutSessionId: 'cs-1', paymentStatus: 'PENDING' };
        }
        if (where.id === 'ord-other-session') {
          return { id: 'ord-other-session', userId: 'user-owner', checkoutSessionId: 'cs-other', paymentStatus: 'PAID' };
        }
        return null;
      },
    },
    $executeRaw: async () => {
      stateUpdated = true;
      return 1;
    },
  };
  const repo = new InventoryRepository(mockPrisma);

  // User B cannot cancel User A's reservation
  await assert.rejects(
    () => repo.cancelReservation({ reservationId: 'res-1', userId: 'user-attacker' }),
    (err) => err.statusCode === 403
  );

  // User B cannot consume User A's reservation
  await assert.rejects(
    () => repo.consumeReservation({ reservationId: 'res-1', referenceOrderId: 'ord-unpaid', performedByUserId: 'user-attacker' }),
    (err) => err.statusCode === 403
  );

  // Unpaid order cannot consume reservation
  await assert.rejects(
    () => repo.consumeReservation({ reservationId: 'res-1', referenceOrderId: 'ord-unpaid', performedByUserId: 'user-owner' }),
    (err) => err.statusCode === 409
  );

  // Order from different checkout session cannot consume reservation
  await assert.rejects(
    () => repo.consumeReservation({ reservationId: 'res-1', referenceOrderId: 'ord-other-session', performedByUserId: 'user-owner' }),
    (err) => err.statusCode === 403
  );
  assert.strictEqual(stateUpdated, false);

  // Expired reservation cannot be consumed by non-internal caller
  mockPrisma.stockReservation.findUnique = async () => ({
    id: 'res-exp',
    userId: 'user-owner',
    checkoutSessionId: 'cs-1',
    reservationStatus: 'ACTIVE',
    expiresAt: new Date(Date.now() - 5000),
  });
  await assert.rejects(
    () => repo.consumeReservation({ reservationId: 'res-exp', referenceOrderId: 'ord-unpaid', performedByUserId: 'user-owner' }),
    (err) => err.statusCode === 409
  );
});

test('P0 4.3: Production email preview guard rejects arbitrary headers and requires configured constant-time secret', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevProdEnabled = process.env.EMAIL_PREVIEW_PROD_ENABLED;
  const prevAdminKey = process.env.EMAIL_PREVIEW_ADMIN_KEY;

  const invokeGuard = (headers = {}) =>
    new Promise((resolve) => {
      emailPreviewRoutes.devOnlyGuard({ headers }, {}, (err) => resolve(err || null));
    });

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.EMAIL_PREVIEW_PROD_ENABLED;
    delete process.env.EMAIL_PREVIEW_ADMIN_KEY;

    // 1. Production disabled by default
    const e1 = await invokeGuard({});
    assert.strictEqual(e1?.statusCode, 403);

    // 2. Arbitrary x-admin-dev-key rejected
    const e2 = await invokeGuard({ 'x-admin-dev-key': 'any-random-value' });
    assert.strictEqual(e2?.statusCode, 403);

    // 3. Wrong secret rejected even when enabled
    process.env.EMAIL_PREVIEW_PROD_ENABLED = 'true';
    process.env.EMAIL_PREVIEW_ADMIN_KEY = 'super_secure_email_preview_key_32_chars_min';
    const e3 = await invokeGuard({ 'x-admin-dev-key': 'wrong_secret_value' });
    assert.strictEqual(e3?.statusCode, 403);

    // 4. Exact configured secret succeeds when explicitly enabled
    const e4 = await invokeGuard({ 'x-admin-dev-key': process.env.EMAIL_PREVIEW_ADMIN_KEY });
    assert.strictEqual(e4, null);
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevProdEnabled !== undefined) process.env.EMAIL_PREVIEW_PROD_ENABLED = prevProdEnabled;
    else delete process.env.EMAIL_PREVIEW_PROD_ENABLED;
    if (prevAdminKey !== undefined) process.env.EMAIL_PREVIEW_ADMIN_KEY = prevAdminKey;
    else delete process.env.EMAIL_PREVIEW_ADMIN_KEY;
  }
});

test('P1 5.2: requireBranchScope fails closed in production when branch record is missing even with isAllBranches', async () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const mw = requireBranchScope('branchId');
    let capturedErr = null;
    await new Promise((resolve) => {
      mw(
        {
          params: { branchId: '00000000-0000-4000-8000-000000000099' },
          headers: {},
          body: {},
          query: {},
          auth: {
            userId: 'u-1',
            isCoreAdmin: false,
            vendorScopes: [{ vendorId: 'v-1', isAllBranches: true, branchIds: [] }],
          },
        },
        {},
        (err) => {
          capturedErr = err;
          resolve();
        }
      );
    });
    assert.ok(capturedErr, 'Must reject missing/unverified branch in production');
    assert.ok([403, 503].includes(capturedErr.statusCode));
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

test('P0 4.4 & P1 5.4: Production authenticate ignores raw JWT confirmation claims without Supabase getUser, and rateLimiter fails closed in production', async () => {
  const { createAuthMiddleware } = require('../src/middleware/auth/authenticate');
  const { createDistributedRateLimiter } = require('../src/middleware/rate-limit/redisRateLimiter');
  const { RedisClientManager } = require('../src/infrastructure/cache/redis.client');

  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    let capturedBootstrapArgs = null;
    const fakeVerifyToken = async () => ({
      sub: '00000000-0000-4000-8000-000000000001',
      email: 'unverified@wynkie.test',
      email_confirmed_at: '2026-12-01T00:00:00Z',
      phone_confirmed_at: '2026-12-01T00:00:00Z',
      app_metadata: { provider: 'email' },
      rawPayload: {
        email_confirmed_at: '2026-12-01T00:00:00Z',
        phone_confirmed_at: '2026-12-01T00:00:00Z',
      },
    });
    const mw = createAuthMiddleware({
      verifyToken: fakeVerifyToken,
      supabaseAnon: {
        auth: {
          getUser: async () => ({ data: { user: null }, error: new Error('Supabase outage') }),
        },
      },
      userRepo: {
        findUserWithRolesAndPermissions: async () => null,
        bootstrapUserFromAuth: async (args) => {
          capturedBootstrapArgs = args;
          return { id: args.authId };
        },
      },
    });

    await new Promise((resolve) => {
      mw({ headers: { authorization: 'Bearer test-token' } }, {}, () => resolve());
    });
    assert.ok(capturedBootstrapArgs);
    assert.strictEqual(capturedBootstrapArgs.isEmailVerified, false, 'Production must NOT trust raw JWT email_confirmed_at');
    assert.strictEqual(capturedBootstrapArgs.isPhoneVerified, false, 'Production must NOT trust raw JWT phone_confirmed_at');

    const offlineRedis = new RedisClientManager({ url: '' });
    const limiter = createDistributedRateLimiter({
      name: 'prod-sensitive',
      failClosed: true,
      enforceFailClosedInTest: true,
      redis: offlineRedis,
    });
    let rateErr = null;
    await limiter({ headers: {}, ip: '127.0.0.1' }, makeRes(), (e) => { rateErr = e; });
    assert.strictEqual(rateErr?.statusCode, 503);
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});
