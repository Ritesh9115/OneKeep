// =========================================================================
// ONE KEEP — Customer-Vendor Messaging Repository
// Handles structured customer-to-vendor communication, conversation context,
// participant authorization, unread counts, and idempotent messaging.
// =========================================================================

const { resolveMediaAssetUrl } = require('../shared/utils/mediaUrl');

class MessagingRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  _formatConversation(c, viewerContext = null) {
    if (!c) return c;
    const customerAvatar =
      c.customer?.avatarUrl ||
      resolveMediaAssetUrl(c.customer?.avatarMedia, { preferThumbnail: true }) ||
      null;

    const customer = c.customer
      ? {
          ...c.customer,
          firstName: c.customer.firstName || c.customer.displayName?.split(' ')[0] || c.customer.displayName || 'Customer',
          lastName: c.customer.lastName || c.customer.displayName?.split(' ').slice(1).join(' ') || '',
          fullName: c.customer.fullName || c.customer.displayName || 'Customer',
          displayName: c.customer.displayName || 'Customer',
          avatarUrl: customerAvatar,
        }
      : null;

    const vendorLogo =
      c.vendor?.logoUrl ||
      resolveMediaAssetUrl(c.vendor?.logoMedia, { preferThumbnail: true }) ||
      null;

    const vendor = c.vendor
      ? {
          ...c.vendor,
          name: c.vendor.name || c.vendor.tradeName || c.vendor.legalName || 'Vendor',
          tradeName: c.vendor.tradeName || c.vendor.name || 'Vendor',
          legalName: c.vendor.legalName || c.vendor.name || 'Vendor',
          logoUrl: vendorLogo,
          avatarUrl: vendorLogo,
          isVerified: Boolean(c.vendor.isVerified || c.vendor.verificationStatus === 'VERIFIED'),
        }
      : null;

    const latestRawMsg =
      c.lastMessage ||
      (Array.isArray(c.messages) && c.messages.length > 0 ? c.messages[0] : null);
    const lastMessage = latestRawMsg ? this._formatMessage(latestRawMsg) : null;

    const viewerUserId = viewerContext?.viewerUserId || null;
    const isViewerCustomer = Boolean(viewerUserId && c.customerUserId === viewerUserId);
    const isViewerVendorStaff = Boolean(
      viewerUserId &&
      !isViewerCustomer &&
      Array.isArray(viewerContext?.vendorScopes) &&
      viewerContext.vendorScopes.some((vs) => vs.vendorId === c.vendorId)
    );

    const unreadCount = isViewerCustomer
      ? Number(c.customerUnreadCount ?? 0)
      : isViewerVendorStaff
      ? Number(c.vendorUnreadCount ?? 0)
      : Number(c.unreadCount ?? c.customerUnreadCount ?? 0);

