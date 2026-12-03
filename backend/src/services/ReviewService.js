// =========================================================================
// ONE KEEP — Verified Reviews & Ratings Service (MOD-12)
// Enforces 1-to-1 verified purchase linking, rating bounds [1, 5],
// and official vendor response threads.
// =========================================================================

const ReviewRepository = require('../repositories/ReviewRepository');
const { CacheService } = require('../infrastructure/cache/cache.service');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

class ReviewService {
  constructor({
    reviewRepo = null,
    cacheService = null,
    prisma = null,
  } = {}) {
    this.prisma = prisma || getPrismaClient();
    this.reviewRepo = reviewRepo || new ReviewRepository(this.prisma);
    this.cacheService = cacheService || new CacheService();
  }

  /**
   * Submit a verified customer review (API-REV-01).
   */
  async createReview(data, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to submit a review', 401, ErrorCodes.UNAUTHORIZED);
    }

    const reviewerUserId = userContext.id;
    const rawRating = data.ratingValue !== undefined ? data.ratingValue : data.rating;
    const ratingValue = Number(rawRating);

    if (!Number.isInteger(ratingValue) || ratingValue < 1 || ratingValue > 5) {
      throw new AppError('Rating value must be an integer between 1 and 5', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const reviewType = (data.reviewType || 'ORDER_ITEM').toUpperCase();
    const validTypes = ['ORDER_ITEM', 'SERVICE_BOOKING', 'RENTAL_BOOKING', 'VENDOR_EXPERIENCE'];
    if (!validTypes.includes(reviewType)) {
      throw new AppError(`Invalid review type: ${data.reviewType}. Must be one of: ${validTypes.join(', ')}`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    try {
      const review = await this.reviewRepo.createVerifiedReview({
        reviewerUserId,
        vendorId: data.vendorId,
        vendorListingId: data.vendorListingId || null,
        orderItemId: data.orderItemId || null,
        serviceBookingId: data.serviceBookingId || null,
        rentalBookingId: data.rentalBookingId || null,
        reviewType,
        ratingValue,
        title: data.title || data.reviewTitle || null,
        reviewText: data.reviewText || null,
      });

      // Invalidate review cache for this listing/vendor
      if (data.vendorListingId) {
        await this.cacheService.delByPattern(`reviews:listing:${data.vendorListingId}*`).catch(() => {});
      }
      if (data.vendorId) {
        await this.cacheService.delByPattern(`reviews:vendor:${data.vendorId}*`).catch(() => {});
      }

      return review;
    } catch (err) {
      if (err.message.includes('has already reviewed') || err.message.includes('duplicate key') || err.code === 'P2002') {
        throw new AppError('You have already submitted a review for this transaction', 409, ErrorCodes.CONFLICT);
      }
      if (err.message.includes('did not purchase') || err.message.includes('is not the customer')) {
        throw new AppError(err.message, 403, ErrorCodes.FORBIDDEN);
      }
      if (
        err.message.includes('Cannot review') ||
        err.message.includes('must be DELIVERED') ||
        err.message.includes('must be PAID') ||
        err.message.includes('must be COMPLETED') ||
        err.message.includes('must be RETURNED') ||
        err.message.includes('Vendor mismatch')
      ) {
        throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
      }
      if (err.message.includes('not found')) {
        throw new AppError(err.message, 404, ErrorCodes.NOT_FOUND);
      }
      throw err;
    }
  }

  /**
   * List verified reviews for a vendor or listing (API-REV-02).
   */
  async listReviews(query = {}, userContext = {}) {
    const result = await this.reviewRepo.getReviews({
      vendorId: query.vendorId || null,
      vendorListingId: query.vendorListingId || null,
      reviewerUserId: query.reviewerUserId || null,
      rating: query.rating || null,
      status: 'PUBLISHED',
      cursor: query.cursor || null,
      limit: query.limit || 20,
    });

    let aggregate = null;
    if (query.vendorListingId || query.vendorId) {
      aggregate = await this.reviewRepo.getReviewAggregate({
        vendorListingId: query.vendorListingId || null,
        vendorId: query.vendorId || null,
      });
    }

    return {
      ...result,
      aggregate,
    };
  }

  /**
   * Get a single review by ID (API-REV-03).
   */
  async getReviewById(reviewId, userContext = {}) {
    const review = await this.reviewRepo.getReviewById(reviewId);
    if (!review) {
      throw new AppError(`Review ${reviewId} not found`, 404, ErrorCodes.NOT_FOUND);
    }
    return review;
  }

  /**
   * Post official vendor response to a review (API-REV-04).
   */
  async createReviewResponse(reviewId, data = {}, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to respond to reviews', 401, ErrorCodes.UNAUTHORIZED);
    }

    const review = await this.reviewRepo.getReviewById(reviewId);
    if (!review) {
      throw new AppError(`Review ${reviewId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    // Verify vendor staff authorization
    const hasScopedMembership =
      Array.isArray(userContext.vendorScopes) &&
      userContext.vendorScopes.some((vs) => vs.vendorId === review.vendorId);
    const isVendorStaff = userContext.vendorId === review.vendorId || hasScopedMembership;
    const isAdmin =
      Boolean(userContext.isCoreAdmin) ||
      ['CORE_ADMIN', 'ADMIN', 'SUPER_ADMIN', 'DISTRICT_ADMIN'].includes(userContext.role);
    if (!isVendorStaff && !isAdmin) {
      throw new AppError('Unauthorized: Only authorized vendor staff can respond to this review', 403, ErrorCodes.FORBIDDEN);
    }

    if (!data.responseText || data.responseText.trim().length === 0) {
      throw new AppError('Response text is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    try {
      return await this.reviewRepo.createReviewResponse({
        reviewId,
        vendorId: review.vendorId,
        responderUserId: userContext.id,
        responseText: data.responseText,
      });
    } catch (err) {
      if (err.message.includes('already has a vendor response')) {
        throw new AppError('A response has already been published for this review', 409, ErrorCodes.CONFLICT);
      }
      throw err;
    }
  }

  /**
   * Mark review as helpful.
   */
  async markHelpful(reviewId, userContext = {}) {
    const review = await this.reviewRepo.getReviewById(reviewId);
    if (!review) {
      throw new AppError(`Review ${reviewId} not found`, 404, ErrorCodes.NOT_FOUND);
    }
    return this.reviewRepo.markReviewHelpful({ reviewId });
  }
}

module.exports = ReviewService;
