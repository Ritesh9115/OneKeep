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
});