    return {
      ...c,
      customer,
      vendor,
      lastMessage,
      unreadCount,
      viewerRole: isViewerVendorStaff ? 'VENDOR_STAFF' : 'CUSTOMER',
    };
  }

  _formatMessage(m) {
    if (!m) return m;
    const senderAvatar =
      m.senderUser?.avatarUrl ||
      resolveMediaAssetUrl(m.senderUser?.avatarMedia, { preferThumbnail: true }) ||
      null;

    const senderUser = m.senderUser
      ? {
          ...m.senderUser,
          firstName: m.senderUser.firstName || m.senderUser.displayName?.split(' ')[0] || m.senderUser.displayName || 'User',
          lastName: m.senderUser.lastName || m.senderUser.displayName?.split(' ').slice(1).join(' ') || '',
          fullName: m.senderUser.fullName || m.senderUser.displayName || 'User',
          displayName: m.senderUser.displayName || 'User',
          avatarUrl: senderAvatar,
        }
      : null;

    const isUnsent = Boolean(m.deletedAt);
    const mediaUrl = m.mediaUrl || resolveMediaAssetUrl(m.mediaAsset) || null;
    const mediaAsset = m.mediaAsset
      ? {
          ...m.mediaAsset,
          url: m.mediaAsset.url || mediaUrl,
        }
      : null;

    return {
      ...m,
      isUnsent,
      content: isUnsent ? 'This message was unsent' : m.messageText,
      senderUser,
      mediaAsset,
      mediaUrl,
    };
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
    const txResult = await this.prisma.$transaction(async (tx) => {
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
        return { isNew: false, conversationId: existing.id, raw: existing };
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

      return { isNew: true, conversationId: conversation.id, raw: conversation };
    });

    const hydrated = await this.getConversationById(txResult.conversationId, {
      viewerUserId: customerUserId,
    }).catch(() => null);

    return {
      isNew: txResult.isNew,
      conversation: hydrated || this._formatConversation(txResult.raw, { viewerUserId: customerUserId }),
    };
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

      const messageInclude = {
        senderUser: {
          select: { id: true, displayName: true, avatarMediaId: true, avatarMedia: true },
        },
        mediaAsset: true,
      };

      // Check client message idempotency
      if (clientMessageId) {
        const existingMsg = await tx.conversationMessage.findFirst({
          where: { conversationId, clientMessageId },
          include: messageInclude,
        });
        if (existingMsg) {
          if (existingMsg.messageText !== messageText.trim()) {
            const conflictErr = new Error(`Idempotency conflict: clientMessageId '${clientMessageId}' was previously submitted with different message content`);
            conflictErr.code = 'IDEMPOTENCY_CONFLICT';
            conflictErr.statusCode = 409;
            throw conflictErr;
          }
          return { isDuplicate: true, message: this._formatMessage(existingMsg) };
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
        include: messageInclude,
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

      return { isDuplicate: false, message: this._formatMessage(message) };
    });
  }

  /**
   * Mark a conversation as read by a participant.
   */
  async markConversationRead({ conversationId, userId, isCustomer = true }) {
    const now = new Date();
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
        data: { lastReadAt: now },
      });

      // Mark incoming messages as read and delivered
      await tx.conversationMessage.updateMany({
        where: {
          conversationId,
          senderUserId: { not: userId },
          isRead: false,
        },
        data: {
          isRead: true,
          readAt: now,
          deliveredAt: now,
        },
      });

      return { success: true, readAt: now };
    });
  }

  /**
   * Mark specific messages as delivered when recipient client acknowledges receipt.
   */
  async markMessagesDelivered({ conversationId, messageIds = [], userId }) {
    const now = new Date();
    const where = {
      conversationId,
      senderUserId: { not: userId },
      deliveredAt: null,
    };
    if (Array.isArray(messageIds) && messageIds.length > 0) {
      where.id = { in: messageIds };
    }

    const result = await this.prisma.conversationMessage.updateMany({
      where,
      data: { deliveredAt: now },
    });

    return { count: result.count, deliveredAt: now };
  }

  /**
   * Mark specific messages as read by recipient.
   */
  async markMessagesRead({ conversationId, messageIds = [], userId, isCustomer = true }) {
    const now = new Date();
    const where = {
      conversationId,
      senderUserId: { not: userId },
      isRead: false,
    };
    if (Array.isArray(messageIds) && messageIds.length > 0) {
      where.id = { in: messageIds };
    }

    return this.prisma.$transaction(async (tx) => {
      const updateData = isCustomer
        ? { customerUnreadCount: 0 }
        : { vendorUnreadCount: 0 };

      await tx.vendorConversation.update({
        where: { id: conversationId },
        data: updateData,
      });

      await tx.conversationParticipant.updateMany({
        where: { conversationId, userId },
        data: { lastReadAt: now },
      });

      const result = await tx.conversationMessage.updateMany({
        where,
        data: {
          isRead: true,
          readAt: now,
          deliveredAt: now,
        },
      });

      return { count: result.count, readAt: now };
    });
  }

  /**
   * Unsend a message for all participants (sender ownership enforced).
   */
  async unsendMessage({ conversationId, messageId, userId }) {
    const message = await this.prisma.conversationMessage.findUnique({
      where: { id: messageId },
    });

    if (!message || message.conversationId !== conversationId) {
      const err = new Error(`Message ${messageId} not found in conversation ${conversationId}`);
      err.statusCode = 404;
      throw err;
    }

    if (message.senderUserId !== userId) {
      const err = new Error('Unauthorized: You can only unsend your own messages');
      err.statusCode = 403;
      throw err;
    }

    const updated = await this.prisma.conversationMessage.update({
      where: { id: messageId },
      data: {
        deletedAt: new Date(),
        messageText: 'This message was unsent',
      },
      include: {
        senderUser: {
          select: { id: true, displayName: true, avatarMediaId: true, avatarMedia: true },
        },
        mediaAsset: true,
      },
    });

    return this._formatMessage(updated);
  }

  /**
   * Builds reusable tenant, branch-scope, and customer access filters for conversations.
   *
   * @private
   */
  _buildConversationAccessWhere({ userId, vendorId = null, scope = null, userContext = {} }) {
    const buildVendorScopeFilter = (targetVendorId) => {
      const isCoreAdmin = Boolean(
        userContext.isCoreAdmin ||
        userContext.roles?.includes('CORE_ADMIN') ||
        userContext.roles?.includes('SUPER_ADMIN')
      );
      const vendorScope = userContext.vendorScopes?.find((vs) => vs.vendorId === targetVendorId);

      if (!vendorScope && !isCoreAdmin) {
        return null;
      }

      const isOwnerOrGlobal = Boolean(
        isCoreAdmin ||
        vendorScope?.isAllBranches ||
        userContext.roles?.includes('VENDOR_OWNER') ||
        userContext.role === 'VENDOR_OWNER' ||
        vendorScope?.vendorRole === 'VENDOR_OWNER'
      );

      if (isOwnerOrGlobal) {
        return { vendorId: targetVendorId, status: { not: 'ARCHIVED' } };
      }
      if (vendorScope?.branchIds && vendorScope.branchIds.length > 0) {
        return {
          vendorId: targetVendorId,
          branchId: { in: vendorScope.branchIds },
          status: { not: 'ARCHIVED' },
        };
      }
      return {
        vendorId: targetVendorId,
        participants: { some: { userId, isActive: true, role: 'VENDOR_STAFF' } },
        status: { not: 'ARCHIVED' },
      };
    };

    const customerOr = [
      { customerUserId: userId },
      { participants: { some: { userId, isActive: true, role: 'CUSTOMER' } } },
    ];

    if (scope === 'all' && Array.isArray(userContext.vendorScopes) && userContext.vendorScopes.length > 0) {
      const vendorFilters = userContext.vendorScopes
        .map((vs) => buildVendorScopeFilter(vs.vendorId))
        .filter(Boolean);

      return {
        where: {
          status: { not: 'ARCHIVED' },
          OR: [...customerOr, ...vendorFilters],
        },
        customerOr,
        vendorFilters,
      };
    }

    if (vendorId) {
      const vendorWhere = buildVendorScopeFilter(vendorId);
      return {
        where: vendorWhere,
        customerOr,
        vendorFilters: vendorWhere ? [vendorWhere] : [],
      };
    }

    return {
      where: {
        status: { not: 'ARCHIVED' },
        OR: customerOr,
      },
      customerOr,
      vendorFilters: [],
    };
  }

  /**
   * Counts unread active conversations for a user (1 indexed COUNT query).
   */
  async getUnreadConversationCount({
    userId,
    vendorId = null,
    scope = 'all',
    userContext = {},
  }) {
    if (!userId) return 0;

    if (typeof this.prisma.vendorConversation?.count !== 'function') {
      const { items } = await this.getUserConversations({ userId, vendorId, scope, userContext, limit: 50 });
      return (items || []).filter((c) => Number(c.unreadCount || 0) > 0).length;
    }

    const { where, customerOr, vendorFilters } = this._buildConversationAccessWhere({
      userId,
      vendorId,
      scope,
      userContext,
    });

    if (!where) {
      return 0;
    }

    if (vendorId) {
      return this.prisma.vendorConversation.count({
        where: {
          ...where,
          customerUserId: { not: userId },
          vendorUnreadCount: { gt: 0 },
        },
      });
    }

    const customerUnreadWhere = {
      status: { not: 'ARCHIVED' },
      customerUnreadCount: { gt: 0 },
      OR: customerOr,
    };

    if (vendorFilters.length > 0) {
      return this.prisma.vendorConversation.count({
        where: {
          status: { not: 'ARCHIVED' },
          OR: [
            customerUnreadWhere,
            {
              customerUserId: { not: userId },
              vendorUnreadCount: { gt: 0 },
              OR: vendorFilters,
            },
          ],
        },
      });
    }

    return this.prisma.vendorConversation.count({ where: customerUnreadWhere });
  }

  /**
   * Retrieve list of conversations for a user or vendor (API-MSG-02).
   * Enforces strict branch-level scoping: Branch A staff cannot view Branch B conversations.
   */
  async getUserConversations({
    userId,
    vendorId = null,
    scope = null,
    userContext = {},
    cursor = null,
    limit = 20,
  }) {
    const take = Math.min(Math.max(Number(limit) || 20, 1), 50);

    const { where } = this._buildConversationAccessWhere({
      userId,
      vendorId,
      scope,
      userContext,
    });

    if (!where) {
      // User has no active membership with this vendor: return empty list immediately
      return { items: [], nextCursor: null, hasMore: false };
    }

    const conversations = await this.prisma.vendorConversation.findMany({
      where,
      take: take + 1,
      skip: cursor ? 1 : 0,
      cursor: cursor ? { id: cursor } : undefined,
      orderBy: { lastMessageAt: 'desc' },
      include: {
        customer: {
          select: { id: true, displayName: true, avatarMediaId: true, avatarMedia: true },
        },
        vendor: {
          select: {
            id: true,
            tradeName: true,
            legalName: true,
            slug: true,
            isVerified: true,
            verificationStatus: true,
            logoMediaId: true,
            logoMedia: true,
          },
        },
        branch: {
          select: { id: true, name: true },
        },
        messages: {
          where: { deletedAt: null },
          take: 1,
          orderBy: { createdAt: 'desc' },
          include: {
            mediaAsset: true,
          },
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

    const viewerContext = {
      viewerUserId: userId,
      vendorScopes: userContext.vendorScopes || [],
    };

    return {
      items: items.map((c) => this._formatConversation(c, viewerContext)),
      nextCursor,
      hasMore: Boolean(nextCursor),
    };
  }

  /**
   * Retrieve a conversation by ID (API-MSG-01 / internal check).
   */
  async getConversationById(conversationId, viewerContext = null) {
    const conversation = await this.prisma.vendorConversation.findUnique({
      where: { id: conversationId },
      include: {
        customer: {
          select: { id: true, displayName: true, avatarMediaId: true, avatarMedia: true },
        },
        vendor: {
          select: {
            id: true,
            tradeName: true,
            legalName: true,
            slug: true,
            isVerified: true,
            verificationStatus: true,
            logoMediaId: true,
            logoMedia: true,
          },
        },
        branch: {
          select: { id: true, name: true },
        },
        participants: true,
      },
    });

    return this._formatConversation(conversation, viewerContext);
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
      },
      take: take + 1,
      skip: cursor ? 1 : 0,
      cursor: cursor ? { id: cursor } : undefined,
      orderBy: { createdAt: 'asc' },
      include: {
        senderUser: {
          select: { id: true, displayName: true, avatarMediaId: true, avatarMedia: true },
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
      items: items.map((m) => this._formatMessage(m)),
      nextCursor,
      hasMore: Boolean(nextCursor),
    };
  }

  /**
   * Verify whether a user is an authorized participant in a conversation.
   * Enforces branch-level scoping: staff assigned to Branch A cannot access Branch B conversations.
   */
  async isParticipant(conversationId, userId, vendorId = null, userContext = {}) {
    const conv = await this.prisma.vendorConversation.findUnique({
      where: { id: conversationId },
      include: { participants: true },
    });

    if (!conv) return false;

    // 1. Platform / Core Administrator
    const isCoreAdmin = Boolean(
      userContext.isCoreAdmin ||
      userContext.roles?.includes('CORE_ADMIN') ||
      userContext.roles?.includes('SUPER_ADMIN')
    );
    if (isCoreAdmin) return true;

    // 2. Customer who initiated or participates in the conversation
    if (conv.customerUserId === userId) return true;
    const isCustomerParticipant = conv.participants.some(
      (p) => p.userId === userId && p.role === 'CUSTOMER' && p.isActive
    );
    if (isCustomerParticipant) return true;

    // 3. Vendor Staff Member Authorization
    // Determine vendor scope for this specific conversation's vendor
    const resolvedVendorScopes = userContext.vendorScopes || [];
    const matchingScope = resolvedVendorScopes.find((vs) => vs.vendorId === conv.vendorId);

    // If caller has no membership in this conversation's vendor, deny vendor staff access
    if (!matchingScope) {
      return false;
    }

    const isOwnerOrGlobal = Boolean(
      matchingScope.isAllBranches ||
      userContext.roles?.includes('VENDOR_OWNER') ||
      userContext.role === 'VENDOR_OWNER' ||
      matchingScope.vendorRole === 'VENDOR_OWNER'
    );

    if (isOwnerOrGlobal) {
      return true;
    }

    // If conversation is linked to a specific branch:
    if (conv.branchId) {
      if (matchingScope.branchIds && matchingScope.branchIds.includes(conv.branchId)) {
        return true;
      }
      // Staff without this branch clearance is strictly DENIED,
      // EVEN IF they were mistakenly inserted into the participants table!
      return false;
    }

    // Conversation has no branchId (unassigned / global vendor inquiry):
    // Only staff explicitly assigned as an active vendor staff participant can access
    return conv.participants.some((p) => p.userId === userId && p.role === 'VENDOR_STAFF' && p.isActive);
  }
}

module.exports = MessagingRepository;

