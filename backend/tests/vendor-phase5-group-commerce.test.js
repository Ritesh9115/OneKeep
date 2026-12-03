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
          const c = contributions.find((x) => (where.id ? x.id === where.id : x.gatewayOrderId === where.gatewayOrderId));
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
