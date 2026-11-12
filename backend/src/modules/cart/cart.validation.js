// =========================================================================
// WYNKIE — Cart Validation Schemas (Part 6)
// Zod schemas for cart items, quantities, options, and guest-to-auth merge
// =========================================================================

const { z } = require('zod');

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidSchema = z.string().regex(uuidRegex, 'Must be a valid UUID');

const addItemSchema = z.object({
  listingVariantId: uuidSchema,
  branchId: uuidSchema.optional().nullable(),
  quantity: z
    .union([z.number(), z.string()])
    .refine((val) => {
      const num = Number(val);
      return !isNaN(num) && num > 0;
    }, 'Quantity must be a positive number')
    .default(1),
  selectedOptions: z.record(z.any()).optional().default({}),
  notes: z.string().max(500, 'Notes cannot exceed 500 characters').optional().nullable(),
});

const updateQuantitySchema = z.object({
  quantity: z
    .union([z.number(), z.string()])
    .refine((val) => {
      const num = Number(val);
      return !isNaN(num) && num >= 0;
    }, 'Quantity must be non-negative'),
  notes: z.string().max(500, 'Notes cannot exceed 500 characters').optional().nullable(),
});

const mergeConfirmSchema = z.object({
  guestToken: z.string().min(1, 'Guest cart token is required'),
  strategy: z.enum(['MERGE_COMBINE', 'KEEP_AUTHENTICATED', 'OVERWRITE_WITH_GUEST']).default('MERGE_COMBINE'),
});

const applyCartCouponSchema = z.object({
  couponCode: z.string().trim().min(2, 'Coupon code is required').max(50, 'Coupon code is too long'),
});

module.exports = {
  addItemSchema,
  updateQuantitySchema,
  mergeConfirmSchema,
  applyCartCouponSchema,
};

