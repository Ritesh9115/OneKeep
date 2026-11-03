// =========================================================================
// ONE KEEP — Verified Reviews & Ratings Validation Schemas (MOD-12)
// =========================================================================

const { z } = require('zod');

const uuidSchema = z.string().uuid({ message: 'Invalid UUID format' });

const createReviewSchema = z.object({
  vendorId: uuidSchema,
  vendorListingId: uuidSchema.optional().nullable(),
  orderItemId: uuidSchema.optional().nullable(),
  serviceBookingId: uuidSchema.optional().nullable(),
  rentalBookingId: uuidSchema.optional().nullable(),
  reviewType: z.enum(['ORDER_ITEM', 'SERVICE_BOOKING', 'RENTAL_BOOKING', 'VENDOR_EXPERIENCE']).default('ORDER_ITEM'),
  ratingValue: z.coerce.number().int().min(1, { message: 'Rating must be at least 1' }).max(5, { message: 'Rating cannot exceed 5' }),
  title: z.string().max(200, { message: 'Title cannot exceed 200 characters' }).optional().nullable(),
  reviewText: z.string().max(2000, { message: 'Review text cannot exceed 2000 characters' }).optional().nullable(),
});

const listReviewsQuerySchema = z.object({
  vendorId: uuidSchema.optional(),
  vendorListingId: uuidSchema.optional(),
  reviewerUserId: uuidSchema.optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  cursor: uuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const reviewResponseSchema = z.object({
  responseText: z.string().min(1, { message: 'Response text is required' }).max(2000, { message: 'Response cannot exceed 2000 characters' }),
});

module.exports = {
  uuidSchema,
  createReviewSchema,
  listReviewsQuerySchema,
  reviewResponseSchema,
};

