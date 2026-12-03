// =========================================================================
// ONE KEEP — Customer-Vendor Messaging Controller (MOD-12)
// =========================================================================

const MessagingService = require('../../services/MessagingService');
const { sseTicketStore } = require('../../infrastructure/realtime/sseTicketStore');
const {
  uuidSchema,
  createConversationSchema,
  listConversationsQuerySchema,
  getMessagesQuerySchema,
  sendMessageSchema,
} = require('./messaging.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class MessagingController {
  constructor(messagingService = null) {
    this.messagingService = messagingService || new MessagingService();

    this.createConversation = this.createConversation.bind(this);
    this.getUnreadCount = this.getUnreadCount.bind(this);
    this.listConversations = this.listConversations.bind(this);
    this.getMessages = this.getMessages.bind(this);
    this.sendMessage = this.sendMessage.bind(this);
    this.markDelivered = this.markDelivered.bind(this);
    this.markRead = this.markRead.bind(this);
    this.unsendMessage = this.unsendMessage.bind(this);
    this.issueSseTicket = this.issueSseTicket.bind(this);
    this.streamConversation = this.streamConversation.bind(this);
    this.streamUserUpdates = this.streamUserUpdates.bind(this);
  }

  /**
   * POST /api/v1/messaging/conversations (API-MSG-01)
   */
  async createConversation(req, res, next) {
    try {
      const parsed = createConversationSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.messagingService.createConversation(parsed.data, req.user || {});
      const statusCode = result.isNew ? 201 : 200;
      return res.status(statusCode).json(formatSuccessResponse(result, 'Conversation ready', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/messaging/unread-count (API-MSG-02b)
   */
  async getUnreadCount(req, res, next) {
    try {
      const parsed = listConversationsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.messagingService.getUnreadCount(parsed.data, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Unread count retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/messaging/conversations (API-MSG-02)
   */
  async listConversations(req, res, next) {
    try {
      const parsed = listConversationsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.messagingService.listConversations(parsed.data, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Conversations retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/messaging/conversations/:id/messages (API-MSG-03)
   */
  async getMessages(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid conversation ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = getMessagesQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.messagingService.getMessages(req.params.id, parsed.data, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Messages retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/messaging/conversations/:id/messages (API-MSG-04)
   */
  async sendMessage(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid conversation ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = sendMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.messagingService.sendMessage(req.params.id, parsed.data, req.user || {});
      return res.status(201).json(formatSuccessResponse(result, 'Message delivered successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/messaging/conversations/:id/delivered
   */
  async markDelivered(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid conversation ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const messageIds = Array.isArray(req.body?.messageIds) ? req.body.messageIds : [];
      const result = await this.messagingService.markDelivered(req.params.id, messageIds, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Messages delivery recorded', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/messaging/conversations/:id/read
   */
  async markRead(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid conversation ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const messageIds = Array.isArray(req.body?.messageIds) ? req.body.messageIds : [];
      const result = await this.messagingService.markRead(req.params.id, messageIds, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Messages read recorded', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * DELETE /api/v1/messaging/conversations/:id/messages/:messageId
   */
  async unsendMessage(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid conversation ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const msgIdParse = uuidSchema.safeParse(req.params.messageId);
      if (!msgIdParse.success) {
        throw new AppError('Invalid message ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const result = await this.messagingService.unsendMessage(req.params.id, req.params.messageId, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Message unsent successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/messaging/sse-token (API-MSG-10)
   */
  async issueSseTicket(req, res, next) {
    try {
      const userId = req.auth?.userId || req.user?.id;
      if (!userId) {
        throw new AppError('Authentication required', 401, ErrorCodes.UNAUTHORIZED);
      }
      const ticketResult = await sseTicketStore.issueTicket({
        userId,
        sessionId: req.auth?.sessionId || null,
        aal: req.auth?.aal || 'aal1',
      });
      return res.status(200).json(formatSuccessResponse(ticketResult, 'SSE ticket issued', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/messaging/conversations/:id/stream (SSE Real-Time Channel)
   */
  async streamConversation(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid conversation ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }
      await this.messagingService.subscribeConversationStream(req.params.id, req, res, req.user || {});
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/messaging/stream (SSE User-Level Channel)
   */
  async streamUserUpdates(req, res, next) {
    try {
      await this.messagingService.subscribeUserStream(req, res, req.user || {});
    } catch (err) {
      next(err);
    }
  }
}

module.exports = MessagingController;

