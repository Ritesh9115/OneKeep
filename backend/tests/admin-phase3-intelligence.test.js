const test = require('node:test');
const assert = require('node:assert/strict');
const AdminAnalyticsRepository = require('../src/repositories/AdminAnalyticsRepository');
const AdminFinanceRepository = require('../src/repositories/AdminFinanceRepository');
const AdminDeliveryControlRepository = require('../src/repositories/AdminDeliveryControlRepository');
const AdminOperationsRepository = require('../src/repositories/AdminOperationsRepository');
const SupportTicketRepository = require('../src/repositories/SupportTicketRepository');
const AuthService = require('../src/modules/auth/auth.service');

test('Phase 3 Analytics enforces geographic scope, support-only view, and demo exclusion', async () => {
  let capturedVendorWhere = null;
  const prisma = {
    vendor: {
      count: async ({ where }) => {
        capturedVendorWhere = where;
        return 5;
      },
    },
    vendorListing: { count: async () => 12 },
    customerOrder: {
      count: async () => 20,
      aggregate: async () => ({ _sum: { grandTotal: 50000, discountTotal: 2500 } }),
    },
    vendorLedgerEntry: {
      findMany: async () => [
        { entryType: 'ORDER_CREDIT', amount: 10000, commissionAmount: 1000, netPayableAmount: 9000, metadata: { platformFundedDiscount: 200 } },
        { entryType: 'REFUND', amount: -500, commissionAmount: 0, netPayableAmount: 0, metadata: {} },
      ],
    },
    deliveryTask: { count: async () => 10 },
    employee: { count: async () => 4 },
    supportTicket: { count: async () => 3 },
    orderDisputeCase: { count: async () => 1 },
    user: { count: async () => 100 },
  };

  const repo = new AdminAnalyticsRepository(prisma);
  const coreOverview = await repo.getPlatformAnalyticsOverview({
    actorContext: { activeRole: 'CORE_ADMIN', userId: 'u-core' },
    preset: '30d',
  });
  assert.equal(coreOverview.kpis.gmv, 50000);
  assert.equal(coreOverview.kpis.platformRevenue, 800); // 1000 commission - 200 platform-funded discount
  assert.equal(coreOverview.kpis.vendorPayable, 9000);
  assert.equal(coreOverview.kpis.refunds, 500);
  assert.ok(capturedVendorWhere.NOT, 'Demo vendors must be excluded');

  // Support role gets support-only metrics and null financials
  const supportOverview = await repo.getPlatformAnalyticsOverview({
    actorContext: { activeRole: 'CUSTOMER_CARE_SUPERVISOR', regionId: 'reg-1', userId: 'u-sup' },
  });
  assert.equal(supportOverview.scope.supportOnly, true);
  assert.equal(supportOverview.financials, null);
  await assert.rejects(
    () => repo.getGeographicAnalytics({ actorContext: { activeRole: 'CUSTOMER_CARE_AGENT', userId: 'u-ag' } }),
    { statusCode: 403 }
  );
});

test('Phase 3 Finance enforces commission versioning, maker-checker approval, and idempotent payouts', async () => {
  const auditLogs = [];
  const policyStore = [];
  let payoutState = {
    id: 'po-1',
    payoutNumber: 'PO-001',
    status: 'REQUESTED',
    idempotencyKey: null,
    vendor: { id: 'v-1', slug: 'real-store', verificationStatus: 'VERIFIED' },
  };

  const prisma = {
    $transaction: async (fn) => fn(prisma),
    commissionPolicy: {
      findFirst: async () => ({ version: 1 }),
      create: async ({ data }) => {
        const rec = { id: 'cp-2', ...data };
        policyStore.push(rec);
        return rec;
      },
      findUnique: async ({ where }) => policyStore.find((p) => p.id === where.id) || null,
      updateMany: async () => ({ count: 1 }),
      update: async ({ where, data }) => {
        const idx = policyStore.findIndex((p) => p.id === where.id);
        policyStore[idx] = { ...policyStore[idx], ...data };
        return policyStore[idx];
      },
    },
    payoutRequest: {
      findUnique: async () => payoutState,
      update: async ({ data }) => {
        payoutState = { ...payoutState, ...data };
        return payoutState;
      },
    },
    securityAuditLog: {
      create: async ({ data }) => {
        auditLogs.push(data);
        return data;
      },
    },
  };

  const repo = new AdminFinanceRepository(prisma);

  // District Admin cannot create commission policy or process payouts
  await assert.rejects(
    () => repo.createCommissionPolicy({
      actorContext: { activeRole: 'DISTRICT_ADMIN', userId: 'u-d' },
      policyCode: 'RETAIL_STD',
      commissionRate: 12,
    }),
    { statusCode: 403 }
  );
  await assert.rejects(
    () => repo.processPayoutAction('po-1', { actorContext: { activeRole: 'DISTRICT_ADMIN', userId: 'u-d' }, action: 'APPROVE' }),
    { statusCode: 403 }
  );

  const created = await repo.createCommissionPolicy({
    actorContext: { activeRole: 'CORE_ADMIN', userId: 'u-core' },
    policyCode: 'RETAIL_STD',
    commissionRate: 12.5,
    scopeType: 'GLOBAL',
  });
  assert.equal(created.version, 2);
  assert.equal(created.status, 'PENDING_APPROVAL');

  const approved = await repo.approveCommissionPolicy(created.id, {
    actorContext: { activeRole: 'CORE_ADMIN', userId: 'u-core-2' },
  });
  assert.equal(approved.status, 'ACTIVE');

  // Idempotent payout execution
  const first = await repo.processPayoutAction('po-1', {
    actorContext: { activeRole: 'CORE_ADMIN', userId: 'u-core' },
    action: 'APPROVE',
    idempotencyKey: 'idem-po-1',
  });
  assert.equal(first.idempotentReplay, false);
  const replay = await repo.processPayoutAction('po-1', {
    actorContext: { activeRole: 'CORE_ADMIN', userId: 'u-core' },
    action: 'APPROVE',
    idempotencyKey: 'idem-po-1',
  });
  assert.equal(replay.idempotentReplay, true);
  assert.equal(auditLogs.length, 3);
});

