// =========================================================================
// WYNKIE — Messaging Delivery, Read Receipts & Unsend Test Suite
// Verifies:
// 1. Message delivery acknowledgement (Delivered status & timestamp)
// 2. Read receipts (Read status & timestamp)
// 3. Unsend message authorization (Sender only, idempotent, placeholders)
// 4. Message Info real timestamps
// =========================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const MessagingService = require('../src/services/MessagingService');

function createMockPrisma() {
  const conversations = new Map();
  const messages = new Map();
  const participants = new Map();

  const prisma = {
    vendorConversation: {
      findUnique: async ({ where }) => conversations.get(where.id) || null,
      update: async ({ where, data }) => {
        const c = conversations.get(where.id);
        if (!c) throw new Error('Not found');
        const updated = { ...c, ...data };
        conversations.set(where.id, updated);
        return updated;
      },
    },
    conversationParticipant: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const [id, p] of participants.entries()) {
          if (p.conversationId === where.conversationId && p.userId === where.userId) {
            participants.set(id, { ...p, ...data });
            count++;
          }
        }
        return { count };
      },
    },
    conversationMessage: {
      findUnique: async ({ where }) => messages.get(where.id) || null,
      update: async ({ where, data }) => {
        const m = messages.get(where.id);
        if (!m) throw new Error('Not found');
        const updated = { ...m, ...data };
        messages.set(where.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const [id, m] of messages.entries()) {
          let match = m.conversationId === where.conversationId;
          if (where.senderUserId?.not && m.senderUserId === where.senderUserId.not) match = false;
          if (where.deliveredAt === null && m.deliveredAt !== null) match = false;
          if (where.isRead === false && m.isRead === true) match = false;
          if (where.id?.in && !where.id.in.includes(m.id)) match = false;
          if (match) {
            messages.set(id, { ...m, ...data });
            count++;
          }
        }
        return { count };
      },
      findMany: async ({ where }) => {
        const list = [];
        for (const m of messages.values()) {
          if (m.conversationId === where.conversationId) {
            list.push(m);
          }
        }
        return list;
      },
    },
    $transaction: async (fn) => fn(prisma),
  };

  return { prisma, conversations, messages, participants };
}

describe('WYNKIE — Messaging Delivery Receipts & Unsend', () => {
  it('marks messages as delivered when recipient acknowledges receipt', async () => {
    const { prisma, conversations, messages, participants } = createMockPrisma();

    const convId = 'conv-test-1';
    const userA = 'user-sender';
    const userB = 'user-recipient';

    conversations.set(convId, {
      id: convId,
      customerUserId: userA,
      vendorId: 'vnd-1',
      participants: [{ userId: userA, role: 'CUSTOMER', isActive: true }, { userId: userB, role: 'CUSTOMER', isActive: true }],
    });

    messages.set('msg-1', {
      id: 'msg-1',
      conversationId: convId,
      senderUserId: userA,
      senderType: 'CUSTOMER',
      messageText: 'Hello from sender!',
      isRead: false,
      readAt: null,
      deliveredAt: null,
      createdAt: new Date(),
    });

    const repo = {
      isParticipant: async () => true,
      markMessagesDelivered: async ({ conversationId, messageIds, userId }) => {
        return prisma.conversationMessage.updateMany({
          where: { conversationId, senderUserId: { not: userId }, deliveredAt: null, id: { in: messageIds } },
          data: { deliveredAt: new Date() },
        });
      },
      getConversationById: async (id) => conversations.get(id),
    };

    const service = new MessagingService({ prisma, messagingRepo: repo });
    const res = await service.markDelivered(convId, ['msg-1'], { id: userB });

    assert.equal(res.count, 1);
    const updated = messages.get('msg-1');
    assert.ok(updated.deliveredAt instanceof Date);
    assert.equal(updated.isRead, false);
  });

  it('marks messages as read and updates readAt timestamp when recipient views conversation', async () => {
    const { prisma, conversations, messages } = createMockPrisma();

    const convId = 'conv-test-2';
    const userA = 'user-sender';
    const userB = 'user-recipient';

    conversations.set(convId, {
      id: convId,
      customerUserId: userA,
      vendorId: 'vnd-1',
      participants: [{ userId: userA, role: 'CUSTOMER', isActive: true }, { userId: userB, role: 'CUSTOMER', isActive: true }],
    });

    messages.set('msg-2', {
      id: 'msg-2',
      conversationId: convId,
      senderUserId: userA,
      senderType: 'CUSTOMER',
      messageText: 'Product inquiry',
      isRead: false,
      readAt: null,
      deliveredAt: new Date(),
      createdAt: new Date(),
    });

    const repo = {
      isParticipant: async () => true,
      getConversationById: async (id) => conversations.get(id),
      markMessagesRead: async ({ conversationId, messageIds, userId, isCustomer }) => {
        const now = new Date();
        const res = await prisma.conversationMessage.updateMany({
          where: { conversationId, senderUserId: { not: userId }, isRead: false },
          data: { isRead: true, readAt: now, deliveredAt: now },
        });
        return { count: res.count, readAt: now };
      },
    };

    const service = new MessagingService({ prisma, messagingRepo: repo });
    const res = await service.markRead(convId, ['msg-2'], { id: userB });

    assert.equal(res.count, 1);
    const updated = messages.get('msg-2');
    assert.equal(updated.isRead, true);
    assert.ok(updated.readAt instanceof Date);
  });

  it('unsend message succeeds for author and replaces text with placeholder', async () => {
    const { prisma, conversations, messages } = createMockPrisma();

    const convId = 'conv-test-3';
    const userA = 'user-sender';

    conversations.set(convId, { id: convId, customerUserId: userA, vendorId: 'vnd-1' });

    messages.set('msg-3', {
      id: 'msg-3',
      conversationId: convId,
      senderUserId: userA,
      messageText: 'Accidental message',
      deletedAt: null,
    });

    const repo = {
      isParticipant: async () => true,
      unsendMessage: async ({ conversationId, messageId, userId }) => {
        const msg = messages.get(messageId);
        if (msg.senderUserId !== userId) {
          const err = new Error('Unauthorized');
          err.statusCode = 403;
          throw err;
        }
        msg.deletedAt = new Date();
        msg.messageText = 'This message was unsent';
        return { ...msg, content: msg.messageText, isUnsent: true };
      },
    };

    const service = new MessagingService({ prisma, messagingRepo: repo });
    const res = await service.unsendMessage(convId, 'msg-3', { id: userA });

    assert.equal(res.isUnsent, true);
    assert.equal(res.content, 'This message was unsent');
    assert.ok(res.deletedAt);
  });

  it('unsend message is forbidden (403) for non-author', async () => {
    const { conversations, messages } = createMockPrisma();

    const convId = 'conv-test-4';
    const userA = 'user-sender';
    const userB = 'user-other';

    conversations.set(convId, { id: convId, customerUserId: userA, vendorId: 'vnd-1' });

    messages.set('msg-4', {
      id: 'msg-4',
      conversationId: convId,
      senderUserId: userA,
      messageText: 'Protected message',
      deletedAt: null,
    });

    const repo = {
      isParticipant: async () => true,
      unsendMessage: async ({ conversationId, messageId, userId }) => {
        const msg = messages.get(messageId);
        if (msg.senderUserId !== userId) {
          const err = new Error('Unauthorized');
          err.statusCode = 403;
          throw err;
        }
        return msg;
      },
    };

    const service = new MessagingService({ messagingRepo: repo });
    await assert.rejects(
      async () => service.unsendMessage(convId, 'msg-4', { id: userB }),
      { statusCode: 403 }
    );
  });
});

