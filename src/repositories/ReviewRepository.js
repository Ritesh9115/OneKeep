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
}

module.exports = ReviewRepository;

