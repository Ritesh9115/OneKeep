// =========================================================================
// ONE KEEP — Community & Social Feed Validation Schemas (MOD-12)
// =========================================================================

const { z } = require('zod');

const uuidSchema = z.string().uuid({ message: 'Invalid UUID format' });

const createPostSchema = z.object({
  authorVendorId: uuidSchema.optional().nullable(),
  postType: z.enum([
    'STANDARD',
    'REEL_VIDEO',
    'ANNOUNCEMENT',
    'PRODUCT_SHOWCASE',
    'SHORT_VIDEO',
    'COMMUNITY_UPDATE',
    'PROMOTION',
  ]).default('STANDARD'),
  caption: z.string().max(2200, { message: 'Caption cannot exceed 2200 characters' }).optional().nullable(),
  visibility: z.enum(['PUBLIC', 'FOLLOWERS_ONLY', 'RESTRICTED', 'ARCHIVED']).default('PUBLIC'),
  mediaAssetIds: z.array(uuidSchema).max(10, { message: 'Maximum 10 media assets allowed per post' }).default([]),
  mediaUrl: z.string().max(2000).optional().nullable(),
  imageUrl: z.string().max(2000).optional().nullable(),
  image: z.string().optional().nullable(),
  mediaUrls: z.array(z.string().max(2000)).max(10).optional().default([]),
  listingTags: z.array(
    z.object({
      listingId: uuidSchema,
      xCoordinate: z.number().min(0).max(100).optional().nullable(),
      yCoordinate: z.number().min(0).max(100).optional().nullable(),
    })
  ).max(20, { message: 'Maximum 20 listing tags allowed per post' }).default([]),
});

const feedQuerySchema = z.object({
  feedType: z.enum(['TRENDING', 'FOLLOWING', 'RECENT']).default('TRENDING'),
  postType: z.enum([
    'STANDARD',
    'REEL_VIDEO',
    'ANNOUNCEMENT',
    'PRODUCT_SHOWCASE',
    'SHORT_VIDEO',
  ]).optional(),
  authorUserId: uuidSchema.optional(),
  authorVendorId: uuidSchema.optional(),
  hashtag: z.string().max(100).optional(),
  cursor: uuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  fallbackToTrending: z
    .preprocess((val) => val === true || val === 'true' || val === '1', z.boolean())
    .default(false),
});

const reactionSchema = z.object({
  reactionType: z.enum(['LIKE', 'LOVE', 'HELPFUL']).default('LIKE'),
});

const commentSchema = z.object({
  parentCommentId: uuidSchema.optional().nullable(),
  commentText: z.string().min(1, { message: 'Comment text is required' }).max(1000, { message: 'Comment cannot exceed 1000 characters' }),
});

const followSchema = z.object({
  entityType: z.enum(['USER', 'VENDOR']).default('USER'),
});

const updatePostSchema = z.object({
  caption: z.string().max(2200, { message: 'Caption cannot exceed 2200 characters' }).optional().nullable(),
  visibility: z.enum(['PUBLIC', 'FOLLOWERS_ONLY', 'RESTRICTED']).optional(),
  listingTags: z.array(
    z.object({
      listingId: uuidSchema,
      xCoordinate: z.number().min(0).max(100).optional().nullable(),
      yCoordinate: z.number().min(0).max(100).optional().nullable(),
    })
  ).max(20, { message: 'Maximum 20 listing tags allowed per post' }).optional(),
});

const blockTargetSchema = z.object({
  targetId: uuidSchema.optional(),
  targetType: z.enum(['USER', 'VENDOR']).optional(),
  blockedUserId: uuidSchema.optional().nullable(),
  blockedVendorId: uuidSchema.optional().nullable(),
  reason: z.string().max(500).optional().nullable(),
}).refine(
  (d) => Boolean(d.targetId || d.blockedUserId || d.blockedVendorId),
  { message: 'Target user or vendor ID is required' }
);

module.exports = {
  uuidSchema,
  createPostSchema,
  updatePostSchema,
  feedQuerySchema,
  reactionSchema,
  commentSchema,
  followSchema,
  blockTargetSchema,
};