test('Phase 3 Control Center enforces hierarchical category approval & Delivery review', async () => {
  const proposals = [];
  const categories = [];
  const prisma = {
    $transaction: async (fn) => fn(prisma),
    categoryProposal: {
      create: async ({ data }) => {
        const rec = { id: `prop-${proposals.length + 1}`, ...data };
        proposals.push(rec);
        return rec;
      },
      findUnique: async ({ where }) => proposals.find((p) => p.id === where.id) || null,
      update: async ({ where, data }) => {
        const idx = proposals.findIndex((p) => p.id === where.id);
        proposals[idx] = { ...proposals[idx], ...data };
        return proposals[idx];
      },
    },
    category: {
      create: async ({ data }) => {
        const rec = { id: `cat-${categories.length + 1}`, ...data };
        categories.push(rec);
        return rec;
      },
    },
    deliveryPartnerApplication: {
      findUnique: async () => ({ id: 'dapp-1', status: 'SUBMITTED' }),
      update: async ({ data }) => ({ id: 'dapp-1', ...data }),
    },
    securityAuditLog: { create: async ({ data }) => data },
  };

  const repo = new AdminDeliveryControlRepository(prisma);

  // District Admin proposes -> requires REGIONAL_ADMIN approval
  const { proposal } = await repo.createCategoryProposal({
    actorContext: { activeRole: 'DISTRICT_ADMIN', regionId: 'reg-1', districtId: 'dist-1', userId: 'u-dist' },
    name: 'Local Handicrafts',
    slug: 'local-handicrafts',
  });
  assert.equal(proposal.requiredApprover, 'REGIONAL_ADMIN');
  assert.equal(categories.length, 0);

  // Wrong region Regional Admin is blocked
  await assert.rejects(
    () => repo.reviewCategoryProposal(proposal.id, {
      actorContext: { activeRole: 'REGIONAL_ADMIN', regionId: 'reg-other', userId: 'u-reg-other' },
      action: 'APPROVE',
    }),
    { statusCode: 403 }
  );

  // Matching Regional Admin approves -> Category is created
  const reviewed = await repo.reviewCategoryProposal(proposal.id, {
    actorContext: { activeRole: 'REGIONAL_ADMIN', regionId: 'reg-1', userId: 'u-reg' },
    action: 'APPROVE',
  });
  assert.equal(reviewed.status, 'APPROVED');
  assert.equal(categories.length, 1);

  // Delivery application approval requires canonical districtId
  await assert.rejects(
    () => repo.reviewDeliveryApplication('dapp-1', {
      actorContext: { activeRole: 'CORE_ADMIN', userId: 'u-core' },
      action: 'APPROVE',
    }),
    { statusCode: 400 }
  );
  const approvedApp = await repo.reviewDeliveryApplication('dapp-1', {
    actorContext: { activeRole: 'DISTRICT_ADMIN', districtId: 'dist-1', userId: 'u-dist' },
    action: 'APPROVE',
  });
  assert.equal(approvedApp.status, 'APPROVED');
});

