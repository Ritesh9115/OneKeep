// =========================================================================
// WYNKIE — Coupon Validation Schemas
// =========================================================================

const { z } = require('zod');

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidSchema = z.string().regex(uuidRegex, 'Must be a valid UUID');

const validateCouponSchema = z.object({
  couponCode: z.string().trim().min(2, 'Coupon code must be at least 2 characters').max(50),
  cartId: uuidSchema.optional().nullable(),
  items: z
    .array(
      z.object({
        listingVariantId: uuidSchema,
        branchId: uuidSchema.optional().nullable(),
        quantity: z.union([z.number(), z.string()]).default(1),
      })
    )
    .optional(),
});

const claimCouponSchema = z.object({
  couponCode: z.string().trim().min(2, 'Coupon code must be at least 2 characters').max(50),
});

module.exports = {
  validateCouponSchema,
  claimCouponSchema,
};
