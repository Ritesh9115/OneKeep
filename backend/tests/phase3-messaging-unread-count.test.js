const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const MessagingRepository = require('../src/repositories/MessagingRepository');
const MessagingService = require('../src/services/MessagingService');
const MessagingController = require('../src/modules/messaging/messaging.controller');

test('Phase 3 — Dedicated Messaging Unread Count Optimization', async (t) => {
  await t.test('1. getUnreadConversationCount executes 1 count() query with customer + branch-scoped vendor filters', async () => {
    const userId = crypto.randomUUID();
    const vendorId = crypto.randomUUID();
    const branchId = crypto.randomUUID();
    let countArgs = null;
    let findManyCalls = 0;

    const mockPrisma = {
      vendorConversation: {
        count: async (args) => {
          countArgs = args;
          return 3;
        },
        findMany: async () => {
          findManyCalls += 1;
          return [];
        },
      },
    };

    const repo = new MessagingRepository(mockPrisma);
    const service = new MessagingService({ prisma: mockPrisma, messagingRepo: repo });
    const controller = new MessagingController(service);

    let statusCode = null;
    let payload = null;
    const req = {
      id: 'req-msg-unread-1',
      query: {},
      user: {
        id: userId,
        vendorScopes: [{ vendorId, branchIds: [branchId], isAllBranches: false, vendorRole: 'VENDOR_STAFF' }],
      },
    };
    const res = {
      status(code) { statusCode = code; return this; },
      json(body) { payload = body; return this; },
    };

    await controller.getUnreadCount(req, res, (err) => { if (err) throw err; });

    assert.equal(statusCode, 200);
    assert.equal(payload.data.unreadCount, 3);
    assert.equal(findManyCalls, 0, 'Must NOT execute findMany when count() is available');
    assert.ok(countArgs?.where?.OR, 'Should combine customer and vendor unread filters in 1 query');
  });

  await t.test('2. getUnreadCount rejects unauthenticated callers with 401 UNAUTHORIZED', async () => {
    const service = new MessagingService({ prisma: { vendorConversation: { count: async () => 0 } } });
    await assert.rejects(
      () => service.getUnreadCount({}, {}),
      (err) => err.statusCode === 401
    );
  });

  // Shared in-memory Prisma `vendorConversation.count` evaluator for realistic repository + service verification
  const createDatasetPrisma = (rows) => {
    const matchWhere = (row, where) => {
      if (!where || typeof where !== 'object') return true;
      if (where.AND) {
        const list = Array.isArray(where.AND) ? where.AND : [where.AND];
        if (!list.every((sub) => matchWhere(row, sub))) return false;
      }
      if (where.OR) {
        if (!where.OR.some((sub) => matchWhere(row, sub))) return false;
      }
      for (const [key, cond] of Object.entries(where)) {
        if (key === 'AND' || key === 'OR') continue;
        if (key === 'participants' && cond?.some) {
          const matchPart = (row.participants || []).some((p) =>
            Object.entries(cond.some).every(([pk, pv]) => p[pk] === pv)
          );
          if (!matchPart) return false;
          continue;
        }
        const val = row[key];
        if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
          if ('not' in cond && val === cond.not) return false;
          if ('in' in cond && !cond.in.includes(val)) return false;
          if ('gt' in cond && !(val > cond.gt)) return false;
          if ('equals' in cond && val !== cond.equals) return false;
        } else if (val !== cond) {
          return false;
        }
      }
      return true;
    };

    return {
      vendorConversation: {
        count: async ({ where } = {}) => rows.filter((r) => matchWhere(r, where)).length,
        findMany: async () => {
          throw new Error('findMany must NOT be called by getUnreadConversationCount');
        },
      },
    };
  };

  const userId = crypto.randomUUID();
  const otherCustomerId = crypto.randomUUID();
  const vendorA = crypto.randomUUID();
  const vendorB = crypto.randomUUID();
  const branchA1 = crypto.randomUUID();
  const branchA2 = crypto.randomUUID();
  const branchB1 = crypto.randomUUID();

  const sampleConversations = [
    // Customer unread (ACTIVE) where user is customer at vendorB
    {
      id: 'c-cust-1',
      customerUserId: userId,
      vendorId: vendorB,
      branchId: branchB1,
      status: 'ACTIVE',
      customerUnreadCount: 2,
      vendorUnreadCount: 0,
      participants: [{ userId, role: 'CUSTOMER', isActive: true }],
    },
    // Customer archived unread (MUST BE EXCLUDED)
    {
      id: 'c-cust-archived',
      customerUserId: userId,
      vendorId: vendorB,
      branchId: branchB1,
      status: 'ARCHIVED',
      customerUnreadCount: 5,
      vendorUnreadCount: 4,
      participants: [{ userId, role: 'CUSTOMER', isActive: true }],
    },
    // Vendor A Branch A1 unread (ACTIVE)
    {
      id: 'c-vA-b1',
      customerUserId: otherCustomerId,
      vendorId: vendorA,
      branchId: branchA1,
      status: 'ACTIVE',
      customerUnreadCount: 0,
      vendorUnreadCount: 1,
      participants: [{ userId: otherCustomerId, role: 'CUSTOMER', isActive: true }],
    },
    // Vendor A Branch A2 unread (ACTIVE)
    {
      id: 'c-vA-b2',
      customerUserId: otherCustomerId,
      vendorId: vendorA,
      branchId: branchA2,
      status: 'ACTIVE',
      customerUnreadCount: 0,
      vendorUnreadCount: 3,
      participants: [{ userId: otherCustomerId, role: 'CUSTOMER', isActive: true }],
    },
    // Vendor A Branch A1 archived unread (MUST BE EXCLUDED)
    {
      id: 'c-vA-archived',
      customerUserId: otherCustomerId,
      vendorId: vendorA,
      branchId: branchA1,
      status: 'ARCHIVED',
      customerUnreadCount: 0,
      vendorUnreadCount: 2,
      participants: [{ userId: otherCustomerId, role: 'CUSTOMER', isActive: true }],
    },
    // Vendor B unread (unauthorized for vendorA staff)
    {
      id: 'c-vB-b1',
      customerUserId: otherCustomerId,
      vendorId: vendorB,
      branchId: branchB1,
      status: 'ACTIVE',
      customerUnreadCount: 0,
      vendorUnreadCount: 2,
      participants: [{ userId: otherCustomerId, role: 'CUSTOMER', isActive: true }],
    },
  ];

  const ownerContext = {
    id: userId,
    vendorScopes: [{ vendorId: vendorA, branchIds: [], isAllBranches: true, vendorRole: 'VENDOR_OWNER' }],
  };
  const branchA1StaffContext = {
    id: userId,
    vendorScopes: [{ vendorId: vendorA, branchIds: [branchA1], isAllBranches: false, vendorRole: 'VENDOR_STAFF' }],
  };
  const pureCustomerContext = { id: userId, vendorScopes: [] };

  await t.test('3. vendorId provided with scope omitted resolves strictly to vendor-scoped unread count', async () => {
    const mockPrisma = createDatasetPrisma(sampleConversations);
    const service = new MessagingService({ prisma: mockPrisma, messagingRepo: new MessagingRepository(mockPrisma) });

    // Owner sees both ACTIVE branches for vendorA (2), NOT customer thread (c-cust-1) or archived (c-vA-archived) or vendorB
    const res = await service.getUnreadCount({ vendorId: vendorA }, ownerContext);
    assert.equal(res.unreadCount, 2);
  });

  await t.test('4. vendorId provided with explicit scope=vendor counts only authorized non-archived vendor unread conversations', async () => {
    const mockPrisma = createDatasetPrisma(sampleConversations);
    const service = new MessagingService({ prisma: mockPrisma, messagingRepo: new MessagingRepository(mockPrisma) });

    const res = await service.getUnreadCount({ vendorId: vendorA, scope: 'vendor' }, ownerContext);
    assert.equal(res.unreadCount, 2);

    // Single-vendor owner omitting vendorId with scope=vendor also resolves safely to their authorized vendor
    const fallbackSingleRes = await service.getUnreadCount({ scope: 'vendor' }, ownerContext);
    assert.equal(fallbackSingleRes.unreadCount, 2);
  });

  await t.test('5. scope=customer isolates customer unread counts and never leaks vendor unread counts', async () => {
    const mockPrisma = createDatasetPrisma(sampleConversations);
    const service = new MessagingService({ prisma: mockPrisma, messagingRepo: new MessagingRepository(mockPrisma) });

    // Even though ownerContext has 2 vendorA unread chats, scope=customer returns ONLY the 1 active customer unread chat
    const res = await service.getUnreadCount({ scope: 'customer' }, ownerContext);
    assert.equal(res.unreadCount, 1);

    const legacyRes = await service.getUnreadCount({ asCustomer: true }, ownerContext);
    assert.equal(legacyRes.unreadCount, 1);
  });

  await t.test('6. scope=all combines customer unread + authorized vendor unread without archived or foreign vendor leakage', async () => {
    const mockPrisma = createDatasetPrisma(sampleConversations);
    const service = new MessagingService({ prisma: mockPrisma, messagingRepo: new MessagingRepository(mockPrisma) });

    // Owner sees 1 active customer unread + 2 active vendorA unread = 3 (excludes archived & vendorB)
    const ownerAll = await service.getUnreadCount({ scope: 'all' }, ownerContext);
    assert.equal(ownerAll.unreadCount, 3);

    // Branch A1 staff sees 1 active customer unread + 1 active branch A1 unread = 2 (excludes branch A2, archived, vendorB)
    const staffAll = await service.getUnreadCount({ scope: 'all' }, branchA1StaffContext);
    assert.equal(staffAll.unreadCount, 2);

    // Pure customer sees 1 active customer unread only
    const customerAll = await service.getUnreadCount({ scope: 'all' }, pureCustomerContext);
    assert.equal(customerAll.unreadCount, 1);
  });

  await t.test('7. unauthorized vendorId is rejected with 403 FORBIDDEN (cross-tenant & non-member isolation)', async () => {
    const mockPrisma = createDatasetPrisma(sampleConversations);
    const service = new MessagingService({ prisma: mockPrisma, messagingRepo: new MessagingRepository(mockPrisma) });

    await assert.rejects(
      () => service.getUnreadCount({ vendorId: vendorB }, ownerContext),
      (err) => err.statusCode === 403
    );

    await assert.rejects(
      () => service.getUnreadCount({ vendorId: vendorA, scope: 'vendor' }, pureCustomerContext),
      (err) => err.statusCode === 403
    );
  });

  await t.test('8. archived conversations are strictly excluded from unread counts across all scopes', async () => {
    const archivedOnly = sampleConversations.filter((c) => c.status === 'ARCHIVED');
    const mockPrisma = createDatasetPrisma(archivedOnly);
    const service = new MessagingService({ prisma: mockPrisma, messagingRepo: new MessagingRepository(mockPrisma) });

    assert.equal((await service.getUnreadCount({ vendorId: vendorA }, ownerContext)).unreadCount, 0);
    assert.equal((await service.getUnreadCount({ scope: 'customer' }, ownerContext)).unreadCount, 0);
    assert.equal((await service.getUnreadCount({ scope: 'all' }, ownerContext)).unreadCount, 0);
  });

  await t.test('9. branch-scoped vendor staff unread count only counts authorized branch conversations', async () => {
    const mockPrisma = createDatasetPrisma(sampleConversations);
    const service = new MessagingService({ prisma: mockPrisma, messagingRepo: new MessagingRepository(mockPrisma) });

    // Branch A1 staff must only count c-vA-b1 (1), NOT c-vA-b2 (branch A2)
    const branchRes = await service.getUnreadCount({ vendorId: vendorA }, branchA1StaffContext);
    assert.equal(branchRes.unreadCount, 1);

    const branchExplicitVendorScope = await service.getUnreadCount(
      { vendorId: vendorA, scope: 'vendor' },
      branchA1StaffContext
    );
    assert.equal(branchExplicitVendorScope.unreadCount, 1);
  });

  await t.test('10. missing, invalid, and incompatible scope/vendorId combinations fail cleanly with 400 VALIDATION_ERROR', async () => {
    const mockPrisma = createDatasetPrisma(sampleConversations);
    const service = new MessagingService({ prisma: mockPrisma, messagingRepo: new MessagingRepository(mockPrisma) });

    // Invalid / blank vendorId
    await assert.rejects(
      () => service.getUnreadCount({ vendorId: '   ' }, ownerContext),
      (err) => err.statusCode === 400
    );

    // Invalid scope
    await assert.rejects(
      () => service.getUnreadCount({ scope: 'admin' }, ownerContext),
      (err) => err.statusCode === 400
    );

    // Incompatible scope + vendorId combinations
    await assert.rejects(
      () => service.getUnreadCount({ scope: 'customer', vendorId: vendorA }, ownerContext),
      (err) => err.statusCode === 400
    );
    await assert.rejects(
      () => service.getUnreadCount({ scope: 'all', vendorId: vendorA }, ownerContext),
      (err) => err.statusCode === 400
    );
    await assert.rejects(
      () => service.getUnreadCount({ asCustomer: true, vendorId: vendorA }, ownerContext),
      (err) => err.statusCode === 400
    );
    await assert.rejects(
      () => service.getUnreadCount({ asCustomer: true, scope: 'vendor' }, ownerContext),
      (err) => err.statusCode === 400
    );

    // Missing vendorId for scope=vendor when user has zero vendor scopes (or ambiguous multi-vendor scopes)
    await assert.rejects(
      () => service.getUnreadCount({ scope: 'vendor' }, pureCustomerContext),
      (err) => err.statusCode === 400
    );
    await assert.rejects(
      () => service.getUnreadCount({ scope: 'vendor' }, {
        id: userId,
        vendorScopes: [{ vendorId: vendorA }, { vendorId: vendorB }],
      }),
      (err) => err.statusCode === 400
    );
  });
});
