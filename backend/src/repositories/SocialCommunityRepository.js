// =========================================================================
// ONE KEEP — Social & Community Repository
// Handles social posts, media attachments, listing tags, follows, reactions,
// nested comments, hashtags, reports, and moderation actions.
// =========================================================================

const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

class SocialCommunityRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  _formatPost(post) {
    if (!post) return post;
    const authorUser = post.authorUser
      ? {
          ...post.authorUser,
          firstName: post.authorUser.firstName || post.authorUser.displayName?.split(' ')[0] || post.authorUser.displayName || 'User',
          lastName: post.authorUser.lastName || post.authorUser.displayName?.split(' ').slice(1).join(' ') || '',
          fullName: post.authorUser.fullName || post.authorUser.displayName || 'User',
          displayName: post.authorUser.displayName || post.authorUser.fullName || 'User',
          avatarUrl: post.authorUser.avatarUrl || null,
        }
      : null;

    const authorVendor = post.authorVendor
      ? {
          ...post.authorVendor,
          name: post.authorVendor.name || post.authorVendor.tradeName || post.authorVendor.legalName || 'Merchant',
          tradeName: post.authorVendor.tradeName || post.authorVendor.name || 'Merchant',
          legalName: post.authorVendor.legalName || post.authorVendor.name || 'Merchant',
          businessName: post.authorVendor.tradeName || post.authorVendor.legalName || post.authorVendor.name || 'Merchant',
          logoUrl: post.authorVendor.logoUrl || null,
        }
      : null;

    const mediaItems = Array.isArray(post.mediaItems)
      ? post.mediaItems.map((item) => {
          const asset = item.mediaAsset;
          let url = null;
          if (asset) {
            if (asset.s3Key?.startsWith('http://') || asset.s3Key?.startsWith('https://') || asset.s3Key?.startsWith('data:')) {
              url = asset.s3Key;
            } else if (asset.s3Key) {
              url = `https://res.cloudinary.com/wynkie/image/upload/${asset.s3Key}`;
            }
          }
          return {
            ...item,
            mediaAsset: asset
              ? {
                  ...asset,
                  fileSizeBytes: asset.fileSizeBytes != null ? Number(asset.fileSizeBytes) : 0,
                  url: asset.url || url,
                  thumbnailUrl: asset.thumbnailUrl || url,
                }
              : null,
          };
        })
      : [];

    const firstMediaUrl = mediaItems[0]?.mediaAsset?.url || null;

