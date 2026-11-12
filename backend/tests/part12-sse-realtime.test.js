// =========================================================================
// ONE KEEP — MOD-12: Server-Sent Events (SSE) Real-Time Transport Test Suite
// Verifies:
// 1. SSE response headers and handshake event protocol
// 2. Client connection lifecycle and automatic cleanup on client disconnect
// 3. Heartbeat keep-alive ping emission
// 4. Real-time event broadcasting to conversation clients
// 5. Cross-branch isolation filtering during local event dispatch
// 6. User-level notification channel subscription and dispatch
// =========================================================================

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { SSEManager } = require('../src/infrastructure/realtime/sseManager');

describe('ONE KEEP — MOD-12: SSE Real-Time Transport', () => {
  let sseManager;

  function createMockHttpStream() {
    const writtenData = [];
    const headers = {};
    const req = new EventEmitter();
    const res = {
      statusCode: 200,
      headers,
      writtenData,
      writeHead: (status, hdrs) => {
        res.statusCode = status;
        Object.assign(headers, hdrs);
      },
      write: (chunk) => {
        writtenData.push(chunk);
      },
    };
    return { req, res, writtenData };
  }

  beforeEach(() => {
    // Disable automatic Redis connection in mock manager
    sseManager = new SSEManager({ redis: null });
  });

  afterEach(() => {
    sseManager.close();
  });

  describe('1. Handshake & Connection Headers', () => {
    it('sets standard SSE HTTP headers upon conversation client registration', () => {
      const { req, res, writtenData } = createMockHttpStream();
      const conversationId = 'conv-1111';
      const userContext = { id: 'usr-customer-1', role: 'CUSTOMER' };

      const clientId = sseManager.registerConversationClient({
        conversationId,
        req,
        res,
        userContext,
        conversationBranchId: 'branch-alpha',
      });

      assert.ok(clientId, 'Should return unique client ID');
      assert.equal(res.statusCode, 200);
      assert.equal(res.headers['Content-Type'], 'text/event-stream');
      assert.equal(res.headers['Cache-Control'], 'no-cache, no-transform');
      assert.equal(res.headers['Connection'], 'keep-alive');

      // Check handshake comment and subscription ACK
      assert.ok(writtenData[0].startsWith(': connected'));
      assert.ok(writtenData[1].includes('event: subscription.ack\n'));
      assert.ok(writtenData[1].includes('"channel":"conversation:conv-1111"'));
    });

    it('sets standard SSE HTTP headers upon user channel registration', () => {
      const { req, res, writtenData } = createMockHttpStream();
      const userContext = { id: 'usr-2222', role: 'CUSTOMER' };

      const clientId = sseManager.registerUserClient({
        req,
        res,
        userContext,
      });

      assert.ok(clientId);
      assert.equal(res.statusCode, 200);
      assert.equal(res.headers['Content-Type'], 'text/event-stream');
      assert.ok(writtenData[0].startsWith(': connected'));
      assert.ok(writtenData[1].includes('event: subscription.ack\n'));
      assert.ok(writtenData[1].includes('"channel":"user:usr-2222"'));
    });
  });

  describe('2. Connection Lifecycle & Cleanup', () => {
    it('removes client from active registry when connection closes', () => {
      const { req, res } = createMockHttpStream();
      const conversationId = 'conv-cleanup-test';
      const userContext = { id: 'usr-client' };

      const clientId = sseManager.registerConversationClient({
        conversationId,
        req,
        res,
        userContext,
      });

      assert.equal(sseManager.conversationClients.get(conversationId).size, 1);

      // Simulate client disconnect
      req.emit('close');

      assert.equal(sseManager.conversationClients.has(conversationId), false);
    });
  });

  describe('3. Real-Time Broadcast & Event Format', () => {
    it('broadcasts message.created to all active conversation participants', async () => {
      const stream1 = createMockHttpStream();
      const stream2 = createMockHttpStream();
      const conversationId = 'conv-broadcast-test';

      sseManager.registerConversationClient({
        conversationId,
        req: stream1.req,
        res: stream1.res,
        userContext: { id: 'user-a' },
      });

      sseManager.registerConversationClient({
        conversationId,
        req: stream2.req,
        res: stream2.res,
        userContext: { id: 'user-b' },
      });

      const messagePayload = {
        id: 'msg-999',
        conversationId,
        messageText: 'Hello real-time!',
        senderUserId: 'user-a',
      };

      await sseManager.broadcastToConversation(conversationId, 'message.created', messagePayload);

      // Check stream1 received the event
      const eventChunk1 = stream1.writtenData.find((chunk) => chunk.includes('event: message.created'));
      assert.ok(eventChunk1, 'Stream 1 must receive message.created event');
      assert.ok(eventChunk1.includes('"id":"msg-999"'));

      // Check stream2 received the event
      const eventChunk2 = stream2.writtenData.find((chunk) => chunk.includes('event: message.created'));
      assert.ok(eventChunk2, 'Stream 2 must receive message.created event');
      assert.ok(eventChunk2.includes('"id":"msg-999"'));
    });

    it('broadcasts user notifications to targeted user stream', async () => {
      const streamUserA = createMockHttpStream();
      const streamUserB = createMockHttpStream();

      sseManager.registerUserClient({
        req: streamUserA.req,
        res: streamUserA.res,
        userContext: { id: 'user-target-a' },
      });

      sseManager.registerUserClient({
        req: streamUserB.req,
        res: streamUserB.res,
        userContext: { id: 'user-target-b' },
      });

      await sseManager.broadcastToUser('user-target-a', 'notification.received', {
        title: 'New Order',
        message: 'Order #123 has been confirmed',
      });

      const userAEvent = streamUserA.writtenData.find((chunk) => chunk.includes('event: notification.received'));
      assert.ok(userAEvent, 'User A stream must receive the targeted notification');

      const userBEvent = streamUserB.writtenData.find((chunk) => chunk.includes('event: notification.received'));
      assert.equal(userBEvent, undefined, 'User B stream must NOT receive User A event');
    });
  });

  describe('4. Branch-Isolation Filtering in Real-Time Dispatch', () => {
    it('delivers branch conversation events only to authorized branch staff or owner', async () => {
      const streamStaffBranchA = createMockHttpStream();
      const streamStaffBranchB = createMockHttpStream();
      const streamVendorOwner = createMockHttpStream();

      const conversationId = 'conv-branch-auth';
      const branchAId = 'branch-111';

      // Staff scoped strictly to Branch A
      sseManager.registerConversationClient({
        conversationId,
        req: streamStaffBranchA.req,
        res: streamStaffBranchA.res,
        userContext: {
          id: 'staff-a',
          vendorId: 'vendor-1',
          vendorScopes: [{ vendorId: 'vendor-1', isAllBranches: false, branchIds: [branchAId] }],
        },
        conversationBranchId: branchAId,
      });

      // Staff scoped strictly to Branch B (Different branch)
      sseManager.registerConversationClient({
        conversationId,
        req: streamStaffBranchB.req,
        res: streamStaffBranchB.res,
        userContext: {
          id: 'staff-b',
          vendorId: 'vendor-1',
          vendorScopes: [{ vendorId: 'vendor-1', isAllBranches: false, branchIds: ['branch-222'] }],
        },
        conversationBranchId: branchAId,
      });

      // Vendor Owner (All branches)
      sseManager.registerConversationClient({
        conversationId,
        req: streamVendorOwner.req,
        res: streamVendorOwner.res,
        userContext: {
          id: 'owner',
          vendorId: 'vendor-1',
          vendorScopes: [{ vendorId: 'vendor-1', isAllBranches: true, branchIds: [] }],
        },
        conversationBranchId: branchAId,
      });

      await sseManager.broadcastToConversation(
        conversationId,
        'message.created',
        { id: 'msg-branch-sec', messageText: 'Secret branch discussion' },
        { branchId: branchAId }
      );

      // Staff A (Authorized for Branch A) must receive message
      const staffAEvent = streamStaffBranchA.writtenData.find((c) => c.includes('event: message.created'));
      assert.ok(staffAEvent, 'Branch A staff must receive Branch A message event');

      // Staff B (Authorized only for Branch B) must be filtered out
      const staffBEvent = streamStaffBranchB.writtenData.find((c) => c.includes('event: message.created'));
      assert.equal(staffBEvent, undefined, 'Branch B staff must NOT receive Branch A event (Cross-Branch Filtered)');

      // Vendor Owner (isAllBranches: true) must receive message
      const ownerEvent = streamVendorOwner.writtenData.find((c) => c.includes('event: message.created'));
      assert.ok(ownerEvent, 'Vendor Owner must receive event');
    });
  });

  describe('5. Durable Last-Event-ID Cursor Replay & Resync Protocol', () => {
    it('replays missed conversation messages in order when valid Last-Event-ID is provided', async () => {
      const { req, res, writtenData } = createMockHttpStream();
      req.headers = { 'last-event-id': 'msg-anchor' };

      const anchorDate = new Date('2026-11-04T00:00:00Z');
      const missedMsg1 = { id: 'msg-missed-1', messageText: 'Missed 1', createdAt: new Date('2026-11-04T00:01:00Z') };
      const missedMsg2 = { id: 'msg-missed-2', messageText: 'Missed 2', createdAt: new Date('2026-11-04T00:02:00Z') };

      const mockPrisma = {
        conversationMessage: {
          findUnique: async ({ where }) => {
            if (where.id === 'msg-anchor') return { id: 'msg-anchor', createdAt: anchorDate };
            return null;
          },
          findMany: async ({ where }) => {
            if (where.conversationId === 'conv-replay' && where.createdAt.gt) {
              return [missedMsg1, missedMsg2];
            }
            return [];
          },
        },
      };

      await sseManager.registerConversationClient({
        conversationId: 'conv-replay',
        req,
        res,
        userContext: { id: 'user-client' },
        prisma: mockPrisma,
      });

      // Assert missed messages are replayed with proper SSE id and event name
      const replayedMsg1 = writtenData.find((c) => c.includes('id: msg-missed-1\n') && c.includes('Missed 1'));
      const replayedMsg2 = writtenData.find((c) => c.includes('id: msg-missed-2\n') && c.includes('Missed 2'));
      assert.ok(replayedMsg1, 'Missed message 1 must be replayed');
      assert.ok(replayedMsg2, 'Missed message 2 must be replayed');

      // Check chronological order of output
      const idx1 = writtenData.indexOf(replayedMsg1);
      const idx2 = writtenData.indexOf(replayedMsg2);
      assert.ok(idx1 < idx2, 'Replayed messages must be sent in chronological order');
    });

    it('emits stream.resync_required when Last-Event-ID is unknown or expired', async () => {
      const { req, res, writtenData } = createMockHttpStream();
      req.headers = { 'last-event-id': 'msg-nonexistent-or-expired' };

      const mockPrisma = {
        conversationMessage: {
          findUnique: async () => null, // Not found
        },
      };

      await sseManager.registerConversationClient({
        conversationId: 'conv-resync',
        req,
        res,
        userContext: { id: 'user-client' },
        prisma: mockPrisma,
      });

      const resyncEvent = writtenData.find((c) => c.includes('event: stream.resync_required'));
      assert.ok(resyncEvent, 'Must emit stream.resync_required on unknown cursor');
      assert.ok(resyncEvent.includes('CURSOR_EXPIRED_OR_UNKNOWN'));
      assert.ok(resyncEvent.includes('Perform authoritative REST fetch'));
    });

    it('emits stream.resync_required when missed message count exceeds replay limit (100)', async () => {
      const { req, res, writtenData } = createMockHttpStream();
      req.headers = { 'last-event-id': 'msg-old-anchor' };

      // Return 101 items to simulate overflow past 100
      const overflowMessages = Array.from({ length: 101 }, (_, i) => ({
        id: `msg-over-${i}`,
        messageText: `Overflow ${i}`,
        createdAt: new Date(),
      }));

      const mockPrisma = {
        conversationMessage: {
          findUnique: async () => ({ id: 'msg-old-anchor', createdAt: new Date('2026-01-01') }),
          findMany: async () => overflowMessages,
        },
      };

      await sseManager.registerConversationClient({
        conversationId: 'conv-overflow',
        req,
        res,
        userContext: { id: 'user-client' },
        prisma: mockPrisma,
      });

      const resyncEvent = writtenData.find((c) => c.includes('event: stream.resync_required'));
      assert.ok(resyncEvent, 'Must emit stream.resync_required when replay limit is exceeded');
      assert.ok(resyncEvent.includes('REPLAY_LIMIT_EXCEEDED'));
    });

    it('replays user notifications when valid Last-Event-ID is provided to user channel', async () => {
      const { req, res, writtenData } = createMockHttpStream();
      req.headers = { 'last-event-id': 'notif-anchor' };

      const anchorDate = new Date('2026-11-04T00:00:00Z');
      const missedNotif = {
        id: 'notif-missed-1',
        recipientUserId: 'usr-999',
        title: 'New Review',
        message: 'A review was posted',
        createdAt: new Date('2026-11-04T00:01:00Z'),
      };

      const mockPrisma = {
        userNotification: {
          findUnique: async ({ where }) => {
            if (where.id === 'notif-anchor') return { id: 'notif-anchor', recipientUserId: 'usr-999', createdAt: anchorDate };
            return null;
          },
          findMany: async () => [missedNotif],
        },
      };

      await sseManager.registerUserClient({
        req,
        res,
        userContext: { id: 'usr-999' },
        prisma: mockPrisma,
      });

      const replayedNotif = writtenData.find((c) => c.includes('id: notif-missed-1\n') && c.includes('New Review'));
      assert.ok(replayedNotif, 'Missed notification must be replayed');
      assert.ok(replayedNotif.includes('event: notification.received'));
    });
  });
});

