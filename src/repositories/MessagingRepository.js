// =========================================================================
// ONE KEEP — Customer-Vendor Messaging Repository
// Handles structured customer-to-vendor communication, conversation context,
// participant authorization, unread counts, and idempotent messaging.
// =========================================================================

class MessagingRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Get an existing active conversation or create a new one.
   */
  async getOrCreateConversation({
    customerUserId,
    vendorId,
    branchId = null,
    contextType = 'GENERAL_INQUIRY',
    contextOrderId = null,
    contextBookingId = null,
    contextListingId = null,
  }) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Cross-tenant check if branchId is provided
      if (branchId) {
        const branch = await tx.vendorBranch.findUnique({
          where: { id: branchId },
        });
        if (!branch || branch.vendorId !== vendorId) {
          throw new Error(`Branch ${branchId} does not belong to vendor ${vendorId}`);
        }
      }

      // 2. Find existing conversation for this context
      let existing = null;
      if (contextOrderId) {
        existing = await tx.vendorConversation.findFirst({
          where: { customerUserId, vendorId, contextOrderId },
        });
      } else if (contextBookingId) {
        existing = await tx.vendorConversation.findFirst({
          where: { customerUserId, vendorId, contextBookingId },
        });
      } else if (contextType === 'RENTAL_INQUIRY' && contextListingId) {
        existing = await tx.vendorConversation.findFirst({
          where: { customerUserId, vendorId, contextType, contextListingId, status: 'ACTIVE' },
        });
      } else {
        existing = await tx.vendorConversation.findFirst({
          where: { customerUserId, vendorId, contextType, status: 'ACTIVE' },
        });
      }

      if (existing) {
        return { isNew: false, conversation: existing };
      }

      const conversationNumber = `CONV-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

      const conversation = await tx.vendorConversation.create({
        data: {
          conversationNumber,
          customerUserId,
          vendorId,
          branchId,
          contextType,
          contextOrderId,
          contextBookingId,
          contextListingId,
          status: 'ACTIVE',
        },
      });

      // Add customer as participant
      await tx.conversationParticipant.create({
        data: {
          conversationId: conversation.id,
          userId: customerUserId,
          role: 'CUSTOMER',
        },
      });

      return { isNew: true, conversation };
    });
  }

  /**
   * Send a message in a conversation.
   */
  async sendMessage({
    conversationId,
    senderUserId,
    senderType,
    messageText,
    mediaAssetId = null,
    clientMessageId = null,
  }) {
    if (!messageText || messageText.trim().length === 0) {
      throw new Error('Message text cannot be empty');
    }

    const validSenderTypes = ['CUSTOMER', 'VENDOR_STAFF', 'SYSTEM'];
    if (!validSenderTypes.includes(senderType)) {
      throw new Error(`Invalid sender type: ${senderType}. Must be one of: ${validSenderTypes.join(', ')}`);
    }

    return this.prisma.$transaction(async (tx) => {
      const conv = await tx.vendorConversation.findUnique({
        where: { id: conversationId },
      });
      if (!conv) {
        throw new Error(`Conversation ${conversationId} not found`);
      }

      if (conv.status.startsWith('BLOCKED')) {
        throw new Error(`Cannot send message: conversation is in status ${conv.status}`);
      }

      // Check client message idempotency
      if (clientMessageId) {
        const existingMsg = await tx.conversationMessage.findFirst({
          where: { conversationId, clientMessageId },
        });
        if (existingMsg) {
          if (existingMsg.messageText !== messageText.trim()) {
            const conflictErr = new Error(`Idempotency conflict: clientMessageId '${clientMessageId}' was previously submitted with different message content`);
            conflictErr.code = 'IDEMPOTENCY_CONFLICT';
            conflictErr.statusCode = 409;
            throw conflictErr;
          }
          return { isDuplicate: true, message: existingMsg };
        }
      }

      // Insert message
      const message = await tx.conversationMessage.create({
        data: {
          conversationId,
          senderUserId,
          senderType,
          messageText: messageText.trim(),
          mediaAssetId,
          clientMessageId,
        },
      });

      // Update conversation metadata & unread counters atomically
      const now = new Date();
      const updateData = {
        lastMessageAt: now,
      };

      if (senderType === 'CUSTOMER') {
        updateData.vendorUnreadCount = { increment: 1 };
      } else if (senderType === 'VENDOR_STAFF') {
        updateData.customerUnreadCount = { increment: 1 };
      }

      await tx.vendorConversation.update({
        where: { id: conversationId },
        data: updateData,
      });

      return { isDuplicate: false, message };
    });
  }

  /**
   * Mark a conversation as read by a participant.
   */
  async markConversationRead({ conversationId, userId, isCustomer = true }) {
    return this.prisma.$transaction(async (tx) => {
      const updateData = isCustomer
        ? { customerUnreadCount: 0 }
        : { vendorUnreadCount: 0 };

      await tx.vendorConversation.update({
        where: { id: conversationId },
        data: updateData,
      });

      // Update participant read timestamp
      await tx.conversationParticipant.updateMany({
        where: { conversationId, userId },
        data: { lastReadAt: new Date() },
      });

      return { success: true };
    });
  }

  /**
   * Retrieve list of conversations for a user or vendor (API-MSG-02).
   */
  async getUserConversations({
    userId,
    vendorId = null,
    cursor = null,
    limit = 20,
  }) {
    const take = Math.min(Math.max(Number(limit) || 20, 1), 50);

    const where = {
      status: { not: 'ARCHIVED' },
      OR: [
        { customerUserId: userId },
        { participants: { some: { userId, isActive: true } } },
      ],
    };

    if (vendorId) {
      where.OR.push({ vendorId });
    }

    const conversations = await this.prisma.vendorConversation.findMany({
      where,
      take: take + 1,
      skip: cursor ? 1 : 0,
      cursor: cursor ? { id: cursor } : undefined,
      orderBy: { lastMessageAt: 'desc' },
      include: {
        customer: {
          select: { id: true, firstName: true, lastName: true, avatarUrl: true },
        },
        vendor: {
          select: { id: true, name: true, logoUrl: true },
        },
        branch: {
          select: { id: true, name: true },
        },
        messages: {
          take: 1,
          orderBy: { createdAt: 'desc' },
        },
        participants: true,
      },
    });

    let nextCursor = null;
    let items = conversations;
    if (conversations.length > take) {
      nextCursor = conversations[take].id;
      items = conversations.slice(0, take);
    }

    return {
      items,
      nextCursor,
      hasMore: Boolean(nextCursor),
    };
  }

  /**
   * Retrieve a conversation by ID (API-MSG-01 / internal check).
   */
  async getConversationById(conversationId) {
    return this.prisma.vendorConversation.findUnique({
      where: { id: conversationId },
      include: {
        customer: {
          select: { id: true, firstName: true, lastName: true, avatarUrl: true },
        },
        vendor: {
          select: { id: true, name: true, logoUrl: true },
        },
        branch: {
          select: { id: true, name: true },
        },
        participants: true,
      },
    });
  }

  /**
   * Retrieve messages in a conversation (API-MSG-03).
   */
  async getConversationMessages({
    conversationId,
    cursor = null,
    limit = 50,
  }) {
    const take = Math.min(Math.max(Number(limit) || 50, 1), 100);

    const messages = await this.prisma.conversationMessage.findMany({
      where: {
        conversationId,
        deletedAt: null,
      },
      take: take + 1,
      skip: cursor ? 1 : 0,
      cursor: cursor ? { id: cursor } : undefined,
      orderBy: { createdAt: 'asc' },
      include: {
        senderUser: {
          select: { id: true, firstName: true, lastName: true, avatarUrl: true },
        },
        mediaAsset: true,
      },
    });

    let nextCursor = null;
    let items = messages;
    if (messages.length > take) {
      nextCursor = messages[take].id;
      items = messages.slice(0, take);
    }

    return {
      items,
      nextCursor,
      hasMore: Boolean(nextCursor),
    };
  }

  /**
   * Verify whether a user is an authorized participant in a conversation.
   */
  async isParticipant(conversationId, userId, vendorId = null) {
    const conv = await this.prisma.vendorConversation.findUnique({
      where: { id: conversationId },
      include: { participants: true },
    });

    if (!conv) return false;

    if (conv.customerUserId === userId) return true;
    if (vendorId && conv.vendorId === vendorId) return true;

    return conv.participants.some((p) => p.userId === userId && p.isActive);
  }
}

module.exports = MessagingRepository;