    return {
      ...post,
      authorUser,
      authorVendor,
      mediaItems,
      image: post.image || firstMediaUrl,
    };
  }

  _formatComment(comment) {
    if (!comment) return comment;
    const user = comment.user
      ? {
          ...comment.user,
          firstName: comment.user.firstName || comment.user.displayName?.split(' ')[0] || comment.user.displayName || 'User',
          lastName: comment.user.lastName || comment.user.displayName?.split(' ').slice(1).join(' ') || '',
          fullName: comment.user.fullName || comment.user.displayName || 'User',
          displayName: comment.user.displayName || comment.user.fullName || 'User',
          avatarUrl: comment.user.avatarUrl || null,
        }
      : null;

    return {
      ...comment,
      user,
      replies: Array.isArray(comment.replies) ? comment.replies.map((r) => this._formatComment(r)) : [],
    };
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
  async followEntity({ followerUserId, followingUserId = null, followingVendorId = null, status = 'ACCEPTED' }) {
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
        return { isDuplicate: true, follow: existing, status: existing.status };
      }

      const follow = await tx.userFollow.create({
        data: {
          followerUserId,
          followingUserId,
          followingVendorId,
          status: status || 'ACCEPTED',
        },
      });

      return { isDuplicate: false, follow, status: follow.status };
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
        const updated = await tx.socialPost.update({
          where: { id: postId },
          data: { likeCount: { decrement: 1 } },
          select: { likeCount: true },
        });
        return {
          action: 'REMOVED',
          reactionType,
          isReacted: false,
          likeCount: updated?.likeCount != null ? Math.max(0, updated.likeCount) : 0,
        };
      }

      await tx.postReaction.create({
        data: {
          postId,
          userId,
          reactionType,
        },
      });

      const updated = await tx.socialPost.update({
        where: { id: postId },
        data: { likeCount: { increment: 1 } },
        select: { likeCount: true },
      });

      return {
        action: 'ADDED',
        reactionType,
        isReacted: true,
        likeCount: updated?.likeCount != null ? updated.likeCount : 1,
      };
    });
  }

  /**
   * Toggle bookmark/save on a post with idempotent add/remove.
   */
  async togglePostBookmark({ postId, userId }) {
    if (!postId || !userId) {
      throw new Error('postId and userId are required to bookmark');
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.postBookmark.findUnique({
        where: {
          postId_userId: {
            postId,
            userId,
          },
        },
      });

      if (existing) {
        await tx.postBookmark.delete({
          where: { id: existing.id },
        });
        return { action: 'REMOVED', postId, isBookmarked: false };
      }

      const bookmark = await tx.postBookmark.create({
        data: {
          postId,
          userId,
        },
      });

      return { action: 'ADDED', postId, isBookmarked: true, bookmarkId: bookmark.id };
    });
  }

  /**
   * Get user bookmarked post IDs or full post list.
   */
  async getUserBookmarks({ userId, limit = 50 }) {
    if (!userId) throw new Error('userId is required');

    const bookmarks = await this.prisma.postBookmark.findMany({
      where: { userId },
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        post: {
          include: {
            mediaItems: {
              include: { mediaAsset: true },
              orderBy: { displayOrder: 'asc' },
            },
            authorUser: {
              select: { id: true, displayName: true, avatarMediaId: true },
            },
            authorVendor: {
              select: { id: true, tradeName: true, legalName: true, slug: true, logoMediaId: true },
            },
          },
        },
      },
    });

    return bookmarks.map((b) => ({
      ...b,
      post: this._formatPost(b.post),
    }));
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
        include: {
          user: {
            select: { id: true, displayName: true, avatarMediaId: true },
          },
        },
      });

      await tx.socialPost.update({
        where: { id: postId },
        data: { commentCount: { increment: 1 } },
      });

      return this._formatComment(comment);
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
      // 1. Resolve previous state and tenant context
      let previousState = 'UNKNOWN';
      let resolvedVendorId = null;
      let resolvedBranchId = null;

      if (targetType === 'SOCIAL_POST') {
        const post = typeof tx.socialPost?.findUnique === 'function'
          ? await tx.socialPost.findUnique({ where: { id: targetId }, select: { moderationStatus: true, authorVendorId: true } })
          : null;
        previousState = post?.moderationStatus || 'PENDING';
        resolvedVendorId = post?.authorVendorId || null;
      } else if (targetType === 'POST_COMMENT') {
        const comment = typeof tx.postComment?.findUnique === 'function'
          ? await tx.postComment.findUnique({ where: { id: targetId }, select: { moderationStatus: true } })
          : null;
        previousState = comment?.moderationStatus || 'APPROVED';
      } else if (targetType === 'PRODUCT_REVIEW') {
        const review = typeof tx.verifiedReview?.findUnique === 'function'
          ? await tx.verifiedReview.findUnique({ where: { id: targetId }, select: { status: true, vendorId: true } })
          : null;
        previousState = review?.status || 'PUBLISHED';
        resolvedVendorId = review?.vendorId || null;
      } else if (targetType === 'CONVERSATION_MESSAGE') {
        const msg = typeof tx.conversationMessage?.findUnique === 'function'
          ? await tx.conversationMessage.findUnique({
              where: { id: targetId },
              include: { conversation: { select: { vendorId: true, branchId: true } } },
            })
          : null;
        previousState = msg?.deletedAt ? 'DELETED' : 'ACTIVE';
        resolvedVendorId = msg?.conversation?.vendorId || null;
        resolvedBranchId = msg?.conversation?.branchId || null;
      }

      let newState = actionType;
      if (actionType === 'CONTENT_REMOVED') newState = 'REMOVED';
      else if (actionType === 'CONTENT_HIDDEN') newState = 'HIDDEN';
      else if (actionType === 'WARNING_ISSUED') newState = 'FLAGGED';
      else if (actionType === 'DISMISSED') newState = 'DISMISSED';

      const action = await tx.moderationAction.create({
        data: {
          reportId,
          moderatorUserId,
          targetType,
          targetId,
          actionType,
          actionNotes,
          previousState,
          newState,
          vendorId: resolvedVendorId,
          branchId: resolvedBranchId,
        },
      });

      if (reportId) {
        const reportStatus = actionType === 'DISMISSED' ? 'DISMISSED' : 'ACTION_TAKEN';
        await tx.contentReport.update({
          where: { id: reportId },
          data: { status: reportStatus },
        });
      }

      // Handle specific action types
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
        } else if (targetType === 'PRODUCT_REVIEW') {
          await tx.verifiedReview.update({
            where: { id: targetId },
            data: { status: 'REMOVED', deletedAt: new Date() },
          });
        } else if (targetType === 'CONVERSATION_MESSAGE') {
          await tx.conversationMessage.update({
            where: { id: targetId },
            data: { deletedAt: new Date() },
          });
        }
      } else if (actionType === 'CONTENT_HIDDEN') {
        if (targetType === 'SOCIAL_POST') {
          await tx.socialPost.update({
            where: { id: targetId },
            data: { moderationStatus: 'FLAGGED', visibility: 'RESTRICTED', deletedAt: null },
          });
        } else if (targetType === 'POST_COMMENT') {
          await tx.postComment.update({
            where: { id: targetId },
            data: { moderationStatus: 'FLAGGED', deletedAt: null },
          });
        } else if (targetType === 'PRODUCT_REVIEW') {
          await tx.verifiedReview.update({
            where: { id: targetId },
            data: { status: 'HIDDEN', deletedAt: null },
          });
        }
      } else if (actionType === 'WARNING_ISSUED') {
        if (targetType === 'SOCIAL_POST') {
          await tx.socialPost.update({
            where: { id: targetId },
            data: { moderationStatus: 'FLAGGED', deletedAt: null },
          });
        } else if (targetType === 'POST_COMMENT') {
          await tx.postComment.update({
            where: { id: targetId },
            data: { moderationStatus: 'FLAGGED', deletedAt: null },
          });
        } else if (targetType === 'PRODUCT_REVIEW') {
          await tx.verifiedReview.update({
            where: { id: targetId },
            data: { status: 'FLAGGED', deletedAt: null },
          });
        }
      }

      return action;
    });
  }

  /**
   * Retrieve social feed (API-SOC-02).
   * Supports TRENDING, FOLLOWING, RECENT, author, and hashtag feeds with cursor pagination.
   */
  async getSocialFeed({
    feedType = 'TRENDING',
    userId = null,
    authorUserId = null,
    authorVendorId = null,
    hashtag = null,
    cursor = null,
    limit = 20,
  }) {
    const take = Math.min(Math.max(Number(limit) || 20, 1), 50);

    const where = {
      deletedAt: null,
      moderationStatus: 'APPROVED',
      visibility: { in: ['PUBLIC', 'FOLLOWERS_ONLY'] },
    };

    if (authorUserId) {
      where.authorUserId = authorUserId;
    }
    if (authorVendorId) {
      where.authorVendorId = authorVendorId;
    }

    if (hashtag) {
      const normalized = hashtag.replace(/^#/, '').toLowerCase();
      where.hashtags = {
        some: {
          hashtag: { tag: normalized },
        },
      };
    }

    if (feedType === 'FOLLOWING') {
      if (!userId) {
        throw new Error('Authentication required for following feed');
      }
      const follows = await this.prisma.userFollow.findMany({
        where: { followerUserId: userId },
        select: { followingUserId: true, followingVendorId: true },
      });

      const followingUserIds = follows.map((f) => f.followingUserId).filter(Boolean);
      const followingVendorIds = follows.map((f) => f.followingVendorId).filter(Boolean);

      where.OR = [
        { authorUserId: { in: followingUserIds } },
        { authorVendorId: { in: followingVendorIds } },
      ];
    }

    const orderBy = [];
    if (feedType === 'TRENDING') {
      orderBy.push({ likeCount: 'desc' });
      orderBy.push({ commentCount: 'desc' });
      orderBy.push({ createdAt: 'desc' });
    } else {
      orderBy.push({ createdAt: 'desc' });
    }

    const posts = await this.prisma.socialPost.findMany({
      where,
      take: take + 1,
      skip: cursor ? 1 : 0,
      cursor: cursor ? { id: cursor } : undefined,
      orderBy,
      include: {
        mediaItems: {
          include: { mediaAsset: true },
          orderBy: { displayOrder: 'asc' },
        },
        listingTags: {
          include: { listing: true },
        },
        authorUser: {
          select: { id: true, displayName: true, avatarMediaId: true },
        },
        authorVendor: {
          select: { id: true, tradeName: true, legalName: true, slug: true, logoMediaId: true },
        },
      },
    });

    let nextCursor = null;
    let items = posts;
    if (posts.length > take) {
      const nextItem = posts[take];
      nextCursor = nextItem.id;
      items = posts.slice(0, take);
    }

    return {
      items: items.map((p) => this._formatPost(p)),
      nextCursor,
      hasMore: Boolean(nextCursor),
    };
  }

  /**
   * Retrieve single social post by ID (API-SOC-03).
   */
  async getSocialPostById(postId) {
    const post = await this.prisma.socialPost.findUnique({
      where: { id: postId },
      include: {
        mediaItems: {
          include: { mediaAsset: true },
          orderBy: { displayOrder: 'asc' },
        },
        listingTags: {
          include: { listing: true },
        },
        authorUser: {
          select: { id: true, displayName: true, avatarMediaId: true },
        },
        authorVendor: {
          select: { id: true, tradeName: true, legalName: true, slug: true, logoMediaId: true },
        },
      },
    });

    if (!post || Boolean(post.deletedAt) || post.moderationStatus === 'REMOVED') {
      return null;
    }
    return this._formatPost(post);
  }

  /**
   * Get comments on a post (API-SOC-05 query).
   * Pinned comments appear at the top, followed by chronological comments.
   */
  async getPostComments({ postId, parentCommentId = null, cursor = null, limit = 20, currentUserId = null }) {
    const take = Math.min(Math.max(Number(limit) || 20, 1), 50);

    const comments = await this.prisma.postComment.findMany({
      where: {
        postId,
        parentCommentId: parentCommentId || null,
        deletedAt: null,
        moderationStatus: 'APPROVED',
      },
      take: take + 1,
      skip: cursor ? 1 : 0,
      cursor: cursor ? { id: cursor } : undefined,
      orderBy: [
        { isPinned: 'desc' },
        { createdAt: 'asc' },
      ],
      include: {
        user: {
          select: { id: true, displayName: true, avatarMediaId: true },
        },
        likes: currentUserId
          ? {
              where: { userId: currentUserId },
              select: { id: true },
            }
          : false,
        replies: {
          where: { deletedAt: null, moderationStatus: 'APPROVED' },
          orderBy: { createdAt: 'asc' },
          include: {
            user: {
              select: { id: true, displayName: true, avatarMediaId: true },
            },
          },
        },
      },
    });

    let nextCursor = null;
    let items = comments;
    if (comments.length > take) {
      nextCursor = comments[take].id;
      items = comments.slice(0, take);
    }

    return {
      items: items.map((c) => ({
        ...this._formatComment(c),
        isLiked: Boolean(c.likes && c.likes.length > 0),
        likeCount: c.likeCount || 0,
        isPinned: Boolean(c.isPinned),
      })),
      nextCursor,
      hasMore: Boolean(nextCursor),
    };
  }

  /**
   * Toggle like on a comment
   */
  async toggleCommentLike({ commentId, userId }) {
    const comment = await this.prisma.postComment.findUnique({
      where: { id: commentId },
    });
    if (!comment || comment.deletedAt) {
      throw new Error(`Comment ${commentId} not found`);
    }

    const existing = await this.prisma.commentLike.findUnique({
      where: {
        commentId_userId: {
          commentId,
          userId,
        },
      },
    });

    if (existing) {
      // Unlike
      await this.prisma.$transaction([
        this.prisma.commentLike.delete({
          where: { id: existing.id },
        }),
        this.prisma.postComment.update({
          where: { id: commentId },
          data: { likeCount: { decrement: 1 } },
        }),
      ]);

      const updated = await this.prisma.postComment.findUnique({
        where: { id: commentId },
        select: { likeCount: true },
      });

      return {
        isLiked: false,
        likeCount: Math.max(0, updated?.likeCount || 0),
      };
    } else {
      // Like
      await this.prisma.$transaction([
        this.prisma.commentLike.create({
          data: {
            commentId,
            userId,
          },
        }),
        this.prisma.postComment.update({
          where: { id: commentId },
          data: { likeCount: { increment: 1 } },
        }),
      ]);

      const updated = await this.prisma.postComment.findUnique({
        where: { id: commentId },
        select: { likeCount: true },
      });

      return {
        isLiked: true,
        likeCount: updated?.likeCount || 1,
      };
    }
  }

  /**
   * Pin or unpin a comment on a social post.
   * Only the author of the post is authorized.
   * Maximum 3 pinned comments allowed.
   */
  async setCommentPinned({ commentId, postId, authorUserId, isPinned }) {
    const post = await this.prisma.socialPost.findUnique({
      where: { id: postId },
      select: { authorUserId: true },
    });
    if (!post) {
      throw new Error(`Social post ${postId} not found`);
    }
    if (post.authorUserId !== authorUserId) {
      throw new Error('Only the author of the post may pin or unpin comments');
    }

    const comment = await this.prisma.postComment.findUnique({
      where: { id: commentId },
    });
    if (!comment || comment.postId !== postId) {
      throw new Error(`Comment ${commentId} not found on post ${postId}`);
    }

    if (isPinned) {
      // Check maximum 3 pinned comments
      const pinnedCount = await this.prisma.postComment.count({
        where: {
          postId,
          isPinned: true,
          deletedAt: null,
        },
      });

      if (pinnedCount >= 3 && !comment.isPinned) {
        throw new Error('Maximum of 3 pinned comments reached for this post');
      }
    }

    const updated = await this.prisma.postComment.update({
      where: { id: commentId },
      data: { isPinned: Boolean(isPinned) },
    });

    return {
      commentId: updated.id,
      isPinned: updated.isPinned,
    };
  }

  /**
   * Check if follow relationship exists.
   */
  async isFollowing({ followerUserId, followingUserId = null, followingVendorId = null }) {
    const follow = await this.prisma.userFollow.findFirst({
      where: {
        followerUserId,
        followingUserId: followingUserId || undefined,
        followingVendorId: followingVendorId || undefined,
      },
    });
    if (!follow) return false;
    return follow.status ? follow.status === 'ACCEPTED' : true;
  }

  async getFollowRelationship({ followerUserId, followingUserId = null, followingVendorId = null }) {
    const follow = await this.prisma.userFollow.findFirst({
      where: {
        followerUserId,
        followingUserId: followingUserId || undefined,
        followingVendorId: followingVendorId || undefined,
      },
    });
    return {
      exists: Boolean(follow),
      isFollowing: follow?.status === 'ACCEPTED',
      isRequested: follow?.status === 'PENDING',
      status: follow?.status || null,
      followId: follow?.id || null,
    };
  }

  /**
   * Get followers list with cursor pagination and search
   */
  async getFollowers(targetUserId, { currentUserId = null, limit = 20, cursor = null, search = '' } = {}) {
    const target = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      include: { userProfile: true },
    });
    if (!target) {
      throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    }

    const isPrivate = Boolean(target.userProfile?.isPrivate || target.userProfile?.metadata?.isPrivate);
    const isOwner = Boolean(currentUserId && currentUserId === targetUserId);

    if (isPrivate && !isOwner) {
      const isAcceptedFollower = currentUserId ? await this.prisma.userFollow.findFirst({
        where: {
          followerUserId: currentUserId,
          followingUserId: targetUserId,
          status: 'ACCEPTED',
        },
      }) : null;

      if (!isAcceptedFollower) {
        throw new AppError('This account is private. Follow this account to see their followers.', 403, ErrorCodes.FORBIDDEN);
      }
    }

    const where = {
      followingUserId: targetUserId,
      status: 'ACCEPTED',
    };

    if (search && search.trim()) {
      where.followerUser = {
        displayName: { contains: search.trim(), mode: 'insensitive' },
      };
    }

    const take = Math.min(Math.max(Number(limit) || 20, 1), 50);
    const queryOptions = {
      where,
      take: take + 1,
      orderBy: { createdAt: 'desc' },
      include: {
        followerUser: {
          select: {
            id: true,
            displayName: true,
            avatarMediaId: true,
            userProfile: { select: { isPrivate: true, metadata: true } },
          },
        },
      },
    };

    if (cursor) {
      queryOptions.cursor = { id: cursor };
      queryOptions.skip = 1;
    }

    const records = await this.prisma.userFollow.findMany(queryOptions);
    const hasMore = records.length > take;
    const items = hasMore ? records.slice(0, take) : records;
    const nextCursor = hasMore ? items[items.length - 1].id : null;

    const followerUserIds = items.map((r) => r.followerUser?.id).filter(Boolean);
    const viewerFollowsMap = {};
    if (currentUserId && followerUserIds.length > 0 && this.prisma.userFollow?.findMany) {
      try {
        const viewerFollows = await this.prisma.userFollow.findMany({
          where: {
            followerUserId: currentUserId,
            followingUserId: { in: followerUserIds },
          },
        });
        viewerFollows.forEach((vf) => {
          viewerFollowsMap[vf.followingUserId] = vf.status;
        });
      } catch {
        // Fallback gracefully
      }
    }

    const formatted = items.map((r) => {
      const u = r.followerUser || {};
      const status = u.id === currentUserId ? 'SELF' : (viewerFollowsMap[u.id] || 'NOT_FOLLOWING');
      const meta = u.userProfile?.metadata || {};
      return {
        id: r.id,
        userId: u.id,
        displayName: u.displayName || 'WYNKIE User',
        username: meta.username || u.displayName?.toLowerCase().replace(/\s+/g, '_') || 'user',
        avatarMediaId: u.avatarMediaId,
        avatarUrl: meta.avatarUrl || null,
        isPrivate: Boolean(u.userProfile?.isPrivate || meta.isPrivate),
        followStatus: status,
        followedAt: r.createdAt,
      };
    });

    const total = await this.prisma.userFollow.count({ where }).catch(() => formatted.length);

    return {
      items: formatted,
      total,
      hasMore,
      nextCursor,
    };
  }

  /**
   * Get following list with cursor pagination and search
   */
  async getFollowing(targetUserId, { currentUserId = null, limit = 20, cursor = null, search = '' } = {}) {
    const target = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      include: { userProfile: true },
    });
    if (!target) {
      throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    }

    const isPrivate = Boolean(target.userProfile?.isPrivate || target.userProfile?.metadata?.isPrivate);
    const isOwner = Boolean(currentUserId && currentUserId === targetUserId);

    if (isPrivate && !isOwner) {
      const isAcceptedFollower = currentUserId ? await this.prisma.userFollow.findFirst({
        where: {
          followerUserId: currentUserId,
          followingUserId: targetUserId,
          status: 'ACCEPTED',
        },
      }) : null;

      if (!isAcceptedFollower) {
        throw new AppError('This account is private. Follow this account to see who they follow.', 403, ErrorCodes.FORBIDDEN);
      }
    }

    const where = {
      followerUserId: targetUserId,
      status: 'ACCEPTED',
    };

    if (search && search.trim()) {
      where.OR = [
        { followingUser: { displayName: { contains: search.trim(), mode: 'insensitive' } } },
        { followingVendor: { tradeName: { contains: search.trim(), mode: 'insensitive' } } },
      ];
    }

    const take = Math.min(Math.max(Number(limit) || 20, 1), 50);
    const queryOptions = {
      where,
      take: take + 1,
      orderBy: { createdAt: 'desc' },
      include: {
        followingUser: {
          select: {
            id: true,
            displayName: true,
            avatarMediaId: true,
            userProfile: { select: { isPrivate: true, metadata: true } },
          },
        },
        followingVendor: {
          select: {
            id: true,
            tradeName: true,
            legalBusinessName: true,
            logoMediaAssetId: true,
            verificationStatus: true,
          },
        },
      },
    };

    if (cursor) {
      queryOptions.cursor = { id: cursor };
      queryOptions.skip = 1;
    }

    const records = await this.prisma.userFollow.findMany(queryOptions);
    const hasMore = records.length > take;
    const items = hasMore ? records.slice(0, take) : records;
    const nextCursor = hasMore ? items[items.length - 1].id : null;

    const formatted = items.map((r) => {
      if (r.followingVendor) {
        const v = r.followingVendor;
        return {
          id: r.id,
          entityId: v.id,
          entityType: 'VENDOR',
          displayName: v.tradeName || v.legalBusinessName || 'Store',
          username: v.tradeName?.toLowerCase().replace(/\s+/g, '_') || 'store',
          isVerified: v.verificationStatus === 'APPROVED' || v.verificationStatus === 'VERIFIED',
          avatarMediaId: v.logoMediaAssetId,
          avatarUrl: null,
          followStatus: 'FOLLOWING',
          followedAt: r.createdAt,
        };
      }

      const u = r.followingUser || {};
      const meta = u.userProfile?.metadata || {};
      return {
        id: r.id,
        entityId: u.id,
        entityType: 'USER',
        displayName: u.displayName || 'WYNKIE User',
        username: meta.username || u.displayName?.toLowerCase().replace(/\s+/g, '_') || 'user',
        avatarMediaId: u.avatarMediaId,
        avatarUrl: meta.avatarUrl || null,
        isPrivate: Boolean(u.userProfile?.isPrivate || meta.isPrivate),
        followStatus: u.id === currentUserId ? 'SELF' : 'FOLLOWING',
        followedAt: r.createdAt,
      };
    });

    const total = await this.prisma.userFollow.count({ where }).catch(() => formatted.length);

    return {
      items: formatted,
      total,
      hasMore,
      nextCursor,
    };
  }

  /**
   * Get user posts with privacy enforcement
   */
  async getUserPosts(targetUserId, { currentUserId = null, limit = 18, cursor = null } = {}) {
    const target = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      include: { userProfile: true },
    });
    if (!target) {
      throw new Error('User not found');
    }

    const isPrivate = Boolean(target.userProfile?.isPrivate || target.userProfile?.metadata?.isPrivate);
    const isOwner = Boolean(currentUserId && currentUserId === targetUserId);

    if (isPrivate && !isOwner) {
      const isAcceptedFollower = currentUserId ? await this.prisma.userFollow.findFirst({
        where: {
          followerUserId: currentUserId,
          followingUserId: targetUserId,
          status: 'ACCEPTED',
        },
      }) : null;

      if (!isAcceptedFollower) {
        return {
          isPrivate: true,
          isLocked: true,
          items: [],
          total: 0,
          hasMore: false,
        };
      }
    }

    const take = Math.min(Math.max(Number(limit) || 18, 1), 50);
    const where = {
      authorUserId: targetUserId,
      deletedAt: null,
    };

    const queryOptions = {
      where,
      take: take + 1,
      orderBy: { createdAt: 'desc' },
      include: {
        authorUser: {
          select: {
            id: true,
            displayName: true,
            avatarMediaId: true,
          },
        },
        mediaItems: {
          include: { mediaAsset: true },
          orderBy: { displayOrder: 'asc' },
        },
      },
    };

    if (cursor) {
      queryOptions.cursor = { id: cursor };
      queryOptions.skip = 1;
    }

    const posts = await this.prisma.socialPost.findMany(queryOptions);
    const hasMore = posts.length > take;
    const items = hasMore ? posts.slice(0, take) : posts;
    const nextCursor = hasMore ? items[items.length - 1].id : null;
    const total = await this.prisma.socialPost.count({ where }).catch(() => items.length);

    return {
      isPrivate,
      isLocked: false,
      items: items.map((p) => this._formatPost(p)),
      total,
      hasMore,
      nextCursor,
    };
  }

  /**
   * Get pending follow requests for the authenticated profile owner
   */
  async getFollowRequests(userId) {
    const requests = await this.prisma.userFollow.findMany({
      where: {
        followingUserId: userId,
        status: 'PENDING',
      },
      include: {
        followerUser: {
          select: {
            id: true,
            displayName: true,
            avatarMediaId: true,
            userProfile: { select: { metadata: true } },
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return requests.map((r) => {
      const u = r.followerUser || {};
      const meta = u.userProfile?.metadata || {};
      return {
        id: r.id,
        followerId: r.followerUserId,
        displayName: u.displayName || 'WYNKIE User',
        username: meta.username || u.displayName?.toLowerCase().replace(/\s+/g, '_') || 'user',
        avatarMediaId: u.avatarMediaId,
        avatarUrl: meta.avatarUrl || null,
        requestedAt: r.createdAt,
      };
    });
  }

  /**
   * Accept pending follow request
   */
  async acceptFollowRequest(requestId, targetUserId) {
    const request = await this.prisma.userFollow.findUnique({
      where: { id: requestId },
    });
    if (!request || request.followingUserId !== targetUserId || request.status !== 'PENDING') {
      throw new Error('Follow request not found or unauthorized');
    }

    const updated = await this.prisma.userFollow.update({
      where: { id: requestId },
      data: { status: 'ACCEPTED' },
    });

    try {
      if (this.prisma.userNotification?.create) {
        await this.prisma.userNotification.create({
          data: {
            recipientUserId: request.followerUserId,
            actorUserId: targetUserId,
            notificationType: 'FOLLOW_REQUEST_ACCEPTED',
            title: 'Follow Request Accepted',
            body: 'Your follow request was accepted.',
            referenceType: 'USER',
            referenceId: targetUserId,
            actionUrl: `/u/${targetUserId}`,
          },
        });
      }
    } catch {
      // Non-blocking notification
    }

    return updated;
  }

  /**
   * Reject pending follow request
   */
  async rejectFollowRequest(requestId, targetUserId) {
    const request = await this.prisma.userFollow.findUnique({
      where: { id: requestId },
    });
    if (!request || request.followingUserId !== targetUserId) {
      throw new Error('Follow request not found or unauthorized');
    }

    await this.prisma.userFollow.delete({
      where: { id: requestId },
    });
    return { success: true };
  }

  /**
   * Remove follower from profile owner's followers
   */
  async removeFollower(followerUserId, ownerUserId) {
    await this.prisma.userFollow.deleteMany({
      where: {
        followerUserId,
        followingUserId: ownerUserId,
      },
    });
    return { success: true };
  }

  /**
   * Get pending content reports queue for moderation (administrative review).
   */
  async getContentReports({ status = 'PENDING', targetType = null, skip = 0, take = 20 }) {
    const where = {};
    if (status) where.status = status;
    if (targetType) where.targetType = targetType;

    const [total, reports] = await Promise.all([
      this.prisma.contentReport.count({ where }),
      this.prisma.contentReport.findMany({
        where,
        skip: Number(skip) || 0,
        take: Math.min(Math.max(Number(take) || 20, 1), 100),
        orderBy: { createdAt: 'desc' },
        include: {
          reporter: {
            select: { id: true, firstName: true, lastName: true, email: true },
          },
          moderationActions: true,
        },
      }),
    ]);

    return {
      total,
      reports,
    };
  }
}

module.exports = SocialCommunityRepository;

