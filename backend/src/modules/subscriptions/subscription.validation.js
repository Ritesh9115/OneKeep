// =========================================================================
// ONE KEEP — Vendor Subscriptions Zod Validation Schemas (MOD-11)
// =========================================================================

const { z } = require('zod');

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const uuidSchema = z.string().regex(uuidRegex, 'Invalid UUID format');

const subscribeVendorSchema = z.object({
  planId: uuidSchema,
  billingInterval: z.enum(['MONTHLY', 'QUARTERLY', 'ANNUAL']).optional(),
  autoRenew: z.boolean().optional(),
});

const updateSubscriptionSchema = z.object({
  cancelAtPeriodEnd: z.boolean().optional(),
  status: z.enum(['TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED']).optional(),
});

const listPlansQuerySchema = z.object({
  isActive: z.enum(['true', 'false']).optional(),
  skip: z.coerce.number().int().min(0).optional(),
  take: z.coerce.number().int().min(1).max(100).optional(),
});

module.exports = {
  uuidSchema,
  subscribeVendorSchema,
  updateSubscriptionSchema,
  listPlansQuerySchema,
};

