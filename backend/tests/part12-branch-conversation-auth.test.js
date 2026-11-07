// =========================================================================
// ONE KEEP — MOD-12: Vendor Branch Conversation Authorization Test Suite
// Verifies:
// 1. Strict branch-level isolation (Branch A staff cannot access Branch B conversations)
// 2. Vendor Owner and All-Branches managers have multi-branch oversight
// 3. Foreign vendor staff are completely isolated
// 4. SSE real-time stream subscription authorization matches branch boundaries
// =========================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const MessagingRepository = require('../src/repositories/MessagingRepository');
const MessagingService = require('../src/services/MessagingService');

describe('ONE KEEP — MOD-12: Vendor Branch Conversation Authorization', () => {
  const vendorId1 = '11111111-1111-1111-1111-111111111111';
  const vendorId2 = '22222222-2222-2222-2222-222222222222';

  const branchA = 'aaaa1111-1111-1111-1111-111111111111';
  const branchB = 'bbbb2222-2222-2222-2222-222222222222';

  const customerUser = 'cccc3333-3333-3333-3333-333333333333';
  const otherCustomer = 'dddd4444-4444-4444-4444-444444444444';

  const staffBranchA = 'eeee5555-5555-5555-5555-555555555555';
  const staffBranchB = 'ffff6666-6666-6666-6666-666666666666';
  const vendorOwner = '77777777-7777-7777-7777-777777777777';
  const foreignVendorStaff = '88888888-8888-8888-8888-888888888888';
  const coreAdminUser = '99999999-9999-9999-9999-999999999999';

  const convBranchAId = 'conv-branch-a-uuid';
  const convBranchBId = 'conv-branch-b-uuid';

  const mockConversations = [
    {
      id: convBranchAId,
      conversationNumber: 'CONV-BRANCH-A',
      customerUserId: customerUser,
      vendorId: vendorId1,
      branchId: branchA,
      contextType: 'ORDER_INQUIRY',
      status: 'ACTIVE',
      lastMessageAt: new Date(),
      customerUnreadCount: 0,
      vendorUnreadCount: 1,
      participants: [
        { userId: customerUser, role: 'CUSTOMER', isActive: true },
      ],
      messages: [],
    },
    {
      id: convBranchBId,
      conversationNumber: 'CONV-BRANCH-B',
      customerUserId: customerUser,
      vendorId: vendorId1,
      branchId: branchB,
      contextType: 'RENTAL_INQUIRY',
      status: 'ACTIVE',
      lastMessageAt: new Date(),
      customerUnreadCount: 0,
      vendorUnreadCount: 0,
      participants: [
        { userId: customerUser, role: 'CUSTOMER', isActive: true },
      ],
      messages: [],
    },
  ];

  function createMockPrisma() {
    return {
      vendorConversation: {
        findUnique: async ({ where }) => {
          return mockConversations.find((c) => c.id === where.id) || null;
        },
        findMany: async ({ where, take }) => {
          let results = mockConversations.filter((c) => {
            if (where.status && where.status.not && c.status === where.status.not) return false;

            // Direct customer filter
            if (where.customerUserId && c.customerUserId !== where.customerUserId) return false;

            // Direct vendor filter
            if (where.vendorId && c.vendorId !== where.vendorId) return false;

            // Direct branch filter
            if (where.branchId) {
              if (where.branchId.in && !where.branchId.in.includes(c.branchId)) return false;
              if (typeof where.branchId === 'string' && c.branchId !== where.branchId) return false;
            }

            // Check where.OR conditions
            if (where.OR && Array.isArray(where.OR)) {
              const matchesAny = where.OR.some((cond) => {
                if (cond.customerUserId && c.customerUserId === cond.customerUserId) return true;
                if (cond.vendorId && c.vendorId === cond.vendorId) {
                  if (cond.branchId) {
                    if (cond.branchId.in && cond.branchId.in.includes(c.branchId)) return true;
                    return false;
                  }
                  return true; // All branches
                }
                return false;
              });
              if (!matchesAny) return false;
            }
            return true;
          });

          if (take) results = results.slice(0, take);
          return results;
        },
        update: async ({ where, data }) => {
          const conv = mockConversations.find((c) => c.id === where.id);
          if (conv) Object.assign(conv, data);
          return conv;
        },
      },
      conversationParticipant: {
        updateMany: async () => ({ count: 1 }),
      },
      conversationMessage: {
        findMany: async () => [],
        create: async ({ data }) => ({ id: `msg-${Date.now()}`, ...data, createdAt: new Date() }),
      },
      $transaction: async (fn) => fn(createMockPrisma()),
    };
  }

  // User contexts
  const contextBranchA = {
    id: staffBranchA,
    vendorId: vendorId1,
    role: 'VENDOR_STAFF',
    vendorScopes: [
      { vendorId: vendorId1, isAllBranches: false, branchIds: [branchA] },
    ],
  };

  const contextBranchB = {
    id: staffBranchB,
    vendorId: vendorId1,
    role: 'VENDOR_STAFF',
    vendorScopes: [
      { vendorId: vendorId1, isAllBranches: false, branchIds: [branchB] },
    ],
  };

  const contextVendorOwner = {
    id: vendorOwner,
    vendorId: vendorId1,
    role: 'VENDOR_OWNER',
    roles: ['VENDOR_OWNER'],
    vendorScopes: [
      { vendorId: vendorId1, isAllBranches: true, branchIds: [branchA, branchB] },
    ],
  };

  const contextForeignStaff = {
    id: foreignVendorStaff,
    vendorId: vendorId2,
    role: 'VENDOR_STAFF',
    vendorScopes: [
      { vendorId: vendorId2, isAllBranches: true, branchIds: [] },
    ],
  };

  const contextCustomer = {
    id: customerUser,
    role: 'CUSTOMER',
  };

  const contextOtherCustomer = {
    id: otherCustomer,
    role: 'CUSTOMER',
  };

  const contextCoreAdmin = {
    id: coreAdminUser,
    role: 'CORE_ADMIN',
    roles: ['CORE_ADMIN'],
    isCoreAdmin: true,
  };

  describe('1. Repository-Level Branch Authorization', () => {
    it('isParticipant returns true for Branch A staff on Branch A conversation', async () => {
      const repo = new MessagingRepository(createMockPrisma());
      const isAuth = await repo.isParticipant(convBranchAId, staffBranchA, vendorId1, contextBranchA);
      assert.equal(isAuth, true, 'Branch A staff must be authorized for Branch A conversation');
    });

    it('isParticipant returns false for Branch A staff on Branch B conversation (Cross-Branch Isolation)', async () => {
      const repo = new MessagingRepository(createMockPrisma());
      const isAuth = await repo.isParticipant(convBranchBId, staffBranchA, vendorId1, contextBranchA);
      assert.equal(isAuth, false, 'Branch A staff must NOT be authorized for Branch B conversation');
    });

    it('isParticipant returns true for Branch B staff on Branch B conversation', async () => {
      const repo = new MessagingRepository(createMockPrisma());
      const isAuth = await repo.isParticipant(convBranchBId, staffBranchB, vendorId1, contextBranchB);
      assert.equal(isAuth, true, 'Branch B staff must be authorized for Branch B conversation');
    });

    it('isParticipant returns false for Branch B staff on Branch A conversation', async () => {
      const repo = new MessagingRepository(createMockPrisma());
      const isAuth = await repo.isParticipant(convBranchAId, staffBranchB, vendorId1, contextBranchB);
      assert.equal(isAuth, false, 'Branch B staff must NOT be authorized for Branch A conversation');
    });

    it('isParticipant returns true for Vendor Owner across all vendor branches', async () => {
      const repo = new MessagingRepository(createMockPrisma());
      const isAuthA = await repo.isParticipant(convBranchAId, vendorOwner, vendorId1, contextVendorOwner);
      const isAuthB = await repo.isParticipant(convBranchBId, vendorOwner, vendorId1, contextVendorOwner);
      assert.equal(isAuthA, true, 'Vendor Owner must access Branch A');
      assert.equal(isAuthB, true, 'Vendor Owner must access Branch B');
    });

    it('isParticipant returns false for Foreign Vendor staff', async () => {
      const repo = new MessagingRepository(createMockPrisma());
      const isAuth = await repo.isParticipant(convBranchAId, foreignVendorStaff, vendorId2, contextForeignStaff);
      assert.equal(isAuth, false, 'Foreign vendor staff must be rejected');
    });

    it('isParticipant returns true for initiating customer and false for other customer', async () => {
      const repo = new MessagingRepository(createMockPrisma());
      const isCustomerAuth = await repo.isParticipant(convBranchAId, customerUser, null, contextCustomer);
      const isOtherAuth = await repo.isParticipant(convBranchAId, otherCustomer, null, contextOtherCustomer);
      assert.equal(isCustomerAuth, true, 'Initiating customer must be authorized');
      assert.equal(isOtherAuth, false, 'Other customer must NOT be authorized');
    });

    it('isParticipant returns true for Core Admin across all conversations', async () => {
      const repo = new MessagingRepository(createMockPrisma());
      const isAuth = await repo.isParticipant(convBranchAId, coreAdminUser, null, contextCoreAdmin);
      assert.equal(isAuth, true, 'Core Admin must have global access');
    });

    it('isParticipant returns false for staff with revoked branch membership (Scenario 12)', async () => {
      const repo = new MessagingRepository(createMockPrisma());
      const revokedContext = {
        id: staffBranchA,
        vendorId: vendorId1,
        role: 'VENDOR_STAFF',
        vendorScopes: [
          { vendorId: vendorId1, isAllBranches: false, branchIds: [] }, // empty = no permitted branches
        ],
      };
      const isAuth = await repo.isParticipant(convBranchAId, staffBranchA, vendorId1, revokedContext);
      assert.equal(isAuth, false, 'Revoked staff must be denied access to branch conversations');
    });

    it('isParticipant returns false for leaky participant: staff listed in participants of other branch (Scenario 13)', async () => {
      // Branch B conversation with staffBranchA mistakenly/maliciously inserted into participants
      const leakyConv = {
        ...mockConversations[1], // convBranchB
        participants: [
          { userId: customerUser, role: 'CUSTOMER', isActive: true },
          { userId: staffBranchA, role: 'VENDOR_STAFF', isActive: true },
        ],
      };
      const leakyPrisma = {
        vendorConversation: {
          findUnique: async () => leakyConv,
        },
      };
      const repo = new MessagingRepository(leakyPrisma);
      // staffBranchA only has branchA in vendorScopes
      const isAuth = await repo.isParticipant(convBranchBId, staffBranchA, vendorId1, contextBranchA);
      assert.equal(isAuth, false, 'Presence in participants table must NEVER bypass branch scope authorization');
    });
  });

  describe('2. Service-Level Access Control & Message Flow', () => {
    it('Branch A staff can retrieve messages for Branch A conversation', async () => {
      const service = new MessagingService({ prisma: createMockPrisma() });
      const res = await service.getMessages(convBranchAId, {}, contextBranchA);
      assert.ok(res.conversation);
      assert.equal(res.conversation.id, convBranchAId);
    });

    it('Branch A staff is denied (403) from retrieving messages for Branch B conversation', async () => {
      const service = new MessagingService({ prisma: createMockPrisma() });
      await assert.rejects(
        async () => {
          await service.getMessages(convBranchBId, {}, contextBranchA);
        },
        {
          statusCode: 403,
          message: /Forbidden: You are not an authorized participant/,
        }
      );
    });

    it('Branch A staff is denied (403) from sending messages in Branch B conversation', async () => {
      const service = new MessagingService({ prisma: createMockPrisma() });
      await assert.rejects(
        async () => {
          await service.sendMessage(convBranchBId, { messageText: 'Unauthorized message' }, contextBranchA);
        },
        {
          statusCode: 403,
          message: /Forbidden: You are not authorized to send messages/,
        }
      );
    });

    it('Branch A staff listing conversations only sees Branch A conversations', async () => {
      const service = new MessagingService({ prisma: createMockPrisma() });
      const res = await service.listConversations({}, contextBranchA);
      assert.ok(res.items);
      assert.equal(res.items.length, 1);
      assert.equal(res.items[0].id, convBranchAId);
    });

    it('Vendor Owner listing conversations sees both Branch A and Branch B conversations', async () => {
      const service = new MessagingService({ prisma: createMockPrisma() });
      const res = await service.listConversations({}, contextVendorOwner);
      assert.ok(res.items);
      assert.equal(res.items.length, 2);
    });

    it('Other customer is denied (403) from accessing another customer conversation (Scenario 9)', async () => {
      const service = new MessagingService({ prisma: createMockPrisma() });
      await assert.rejects(
        async () => {
          await service.getMessages(convBranchAId, {}, contextOtherCustomer);
        },
        {
          statusCode: 403,
          message: /Forbidden: You are not an authorized participant/,
        }
      );
    });

    it('Foreign vendor staff is denied (403) from accessing conversation (Scenario 10)', async () => {
      const service = new MessagingService({ prisma: createMockPrisma() });
      await assert.rejects(
        async () => {
          await service.getMessages(convBranchAId, {}, contextForeignStaff);
        },
        {
          statusCode: 403,
          message: /Forbidden: You are not an authorized participant/,
        }
      );
    });
  });

  describe('3. SSE Real-Time Stream Subscription Authorization', () => {
    it('Branch A staff can subscribe to SSE stream for Branch A conversation', async () => {
      let registered = false;
      const mockSSE = {
        registerConversationClient: ({ conversationId }) => {
          if (conversationId === convBranchAId) registered = true;
          return 'mock-client-id';
        },
      };
      const service = new MessagingService({ prisma: createMockPrisma(), sse: mockSSE });
      const res = await service.subscribeConversationStream(convBranchAId, {}, {}, contextBranchA);
      assert.equal(registered, true);
      assert.equal(res, 'mock-client-id');
    });

    it('Branch A staff is rejected (403) when attempting to subscribe to Branch B SSE stream', async () => {
      const mockSSE = {
        registerConversationClient: () => 'mock-client-id',
      };
      const service = new MessagingService({ prisma: createMockPrisma(), sse: mockSSE });
      await assert.rejects(
        async () => {
          await service.subscribeConversationStream(convBranchBId, {}, {}, contextBranchA);
        },
        {
          statusCode: 403,
          message: /Forbidden: Access denied to conversation stream/,
        }
      );
    });

    it('SSE delivery rejects cross-branch event leakage to Branch A client for Branch B message (Scenario 8)', () => {
      const { sseManager } = require('../src/infrastructure/realtime/sseManager');
      let messageDelivered = false;

      const mockRes = {
        write: (data) => {
          if (data && data.includes('Secret message')) messageDelivered = true;
        },
      };

      // Register a mock client on conversation convBranchBId, but restricted to Branch A
      const clientId = 'test-client-branch-a';
      if (!sseManager.conversationClients.has(convBranchBId)) {
        sseManager.conversationClients.set(convBranchBId, new Set());
      }
      const clientEntry = {
        id: clientId,
        res: mockRes,
        userId: staffBranchA,
        vendorId: vendorId1,
        isAllBranches: false,
        authorizedBranchIds: [branchA], // only branch A
      };
      sseManager.conversationClients.get(convBranchBId).add(clientEntry);

      // Broadcast an event for Branch B
      sseManager._deliverLocally({
        targetType: 'CONVERSATION',
        targetId: convBranchBId,
        branchId: branchB, // belongs to branch B
        eventName: 'message.created',
        data: { message: 'Secret message for Branch B' },
        eventId: 'msg-b-1',
      });

      assert.equal(messageDelivered, false, 'Client authorized only for Branch A must NOT receive Branch B event');

      // Cleanup
      sseManager.conversationClients.get(convBranchBId).delete(clientEntry);
    });
  });
});

