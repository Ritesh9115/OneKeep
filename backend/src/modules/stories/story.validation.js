// =========================================================================
// ONE KEEP — Story Validation Schemas (Zod)
// =========================================================================

const { z } = require('zod');

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidSchema = z.string().regex(uuidRegex, 'Must be a valid UUID');

const createStorySchema = z.object({
  mediaUrl: z.string().url('mediaUrl must be a valid URL').max(1000),
  mediaAssetId: uuidSchema.optional().nullable(),
  authorVendorId: uuidSchema.optional().nullable(),
  mediaType: z.enum(['IMAGE', 'VIDEO']).default('IMAGE'),
  caption: z.string().max(500, 'Caption cannot exceed 500 characters').optional().nullable(),
  category: z.string().max(50).optional().default('general'),
  visibility: z.enum(['PUBLIC', 'PRIVATE', 'FOLLOWERS_ONLY']).default('PUBLIC'),
  durationHours: z.number().int().min(1).max(72).default(24),
});

const listStoriesQuerySchema = z.object({
  limit: z.preprocess((val) => (val ? parseInt(val, 10) : 30), z.number().int().min(1).max(100)),
  offset: z.preprocess((val) => (val ? parseInt(val, 10) : 0), z.number().int().min(0)),
  vendorId: uuidSchema.optional().nullable(),
  userId: uuidSchema.optional().nullable(),
  category: z.string().max(50).optional(),
});

module.exports = {
  createStorySchema,
  listStoriesQuerySchema,
  uuidSchema,
};

