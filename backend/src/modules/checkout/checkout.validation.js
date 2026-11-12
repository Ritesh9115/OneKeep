// =========================================================================
// WYNKIE — Checkout Validation Schemas (Part 6)
// Zod schemas for checkout quotes, sessions, and atomic stock holds
// =========================================================================

const { z } = require('zod');

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidSchema = z.string().regex(uuidRegex, 'Must be a valid UUID');

const checkoutItemSchema = z.object({
  listingVariantId: uuidSchema,
  branchId: uuidSchema.optional().nullable(),
  vendorId: uuidSchema.optional().nullable(),
  quantity: z
    .union([z.number(), z.string()])
    .refine((val) => {
      const num = Number(val);
      return !isNaN(num) && num > 0;
    }, 'Quantity must be positive'),
});

const checkoutQuoteSchema = z.object({
  cartId: uuidSchema.optional().nullable(),
  items: z.array(checkoutItemSchema).optional(),
  shippingAddressId: uuidSchema.optional().nullable(),
  destinationLatitude: z.number().min(-90).max(90).optional().nullable(),
  destinationLongitude: z.number().min(-180).max(180).optional().nullable(),
  couponCode: z.string().trim().max(50).optional().nullable(),
});

const checkoutCreateSchema = z.object({
  cartId: uuidSchema.optional().nullable(),
  items: z.array(checkoutItemSchema).optional(),
  shippingAddressId: uuidSchema,
  billingAddressId: uuidSchema.optional().nullable(),
  reservationTtlMinutes: z.number().int().min(1).max(15).default(5),
  deliveryFeeAmount: z.union([z.number(), z.string()]).optional().default(0),
  discountAmount: z.union([z.number(), z.string()]).optional().default(0),
  couponCode: z.string().trim().max(50).optional().nullable(),
});

module.exports = {
  checkoutQuoteSchema,
  checkoutCreateSchema,
};

