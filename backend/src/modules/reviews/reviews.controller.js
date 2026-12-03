// =========================================================================
// ONE KEEP — Verified Reviews & Ratings Controller (MOD-12)
// =========================================================================

const ReviewService = require('../../services/ReviewService');
const {
  uuidSchema,
  createReviewSchema,
  listReviewsQuerySchema,
  reviewResponseSchema,
} = require('./reviews.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class ReviewController {
  constructor(reviewService = null) {
    this.reviewService = reviewService || new ReviewService();

    this.createReview = this.createReview.bind(this);
    this.listReviews = this.listReviews.bind(this);
    this.getReview = this.getReview.bind(this);
    this.createResponse = this.createResponse.bind(this);
    this.markHelpful = this.markHelpful.bind(this);
  }

  /**
   * POST /api/v1/reviews (API-REV-01)
   */
  async createReview(req, res, next) {
    try {
      const parsed = createReviewSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.reviewService.createReview(parsed.data, req.user || {});
      return res.status(201).json(formatSuccessResponse(result, 'Review submitted successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/reviews (API-REV-02)
   */
  async listReviews(req, res, next) {
    try {
      const parsed = listReviewsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.reviewService.listReviews(parsed.data, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Reviews retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/reviews/:id (API-REV-03)
   */
  async getReview(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid review ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const result = await this.reviewService.getReviewById(req.params.id, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Review retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/reviews/:id/responses (API-REV-04)
   */
  async createResponse(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid review ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = reviewResponseSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const responderContext = {
        ...(req.user || {}),
        id: req.auth?.userId || req.user?.id,
        vendorId: req.vendorScopeId || req.user?.vendorId || null,
        vendorScopes: req.auth?.vendorScopes || req.user?.vendorScopes || [],
        isCoreAdmin: Boolean(req.auth?.isCoreAdmin || req.user?.isCoreAdmin),
        role: req.auth?.isCoreAdmin
          ? 'CORE_ADMIN'
          : (req.vendorScope?.vendorRole || req.user?.role),
      };

      const result = await this.reviewService.createReviewResponse(req.params.id, parsed.data, responderContext);
      return res.status(201).json(formatSuccessResponse(result, 'Response published successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/reviews/:id/helpful
   */
  async markHelpful(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid review ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const result = await this.reviewService.markHelpful(req.params.id, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Review marked as helpful', req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = ReviewController;

