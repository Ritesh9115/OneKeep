const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Prisma } = require('@prisma/client');

const GroupCommerceService = require('../src/modules/group-commerce/groupCommerce.service');
const GroupCommerceController = require('../src/modules/group-commerce/groupCommerce.controller');
const groupCommerceRouter = require('../src/modules/group-commerce/groupCommerce.routes');
const CashfreeAdapter = require('../src/infrastructure/payments/cashfree.adapter');
const { GROUP_COMMERCE_CONFIG } = require('../src/modules/group-commerce/groupCommerce.config');

const OWNER_1 = '11111111-1111-4111-8111-111111111111';
const MEMBER_2 = '22222222-2222-4222-8222-222222222222';
const OUTSIDER_3 = '33333333-3333-4333-8333-333333333333';
const VENDOR_1 = '44444444-4444-4444-8444-444444444444';
const BRANCH_1 = '55555555-5555-4555-8555-555555555555';
const VAR_1 = '66666666-6666-4666-8666-666666666666';

test('Phase 5: Generated Prisma DMMF schema contract & config defaults', () => {
  for (const modelName of [
    'GroupCart',
    'GroupCartMember',
    'GroupCartInvite',
    'GroupCartItem',
    'GroupCheckoutAttempt',
    'GroupContribution',
    'GroupCartAuditEvent',
    'GroupModerationReport',
  ]) {
    assert.ok(
      Prisma.dmmf.datamodel.models.some((m) => m.name === modelName),
      `${modelName} must exist in generated Prisma schema`
    );
  }
  const convModel = Prisma.dmmf.datamodel.models.find((m) => m.name === 'VendorConversation');
  assert.equal(convModel.fields.some((f) => f.name === 'groupCartId'), true);
  assert.equal(Boolean(convModel.fields.find((f) => f.name === 'vendorId').isRequired), false);

  assert.equal(GROUP_COMMERCE_CONFIG.SPLIT_PAYMENT_DEADLINE_MINUTES, 15);
  assert.equal(GROUP_COMMERCE_CONFIG.INVENTORY_RESERVATION_TTL_MINUTES, 5);
  assert.equal(GROUP_COMMERCE_CONFIG.MAX_CHECKOUT_REVISIONS, 2);
  assert.equal(GROUP_COMMERCE_CONFIG.RECONCILIATION_ESCALATION_MINUTES, 30);
});

test('Phase 5A/5B/5C: Group Cart, Hashed Invite Replay, Optimistic Version Conflict, DM Access & Removal Revocation', async () => {
  const carts = [];
  const members = [];
  const invites = [];
  const items = [];
  const conversations = [];
  const participants = [];
  const messages = [];

  const mockPrisma = {
    groupCart: {
      count: async () => carts.length,
      create: async ({ data }) => {
        const cart = { id: 'gc-1', ...data };
        carts.push(cart);
        if (data.members?.create) members.push({ id: 'gm-1', groupCartId: cart.id, ...data.members.create });
        return { ...cart, members };
      },
      findUnique: async ({ where }) => carts.find((c) => c.id === where.id) || null,
      updateMany: async ({ where, data }) => {
        const c = carts.find((x) => x.id === where.id && x.version === where.version);
        if (!c) return { count: 0 };
        Object.assign(c, data);
        return { count: 1 };
      },
    },
    groupCartMember: {
      findUnique: async ({ where }) =>
        members.find((m) => m.groupCartId === where.groupCartId_userId.groupCartId && m.userId === where.groupCartId_userId.userId) || null,
      create: async ({ data }) => {
        const m = { id: `gm-${members.length + 1}`, ...data };
        members.push(m);
        return m;
      },
      update: async ({ where, data }) => {
        const m = members.find((x) => x.id === where.id);
        Object.assign(m, data);
        return m;
      },
    },
    groupCartInvite: {
      count: async () => invites.length,
      create: async ({ data }) => {
        const inv = { id: `inv-${invites.length + 1}`, ...data };
        invites.push(inv);
        return inv;
      },
      findUnique: async ({ where }) => invites.find((i) => i.tokenHash === where.tokenHash) || null,
      updateMany: async ({ where, data }) => {
        const i = invites.find((x) => x.id === where.id && x.status === where.status);
        if (!i) return { count: 0 };
        Object.assign(i, data);
        return { count: 1 };
      },
    },
    groupCartItem: {
      findUnique: async ({ where }) => {
        if (where.id) return items.find((i) => i.id === where.id) || null;
        const k = where.groupCartId_listingVariantId_addedByUserId;
        return items.find((i) => i.groupCartId === k.groupCartId && i.listingVariantId === k.listingVariantId && i.addedByUserId === k.addedByUserId) || null;
      },
      create: async ({ data }) => {
        const it = { id: `it-${items.length + 1}`, ...data };
        items.push(it);
        return it;
      },
      updateMany: async ({ where, data }) => {
        const it = items.find((i) => i.id === where.id && i.version === where.version && i.status === where.status);
        if (!it) return { count: 0 };
        Object.assign(it, data);
        return { count: 1 };
      },
    },
    listingVariant: {
      findUnique: async () => ({
        id: VAR_1,
        isActive: true,
        sellingPrice: new Prisma.Decimal('150.00'),
        listing: { id: 'l1', vendorId: VENDOR_1, listingStatus: 'PUBLISHED', title: 'Organic Honey' },
        inventoryBalances: [{ onHandQty: 10, reservedQty: 0, transferReservedQty: 0, damagedQty: 0 }],
      }),
    },
    vendorConversation: {
      create: async ({ data }) => {
        const conv = { id: 'conv-1', ...data };
        conversations.push(conv);
        if (data.participants?.create) participants.push({ id: 'cp-1', conversationId: conv.id, ...data.participants.create });
        return conv;
      },
      findUnique: async ({ where }) => conversations.find((c) => c.groupCartId === where.groupCartId) || null,
      update: async ({ where, data }) => {
        const c = conversations.find((x) => x.id === where.id);
        Object.assign(c, data);
        return c;
      },
    },
    conversationParticipant: {
      findUnique: async ({ where }) =>
        participants.find((p) => p.conversationId === where.conversationId_userId.conversationId && p.userId === where.conversationId_userId.userId) || null,
      create: async ({ data }) => {
        const p = { id: `cp-${participants.length + 1}`, ...data };
        participants.push(p);
        return p;
      },
      updateMany: async ({ where, data }) => {
        for (const p of participants) {
          if (p.conversationId === where.conversationId && p.userId === where.userId) Object.assign(p, data);
        }
        return { count: 1 };
      },
    },
    conversationMessage: {
      count: async () => 0,
      create: async ({ data }) => {
        const msg = { id: `msg-${messages.length + 1}`, ...data };
        messages.push(msg);
        return msg;
      },
    },
    groupCartAuditEvent: { create: async () => ({}) },
    $transaction: async (fn) => fn(mockPrisma),
  };

  const service = new GroupCommerceService({ prisma: mockPrisma });

  // 1. Create Group Cart + connected DM
  const created = await service.createGroupCart({ title: 'Diwali Snacks' }, OWNER_1);
  assert.equal(created.groupCart.ownerUserId, OWNER_1);
  assert.equal(conversations.length, 1);

  // 2. Invite token hashed; replay rejected 409; outsider DM blocked 403
  const inv = await service.createInvite(created.groupCart.id, {}, OWNER_1);
  assert.ok(inv.token);
  assert.equal(invites[0].tokenHash !== inv.token, true);

  await service.respondToInvite({ token: inv.token, action: 'ACCEPT' }, MEMBER_2);
  await assert.rejects(() => service.respondToInvite({ token: inv.token, action: 'ACCEPT' }, MEMBER_2), (e) => e.statusCode === 409);
  await assert.rejects(() => service.sendGroupMessage(created.groupCart.id, { messageText: 'Sneak in' }, OUTSIDER_3), (e) => e.statusCode === 403);

  // 3. Optimistic version conflict on cart item update
  const added = await service.addCartItem(created.groupCart.id, { listingVariantId: VAR_1, branchId: BRANCH_1, quantity: 2 }, MEMBER_2);
  await service.updateCartItem(created.groupCart.id, added.id, { quantity: 3, expectedVersion: 1 }, MEMBER_2);
  await assert.rejects(
    () => service.updateCartItem(created.groupCart.id, added.id, { quantity: 4, expectedVersion: 1 }, MEMBER_2),
    (e) => e.statusCode === 409
  );

  // 4. Remove member immediately revokes Group DM access
  await service.removeMember(created.groupCart.id, MEMBER_2, { reason: 'Left party' }, OWNER_1);
  await assert.rejects(() => service.sendGroupMessage(created.groupCart.id, { messageText: 'Still here?' }, MEMBER_2), (e) => e.statusCode === 403);
});