test('Phase 2 audit fixes & Auth 503 handling behave fail-closed', async () => {
  // 1. AdminOperationsRepository listUsers preserves search AND geo scope
  let capturedWhere = null;
  const opsRepo = new AdminOperationsRepository({
    user: {
      findMany: async ({ where }) => {
        capturedWhere = where;
        return [];
      },
      count: async () => 0,
      findFirst: async () => null,
    },
  });

  await opsRepo.listUsers({
    actorContext: { activeRole: 'REGIONAL_ADMIN', regionId: 'reg-1', userId: 'u-r' },
    search: 'sharma',
  });
  assert.equal(Array.isArray(capturedWhere.AND), true);
  assert.equal(capturedWhere.AND.length, 2);

  // getUserDetail denies CUSTOMER_CARE_AGENT and out-of-scope REGIONAL_ADMIN
  await assert.rejects(
    () => opsRepo.getUserDetail('u-target', { actorContext: { activeRole: 'CUSTOMER_CARE_AGENT', userId: 'u-ag' } }),
    { statusCode: 403 }
  );
  await assert.rejects(
    () => opsRepo.getUserDetail('u-target', { actorContext: { activeRole: 'REGIONAL_ADMIN', regionId: 'reg-1', userId: 'u-r' } }),
    { statusCode: 403 }
  );

  // 2. SupportTicketRepository replyToTicket validates transitions & enqueues outbox
  const outboxEvents = [];
  const tktPrisma = {
    $transaction: async (fn) => fn(tktPrisma),
    supportTicket: {
      findUnique: async () => ({
        id: 'tkt-1',
        ticketNumber: 'TKT-001',
        subject: 'Order issue',
        status: 'OPEN',
        regionId: 'reg-1',
        requesterUser: { id: 'cust-1', email: 'cust@wynkie.in' },
      }),
      update: async ({ data }) => ({ id: 'tkt-1', ticketNumber: 'TKT-001', subject: 'Order issue', ...data }),
    },
    supportTicketMessage: { create: async ({ data }) => ({ id: 'msg-1', ...data }) },
    supportTicketHistory: { create: async ({ data }) => data },
    transactionalOutboxEvent: {
      create: async ({ data }) => {
        outboxEvents.push(data);
        return data;
      },
    },
  };
  const ticketRepo = new SupportTicketRepository(tktPrisma);
  await assert.rejects(
    () => ticketRepo.replyToTicket('tkt-1', {
      actorContext: { activeRole: 'CORE_ADMIN', userId: 'u-c' },
      body: 'Reply',
      nextStatus: 'REOPENED', // invalid from OPEN
    }),
    { statusCode: 409 }
  );
  await ticketRepo.replyToTicket('tkt-1', {
    actorContext: { activeRole: 'CORE_ADMIN', userId: 'u-c' },
    body: 'Working on this',
    nextStatus: 'IN_PROGRESS',
  });
  assert.equal(outboxEvents.length, 1);
  assert.equal(outboxEvents[0].eventType, 'SUPPORT_TICKET_REPLY');

  // 3. AuthService.loginWithPassword maps upstream 5xx to 503 SERVICE_UNAVAILABLE
  const auth = new AuthService({
    userRepo: {},
    sessionService: {},
    emailService: {},
    supabaseAnon: {
      auth: {
        signInWithPassword: async () => ({ error: { status: 503, message: 'Service Unavailable' } }),
      },
    },
  });
  auth._isSupabaseAnonConfigured = () => true;
  await assert.rejects(
    () => auth.loginWithPassword({ email: 'vendor@wynkie.in', password: 'Password123' }),
    { statusCode: 503 }
  );
});

test('Phase 3 Control Center filters enabled categories, supports search/vertical filters, and prioritizes real categories over Cat-* placeholders', async () => {
  const capturedQueries = [];
  const prisma = {
    couponCampaign: { findMany: async () => [] },
    adCampaign: { findMany: async () => [] },
    brand: { findMany: async () => [] },
    category: {
      findMany: async (args) => {
        capturedQueries.push(args);
        return [
          { id: 'c-test', name: 'Cat-1793642863695', slug: 'cat-1793642863695', verticalType: 'PRODUCT', depth: 0, isEnabled: true },
          { id: 'c-real-2', name: 'Snacks & Chocolates', slug: 'snacks-chocolates', verticalType: 'GROCERY', depth: 0, isEnabled: true },
          { id: 'c-real-1', name: 'Electronics', slug: 'electronics', verticalType: 'PRODUCT', depth: 0, isEnabled: true },
        ];
      },
    },
  };

  const repo = new AdminDeliveryControlRepository(prisma);
  const res = await repo.listCouponsAndCampaigns({
    actorContext: { activeRole: 'CORE_ADMIN', userId: 'u-core' },
  });

  assert.equal(capturedQueries[0].where.isEnabled, true);
  assert.equal(capturedQueries[0].take, 500);
  assert.deepEqual(
    res.categories.map((c) => c.slug),
    ['electronics', 'snacks-chocolates', 'cat-1793642863695']
  );

  await repo.listCouponsAndCampaigns({
    actorContext: { activeRole: 'CORE_ADMIN', userId: 'u-core' },
    includeDisabled: true,
    verticalType: 'grocery',
    search: 'snack',
  });
  assert.equal(capturedQueries[1].where.isEnabled, undefined);
  assert.equal(capturedQueries[1].where.verticalType, 'GROCERY');
  assert.equal(capturedQueries[1].where.OR.length, 2);
});
