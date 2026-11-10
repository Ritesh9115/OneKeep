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

  /**
   * Initiate or get an existing transaction-linked conversation (API-MSG-01).
   */
  async createConversation(data, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to start a conversation', 401, ErrorCodes.UNAUTHORIZED);
    }

    const customerUserId = userContext.id;
    const vendorId = data.vendorId;
    if (!vendorId) {
      throw new AppError('vendorId is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Verify vendor exists
    const vendor = await this.prisma.vendor.findUnique({
      where: { id: vendorId },
    });
    if (!vendor) {
      throw new AppError(`Vendor ${vendorId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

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
    let resolvedContextType = data.contextType || 'ORDER_INQUIRY';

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
   * List conversations for the authenticated user/vendor (API-MSG-02).
   */
  async listConversations(query = {}, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to list conversations', 401, ErrorCodes.UNAUTHORIZED);
    }

    let resolvedVendorId = null;
    if (query.vendorId) {
      resolvedVendorId = query.vendorId;
    } else if (query.asCustomer) {
      resolvedVendorId = null;
    } else if (userContext.vendorId) {
      resolvedVendorId = userContext.vendorId;
    }

    return this.messagingRepo.getUserConversations({
      userId: userContext.id,
      vendorId: resolvedVendorId,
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
      throw new AppError('Forbidden: You are not an authorized participant in this conversation', 403, ErrorCodes.FORBIDDEN);
    }

    // Fetch messages
    const result = await this.messagingRepo.getConversationMessages({
      conversationId,
      cursor: query.cursor || null,
      limit: query.limit || 50,
    });

    // Mark as read asynchronously
    const isCustomer = userContext.id === conv.customerUserId;
    await this.messagingRepo.markConversationRead({
      conversationId,
      userId: userContext.id,
      isCustomer,
    }).catch(() => {});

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

    // Determine sender type
    let senderType = 'CUSTOMER';
    if (userContext.vendorId && userContext.vendorId === conv.vendorId) {
      senderType = 'VENDOR_STAFF';
    } else if (isAdmin) {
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

      // Broadcast message.created via SSE if it's not a duplicate
      if (this.sse && !result.isDuplicate) {
        await this.sse.broadcastToConversation(
          conversationId,
          'message.created',
          result.message,
          { branchId: conv.branchId }
        ).catch(() => {});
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
