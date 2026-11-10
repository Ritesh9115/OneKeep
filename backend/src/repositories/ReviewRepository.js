// =========================================================================
// ONE KEEP — Verified Reviews & Ratings Repository
// Handles verified transaction reviews, ratings [1-5], vendor responses,
// and cross-vertical eligibility verification.
// =========================================================================

class ReviewRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  _formatReview(r) {
    if (!r) return r;
    const reviewer = r.reviewer
      ? {
          ...r.reviewer,
          firstName: r.reviewer.firstName || r.reviewer.displayName?.split(' ')[0] || r.reviewer.displayName || 'Customer',
          displayName: r.reviewer.displayName || 'Customer',
          avatarUrl: r.reviewer.avatarUrl || null,
        }
      : null;

    const response = r.response
      ? {
          ...r.response,
          responder: r.response.responder
            ? {
                ...r.response.responder,
                firstName: r.response.responder.firstName || r.response.responder.displayName?.split(' ')[0] || r.response.responder.displayName || 'Merchant',
                displayName: r.response.responder.displayName || 'Merchant',
              }
            : null,
        }
      : null;

    return {
      ...r,
      reviewer,
      response,
    };
  }

  /**
   * Create a verified review linked to an eligible completed transaction.
   * 
   * @param {Object} params
   * @param {string} params.reviewerUserId
   * @param {string} params.vendorId
   * @param {string} [params.vendorListingId]
   * @param {string} [params.orderItemId]
   * @param {string} [params.serviceBookingId]
   * @param {string} [params.rentalBookingId]
   * @param {string} [params.reviewType='ORDER_ITEM'] - 'ORDER_ITEM' | 'SERVICE_BOOKING' | 'RENTAL_BOOKING' | 'VENDOR_EXPERIENCE'
   * @param {number} params.ratingValue - 1 to 5
   * @param {string} [params.title]
   * @param {string} [params.reviewText]
   */
  async createVerifiedReview({
    reviewerUserId,
    vendorId,
    vendorListingId = null,
    orderItemId = null,
    serviceBookingId = null,
    rentalBookingId = null,
    reviewType = 'ORDER_ITEM',
    ratingValue,
    title = null,
    reviewText = null,
  }) {
    const rating = Number(ratingValue);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new Error(`Rating value must be an integer between 1 and 5. Received: ${ratingValue}`);
    }

    const validTypes = ['ORDER_ITEM', 'SERVICE_BOOKING', 'RENTAL_BOOKING', 'VENDOR_EXPERIENCE'];
    if (!validTypes.includes(reviewType)) {
      throw new Error(`Invalid review type: ${reviewType}. Must be one of: ${validTypes.join(', ')}`);
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Verify eligibility and ownership based on review type
      let resolvedListingId = vendorListingId;

      if (reviewType === 'ORDER_ITEM') {
        if (!orderItemId) {
          throw new Error('orderItemId is required for ORDER_ITEM reviews');
        }
        const item = await tx.orderItem.findUnique({
          where: { id: orderItemId },
          include: {
            vendorOrder: {
              include: { customerOrder: true },
            },
            listingVariant: true,
          },
        });
        if (!item) {
          throw new Error(`Order item ${orderItemId} not found`);
        }
        if (item.vendorOrder.customerOrder.userId !== reviewerUserId) {
          throw new Error(`Reviewer ${reviewerUserId} did not purchase order item ${orderItemId}`);
        }
        if (item.vendorOrder.vendorId !== vendorId) {
          throw new Error(`Vendor mismatch: item belongs to vendor ${item.vendorOrder.vendorId}, not ${vendorId}`);
        }
        if (item.vendorOrder.fulfillmentStatus !== 'DELIVERED') {
          throw new Error(`Cannot review order item ${orderItemId}: order fulfillment status must be DELIVERED (current: ${item.vendorOrder.fulfillmentStatus})`);
        }
        if (item.vendorOrder.paymentStatus !== 'PAID') {
          throw new Error(`Cannot review order item ${orderItemId}: order payment status must be PAID (current: ${item.vendorOrder.paymentStatus})`);
        }
        resolvedListingId = resolvedListingId || item.listingVariant?.listingId;

        // Check for duplicate review
        const existing = await tx.verifiedReview.findFirst({
          where: { orderItemId, reviewerUserId },
        });
        if (existing) {
          throw new Error(`Reviewer has already reviewed order item ${orderItemId}`);
        }
      } else if (reviewType === 'SERVICE_BOOKING') {
        if (!serviceBookingId) {
          throw new Error('serviceBookingId is required for SERVICE_BOOKING reviews');
        }
        const booking = await tx.serviceBooking.findUnique({
          where: { id: serviceBookingId },
          include: { serviceOffering: true },
        });
        if (!booking) {
          throw new Error(`Service booking ${serviceBookingId} not found`);
        }
        if (booking.customerId !== reviewerUserId) {
          throw new Error(`Reviewer ${reviewerUserId} is not the customer for booking ${serviceBookingId}`);
        }
        if (booking.vendorId !== vendorId) {
          throw new Error(`Vendor mismatch: booking belongs to vendor ${booking.vendorId}, not ${vendorId}`);
        }
        if (booking.bookingStatus !== 'COMPLETED') {
          throw new Error(`Cannot review service booking ${serviceBookingId}: booking status must be COMPLETED (current: ${booking.bookingStatus})`);
        }
        resolvedListingId = resolvedListingId || booking.serviceOffering?.listingId;

        const existing = await tx.verifiedReview.findFirst({
          where: { serviceBookingId, reviewerUserId },
        });
        if (existing) {
          throw new Error(`Reviewer has already reviewed service booking ${serviceBookingId}`);
        }
      } else if (reviewType === 'RENTAL_BOOKING') {
        if (!rentalBookingId) {
          throw new Error('rentalBookingId is required for RENTAL_BOOKING reviews');
        }
        const rental = await tx.rentalBooking.findUnique({
          where: { id: rentalBookingId },
          include: { rentalOffering: true },
        });
        if (!rental) {
          throw new Error(`Rental booking ${rentalBookingId} not found`);
        }
        if (rental.customerId !== reviewerUserId) {
          throw new Error(`Reviewer ${reviewerUserId} is not the customer for rental ${rentalBookingId}`);
        }
        if (rental.vendorId !== vendorId) {
          throw new Error(`Vendor mismatch: rental belongs to vendor ${rental.vendorId}, not ${vendorId}`);
        }
        if (!['RETURNED', 'COMPLETED'].includes(rental.bookingStatus)) {
          throw new Error(`Cannot review rental booking ${rentalBookingId}: rental booking status must be RETURNED or COMPLETED (current: ${rental.bookingStatus})`);
        }
        resolvedListingId = resolvedListingId || rental.rentalOffering?.listingId;

        const existing = await tx.verifiedReview.findFirst({
          where: { rentalBookingId, reviewerUserId },
        });
        if (existing) {
          throw new Error(`Reviewer has already reviewed rental booking ${rentalBookingId}`);
        }
      }

      // 2. Insert verified review
      return tx.verifiedReview.create({
        data: {
          reviewerUserId,
          vendorId,
          vendorListingId: resolvedListingId,
          orderItemId,
          serviceBookingId,
          rentalBookingId,
          reviewType,
          ratingValue: rating,
          title,
          reviewText,
          status: 'PUBLISHED',
          isVerifiedPurchase: true,
          verifiedAt: new Date(),
        },
      });
    });
  }

  /**
   * Vendor responds to a published customer review.
   */
  async createReviewResponse({ reviewId, vendorId, responderUserId, responseText }) {
    if (!responseText || responseText.trim().length === 0) {
      throw new Error('Response text cannot be empty');
    }

    return this.prisma.$transaction(async (tx) => {
      const review = await tx.verifiedReview.findUnique({
        where: { id: reviewId },
      });
      if (!review) {
        throw new Error(`Review ${reviewId} not found`);
      }
      if (review.vendorId !== vendorId) {
        throw new Error(`Vendor ${vendorId} does not own the review ${reviewId}`);
      }

      const existingResponse = await tx.reviewResponse.findUnique({
        where: { reviewId },
      });
      if (existingResponse) {
        throw new Error(`Review ${reviewId} already has a vendor response`);
      }

      return tx.reviewResponse.create({
        data: {
          reviewId,
          vendorId,
          responderUserId,
          responseText: responseText.trim(),
        },
      });
    });
  }

  /**
   * Mark a review as helpful.
   */
  async markReviewHelpful({ reviewId }) {
    return this.prisma.verifiedReview.update({
      where: { id: reviewId },
      data: { helpfulCount: { increment: 1 } },
    });
  }

  /**
   * Retrieve list of verified reviews (API-REV-02).
   */
  async getReviews({
    vendorId = null,
    vendorListingId = null,
    reviewerUserId = null,
    rating = null,
    status = 'PUBLISHED',
    cursor = null,
    limit = 20,
  }) {
    const take = Math.min(Math.max(Number(limit) || 20, 1), 50);

    const where = {
      deletedAt: null,
      status: status || 'PUBLISHED',
    };

    if (vendorId) where.vendorId = vendorId;
    if (vendorListingId) where.vendorListingId = vendorListingId;
    if (reviewerUserId) where.reviewerUserId = reviewerUserId;
    if (rating) where.ratingValue = Number(rating);

    const reviews = await this.prisma.verifiedReview.findMany({
      where,
      take: take + 1,
      skip: cursor ? 1 : 0,
      cursor: cursor ? { id: cursor } : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        reviewer: {
          select: { id: true, displayName: true, avatarMediaId: true },
        },
        response: {
          include: {
            responder: {
              select: { id: true, displayName: true },
            },
          },
        },
        listing: {
          select: { id: true, title: true },
        },
      },
    });

    let nextCursor = null;
    let items = reviews;
    if (reviews.length > take) {
      nextCursor = reviews[take].id;
      items = reviews.slice(0, take);
    }

    return {
      items: items.map((r) => this._formatReview(r)),
      nextCursor,
      hasMore: Boolean(nextCursor),
    };
  }

  /**
   * Retrieve single review by ID with response (API-REV-03).
   */
  async getReviewById(reviewId) {
    const review = await this.prisma.verifiedReview.findUnique({
      where: { id: reviewId },
      include: {
        reviewer: {
          select: { id: true, displayName: true, avatarMediaId: true },
        },
        response: {
          include: {
            responder: {
              select: { id: true, displayName: true },
            },
          },
        },
        listing: {
          select: { id: true, title: true },
        },
      },
    });

    if (!review || review.deletedAt !== null || review.status === 'REMOVED') {
      return null;
    }
    return this._formatReview(review);
  }

  /**
   * Aggregate review count and average rating for a listing or vendor.
   */
  async getReviewAggregate({ vendorListingId = null, vendorId = null }) {
    const where = {
      deletedAt: null,
      status: 'PUBLISHED',
    };
    if (vendorListingId) where.vendorListingId = vendorListingId;
    if (vendorId) where.vendorId = vendorId;

    const agg = await this.prisma.verifiedReview.aggregate({
      where,
      _avg: { ratingValue: true },
      _count: { id: true },
    });

    return {
      averageRating: agg._avg.ratingValue ? Number(agg._avg.ratingValue.toFixed(2)) : 0,
      reviewCount: agg._count.id || 0,
    };
  }
}

module.exports = ReviewRepository;