test('Phase 5D/5E/7/14: Split Checkout, 5-Min Reservation vs Late UPI Recovery, Max 2 Revisions, Discount Fee Base, and CORE_ADMIN MFA', async () => {
  const prevSecret = process.env.CASHFREE_SECRET_KEY;
  process.env.CASHFREE_SECRET_KEY = 'cf_grp_secret_123';

  try {
    let available = 10;
    let reserved = 0;
    const reservations = [];
    const attempts = [];
    const contributions = [];
    const outboxEvents = [];
    const orders = [];
    const vendorOrders = [];
    const cartState = { id: 'gc-2', title: 'Party', ownerUserId: OWNER_1, status: 'ACTIVE', version: 1, appliedCouponCode: null };

    const mockInventoryRepo = {
      atomicReserveStock: async ({ requestedQty, checkoutSessionId, ttlMinutes }) => {
        const q = Number(requestedQty);
        if (available - reserved < q) return { success: false };
        reserved += q;
        const r = { id: `res-${reservations.length + 1}`, checkoutSessionId, quantity: q, reservationStatus: 'PENDING', expiresAt: new Date(Date.now() + ttlMinutes * 60000) };
        reservations.push(r);
        return { success: true, reservationId: r.id };
      },
      consumeReservation: async ({ reservationId }) => {
        const r = reservations.find((x) => x.id === reservationId);
        r.reservationStatus = 'CONSUMED';
        available -= r.quantity;
        reserved -= r.quantity;
        return { success: true };
      },
      cancelReservation: async ({ reservationId }) => {
        const r = reservations.find((x) => x.id === reservationId);
        if (r && r.reservationStatus === 'PENDING') {
          r.reservationStatus = 'RELEASED_CANCELLED';
          reserved -= r.quantity;
        }
        return { success: true };
      },
    };

    const mockPrisma = {
      groupCartMember: {
        findUnique: async ({ where }) => ({ groupCartId: where.groupCartId_userId.groupCartId, userId: where.groupCartId_userId.userId, role: where.groupCartId_userId.userId === OWNER_1 ? 'GROUP_OWNER' : 'GROUP_MEMBER', status: 'ACTIVE' }),
      },
      groupCart: {
        findUnique: async () => ({
          ...cartState,
          members: [{ userId: OWNER_1, status: 'ACTIVE' }, { userId: MEMBER_2, status: 'ACTIVE' }],
          items: [{ id: 'it-1', listingVariantId: VAR_1, vendorId: VENDOR_1, branchId: BRANCH_1, addedByUserId: OWNER_1, quantity: 2, unitPriceSnapshot: '100.00', status: 'ACTIVE' }],
          checkoutAttempts: attempts.slice().reverse().map((a) => ({ ...a, contributions: contributions.filter((c) => c.checkoutAttemptId === a.id) })),
        }),
        update: async ({ data }) => Object.assign(cartState, data),
      },
      listingVariant: {
        findMany: async () => [{ id: VAR_1, isActive: true, sellingPrice: '100.00', attributesJson: { taxRate: 0 }, listing: { id: 'l1', title: 'Juice', vendorId: VENDOR_1, listingStatus: 'PUBLISHED' } }],
      },
      couponCampaign: {
        findFirst: async () => ({ code: 'VENDOR20', status: 'ACTIVE', discountType: 'FIXED_AMOUNT', discountValue: '20.00', fundingSource: 'VENDOR' }),
      },
      groupCheckoutAttempt: {
        findUnique: async ({ where }) => attempts.find((a) => a.idempotencyKey === where.idempotencyKey || a.id === where.id) || null,
        create: async ({ data }) => {
          const { contributions: cData, ...att } = data;
          attempts.push(att);
          for (const c of cData.create) contributions.push({ id: `gc-${contributions.length + 1}`, checkoutAttemptId: att.id, ...c });
          return { ...att, contributions: contributions.filter((c) => c.checkoutAttemptId === att.id) };
        },
        updateMany: async ({ where, data }) => {
          const a = attempts.find((x) => x.id === where.id && x.status === where.status);
          if (!a) return { count: 0 };
          Object.assign(a, data);
          return { count: 1 };
        },
        update: async ({ where, data }) => {
          const a = attempts.find((x) => x.id === where.id);
          Object.assign(a, data);
          return a;
        },
      },
      groupContribution: {
        findUnique: async ({ where }) => {
          const c = contributions.find((x) =>
            where.id
              ? x.id === where.id
              : where.paymentIdempotencyKey
              ? x.paymentIdempotencyKey === where.paymentIdempotencyKey
              : x.gatewayOrderId === where.gatewayOrderId
          );
          return c ? { ...c, checkoutAttempt: { ...attempts.find((a) => a.id === c.checkoutAttemptId), contributions: contributions.filter((x) => x.checkoutAttemptId === c.checkoutAttemptId) } } : null;
        },
        findMany: async ({ where }) => contributions.filter((c) => c.checkoutAttemptId === where.checkoutAttemptId),
        update: async ({ where, data }) => {
          const c = contributions.find((x) => x.id === where.id);
          Object.assign(c, data);
          return c;
        },
        updateMany: async ({ where, data }) => {
          for (const c of contributions) {
            if (c.checkoutAttemptId === where.checkoutAttemptId && where.status.in.includes(c.status)) Object.assign(c, data);
          }
          return { count: 1 };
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
      customerOrder: {
        create: async ({ data }) => {
          const o = { id: `co-${orders.length + 1}`, ...data };
          orders.push(o);
          return o;
        },
      },
      vendorOrder: {
        create: async ({ data }) => {
          const vo = { id: `vo-${vendorOrders.length + 1}`, ...data };
          vendorOrders.push(vo);
          return vo;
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
      groupCartAuditEvent: { create: async () => ({}) },
      $transaction: async (fn) => fn(mockPrisma),
    };

    const cfAdapter = new CashfreeAdapter({ simulationMode: true });
    const service = new GroupCommerceService({ prisma: mockPrisma, inventoryRepo: mockInventoryRepo, cashfreeAdapter: cfAdapter });

    // 1. Authoritative discount & fee base check: subtotal 200 - vendor coupon 20 = 180
    const priced = await service._authoritativelyPriceItems(mockPrisma, [{ listingVariantId: VAR_1, quantity: 2 }], 'VENDOR20');
    assert.equal(priced.platformFeeBasePaise, 18000);

    // 2. Initiate checkout -> 5-min reservation, 15-min payment window
    const chk = await service.initiateGroupCheckout(cartState.id, { idempotencyKey: 'chk-1' }, OWNER_1);
    assert.equal(chk.attempt.contributions.length, 2);
    assert.equal(reserved, 2);

    // 3. Revise checkout twice (round 1 & round 2), reject round 3
    const rev1 = await service.reviseGroupCheckout(cartState.id, { reason: 'Price sync 1', idempotencyKey: 'rev-1' }, OWNER_1);
    assert.equal(rev1.attempt.revisionRound, 1);
    const rev2 = await service.reviseGroupCheckout(cartState.id, { reason: 'Price sync 2', idempotencyKey: 'rev-2' }, OWNER_1);
    assert.equal(rev2.attempt.revisionRound, 2);
    await assert.rejects(
      () => service.reviseGroupCheckout(cartState.id, { reason: 'Too many', idempotencyKey: 'rev-3' }, OWNER_1),
      (e) => e.statusCode === 422
    );

    // 4. Confirm revision & pay contribution 1 -> late expiry on contribution 2 triggers LATE_REFUND_PENDING
    const c1 = rev2.attempt.contributions[0];
    const c2 = rev2.attempt.contributions[1];
    await service.confirmRevisedContribution(c1.id, { revisionRound: 2 }, c1.userId);
    await service.confirmRevisedContribution(c2.id, { revisionRound: 2 }, c2.userId);
    const pay1 = await service.initiateContributionPayment(c1.id, { paymentMethod: 'UPI', idempotencyKey: 'p1' }, c1.userId);
    const pay2 = await service.initiateContributionPayment(c2.id, { paymentMethod: 'UPI', idempotencyKey: 'p2' }, c2.userId);

    // Expire reservation for rev2 before webhook arrives
    reservations[reservations.length - 1].expiresAt = new Date(Date.now() - 60000);
    const ts = Math.floor(Date.now() / 1000).toString();
    const rawBody = JSON.stringify({ order_id: pay2.contribution.gatewayOrderId });
    const sig = crypto.createHmac('sha256', 'cf_grp_secret_123').update(`${ts}${rawBody}`).digest('base64');

    const lateWh = await service.verifyContributionWebhook({
      gatewayOrderId: pay2.contribution.gatewayOrderId,
      gatewayPaymentId: 'cf-late-1',
      amount: pay2.contribution.allocatedAmount,
      currency: 'INR',
      status: 'SUCCESS',
      rawBody,
      signature: sig,
      timestamp: ts,
    });
    assert.equal(lateWh.status, 'LATE_REFUND_PENDING');
    assert.equal(orders.length, 0);
    assert.equal(available, 10);

    // 5. CORE_ADMIN + AAL2 MFA check on /admin/overview
    const adminLayer = groupCommerceRouter.stack.find((l) => l.route?.path === '/admin/overview');
    assert.ok(adminLayer);
    let mfaErr = null;
    await new Promise((resolve) => {
      adminLayer.route.stack[3].handle({ auth: { userId: OWNER_1, roles: ['CORE_ADMIN'], isCoreAdmin: true, aal: 'aal1' } }, {}, (e) => {
        mfaErr = e;
        resolve();
      });
    });
    assert.equal(mfaErr?.statusCode, 403);
  } finally {
    if (prevSecret !== undefined) process.env.CASHFREE_SECRET_KEY = prevSecret;
    else delete process.env.CASHFREE_SECRET_KEY;
  }
});

test('Phase 5 Final Remediation: Multi-Vendor OrderItems, Commission & Discount Allocation, Partial Vendor Rejection Refunds, Ledger, Reconcile, Idempotency & Locks', async () => {
  const prevSecret = process.env.CASHFREE_SECRET_KEY;
  const prevFeeBps = process.env.GROUP_CART_PLATFORM_FEE_BPS;
  process.env.CASHFREE_SECRET_KEY = 'cf_p5_rem_secret';
  process.env.GROUP_CART_PLATFORM_FEE_BPS = '200';

  try {
    const VENDOR_2 = '44444444-4444-4444-8444-444444444499';
    const VAR_2 = '66666666-6666-4666-8666-666666666699';

    // 1. DMMF schema contract for new Phase 5 remediation fields/models
    assert.ok(Prisma.dmmf.datamodel.models.some((m) => m.name === 'GroupVendorRejectionRefund'));
    const gcItemModel = Prisma.dmmf.datamodel.models.find((m) => m.name === 'GroupCartItem');
    assert.equal(gcItemModel.fields.some((f) => f.name === 'idempotencyKey'), true);
    const gcContribModel = Prisma.dmmf.datamodel.models.find((m) => m.name === 'GroupContribution');
    assert.equal(gcContribModel.fields.some((f) => f.name === 'paymentIdempotencyKey'), true);

    const customerOrders = [];
    const vendorOrders = [];
    const orderItems = [];
    const rejRefunds = [];
    const outboxEvents = [];
    const ledgerEntries = [];
    const attempts = [];
    const contributions = [];
    const reservations = [];
    let available1 = 10;
    let available2 = 10;
    let lockCalls = 0;

    const cartItems = [
      { id: 'it-v1', groupCartId: 'gc-rem-1', listingVariantId: VAR_1, vendorId: VENDOR_1, branchId: BRANCH_1, addedByUserId: OWNER_1, quantity: 2, unitPriceSnapshot: '100.00', status: 'ACTIVE', version: 1 },
      { id: 'it-v2', groupCartId: 'gc-rem-1', listingVariantId: VAR_2, vendorId: VENDOR_2, branchId: BRANCH_1, addedByUserId: MEMBER_2, quantity: 1, unitPriceSnapshot: '100.00', status: 'ACTIVE', version: 1 },
    ];

    const mockInventoryRepo = {
      atomicReserveStock: async ({ checkoutSessionId, requestedQty, ttlMinutes }) => {
        const r = { id: `res-${reservations.length + 1}`, checkoutSessionId, quantity: Number(requestedQty), reservationStatus: 'PENDING', expiresAt: new Date(Date.now() + ttlMinutes * 60000) };
        reservations.push(r);
        return { success: true, reservationId: r.id };
      },
      consumeReservation: async ({ reservationId }) => {
        const r = reservations.find((x) => x.id === reservationId);
        r.reservationStatus = 'CONSUMED';
        return { success: true };
      },
      cancelReservation: async ({ reservationId }) => {
        const r = reservations.find((x) => x.id === reservationId);
        if (r) r.reservationStatus = 'RELEASED_CANCELLED';
        return { success: true };
      },
    };

    const mockPrisma = {
      $executeRaw: async () => {
        lockCalls += 1;
        return 1;
      },
      groupCartMember: {
        findUnique: async ({ where }) => ({
          groupCartId: where.groupCartId_userId.groupCartId,
          userId: where.groupCartId_userId.userId,
          role: where.groupCartId_userId.userId === OWNER_1 ? 'GROUP_OWNER' : 'GROUP_MEMBER',
          status: 'ACTIVE',
        }),
      },
      groupCart: {
        count: async () => 0,
        findUnique: async () => ({
          id: 'gc-rem-1',
          title: 'Multi-Vendor Group',
          ownerUserId: OWNER_1,
          status: 'ACTIVE',
          version: 1,
          appliedCouponCode: 'VENDOR30',
          members: [{ userId: OWNER_1, status: 'ACTIVE' }, { userId: MEMBER_2, status: 'ACTIVE' }],
          items: cartItems,
          checkoutAttempts: attempts,
        }),
        update: async () => ({}),
      },
      groupCartItem: {
        findUnique: async ({ where }) => cartItems.find((i) => i.id === where.id || (where.idempotencyKey && i.idempotencyKey === where.idempotencyKey)) || null,
        updateMany: async ({ where, data }) => {
          const it = cartItems.find((i) => i.id === where.id && i.version === where.version && i.status === where.status);
          if (!it) return { count: 0 };
          Object.assign(it, data);
          return { count: 1 };
        },
      },
      listingVariant: {
        findMany: async () => [
          { id: VAR_1, isActive: true, sellingPrice: '100.00', vendorSku: 'SKU-V1', attributesJson: { taxRate: 0 }, listing: { id: 'l1', title: 'Vendor 1 Item', vendorId: VENDOR_1, listingStatus: 'PUBLISHED' } },
          { id: VAR_2, isActive: true, sellingPrice: '100.00', vendorSku: 'SKU-V2', attributesJson: { taxRate: 0 }, listing: { id: 'l2', title: 'Vendor 2 Item', vendorId: VENDOR_2, listingStatus: 'PUBLISHED' } },
        ],
      },
      couponCampaign: {
        findFirst: async () => ({ code: 'VENDOR30', status: 'ACTIVE', discountType: 'FIXED_AMOUNT', discountValue: '30.00', fundingSource: 'VENDOR' }),
      },
      vendor: { findUnique: async ({ where }) => ({ id: where.id, commissionRateOverride: '10.00' }) },
      groupCheckoutAttempt: {
        findUnique: async ({ where, include }) => {
          const found = attempts.find((a) => a.idempotencyKey === where.idempotencyKey || a.id === where.id || (where.customerOrderId && a.customerOrderId === where.customerOrderId));
          if (!found) return null;
          return include?.contributions
            ? { ...found, contributions: contributions.filter((c) => c.checkoutAttemptId === found.id) }
            : found;
        },
        create: async ({ data }) => {
          const { contributions: cData, ...att } = data;
          attempts.push(att);
          for (const c of cData.create) contributions.push({ id: `gcon-${contributions.length + 1}`, checkoutAttemptId: att.id, paymentAttemptCount: 0, ...c });
          return { ...att, contributions };
        },
        updateMany: async ({ where, data }) => {
          const a = attempts.find((x) => x.id === where.id && x.status === where.status);
          if (!a) return { count: 0 };
          Object.assign(a, data);
          return { count: 1 };
        },
        update: async ({ where, data }) => {
          const a = attempts.find((x) => x.id === where.id);
          Object.assign(a, data);
          return a;
        },
      },
      groupContribution: {
        findUnique: async ({ where }) => {
          const c = contributions.find((x) =>
            where.id
              ? x.id === where.id
              : where.paymentIdempotencyKey
              ? x.paymentIdempotencyKey === where.paymentIdempotencyKey
              : x.gatewayOrderId === where.gatewayOrderId
          );
          return c ? { ...c, checkoutAttempt: { ...attempts.find((a) => a.id === c.checkoutAttemptId), contributions } } : null;
        },
        findMany: async ({ where }) => contributions.filter((c) => c.checkoutAttemptId === where.checkoutAttemptId),
        update: async ({ where, data }) => {
          const c = contributions.find((x) => x.id === where.id);
          Object.assign(c, data);
          return c;
        },
      },
      stockReservation: {
        findMany: async ({ where }) => reservations.filter((r) => r.checkoutSessionId === where.checkoutSessionId),
      },
      customerOrder: {
        create: async ({ data }) => {
          const co = { id: 'co-rem-1', ...data };
          customerOrders.push(co);
          return co;
        },
      },
      vendorOrder: {
        findUnique: async ({ where }) => vendorOrders.find((v) => v.id === where.id) || null,
        create: async ({ data }) => {
          const { items, ...hdr } = data;
          const vo = { id: `vo-rem-${vendorOrders.length + 1}`, ...hdr };
          vendorOrders.push(vo);
          for (const oi of items?.create || []) {
            orderItems.push({ id: `oi-${orderItems.length + 1}`, vendorOrderId: vo.id, ...oi });
          }
          return { ...vo, items: orderItems.filter((x) => x.vendorOrderId === vo.id) };
        },
        updateMany: async ({ where, data }) => {
          const vo = vendorOrders.find((v) => v.id === where.id && v.vendorId === where.vendorId && v.fulfillmentStatus === where.fulfillmentStatus);
          if (!vo) return { count: 0 };
          Object.assign(vo, data);
          return { count: 1 };
        },
        update: async ({ where, data }) => {
          const vo = vendorOrders.find((v) => v.id === where.id);
          Object.assign(vo, data);
          return vo;
        },
      },
      groupVendorRejectionRefund: {
        findUnique: async ({ where }) => rejRefunds.find((r) => r.id === where.id) || null,
        findMany: async ({ where }) => rejRefunds.filter((r) => r.checkoutAttemptId === where.checkoutAttemptId && (!where.status?.not || r.status !== where.status.not)),
        create: async ({ data }) => {
          const r = { id: `grej-${rejRefunds.length + 1}`, ...data };
          rejRefunds.push(r);
          return r;
        },
        update: async ({ where, data }) => {
          const r = rejRefunds.find((x) => x.id === where.id);
          Object.assign(r, data);
          return r;
        },
      },
      vendorLedgerEntry: {
        findFirst: async ({ where }) =>
          ledgerEntries.find((e) => e.vendorId === where.vendorId && e.referenceType === where.referenceType && e.referenceId === where.referenceId) || null,
        createMany: async ({ data }) => {
          ledgerEntries.push(...data);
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
      groupCartAuditEvent: { create: async () => ({}) },
      $transaction: async (fn) => fn(mockPrisma),
    };

    const cfAdapter = new CashfreeAdapter({ simulationMode: true });
    let orderStatusOverride = 'PAID';
    cfAdapter.getOrderStatus = async ({ orderId }) => ({
      orderId,
      cfOrderId: `cf_${orderId}`,
      orderStatus: orderStatusOverride,
      orderAmount: Number(contributions.find((c) => c.gatewayOrderId === orderId)?.allocatedAmount || 0),
      currency: 'INR',
    });

    const service = new GroupCommerceService({ prisma: mockPrisma, inventoryRepo: mockInventoryRepo, cashfreeAdapter: cfAdapter });

    // Priority 7: removeCartItem requires matching expectedVersion
    await assert.rejects(
      () => service.removeCartItem('gc-rem-1', 'it-v1', { expectedVersion: 99 }, OWNER_1),
      (e) => e.statusCode === 409
    );

    // 1. Initiate checkout: subtotal 300 - vendor coupon 30 = 270; platformFee = 2% of 270 = 5.40; total = 275.40
    const chk = await service.initiateGroupCheckout('gc-rem-1', { idempotencyKey: 'chk-rem-1' }, OWNER_1);
    assert.equal(chk.attempt.platformFeeAmount.toString(), '5.4');
    assert.equal(chk.attempt.totalAmount.toString(), '275.4');

    // Priority 6: initiateContributionPayment idempotency (retry returns same QR without incrementing attempt count)
    const c1 = chk.attempt.contributions[0];
    const c2 = chk.attempt.contributions[1];
    const p1a = await service.initiateContributionPayment(c1.id, { paymentMethod: 'UPI', idempotencyKey: 'pay-idem-1' }, c1.userId);
    const p1b = await service.initiateContributionPayment(c1.id, { paymentMethod: 'UPI', idempotencyKey: 'pay-idem-1' }, c1.userId);
    assert.equal(p1a.isDuplicate, false);
    assert.equal(p1b.isDuplicate, true);
    assert.equal(p1b.contribution.paymentAttemptCount, 1);
    assert.equal(p1b.qr.orderId, p1a.qr.orderId);
    // Same idempotencyKey on different contribution -> 409
    await assert.rejects(
      () => service.initiateContributionPayment(c2.id, { paymentMethod: 'UPI', idempotencyKey: 'pay-idem-1' }, c2.userId),
      (e) => e.statusCode === 409
    );

    const p2 = await service.initiateContributionPayment(c2.id, { paymentMethod: 'UPI', idempotencyKey: 'pay-idem-2' }, c2.userId);

    // Pay c1 via webhook, then reconcile c2 via Priority 5 reconcileContributionStatus!
    const ts = Math.floor(Date.now() / 1000).toString();
    const raw1 = JSON.stringify({ order_id: p1a.contribution.gatewayOrderId });
    const sig1 = crypto.createHmac('sha256', 'cf_p5_rem_secret').update(`${ts}${raw1}`).digest('base64');
    await service.verifyContributionWebhook({
      gatewayOrderId: p1a.contribution.gatewayOrderId,
      gatewayPaymentId: 'cf-pay-1',
      amount: p1a.contribution.allocatedAmount,
      currency: 'INR',
      status: 'SUCCESS',
      rawBody: raw1,
      signature: sig1,
      timestamp: ts,
    });

    // Priority 5: Reconcile c2 (PAID) -> finalizes CustomerOrder + 2 VendorOrders + 2 OrderItems!
    const rec2 = await service.reconcileContributionStatus({ contributionId: c2.id, gatewayOrderId: p2.contribution.gatewayOrderId });
    assert.equal(rec2.attemptStatus, 'COMPLETED');
    assert.equal(customerOrders.length, 1);
    assert.equal(vendorOrders.length, 2);
    assert.equal(orderItems.length, 2);
    assert.equal(orderItems[0].itemTitleSnapshot, 'Vendor 1 Item');
    assert.equal(orderItems[1].itemTitleSnapshot, 'Vendor 2 Item');

    // Priority 3: Vendor 1 (sub 200, vendorDisc 20, commBase 180, comm 18, payout 162) & Vendor 2 (sub 100, vendorDisc 10, commBase 90, comm 9, payout 81)
    assert.equal(vendorOrders[0].vendorDiscountAmount.toString(), '20');
    assert.equal(vendorOrders[0].commissionAmount.toString(), '18');
    assert.equal(vendorOrders[0].vendorPayoutAmount.toString(), '162');
    assert.equal(vendorOrders[1].vendorDiscountAmount.toString(), '10');
    assert.equal(vendorOrders[1].commissionAmount.toString(), '9');
    assert.equal(vendorOrders[1].vendorPayoutAmount.toString(), '81');

    // Priority 2: Vendor 1 rejects suborder while Vendor 2 accepts!
    const acceptV2 = await service.updateVendorGroupOrderCommitment(vendorOrders[1].id, { action: 'ACCEPT' }, { vendorId: VENDOR_2, userId: OWNER_1 });
    assert.equal(acceptV2.vendorOrder.fulfillmentStatus, 'ACCEPTED');

    const rejectV1 = await service.updateVendorGroupOrderCommitment(vendorOrders[0].id, { action: 'REJECT', reason: 'Out of stock at branch' }, { vendorId: VENDOR_1, userId: OWNER_1 });
    assert.equal(rejectV1.vendorOrder.fulfillmentStatus, 'CANCELLED');
    assert.equal(rejectV1.rejectionRefunds.length, 2); // Pro-rata across both contributors
    const sumRej = rejectV1.rejectionRefunds.reduce((s, r) => s + Number(r.amount), 0);
    assert.equal(sumRej, 180); // Exactly Vendor 1's totalAmount (200 - 20)
    assert.equal(acceptV2.vendorOrder.fulfillmentStatus, 'ACCEPTED'); // Vendor 2 unaffected

    // Replay rejection is idempotent
    const replayV1 = await service.updateVendorGroupOrderCommitment(vendorOrders[0].id, { action: 'REJECT', reason: 'Retry' }, { vendorId: VENDOR_1, userId: OWNER_1 });
    assert.equal(replayV1.isDuplicate, true);

    // Execute vendor rejection refund outbox -> completes refund & posts balanced refund ledger
    const rejEvPayload = outboxEvents.find((e) => e.eventType === 'GROUP_VENDOR_REJECTION_REFUND').payload;
    const settledRej = await service.processVendorRejectionRefundOutbox(rejEvPayload);
    assert.equal(settledRej.status, 'COMPLETED');

    // Verify all ledger entries are balanced (SUM DEBIT === SUM CREDIT)
    const debits = ledgerEntries.filter((e) => e.entryType === 'DEBIT').reduce((s, e) => s + Number(e.amount), 0);
    const credits = ledgerEntries.filter((e) => e.entryType === 'CREDIT').reduce((s, e) => s + Number(e.amount), 0);
    assert.equal(Math.round(debits * 100), Math.round(credits * 100));
  } finally {
    if (prevSecret !== undefined) process.env.CASHFREE_SECRET_KEY = prevSecret;
    else delete process.env.CASHFREE_SECRET_KEY;
    if (prevFeeBps !== undefined) process.env.GROUP_CART_PLATFORM_FEE_BPS = prevFeeBps;
    else delete process.env.GROUP_CART_PLATFORM_FEE_BPS;
  }
});

test('Phase 5 Financial Rules Verification: Dynamic Vendor Commission, Unconfigured Rejection, Platform Fee Config & Funding Bases, Pro-Rata Rejection Rounding, Retry & Full Reconciliation', async () => {
  const prevSecret = process.env.CASHFREE_SECRET_KEY;
  const prevFeeBps = process.env.GROUP_CART_PLATFORM_FEE_BPS;
  process.env.CASHFREE_SECRET_KEY = 'cf_p5_fin_secret';
  const VENDOR_2 = '77777777-7777-4777-8777-777777777777';
  const VAR_2 = '88888888-8888-4888-8888-888888888888';

  try {
    // 1. Platform Fee Config: unconfigured GROUP_CART_PLATFORM_FEE_BPS -> 0 (no invented 2% default)
    delete process.env.GROUP_CART_PLATFORM_FEE_BPS;
    const baseMockVariants = [
      { id: VAR_1, isActive: true, sellingPrice: '100.00', vendorSku: 'SKU-V1', attributesJson: { taxRate: 0.05 }, listing: { id: 'l1', title: 'Vendor 1 Item', vendorId: VENDOR_1, listingStatus: 'PUBLISHED' } },
      { id: VAR_2, isActive: true, sellingPrice: '100.00', vendorSku: 'SKU-V2', attributesJson: { taxRate: 0.1 }, listing: { id: 'l2', title: 'Vendor 2 Item', vendorId: VENDOR_2, listingStatus: 'PUBLISHED' } },
    ];
    let activeCoupon = null;
    const pricingTx = {
      listingVariant: { findMany: async () => baseMockVariants },
      couponCampaign: { findFirst: async () => activeCoupon },
    };
    const svcBase = new GroupCommerceService({ prisma: {} });

    const uncfg = await svcBase._authoritativelyPriceItems(pricingTx, [
      { listingVariantId: VAR_1, quantity: 2 },
      { listingVariantId: VAR_2, quantity: 1 },
    ]);
    assert.equal(uncfg.platformFeePaise, 0);
    assert.equal(uncfg.platformFeeBasePaise, 30000);

    // Configured GROUP_CART_PLATFORM_FEE_BPS = 200 -> test all funding combinations
    process.env.GROUP_CART_PLATFORM_FEE_BPS = '200';
    // (a) No coupon: fee base = 300.00, fee = 6.00
    const noCpn = await svcBase._authoritativelyPriceItems(pricingTx, [
      { listingVariantId: VAR_1, quantity: 2 },
      { listingVariantId: VAR_2, quantity: 1 },
    ]);
    assert.equal(noCpn.platformFeeBasePaise, 30000);
    assert.equal(noCpn.platformFeePaise, 600);

    // (b) Vendor-funded coupon (30.00): reduces fee base to 270.00, fee = 5.40
    activeCoupon = { code: 'VND30', status: 'ACTIVE', discountType: 'FIXED_AMOUNT', discountValue: '30.00', fundingSource: 'VENDOR' };
    const vndCpn = await svcBase._authoritativelyPriceItems(pricingTx, [
      { listingVariantId: VAR_1, quantity: 2 },
      { listingVariantId: VAR_2, quantity: 1 },
    ], 'VND30');
    assert.equal(vndCpn.platformFeeBasePaise, 27000);
    assert.equal(vndCpn.platformFeePaise, 540);

    // (c) Platform-funded coupon (30.00): does NOT reduce fee base (still 300.00), fee = 6.00
    activeCoupon = { code: 'PLT30', status: 'ACTIVE', discountType: 'FIXED_AMOUNT', discountValue: '30.00', fundingSource: 'PLATFORM' };
    const pltCpn = await svcBase._authoritativelyPriceItems(pricingTx, [
      { listingVariantId: VAR_1, quantity: 2 },
      { listingVariantId: VAR_2, quantity: 1 },
    ], 'PLT30');
    assert.equal(pltCpn.platformFeeBasePaise, 30000);
    assert.equal(pltCpn.platformFeePaise, 600);

    // 2. Unconfigured vendor commission rate MUST throw 422 (never silently default to 10%)
    const unconfiguredVendorTx = {
      vendor: { findUnique: async () => ({ id: VENDOR_1, commissionRateOverride: null }) },
    };
    await assert.rejects(
      () => svcBase._resolveVendorCommissionRate(unconfiguredVendorTx, VENDOR_1),
      (e) => e.statusCode === 422
    );

    // 3. Full multi-vendor, multi-member reconciliation with DIFFERENT configured commission rates:
    // VENDOR_1 = 12.00% override minus 2.00% active subscription discount = 0.1000 (10%)
    // VENDOR_2 = 15.00% override (no subscription discount) = 0.1500 (15%)
    activeCoupon = { code: 'VND30', status: 'ACTIVE', discountType: 'FIXED_AMOUNT', discountValue: '30.00', fundingSource: 'VENDOR' };
    const attempts = [];
    const contributions = [];
    const reservations = [];
    const customerOrders = [];
    const vendorOrders = [];
    const orderItems = [];
    const rejRefunds = [];
    const outboxEvents = [];
    const ledgerEntries = [];
    const cartState = { id: 'gc-fin-1', title: 'Fin Cart', ownerUserId: OWNER_1, status: 'ACTIVE', version: 1, appliedCouponCode: 'VND30' };

    const mockPrisma = {
      groupCartMember: {
        findUnique: async ({ where }) => ({
          groupCartId: where.groupCartId_userId.groupCartId,
          userId: where.groupCartId_userId.userId,
          role: where.groupCartId_userId.userId === OWNER_1 ? 'GROUP_OWNER' : 'GROUP_MEMBER',
          status: 'ACTIVE',
        }),
      },
      groupCart: {
        findUnique: async () => ({
          ...cartState,
          members: [{ userId: OWNER_1, status: 'ACTIVE' }, { userId: MEMBER_2, status: 'ACTIVE' }],
          items: [
            { id: 'fi-1', listingVariantId: VAR_1, vendorId: VENDOR_1, branchId: BRANCH_1, addedByUserId: OWNER_1, quantity: 2, unitPriceSnapshot: '100.00', status: 'ACTIVE' },
            { id: 'fi-2', listingVariantId: VAR_2, vendorId: VENDOR_2, branchId: 'branch-2', addedByUserId: MEMBER_2, quantity: 1, unitPriceSnapshot: '100.00', status: 'ACTIVE' },
          ],
          checkoutAttempts: attempts.slice().reverse().map((a) => ({ ...a, contributions: contributions.filter((c) => c.checkoutAttemptId === a.id) })),
        }),
        update: async ({ data }) => Object.assign(cartState, data),
      },
      listingVariant: { findMany: async () => baseMockVariants },
      couponCampaign: { findFirst: async () => activeCoupon },
      vendor: {
        findUnique: async ({ where }) => ({
          id: where.id,
          commissionRateOverride: where.id === VENDOR_1 ? '12.00' : '15.00',
        }),
      },
      vendorSubscription: {
        findFirst: async ({ where }) =>
          where.vendorId === VENDOR_1
            ? { plan: { commissionDiscountRate: '0.0200' } }
            : null,
      },
      groupCheckoutAttempt: {
        findUnique: async ({ where, include }) => {
          const found = attempts.find((a) => a.idempotencyKey === where.idempotencyKey || a.id === where.id || (where.customerOrderId && a.customerOrderId === where.customerOrderId));
          if (!found) return null;
          return include?.contributions ? { ...found, contributions: contributions.filter((c) => c.checkoutAttemptId === found.id) } : found;
        },
        create: async ({ data }) => {
          const { contributions: cData, ...att } = data;
          attempts.push(att);
          for (const c of cData.create) contributions.push({ id: `fcon-${contributions.length + 1}`, checkoutAttemptId: att.id, paymentAttemptCount: 0, ...c });
          return { ...att, contributions };
        },
        updateMany: async ({ where, data }) => {
          const a = attempts.find((x) => x.id === where.id && x.status === where.status);
          if (!a) return { count: 0 };
          Object.assign(a, data);
          return { count: 1 };
        },
        update: async ({ where, data }) => {
          const a = attempts.find((x) => x.id === where.id);
          Object.assign(a, data);
          return a;
        },
      },
      groupContribution: {
        findUnique: async ({ where }) => {
          const c = contributions.find((x) =>
            where.id ? x.id === where.id : where.paymentIdempotencyKey ? x.paymentIdempotencyKey === where.paymentIdempotencyKey : x.gatewayOrderId === where.gatewayOrderId
          );
          return c ? { ...c, checkoutAttempt: { ...attempts.find((a) => a.id === c.checkoutAttemptId), contributions } } : null;
        },
        findMany: async ({ where }) => contributions.filter((c) => c.checkoutAttemptId === where.checkoutAttemptId),
        update: async ({ where, data }) => {
          const c = contributions.find((x) => x.id === where.id);
          Object.assign(c, data);
          return c;
        },
      },
      stockReservation: {
        findMany: async ({ where }) => reservations.filter((r) => r.checkoutSessionId === where.checkoutSessionId),
      },
      customerOrder: {
        create: async ({ data }) => {
          const co = { id: 'co-fin-1', ...data };
          customerOrders.push(co);
          return co;
        },
      },
      vendorOrder: {
        findUnique: async ({ where }) => vendorOrders.find((v) => v.id === where.id) || null,
        create: async ({ data }) => {
          const { items, ...hdr } = data;
          const vo = { id: `vo-fin-${vendorOrders.length + 1}`, ...hdr };
          vendorOrders.push(vo);
          for (const oi of items?.create || []) orderItems.push({ id: `foi-${orderItems.length + 1}`, vendorOrderId: vo.id, ...oi });
          return { ...vo, items: orderItems.filter((x) => x.vendorOrderId === vo.id) };
        },
        updateMany: async ({ where, data }) => {
          const vo = vendorOrders.find((v) => v.id === where.id && v.vendorId === where.vendorId && v.fulfillmentStatus === where.fulfillmentStatus);
          if (!vo) return { count: 0 };
          Object.assign(vo, data);
          return { count: 1 };
        },
        update: async ({ where, data }) => {
          const vo = vendorOrders.find((v) => v.id === where.id);
          Object.assign(vo, data);
          return vo;
        },
      },
      groupVendorRejectionRefund: {
        findUnique: async ({ where }) => rejRefunds.find((r) => r.id === where.id) || null,
        findMany: async ({ where }) => rejRefunds.filter((r) => r.checkoutAttemptId === where.checkoutAttemptId && (!where.status?.not || r.status !== where.status.not)),
        create: async ({ data }) => {
          const r = { id: `fgrej-${rejRefunds.length + 1}`, ...data };
          rejRefunds.push(r);
          return r;
        },
        update: async ({ where, data }) => {
          const r = rejRefunds.find((x) => x.id === where.id);
          Object.assign(r, data);
          return r;
        },
      },
      vendorLedgerEntry: {
        findFirst: async ({ where }) =>
          ledgerEntries.find((e) => e.vendorId === where.vendorId && e.referenceType === where.referenceType && e.referenceId === where.referenceId) || null,
        createMany: async ({ data }) => {
          ledgerEntries.push(...data);
          return { count: data.length };
        },
      },
      transactionalOutboxEvent: {
        findUnique: async ({ where }) => outboxEvents.find((e) => e.idempotencyKey === where.idempotencyKey) || null,
        create: async ({ data }) => {
          const ev = { id: `fob-${outboxEvents.length + 1}`, ...data };
          outboxEvents.push(ev);
          return ev;
        },
      },
      groupCartAuditEvent: { create: async () => ({}) },
      $transaction: async (fn) => fn(mockPrisma),
    };

    const mockInventoryRepo = {
      atomicReserveStock: async ({ requestedQty, checkoutSessionId }) => {
        const r = { id: `fres-${reservations.length + 1}`, checkoutSessionId, quantity: Number(requestedQty), reservationStatus: 'PENDING', expiresAt: new Date(Date.now() + 300000) };
        reservations.push(r);
        return { success: true, reservationId: r.id };
      },
      consumeReservation: async () => ({ success: true }),
    };

    // Custom Cashfree adapter wrapping simulationMode to test FAILED -> COMPLETED refund retry
    let refundStage = 'FAILED';
    const customCf = new CashfreeAdapter({ simulationMode: true });
    customCf.getOrderStatus = async () => ({ orderStatus: 'PAID', cfOrderId: 'cf_paid' });
    customCf.createRefund = async ({ refundId }) => ({
      cfRefundId: `cf_${refundId}`,
      refundStatus: refundStage === 'FAILED' ? 'FAILED' : 'SUCCESS',
    });
    customCf.getRefundStatus = async ({ refundId }) => ({
      cfRefundId: `cf_${refundId}`,
      refundStatus: refundStage === 'FAILED' ? 'FAILED' : 'SUCCESS',
    });

    const service = new GroupCommerceService({
      prisma: mockPrisma,
      inventoryRepo: mockInventoryRepo,
      cashfreeAdapter: customCf,
    });

    // Subtotal = 300.00, VendorDisc = 30.00, Tax = 10.00 (V1: 200*0.05) + 10.00 (V2: 100*0.10) = 20.00, PlatformFee = 5.40 -> Total = 295.40
    // Unequal partial contributions: OWNER_1 pays 200.00, MEMBER_2 pays 95.40 (sum = 295.40)
    const chk = await service.initiateGroupCheckout('gc-fin-1', {
      idempotencyKey: 'chk-fin-1',
      allocations: [
        { userId: OWNER_1, allocatedAmount: '200.00' },
        { userId: MEMBER_2, allocatedAmount: '95.40' },
      ],
    }, OWNER_1);
    assert.equal(chk.attempt.totalAmount.toString(), '295.4');

    const c1 = chk.attempt.contributions[0];
    const c2 = chk.attempt.contributions[1];
    const p1 = await service.initiateContributionPayment(c1.id, { paymentMethod: 'UPI', idempotencyKey: 'fp-1' }, OWNER_1);
    const p2 = await service.initiateContributionPayment(c2.id, { paymentMethod: 'UPI', idempotencyKey: 'fp-2' }, MEMBER_2);

    await service.reconcileContributionStatus({ contributionId: c1.id, gatewayOrderId: p1.contribution.gatewayOrderId });
    const fin = await service.reconcileContributionStatus({ contributionId: c2.id, gatewayOrderId: p2.contribution.gatewayOrderId });
    assert.equal(fin.attemptStatus, 'COMPLETED');

    // Verify Vendor 1 (10% net: base=180, comm=18, tax=10, payout=172, total=190)
    assert.equal(vendorOrders[0].commissionRate.toString(), '0.1');
    assert.equal(vendorOrders[0].commissionAmount.toString(), '18');
    assert.equal(vendorOrders[0].vendorPayoutAmount.toString(), '172');
    assert.equal(vendorOrders[0].totalAmount.toString(), '190');

    // Verify Vendor 2 (15% net: base=90, comm=13.5, tax=10, payout=86.5, total=100)
    assert.equal(vendorOrders[1].commissionRate.toString(), '0.15');
    assert.equal(vendorOrders[1].commissionAmount.toString(), '13.5');
    assert.equal(vendorOrders[1].vendorPayoutAmount.toString(), '86.5');
    assert.equal(vendorOrders[1].totalAmount.toString(), '100');

    // Group-level integer-paise reconciliation:
    // sum(VO.totalAmount) + platformFee = 190.00 + 100.00 + 5.40 = 295.40 === sum(contributions.paidAmount)
    const sumVoTotalsPaise = vendorOrders.reduce((s, v) => s + Math.round(Number(v.totalAmount) * 100), 0);
    const sumContribsPaise = contributions.reduce((s, c) => s + Math.round(Number(c.paidAmount) * 100), 0);
    assert.equal(sumVoTotalsPaise + Math.round(Number(chk.attempt.platformFeeAmount) * 100), sumContribsPaise);

    // Vendor 2 accepts, Vendor 1 rejects (190.00 rejected across 200.00 + 95.40 contributions -> non-divisible rounding!)
    await service.updateVendorGroupOrderCommitment(vendorOrders[1].id, { action: 'ACCEPT' }, { vendorId: VENDOR_2, userId: OWNER_1 });
    const rej1 = await service.updateVendorGroupOrderCommitment(vendorOrders[0].id, { action: 'REJECT', reason: 'OOS' }, { vendorId: VENDOR_1, userId: OWNER_1 });
    assert.equal(rej1.rejectionRefunds.length, 2);
    const sumRejPaise = rej1.rejectionRefunds.reduce((s, r) => s + Math.round(Number(r.amount) * 100), 0);
    assert.equal(sumRejPaise, 19000); // Exact 190.00 with Hamilton remainder preserved

    // Refund failure -> FAILED, then retry -> COMPLETED with exact commissionRate (0.1000) + duplicate idempotency
    const rejPayloads = outboxEvents.filter((e) => e.eventType === 'GROUP_VENDOR_REJECTION_REFUND').map((e) => e.payload);
    const failedTry = await service.processVendorRejectionRefundOutbox(rejPayloads[0]);
    assert.equal(failedTry.status, 'FAILED');

    refundStage = 'SUCCESS';
    const retried = await service.processVendorRejectionRefundOutbox(rejPayloads[0]);
    assert.equal(retried.status, 'COMPLETED');
    const dupOutbox = await service.processVendorRejectionRefundOutbox(rejPayloads[0]);
    assert.equal(dupOutbox.isDuplicate, true);
    await service.processVendorRejectionRefundOutbox(rejPayloads[1]);

    // All ledger entries remain strictly balanced (SUM DEBIT === SUM CREDIT)
    const debitsPaise = ledgerEntries.filter((e) => e.entryType === 'DEBIT').reduce((s, e) => s + Math.round(Number(e.amount) * 100), 0);
    const creditsPaise = ledgerEntries.filter((e) => e.entryType === 'CREDIT').reduce((s, e) => s + Math.round(Number(e.amount) * 100), 0);
    assert.equal(debitsPaise, creditsPaise);
  } finally {
    if (prevSecret !== undefined) process.env.CASHFREE_SECRET_KEY = prevSecret;
    else delete process.env.CASHFREE_SECRET_KEY;
    if (prevFeeBps !== undefined) process.env.GROUP_CART_PLATFORM_FEE_BPS = prevFeeBps;
    else delete process.env.GROUP_CART_PLATFORM_FEE_BPS;
  }
});
