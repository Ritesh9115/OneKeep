// =========================================================================
// ONE KEEP — Social & Community Repository
// Handles social posts, media attachments, listing tags, follows, reactions,
// nested comments, hashtags, reports, and moderation actions.
// =========================================================================

class SocialCommunityRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Create a new social post with optional media attachments and product tags.
   */
  async createSocialPost({
    authorUserId,
    authorVendorId = null,
    postType = 'STANDARD',
    caption = null,
    visibility = 'PUBLIC',
    mediaAssetIds = [],
    listingTags = [],
  }) {
    const validTypes = ['STANDARD', 'REEL_VIDEO', 'ANNOUNCEMENT', 'PRODUCT_SHOWCASE'];
    if (!validTypes.includes(postType)) {
      throw new Error(`Invalid post type: ${postType}. Must be one of: ${validTypes.join(', ')}`);
    }

    const validVisibility = ['PUBLIC', 'FOLLOWERS_ONLY', 'RESTRICTED', 'ARCHIVED'];
    if (!validVisibility.includes(visibility)) {
      throw new Error(`Invalid visibility: ${visibility}. Must be one of: ${validVisibility.join(', ')}`);
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Create base post
      const post = await tx.socialPost.create({
        data: {
          authorUserId,
          authorVendorId,
          postType,
          caption,
          visibility,
          moderationStatus: 'APPROVED',
        },
      });

      // 2. Attach media assets in display order
      if (Array.isArray(mediaAssetIds) && mediaAssetIds.length > 0) {
        for (let i = 0; i < mediaAssetIds.length; i++) {
          await tx.postMedia.create({
            data: {
              postId: post.id,
              mediaAssetId: mediaAssetIds[i],
              displayOrder: i,
            },
          });
        }
      }

      // 3. Attach product listing tags
      if (Array.isArray(listingTags) && listingTags.length > 0) {
        for (const tag of listingTags) {
          await tx.postListingTag.create({
            data: {
              postId: post.id,
              listingId: tag.listingId,
              xCoordinate: tag.xCoordinate || null,
              yCoordinate: tag.yCoordinate || null,
            },
          });
        }
      }

      return tx.socialPost.findUnique({
        where: { id: post.id },
        include: {
          mediaItems: { include: { mediaAsset: true } },
          listingTags: { include: { listing: true } },
        },
      });
    });
  }

  /**
   * Follow a user or a vendor page, strictly preventing self-follow and duplicate follows.
   */
  async followEntity({ followerUserId, followingUserId = null, followingVendorId = null }) {
    if (!followingUserId && !followingVendorId) {
      throw new Error('Must specify either followingUserId or followingVendorId');
    }
    if (followingUserId && followingVendorId) {
      throw new Error('Cannot follow both a user and a vendor in the same record');
    }
    if (followingUserId && followerUserId === followingUserId) {
      throw new Error('Self-following is strictly prohibited');
    }

    return this.prisma.$transaction(async (tx) => {
      // Check for existing follow
      const existing = await tx.userFollow.findFirst({
        where: {
          followerUserId,
          followingUserId: followingUserId || undefined,
          followingVendorId: followingVendorId || undefined,
        },
      });

      if (existing) {
        return { isDuplicate: true, follow: existing };
      }

      const follow = await tx.userFollow.create({
        data: {
          followerUserId,
          followingUserId,
          followingVendorId,
        },
      });

      return { isDuplicate: false, follow };
    });
  }

  /**
   * Unfollow a target entity.
   */
  async unfollowEntity({ followerUserId, followingUserId = null, followingVendorId = null }) {
    return this.prisma.userFollow.deleteMany({
      where: {
        followerUserId,
        followingUserId: followingUserId || undefined,
        followingVendorId: followingVendorId || undefined,
      },
    });
  }

  /**
   * Toggle like or reaction on a post.
   */
  async togglePostReaction({ postId, userId, reactionType = 'LIKE' }) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.postReaction.findUnique({
        where: {
          postId_userId_reactionType: {
            postId,
            userId,
            reactionType,
          },
        },
      });

      if (existing) {
        await tx.postReaction.delete({
          where: { id: existing.id },
        });
        await tx.socialPost.update({
          where: { id: postId },
          data: { likeCount: { decrement: 1 } },
        });
        return { action: 'REMOVED', reactionType };
      }

      await tx.postReaction.create({
        data: {
          postId,
          userId,
          reactionType,
        },
      });

      await tx.socialPost.update({
        where: { id: postId },
        data: { likeCount: { increment: 1 } },
      });

      return { action: 'ADDED', reactionType };
    });
  }

  /**
   * Add a comment or reply to a post.
   */
  async addPostComment({ postId, userId, parentCommentId = null, commentText }) {
    if (!commentText || commentText.trim().length === 0) {
      throw new Error('Comment text cannot be empty');
    }

    return this.prisma.$transaction(async (tx) => {
      if (parentCommentId) {
        const parent = await tx.postComment.findUnique({
          where: { id: parentCommentId },
        });
        if (!parent || parent.postId !== postId) {
          throw new Error('Parent comment not found on this post');
        }
      }

      const comment = await tx.postComment.create({
        data: {
          postId,
          userId,
          parentCommentId,
          commentText: commentText.trim(),
          moderationStatus: 'APPROVED',
        },
      });

      await tx.socialPost.update({
        where: { id: postId },
        data: { commentCount: { increment: 1 } },
      });

      return comment;
    });
  }

  /**
   * Submit a content abuse or moderation report.
   */
  async reportContent({ reporterUserId, targetType, targetId, reasonCategory, details = null }) {
    const validTargets = [
      'SOCIAL_POST',
      'POST_COMMENT',
      'PRODUCT_REVIEW',
      'USER_PROFILE',
      'VENDOR_PROFILE',
      'CONVERSATION_MESSAGE',
    ];
    if (!validTargets.includes(targetType)) {
      throw new Error(`Invalid target type: ${targetType}. Must be one of: ${validTargets.join(', ')}`);
    }

    const validCategories = [
      'SPAM',
      'HARASSMENT',
      'HATE_SPEECH',
      'FRAUD',
      'INAPPROPRIATE_CONTENT',
      'COUNTERFEIT',
      'OTHER',
    ];
    if (!validCategories.includes(reasonCategory)) {
      throw new Error(`Invalid reason category: ${reasonCategory}. Must be one of: ${validCategories.join(', ')}`);
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.contentReport.findUnique({
        where: {
          reporterUserId_targetType_targetId: {
            reporterUserId,
            targetType,
            targetId,
          },
        },
      });

      if (existing) {
        return { isDuplicate: true, report: existing };
      }

      const report = await tx.contentReport.create({
        data: {
          reporterUserId,
          targetType,
          targetId,
          reasonCategory,
          details,
          status: 'PENDING',
        },
      });

      return { isDuplicate: false, report };
    });
  }

  /**
   * Apply an administrative moderation action.
   */
  async applyModerationAction({
    reportId = null,
    moderatorUserId,
    targetType,
    targetId,
    actionType,
    actionNotes,
  }) {
    return this.prisma.$transaction(async (tx) => {
      const action = await tx.moderationAction.create({
        data: {
          reportId,
          moderatorUserId,
          targetType,
          targetId,
          actionType,
          actionNotes,
        },
      });

      if (reportId) {
        await tx.contentReport.update({
          where: { id: reportId },
          data: { status: 'ACTION_TAKEN' },
        });
      }

      // If content was removed, apply soft delete / tombstone
      if (actionType === 'CONTENT_REMOVED') {
        if (targetType === 'SOCIAL_POST') {
          await tx.socialPost.update({
            where: { id: targetId },
            data: { moderationStatus: 'REMOVED', deletedAt: new Date() },
          });
        } else if (targetType === 'POST_COMMENT') {
          await tx.postComment.update({
            where: { id: targetId },
            data: { moderationStatus: 'REMOVED', deletedAt: new Date() },
          });
        }
      }

      return action;
    });
  }
}

module.exports = SocialCommunityRepository;

