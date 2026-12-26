// =========================================================================
// ONE KEEP — Customer-Vendor Messaging Service (MOD-12)
// Transaction-linked communication channels, participant authorization,
// durable message persistence, and idempotent delivery.
// =========================================================================

const MessagingRepository = require('../repositories/MessagingRepository');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const { sseManager } = require('../infrastructure/realtime/sseManager');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

class MessagingService {
  constructor({
    messagingRepo = null,
    prisma = null,
    sse = null,
  } = {}) {
    this.prisma = prisma || getPrismaClient();
    this.messagingRepo = messagingRepo || new MessagingRepository(this.prisma);
    this.sse = sse || sseManager;
  }

  async _assertNotBlocked(customerUserId, vendorId) {
    if (!this.prisma?.userBlock?.findFirst || !customerUserId || !vendorId) {
      return;
    }
    try {
      const vendorBlock = await this.prisma.userBlock.findFirst({
        where: {
          blockerUserId: customerUserId,
          blockedVendorId: vendorId,
        },
      });
      if (vendorBlock) {
        throw new AppError(
          'You have blocked this store. Unblock them in Privacy settings to send messages.',
          403,
          ErrorCodes.FORBIDDEN
        );
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
    }
  }

  /**
   * Resolve recipient user IDs for DM inbox SSE & notification delivery.
   */
  async _resolveRecipientUserIds(conv, senderType, senderUserId) {
    try {
      if (senderType === 'VENDOR_STAFF' || senderType === 'SYSTEM') {
        return conv.customerUserId && conv.customerUserId !== senderUserId ? [conv.customerUserId] : [];
      }
      if (!this.prisma?.vendorMembership?.findMany || !conv?.vendorId) {
        return [];
      }
      const memberships = await this.prisma.vendorMembership.findMany({
        where: { vendorId: conv.vendorId, status: 'ACTIVE' },
        select: {
          userId: true,
          isAllBranches: true,
          branchScopes: {
            where: { isActive: true },
            select: { branchId: true },
          },
        },
        take: 15,
      });

      return (memberships || [])
        .filter((m) => {
          if (!m.userId || m.userId === senderUserId) return false;
          if (!conv.branchId || m.isAllBranches) return true;
          return Array.isArray(m.branchScopes) && m.branchScopes.some((bs) => bs.branchId === conv.branchId);
        })
        .map((m) => m.userId);
    } catch {
      return [];
    }
  }

  /**
   * Initiate or get an existing transaction-linked or general conversation (API-MSG-01).
   */
  async createConversation(data, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to start a conversation', 401, ErrorCodes.UNAUTHORIZED);
    }

    const customerUserId = userContext.id;
    let vendorId = data.vendorId;
    if (!vendorId) {
      throw new AppError('vendorId is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Verify vendor exists by UUID or slug
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(vendorId);
    let vendor = null;
    if (isUuid) {
      vendor = await this.prisma.vendor.findUnique({
        where: { id: vendorId },
      });
    } else {
      vendor = await this.prisma.vendor.findUnique({
        where: { slug: vendorId },
      });
      if (vendor) {
        vendorId = vendor.id;
      }
    }
    if (!vendor) {
      throw new AppError(`Vendor ${data.vendorId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    await this._assertNotBlocked(customerUserId, vendorId);

    // Verify order ownership if contextOrderId is provided
    if (data.contextOrderId) {
      const order = await this.prisma.customerOrder.findUnique({
        where: { id: data.contextOrderId },
        include: { vendorOrders: true },
      });
      if (!order) {
        throw new AppError(`Order ${data.contextOrderId} not found`, 404, ErrorCodes.NOT_FOUND);
      }
      if (order.userId !== customerUserId) {
        throw new AppError('Unauthorized: You did not place this order', 403, ErrorCodes.FORBIDDEN);
      }
      const hasVendorOrder = order.vendorOrders.some((vo) => vo.vendorId === vendorId);
      if (!hasVendorOrder) {
        throw new AppError(`Vendor ${vendorId} is not a party to order ${data.contextOrderId}`, 400, ErrorCodes.BAD_REQUEST);
      }
    }

    // Verify booking ownership if contextBookingId is provided
    if (data.contextBookingId) {
      const booking = await this.prisma.serviceBooking.findUnique({
        where: { id: data.contextBookingId },
      });
      if (!booking) {
        throw new AppError(`Booking ${data.contextBookingId} not found`, 404, ErrorCodes.NOT_FOUND);
      }
      if (booking.customerId !== customerUserId) {
        throw new AppError('Unauthorized: You did not book this appointment', 403, ErrorCodes.FORBIDDEN);
      }
      if (booking.vendorId !== vendorId) {
        throw new AppError(`Vendor mismatch: booking belongs to vendor ${booking.vendorId}, not ${vendorId}`, 400, ErrorCodes.BAD_REQUEST);
      }
    }

    let resolvedListingId = data.contextListingId || null;
    let resolvedBranchId = data.branchId || null;
    let resolvedContextType =
      data.contextType ||
      (data.contextOrderId
        ? 'ORDER_INQUIRY'
        : data.contextBookingId
        ? 'SERVICE_INQUIRY'
        : data.contextRentalBookingId
        ? 'RENTAL_INQUIRY'
        : 'GENERAL_INQUIRY');

    // Verify rental ownership if contextRentalBookingId is provided
    if (data.contextRentalBookingId) {
      const rental = await this.prisma.rentalBooking.findUnique({
        where: { id: data.contextRentalBookingId },
        include: { rentalOffering: true },
      });
      if (!rental) {
        throw new AppError(`Rental booking ${data.contextRentalBookingId} not found`, 404, ErrorCodes.NOT_FOUND);
      }
      if (rental.customerId !== customerUserId) {
        throw new AppError('Unauthorized: You did not book this rental', 403, ErrorCodes.FORBIDDEN);
      }
      if (rental.vendorId !== vendorId) {
        throw new AppError(`Vendor mismatch: rental belongs to vendor ${rental.vendorId}, not ${vendorId}`, 400, ErrorCodes.BAD_REQUEST);
      }
      resolvedContextType = 'RENTAL_INQUIRY';
      if (!resolvedListingId && rental.rentalOffering?.listingId) {
        resolvedListingId = rental.rentalOffering.listingId;
      }
      if (!resolvedBranchId && rental.branchId) {
        resolvedBranchId = rental.branchId;
      }
    }

    return this.messagingRepo.getOrCreateConversation({
      customerUserId,
      vendorId,
      branchId: resolvedBranchId,
      contextType: resolvedContextType,
      contextOrderId: data.contextOrderId || null,
      contextBookingId: data.contextBookingId || null,
      contextListingId: resolvedListingId,
    });
  }

  /**
   * Count unread conversations for the authenticated user/vendor without hydrating full conversation rows.
   */
  async getUnreadCount(query = {}, userContext = {}) {
    if (!userContext?.id) {
      throw new AppError('Authentication required to check unread messages', 401, ErrorCodes.UNAUTHORIZED);
    }

    const safeQuery = query || {};
    const rawScope = safeQuery.scope;
    const rawVendorId = safeQuery.vendorId;
    const hasVendorIdParam = rawVendorId !== undefined && rawVendorId !== null;
    const asCustomer = safeQuery.asCustomer === true || safeQuery.asCustomer === 'true';

    if (rawScope !== undefined && rawScope !== null) {
      if (typeof rawScope !== 'string' || !['customer', 'vendor', 'all'].includes(rawScope)) {
        throw new AppError('Invalid unread count scope parameter', 400, ErrorCodes.VALIDATION_ERROR);
      }
    }

    let explicitVendorId = null;
    if (hasVendorIdParam) {
      if (typeof rawVendorId !== 'string' || rawVendorId.trim().length === 0 || rawVendorId.trim().length > 128) {
        throw new AppError('Invalid vendorId query parameter', 400, ErrorCodes.VALIDATION_ERROR);
      }
      explicitVendorId = rawVendorId.trim();
    }

    if (asCustomer && (explicitVendorId || rawScope === 'vendor' || rawScope === 'all')) {
      throw new AppError('asCustomer cannot be combined with vendor scope or vendorId', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if ((rawScope === 'customer' || rawScope === 'all') && explicitVendorId) {
      throw new AppError(`vendorId cannot be combined with scope=${rawScope}`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    const resolvedScope = rawScope
      ? rawScope
      : asCustomer
      ? 'customer'
      : explicitVendorId
      ? 'vendor'
      : 'all';

    let resolvedVendorId = null;
    if (resolvedScope === 'vendor') {
      const authorizedScopes = Array.isArray(userContext.vendorScopes) ? userContext.vendorScopes : [];
      const fallbackSingleVendorId =
        authorizedScopes.length === 1 && authorizedScopes[0]?.vendorId
          ? authorizedScopes[0].vendorId
          : null;
      resolvedVendorId = explicitVendorId || userContext.vendorId || fallbackSingleVendorId || null;

      if (!resolvedVendorId) {
        throw new AppError('vendorId is required when requesting vendor unread count scope', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const isCoreAdmin =
        (Array.isArray(userContext.platformRoles) && userContext.platformRoles.includes('CORE_ADMIN')) ||
        (Array.isArray(userContext.roles) && userContext.roles.includes('CORE_ADMIN'));
      const hasVendorMembership = authorizedScopes.some((vs) => vs && vs.vendorId === resolvedVendorId);

      if (!isCoreAdmin && !hasVendorMembership) {
        throw new AppError(
          'Forbidden: You are not authorized to access unread counts for this vendor',
          403,
          ErrorCodes.FORBIDDEN
        );
      }
    }

    const unreadCount = await this.messagingRepo.getUnreadConversationCount({
      userId: userContext.id,
      vendorId: resolvedVendorId,
      scope: resolvedScope,
      userContext,
    });

    return { unreadCount };
  }

  /**
   * List conversations for the authenticated user/vendor (API-MSG-02).
   */
  async listConversations(query = {}, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to list conversations', 401, ErrorCodes.UNAUTHORIZED);
    }

    let resolvedVendorId = null;
    const resolvedScope = query.scope || (query.asCustomer ? 'customer' : null);

    if (resolvedScope === 'customer' || resolvedScope === 'all') {
      resolvedVendorId = null;
    } else if (query.vendorId) {
      resolvedVendorId = query.vendorId;
    } else if (userContext.vendorId) {
      resolvedVendorId = userContext.vendorId;
    }

    return this.messagingRepo.getUserConversations({
      userId: userContext.id,
      vendorId: resolvedVendorId,
      scope: resolvedScope,
      userContext,
      cursor: query.cursor || null,
      limit: query.limit || 20,
    });
  }

  /**
   * Retrieve messages in a conversation (API-MSG-03).
   */
  async getMessages(conversationId, query = {}, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to view messages', 401, ErrorCodes.UNAUTHORIZED);
    }

    const viewerContext = {
      viewerUserId: userContext.id,
      vendorScopes: userContext.vendorScopes || [],
    };
    const conv = await this.messagingRepo.getConversationById(conversationId, viewerContext);
    if (!conv) {
      throw new AppError(`Conversation ${conversationId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    // Participant authorization guard
    const isParticipant = await this.messagingRepo.isParticipant(
      conversationId,
      userContext.id,
      userContext.vendorId,
      userContext
    );
    const isAdmin = ['ADMIN', 'SUPER_ADMIN', 'CORE_ADMIN'].includes(userContext.role) || Boolean(userContext.isCoreAdmin);
    if (!isParticipant && !isAdmin) {
      throw new AppError('Forbidden: You are not an authorized participant in this conversation', 403, ErrorCodes.FORBIDDEN);
    }

    // Fetch messages and mark the conversation read in one step
    const isCustomer = userContext.id === conv.customerUserId;
    const [result] = await Promise.all([
      this.messagingRepo.getConversationMessages({
        conversationId,
        cursor: query.cursor || null,
        limit: query.limit || 50,
      }),
      this.messagingRepo.markConversationRead({
        conversationId,
        userId: userContext.id,
        isCustomer,
      }).catch(() => {}),
    ]);

    return {
      conversation: conv,
      ...result,
    };
  }

  /**
   * Send a message in a conversation (API-MSG-04).
   */
  async sendMessage(conversationId, data = {}, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to send messages', 401, ErrorCodes.UNAUTHORIZED);
    }

    const conv = await this.messagingRepo.getConversationById(conversationId);
    if (!conv) {
      throw new AppError(`Conversation ${conversationId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    // Participant authorization guard
    const isParticipant = await this.messagingRepo.isParticipant(
      conversationId,
      userContext.id,
      userContext.vendorId,
      userContext
    );
    const isAdmin = ['ADMIN', 'SUPER_ADMIN', 'CORE_ADMIN'].includes(userContext.role) || Boolean(userContext.isCoreAdmin);
    if (!isParticipant && !isAdmin) {
      throw new AppError('Forbidden: You are not authorized to send messages in this conversation', 403, ErrorCodes.FORBIDDEN);
    }

    await this._assertNotBlocked(conv.customerUserId, conv.vendorId);

    // Determine sender type accurately across customer and multi-vendor staff memberships
    const isConvVendorMember =
      userContext.id !== conv.customerUserId &&
      (
        (userContext.vendorId && userContext.vendorId === conv.vendorId) ||
        (Array.isArray(userContext.vendorScopes) &&
          userContext.vendorScopes.some((vs) => vs.vendorId === conv.vendorId))
      );

    let senderType = 'CUSTOMER';
    if (isConvVendorMember) {
      senderType = 'VENDOR_STAFF';
    } else if (isAdmin && userContext.id !== conv.customerUserId) {
      senderType = 'SYSTEM';
    }

    if (!data.messageText || data.messageText.trim().length === 0) {
      throw new AppError('Message text is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    try {
      const result = await this.messagingRepo.sendMessage({
        conversationId,
        senderUserId: userContext.id,
        senderType,
        messageText: data.messageText,
        mediaAssetId: data.mediaAssetId || null,
        clientMessageId: data.clientMessageId || null,
      });

      // Broadcast message.created + inbox updates + in-app notification if not a duplicate
      if (!result.isDuplicate) {
        if (this.sse) {
          await this.sse.broadcastToConversation(
            conversationId,
            'message.created',
            result.message,
            { branchId: conv.branchId }
          ).catch(() => {});
        }

        const recipients = await this._resolveRecipientUserIds(conv, senderType, userContext.id);
        const senderLabel =
          senderType === 'VENDOR_STAFF'
            ? (conv.vendor?.tradeName || conv.vendor?.name || 'Merchant')
            : (userContext.displayName || conv.customer?.displayName || 'Customer');
        const snippet = (result.message?.content || data.messageText || '').slice(0, 140);

        for (const recipientUserId of recipients) {
          if (this.sse) {
            await this.sse.broadcastToUser(recipientUserId, 'inbox.updated', {
              conversationId,
              lastMessage: result.message,
            }).catch(() => {});
          }
          if (this.prisma?.userNotification?.create) {
            const notif = await this.prisma.userNotification.create({
              data: {
                recipientUserId,
                actorUserId: userContext.id,
                vendorId: conv.vendorId || null,
                notificationType: 'NEW_MESSAGE',
                title: `New message from ${senderLabel}`,
                body: snippet,
                referenceType: 'CONVERSATION',
                referenceId: conversationId,
                actionUrl: `/messages/${conversationId}`,
              },
            }).catch(() => null);
            if (notif && this.sse) {
              await this.sse.broadcastToUser(recipientUserId, 'notification.received', notif).catch(() => {});
            }
          }
        }
      }

      return result;
    } catch (err) {
      if (err.statusCode === 409 || err.code === 'IDEMPOTENCY_CONFLICT') {
        throw new AppError(err.message, 409, ErrorCodes.CONFLICT);
      }
      throw err;
    }
  }

  /**
   * Mark messages as delivered when recipient receives them (API-MSG-07).
   */
  async markDelivered(conversationId, messageIds = [], userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to acknowledge delivery', 401, ErrorCodes.UNAUTHORIZED);
    }
    const isParticipant = await this.messagingRepo.isParticipant(
      conversationId,
      userContext.id,
      userContext.vendorId,
      userContext
    );
    if (!isParticipant) {
      throw new AppError('Forbidden: Not an authorized participant', 403, ErrorCodes.FORBIDDEN);
    }

    const result = await this.messagingRepo.markMessagesDelivered({
      conversationId,
      messageIds,
      userId: userContext.id,
    });

    if (this.sse && result.count > 0) {
      await this.sse.broadcastToConversation(
        conversationId,
        'message.delivered',
        {
          conversationId,
          messageIds,
          deliveredAt: (result.deliveredAt || new Date()).toISOString(),
          recipientUserId: userContext.id,
        }
      ).catch(() => {});
    }

    return result;
  }

  /**
   * Mark messages as read by recipient (API-MSG-08).
   */
  async markRead(conversationId, messageIds = [], userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to mark read', 401, ErrorCodes.UNAUTHORIZED);
    }
    const conv = await this.messagingRepo.getConversationById(conversationId);
    if (!conv) {
      throw new AppError(`Conversation ${conversationId} not found`, 404, ErrorCodes.NOT_FOUND);
    }
    const isParticipant = await this.messagingRepo.isParticipant(
      conversationId,
      userContext.id,
      userContext.vendorId,
      userContext
    );
    if (!isParticipant) {
      throw new AppError('Forbidden: Not an authorized participant', 403, ErrorCodes.FORBIDDEN);
    }

    const isCustomer = userContext.id === conv.customerUserId;
    const result = await this.messagingRepo.markMessagesRead({
      conversationId,
      messageIds,
      userId: userContext.id,
      isCustomer,
    });

    if (this.sse) {
      await this.sse.broadcastToConversation(
        conversationId,
        'message.read',
        {
          conversationId,
          messageIds,
          readAt: result.readAt.toISOString(),
          recipientUserId: userContext.id,
        }
      ).catch(() => {});

      await this.sse.broadcastToUser(userContext.id, 'inbox.updated', {
        conversationId,
        readAt: result.readAt.toISOString(),
      }).catch(() => {});
    }

    return result;
  }

  /**
   * Unsend a message for all participants (API-MSG-09).
   */
  async unsendMessage(conversationId, messageId, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to unsend message', 401, ErrorCodes.UNAUTHORIZED);
    }
    const isParticipant = await this.messagingRepo.isParticipant(
      conversationId,
      userContext.id,
      userContext.vendorId,
      userContext
    );
    if (!isParticipant) {
      throw new AppError('Forbidden: Not an authorized participant', 403, ErrorCodes.FORBIDDEN);
    }

    try {
      const result = await this.messagingRepo.unsendMessage({
        conversationId,
        messageId,
        userId: userContext.id,
      });

      if (this.sse) {
        await this.sse.broadcastToConversation(
          conversationId,
          'message.deleted',
          {
            conversationId,
            messageId,
            message: result,
          }
        ).catch(() => {});

        if (typeof this.messagingRepo.getConversationById === 'function') {
          const conv = await this.messagingRepo.getConversationById(conversationId).catch(() => null);
          if (conv) {
            const recipients = await this._resolveRecipientUserIds(
              conv,
              result?.senderType || 'CUSTOMER',
              userContext.id
            );
            for (const recipientUserId of recipients) {
              await this.sse.broadcastToUser(recipientUserId, 'inbox.updated', {
                conversationId,
                deletedMessageId: messageId,
              }).catch(() => {});
            }
          }
        }
      }

      return result;
    } catch (err) {
      if (err.statusCode === 403) {
        throw new AppError(err.message, 403, ErrorCodes.FORBIDDEN);
      }
      if (err.statusCode === 404) {
        throw new AppError(err.message, 404, ErrorCodes.NOT_FOUND);
      }
      throw err;
    }
  }

  /**
   * Subscribe to real-time SSE stream for a conversation.
   * Enforces participant authorization and branch isolation before streaming.
   */
  async subscribeConversationStream(conversationId, req, res, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to stream conversation', 401, ErrorCodes.UNAUTHORIZED);
    }

    const conv = await this.messagingRepo.getConversationById(conversationId);
    if (!conv) {
      throw new AppError(`Conversation ${conversationId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const isParticipant = await this.messagingRepo.isParticipant(
      conversationId,
      userContext.id,
      userContext.vendorId,
      userContext
    );
    const isAdmin = ['ADMIN', 'SUPER_ADMIN', 'CORE_ADMIN'].includes(userContext.role) || Boolean(userContext.isCoreAdmin);
    if (!isParticipant && !isAdmin) {
      throw new AppError('Forbidden: Access denied to conversation stream', 403, ErrorCodes.FORBIDDEN);
    }

    return this.sse.registerConversationClient({
      conversationId,
      req,
      res,
      userContext,
      conversationBranchId: conv.branchId,
      prisma: this.prisma,
    });
  }

  /**
   * Subscribe to real-time SSE stream for user notifications / updates.
   */
  async subscribeUserStream(req, res, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to stream user events', 401, ErrorCodes.UNAUTHORIZED);
    }

    return this.sse.registerUserClient({
      req,
      res,
      userContext,
      prisma: this.prisma,
    });
  }
}

module.exports = MessagingService;
