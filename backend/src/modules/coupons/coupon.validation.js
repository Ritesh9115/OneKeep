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

const createVendorCouponSchema = z
  .object({
    code: z.string().trim().min(2).max(50),
    name: z.string().trim().min(2).max(150),
    description: z.string().max(1000).optional().nullable(),
    discountType: z.enum(['FIXED_AMOUNT', 'PERCENTAGE']),
    fixedAmountPaise: z.number().int().positive().optional().nullable(),
    percentageBasisPoints: z.number().int().positive().max(10000).optional().nullable(),
    maxDiscountPaise: z.number().int().positive(),
    minEligibleSubtotalPaise: z.number().int().nonnegative().default(0),
    maxRedemptions: z.number().int().positive().optional().nullable(),
    perCustomerLimit: z.number().int().positive().default(1),
    customerCohort: z.enum(['ALL', 'NEW_CUSTOMERS', 'NEW_TO_STORE']).default('ALL'),
    eligibleCategoryIds: z.array(uuidSchema).optional().default([]),
    eligibleListingIds: z.array(uuidSchema).optional().default([]),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED']).default('ACTIVE'),
    fundingSource: z.string().optional(),
  })
  .refine(
    (d) =>
      (d.discountType === 'FIXED_AMOUNT' && Number(d.fixedAmountPaise) > 0) ||
      (d.discountType === 'PERCENTAGE' && Number(d.percentageBasisPoints) > 0),
    { message: 'fixedAmountPaise or percentageBasisPoints is required for the selected discountType' }
  );

const createAdminCouponSchema = z
  .object({
    code: z.string().trim().min(2).max(50),
    name: z.string().trim().min(2).max(150),
    description: z.string().max(1000).optional().nullable(),
    discountType: z.enum(['FIXED_AMOUNT', 'PERCENTAGE']),
    fixedAmountPaise: z.number().int().positive().optional().nullable(),
    percentageBasisPoints: z.number().int().positive().max(10000).optional().nullable(),
    maxDiscountPaise: z.number().int().positive(),
    minEligibleSubtotalPaise: z.number().int().nonnegative().default(0),
    totalBudgetPaise: z.number().int().positive().optional().nullable(),
    maxRedemptions: z.number().int().positive().optional().nullable(),
    perCustomerLimit: z.number().int().positive().default(1),
    customerCohort: z.enum(['ALL', 'NEW_CUSTOMERS', 'NEW_TO_STORE']).default('ALL'),
    eligibleVendorIds: z.array(uuidSchema).optional().default([]),
    eligibleCategoryIds: z.array(uuidSchema).optional().default([]),
    eligibleListingIds: z.array(uuidSchema).optional().default([]),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED']).default('ACTIVE'),
  })
  .refine(
    (d) =>
      (d.discountType === 'FIXED_AMOUNT' && Number(d.fixedAmountPaise) > 0) ||
      (d.discountType === 'PERCENTAGE' && Number(d.percentageBasisPoints) > 0),
    { message: 'fixedAmountPaise or percentageBasisPoints is required for the selected discountType' }
  );

const updateCouponStatusSchema = z.object({
  status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED', 'EXPIRED', 'SUSPENDED']),
});

module.exports = {
  validateCouponSchema,
  claimCouponSchema,
  createVendorCouponSchema,
  createAdminCouponSchema,
  updateCouponStatusSchema,
};
