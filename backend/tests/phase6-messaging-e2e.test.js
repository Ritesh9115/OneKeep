// =========================================================================
// ONE KEEP — Phase 6 Messaging, SSE Tickets & Media E2E Verification Suite
// Verifies:
// 1. Short-lived opaque SSE ticket store & query-param security isolation
// 2. Default GENERAL_INQUIRY conversation creation & UserBlock 403 gating
// 3. scope=all dual-role conversation listing + counterparty hydration
// 4. sendMessage mediaAssetId attachment, inbox.updated & notification dispatch
// 5. Validation schemas preserving scope/vendorId/mediaAssetId
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { SseTicketStore } = require('../src/infrastructure/realtime/sseTicketStore');
const MessagingService = require('../src/services/MessagingService');
const MessagingRepository = require('../src/repositories/MessagingRepository');
const MessagingController = require('../src/modules/messaging/messaging.controller');
const {
  createConversationSchema,
  listConversationsQuerySchema,
  sendMessageSchema,
} = require('../src/modules/messaging/messaging.validation');

describe('ONE KEEP — Phase 6 Messaging Stabilization', () => {
  describe('1. Ephemeral SSE Ticket Security & Store', () => {
    it('issues opaque hashed tickets (never raw JWTs) and validates within TTL', async () => {
      const store = new SseTicketStore({ redis: null, ttlSeconds: 30 });
      const issued = await store.issueTicket({
        userId: '11111111-1111-4111-8111-111111111111',
        sessionId: 'sess-abc',
        aal: 'aal2',
      });

      assert.ok(issued.ticket);
      assert.equal(issued.expiresInSeconds, 30);
      assert.equal(issued.ticket.includes('.'), false, 'Opaque ticket must not be JWT dot-delimited');

      const verified = await store.verifyTicket(issued.ticket);
      assert.ok(verified);
      assert.equal(verified.userId, '11111111-1111-4111-8111-111111111111');
      assert.equal(verified.sessionId, 'sess-abc');
      assert.equal(verified.aal, 'aal2');
    });

    it('rejects expired or malformed tickets', async () => {
      const store = new SseTicketStore({ redis: null, ttlSeconds: -1 });
      const issued = await store.issueTicket({ userId: 'usr-1' });

      assert.equal(await store.verifyTicket(issued.ticket), null);
      assert.equal(await store.verifyTicket('bad.token!'), null);
      assert.equal(await store.verifyTicket(''), null);
    });

    it('controller.issueSseTicket requires authenticated user context', async () => {
      const controller = new MessagingController({
        createConversation: async () => ({}),
      });

      let capturedErr = null;
      await controller.issueSseTicket(
        { id: 'req-1' },
        { status: () => ({ json: () => {} }) },
        (err) => {
          capturedErr = err;
        }
      );
      assert.ok(capturedErr);
      assert.equal(capturedErr.statusCode, 401);

      let jsonPayload = null;
      let statusCode = null;
      await controller.issueSseTicket(
        { id: 'req-2', auth: { userId: '22222222-2222-4222-8222-222222222222', sessionId: 's1', aal: 'aal1' } },
        {
          status: (code) => {
            statusCode = code;
            return {
              json: (body) => {
                jsonPayload = body;
              },
            };
          },
        },
        (err) => {
          throw err;
        }
      );

      assert.equal(statusCode, 200);
      assert.ok(jsonPayload.data.ticket);
      assert.equal(jsonPayload.data.expiresInSeconds, 60);
    });
  });

  describe('2. Zod Schemas Preserve Store-to-DM & Dual-Role Query Params', () => {
    it('allows createConversation without explicit contextType (defaults in service)', () => {
      const vendorId = '33333333-3333-4333-8333-333333333333';
      const parsed = createConversationSchema.parse({ vendorId, subject: 'Store inquiry' });
      assert.equal(parsed.vendorId, vendorId);
      assert.equal(parsed.contextType, undefined);
    });

    it('retains scope, vendorId, and boolean asCustomer on listConversations query', () => {
      const parsed = listConversationsQuerySchema.parse({
        scope: 'all',
        vendorId: '33333333-3333-4333-8333-333333333333',
        asCustomer: 'true',
      });
      assert.equal(parsed.scope, 'all');
      assert.equal(parsed.vendorId, '33333333-3333-4333-8333-333333333333');
      assert.equal(parsed.asCustomer, true);
    });

    it('validates mediaAssetId UUID on sendMessageSchema', () => {
      const mediaAssetId = '44444444-4444-4444-8444-444444444444';
      const parsed = sendMessageSchema.parse({
        messageText: 'Check this product photo',
        mediaAssetId,
        clientMessageId: 'msg_123',
      });
      assert.equal(parsed.mediaAssetId, mediaAssetId);
    });
  });

  describe('3. MessagingService End-to-End Flow, Blocking & Notifications', () => {
    let emittedConversationEvents;
    let emittedUserEvents;
    let notificationsCreated;
    let blockedRecord;
    let fakeConversation;

    const customerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const vendorOwnerId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const vendorId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const convId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

    function buildFakePrisma() {
      const prisma = {
        vendor: {
          findUnique: async ({ where }) =>
            where.id === vendorId
              ? { id: vendorId, tradeName: 'Sharma Electronics', slug: 'sharma-electronics', isVerified: true, verificationStatus: 'VERIFIED' }
              : null,
        },
        userBlock: {
          findFirst: async () => blockedRecord,
        },
        vendorMembership: {
          findMany: async () => [
            { userId: vendorOwnerId, isAllBranches: true, branchScopes: [] },
          ],
        },
        userNotification: {
          create: async ({ data }) => {
            const notif = { id: `notif-${notificationsCreated.length + 1}`, ...data, createdAt: new Date() };
            notificationsCreated.push(notif);
            return notif;
          },
        },
        vendorConversation: {
          findUnique: async () => fakeConversation,
          findFirst: async () => null,
          create: async ({ data }) => {
            fakeConversation = {
              id: convId,
              ...data,
              customerUnreadCount: 0,
              vendorUnreadCount: 0,
              lastMessageAt: new Date(),
              customer: { id: customerId, displayName: 'Pooja Verma', avatarMedia: null },
              vendor: {
                id: vendorId,
                tradeName: 'Sharma Electronics',
                legalName: 'Sharma Electronics Pvt Ltd',
                slug: 'sharma-electronics',
                isVerified: true,
                verificationStatus: 'VERIFIED',
                logoMedia: { s3Key: 'media/logo-sharma' },
              },
              branch: null,
              participants: [{ userId: customerId, role: 'CUSTOMER', isActive: true }],
              messages: [],
            };
            return fakeConversation;
          },
          update: async ({ data }) => {
            if (data.vendorUnreadCount?.increment) {
              fakeConversation.vendorUnreadCount += data.vendorUnreadCount.increment;
            }
            return fakeConversation;
          },
          findMany: async () => [fakeConversation],
        },
        conversationParticipant: {
          create: async () => ({ id: 'part-1' }),
        },
        conversationMessage: {
          findFirst: async () => null,
          create: async ({ data }) => ({
            id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
            ...data,
            isRead: false,
            deliveredAt: null,
            readAt: null,
            deletedAt: null,
            createdAt: new Date(),
            senderUser: { id: customerId, displayName: 'Pooja Verma', avatarMedia: { s3Key: 'media/pooja-avatar' } },
            mediaAsset: data.mediaAssetId
              ? { id: data.mediaAssetId, s3Key: 'media/chat-photo', mimeType: 'image/jpeg' }
              : null,
          }),
        },
      };
      prisma.$transaction = async (fn) => fn(prisma);
      return prisma;
    }

    beforeEach(() => {
      emittedConversationEvents = [];
      emittedUserEvents = [];
      notificationsCreated = [];
      blockedRecord = null;
      fakeConversation = null;
    });

    it('defaults to GENERAL_INQUIRY, blocks when UserBlock exists, and hydrates Store + Media + SSE notifications on send', async () => {
      const fakePrisma = buildFakePrisma();
      const fakeSse = {
        broadcastToConversation: async (cid, event, payload) => {
          emittedConversationEvents.push({ cid, event, payload });
        },
        broadcastToUser: async (uid, event, payload) => {
          emittedUserEvents.push({ uid, event, payload });
        },
      };

      const service = new MessagingService({ prisma: fakePrisma, sse: fakeSse });

      // 1. Block gate prevents creation
      blockedRecord = { id: 'blk-1', blockerUserId: customerId, blockedVendorId: vendorId };
      await assert.rejects(
        () => service.createConversation({ vendorId }, { id: customerId }),
        (err) => err.statusCode === 403
      );

      // 2. Allowed creation defaults contextType to GENERAL_INQUIRY and hydrates vendor
      blockedRecord = null;
      const created = await service.createConversation({ vendorId }, { id: customerId });
      assert.equal(created.isNew, true);
      assert.equal(created.conversation.contextType, 'GENERAL_INQUIRY');
      assert.equal(created.conversation.vendor.tradeName, 'Sharma Electronics');
      assert.ok(created.conversation.vendor.logoUrl);

      // 3. Sending message with mediaAssetId formats content, mediaUrl, broadcasts SSE & creates notification
      const mediaAssetId = '44444444-4444-4444-8444-444444444444';
      const sent = await service.sendMessage(
        convId,
        {
          messageText: 'Is this in stock?',
          mediaAssetId,
          clientMessageId: 'cid-1',
        },
        { id: customerId, displayName: 'Pooja Verma' }
      );

      assert.equal(sent.isDuplicate, false);
      assert.equal(sent.message.content, 'Is this in stock?');
      assert.ok(sent.message.mediaUrl, 'mediaUrl must be hydrated on formatted message');
      assert.ok(sent.message.senderUser.avatarUrl, 'sender avatarUrl must be hydrated');

      assert.equal(emittedConversationEvents.length, 1);
      assert.equal(emittedConversationEvents[0].event, 'message.created');

      const inboxEvent = emittedUserEvents.find((e) => e.uid === vendorOwnerId && e.event === 'inbox.updated');
      const notifEvent = emittedUserEvents.find((e) => e.uid === vendorOwnerId && e.event === 'notification.received');
      assert.ok(inboxEvent, 'Recipient vendor staff should receive inbox.updated');
      assert.ok(notifEvent, 'Recipient vendor staff should receive notification.received');
      assert.equal(notificationsCreated.length, 1);
      assert.equal(notificationsCreated[0].notificationType, 'NEW_MESSAGE');
    });

    it('listConversations with scope=all returns both customer threads and vendor threads with accurate viewerRole & unreadCount', async () => {
      const fakePrisma = buildFakePrisma();
      fakeConversation = {
        id: convId,
        customerUserId: customerId,
        vendorId,
        branchId: null,
        customerUnreadCount: 0,
        vendorUnreadCount: 3,
        lastMessageAt: new Date(),
        status: 'ACTIVE',
        customer: { id: customerId, displayName: 'Pooja Verma', avatarMedia: null },
        vendor: { id: vendorId, tradeName: 'Sharma Electronics', isVerified: true, logoMedia: null },
        branch: null,
        participants: [],
        messages: [{ id: 'm-last', messageText: 'Waiting for confirmation', createdAt: new Date() }],
      };

      const repo = new MessagingRepository(fakePrisma);
      const list = await repo.getUserConversations({
        userId: vendorOwnerId,
        scope: 'all',
        userContext: {
          id: vendorOwnerId,
          vendorScopes: [{ vendorId, isAllBranches: true, vendorRole: 'VENDOR_OWNER', branchIds: [] }],
        },
      });

      assert.equal(list.items.length, 1);
      assert.equal(list.items[0].viewerRole, 'VENDOR_STAFF');
      assert.equal(list.items[0].unreadCount, 3);
      assert.equal(list.items[0].lastMessage.content, 'Waiting for confirmation');
    });
  });
});
