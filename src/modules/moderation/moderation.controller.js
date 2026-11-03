// =========================================================================
// ONE KEEP — Content Moderation Controller (MOD-12)
// =========================================================================

const ModerationService = require('../../services/ModerationService');
const {
  submitReportSchema,
  takeActionSchema,
  reportQueueQuerySchema,
} = require('./moderation.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class ModerationController {
  constructor(moderationService = null) {
    this.moderationService = moderationService || new ModerationService();

    this.submitReport = this.submitReport.bind(this);
    this.takeAction = this.takeAction.bind(this);
    this.getQueue = this.getQueue.bind(this);
  }

  /**
   * POST /api/v1/moderation/reports (API-MOD-01)
   */
  async submitReport(req, res, next) {
    try {
      const parsed = submitReportSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.moderationService.submitReport(parsed.data, req.user || {});
      return res.status(201).json(formatSuccessResponse(result, 'Report submitted successfully for review', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/moderation/actions (API-MOD-02)
   */
  async takeAction(req, res, next) {
    try {
      const parsed = takeActionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.moderationService.takeAction(parsed.data, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Moderation action executed and logged', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/moderation/reports (Admin Queue Discovery)
   */
  async getQueue(req, res, next) {
    try {
      const parsed = reportQueueQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.moderationService.getReportQueue(parsed.data, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Moderation queue retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = ModerationController;

