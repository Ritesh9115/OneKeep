// =========================================================================
// ONE KEEP — Moderation Validation Schemas (MOD-12)
// =========================================================================

const { z } = require('zod');

const uuidSchema = z.string().uuid();

const submitReportSchema = z.object({
  targetType: z.enum([
    'SOCIAL_POST',
    'POST_COMMENT',
    'PRODUCT_REVIEW',
    'USER_PROFILE',
    'VENDOR_PROFILE',
    'CONVERSATION_MESSAGE',
  ]),
  targetId: z.string().uuid(),
  reasonCategory: z.enum([
    'SPAM',
    'HARASSMENT',
    'HATE_SPEECH',
    'FRAUD',
    'INAPPROPRIATE_CONTENT',
    'COUNTERFEIT',
    'OTHER',
  ]),
  details: z.string().max(1000).optional().nullable(),
});

const takeActionSchema = z.object({
  targetType: z.enum([
    'SOCIAL_POST',
    'POST_COMMENT',
    'PRODUCT_REVIEW',
    'USER_PROFILE',
    'VENDOR_PROFILE',
    'CONVERSATION_MESSAGE',
  ]),
  targetId: z.string().uuid(),
  actionType: z.enum([
    'CONTENT_REMOVED',
    'CONTENT_HIDDEN',
    'WARNING_ISSUED',
    'DISMISSED',
    'NO_ACTION',
  ]),
  actionNotes: z.string().min(3).max(2000),
  reportId: z.string().uuid().optional().nullable(),
});

const reportQueueQuerySchema = z.object({
  status: z.enum(['PENDING', 'ACTION_TAKEN', 'DISMISSED', 'REVIEWED']).default('PENDING'),
  targetType: z.enum([
    'SOCIAL_POST',
    'POST_COMMENT',
    'PRODUCT_REVIEW',
    'USER_PROFILE',
    'VENDOR_PROFILE',
    'CONVERSATION_MESSAGE',
  ]).optional().nullable(),
  skip: z.coerce.number().int().min(0).default(0),
  take: z.coerce.number().int().min(1).max(100).default(20),
});

module.exports = {
  uuidSchema,
  submitReportSchema,
  takeActionSchema,
  reportQueueQuerySchema,
};

