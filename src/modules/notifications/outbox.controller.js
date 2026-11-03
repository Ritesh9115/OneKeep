// =========================================================================
// ONE KEEP — Transactional Outbox & System Ops Controller (MOD-13)
// =========================================================================

const OutboxService = require('../../services/OutboxService');
const {
  claimOutboxEventsSchema,
  completeOutboxEventSchema,
  failOutboxEventSchema,
  replayDeadLetterSchema,
  uuidSchema,
} = require('./notifications.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class OutboxController {
  constructor(outboxService = null) {
    this.outboxService = outboxService || new OutboxService();

    this.claimEvents = this.claimEvents.bind(this);
    this.completeEvent = this.completeEvent.bind(this);
    this.failEvent = this.failEvent.bind(this);
    this.getMetrics = this.getMetrics.bind(this);
    this.replayDeadLetter = this.replayDeadLetter.bind(this);
  }

  /**
   * POST /api/v1/outbox/claim (API-NOT-08)
   * Internal Worker Machine Auth
   */
  async claimEvents(req, res, next) {
    try {
      const parsed = claimOutboxEventsSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.outboxService.claimEvents(parsed.data, req);
      return res.status(200).json(formatSuccessResponse(result, 'Outbox events claimed successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/outbox/events/:id/complete (API-NOT-09)
   * Internal Worker Machine Auth
   */
  async completeEvent(req, res, next) {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        throw new AppError('Invalid event ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = completeOutboxEventSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.outboxService.completeEvent(idParsed.data, parsed.data, req);
      return res.status(200).json(formatSuccessResponse(result, 'Outbox event completed successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/outbox/events/:id/fail (API-NOT-10)
   * Internal Worker Machine Auth
   */
  async failEvent(req, res, next) {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        throw new AppError('Invalid event ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = failOutboxEventSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.outboxService.failEvent(idParsed.data, parsed.data, req);
      return res.status(200).json(formatSuccessResponse(result, 'Outbox event failure recorded', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/outbox/metrics (API-NOT-11)
   * Core Admin Auth Only
   */
  async getMetrics(req, res, next) {
    try {
      const result = await this.outboxService.getMetrics(req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Outbox operational metrics retrieved', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/system/outbox/dead-letter/replay (API-NOT-12)
   * Core Admin Auth Only
   */
  async replayDeadLetter(req, res, next) {
    try {
      const parsed = replayDeadLetterSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.outboxService.replayDeadLetter(parsed.data, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Dead-letter events replayed to pending status', req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = OutboxController;

