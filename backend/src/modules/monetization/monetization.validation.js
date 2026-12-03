// =========================================================================
// ONE KEEP — Monetization (Leads & Advertising) Zod Validation Schemas (MOD-11)
// =========================================================================

const { z } = require('zod');

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const uuidSchema = z.string().regex(uuidRegex, 'Invalid UUID format');

// --- LEADS SCHEMAS ---
const createLeadSchema = z.object({
  vendorId: uuidSchema,
  branchId: uuidSchema.optional().nullable(),
  serviceOfferingId: uuidSchema.optional().nullable(),
  customerId: uuidSchema.optional(),
  customerName: z.string().min(2).max(100),
  customerPhone: z.string().min(10).max(20),
  customerEmail: z.string().email().optional().nullable(),
  inquiryDetails: z.string().min(5).max(2000),
  preferredDate: z.string().datetime({ offset: true }).optional().nullable(),
  leadSource: z.string().max(50).optional(),
  consentGiven: z.literal(true, {
    errorMap: () => ({ message: 'Customer consent must be explicitly granted (consentGiven: true)' }),
  }),
});

const listLeadsQuerySchema = z.object({
  vendorId: uuidSchema.optional(),
  branchId: uuidSchema.optional(),
  status: z.enum(['NEW', 'CONTACTED', 'QUOTED', 'WON', 'LOST', 'SPAM']).optional(),
  isCharged: z.enum(['true', 'false']).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  skip: z.coerce.number().int().min(0).optional(),
  take: z.coerce.number().int().min(1).max(100).optional(),
});

const updateLeadStatusSchema = z.object({
  status: z.enum(['NEW', 'CONTACTED', 'QUOTED', 'WON', 'LOST', 'SPAM']),
  notes: z.string().max(500).optional(),
});

const chargeLeadSchema = z.object({
  chargeAmount: z.union([z.string(), z.number()]).optional(),
  currency: z.string().length(3).optional(),
});

// --- ADVERTISING SCHEMAS ---
const createCampaignSchema = z.object({
  vendorId: uuidSchema.optional(),
  campaignName: z.string().min(3).max(150),
  campaignType: z.enum(['SPONSORED_LISTING', 'BANNER_AD', 'FEATURED_BRANCH']).default('SPONSORED_LISTING'),
  listingId: uuidSchema.optional().nullable(),
  targetBranchId: uuidSchema.optional().nullable(),
  targetCategoryId: uuidSchema.optional().nullable(),
  dailyBudget: z.union([z.string(), z.number()]),
  totalBudget: z.union([z.string(), z.number()]),
  startDate: z.string().datetime({ offset: true }),
  endDate: z.string().datetime({ offset: true }),
  status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED']).optional(),
});

const listCampaignsQuerySchema = z.object({
  vendorId: uuidSchema.optional(),
  status: z.enum(['DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'COMPLETED', 'BUDGET_EXHAUSTED']).optional(),
  campaignType: z.enum(['SPONSORED_LISTING', 'BANNER_AD', 'FEATURED_BRANCH']).optional(),
  skip: z.coerce.number().int().min(0).optional(),
  take: z.coerce.number().int().min(1).max(100).optional(),
});

const updateCampaignSchema = z.object({
  campaignName: z.string().min(3).max(150).optional(),
  status: z.enum(['DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'COMPLETED', 'BUDGET_EXHAUSTED']).optional(),
  dailyBudget: z.union([z.string(), z.number()]).optional(),
  totalBudget: z.union([z.string(), z.number()]).optional(),
  endDate: z.string().datetime({ offset: true }).optional(),
});

const recordAdSpendSchema = z.object({
  eventType: z.enum(['IMPRESSION', 'CLICK', 'CONVERSION']).default('IMPRESSION'),
  costAmount: z.union([z.string(), z.number()]).optional(),
  eventDate: z.string().optional(),
  visibilityPercent: z.number().min(0).max(100).optional(),
  durationMs: z.number().min(0).optional(),
  isVideo: z.boolean().optional(),
  isBot: z.boolean().optional(),
  eventId: z.string().min(1).max(150).optional(),
  clickId: z.string().min(1).max(150).optional(),
  idempotencyKey: z.string().min(1).max(150).optional(),
  vendorId: uuidSchema.optional(),
  userId: uuidSchema.optional(),
});

module.exports = {
  uuidSchema,
  createLeadSchema,
  listLeadsQuerySchema,
  updateLeadStatusSchema,
  chargeLeadSchema,
  createCampaignSchema,
  listCampaignsQuerySchema,
  updateCampaignSchema,
  recordAdSpendSchema,
};

