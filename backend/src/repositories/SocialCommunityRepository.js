// =========================================================================
// ONE KEEP — Social & Community Repository
// Handles social posts, media attachments, listing tags, follows, reactions,
// nested comments, hashtags, reports, and moderation actions.
// =========================================================================

const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { resolveMediaAssetUrl } = require('../shared/utils/mediaUrl');
const { hydrateListing } = require('../shared/utils/listingHydrator');

class SocialCommunityRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  _toCompactFeedListing(hydrated) {
    if (!hydrated) return null;
    const compactVariants = Array.isArray(hydrated.variants)
      ? hydrated.variants.slice(0, 4).map((v) => ({
          id: v.id,
          listingId: v.listingId,
          title: v.title || v.variantTitle || 'Standard',
          variantTitle: v.variantTitle || v.title || 'Standard',
          sellingPrice: v.sellingPrice ?? v.price ?? null,
          price: v.price ?? v.sellingPrice ?? null,
          mrp: v.mrp ?? null,
          availableQty: v.availableQty ?? null,
          branchId: v.branchId || null,
          inStock: v.inStock !== false,
        }))
      : [];

    const firstBranch = Array.isArray(hydrated.vendor?.branches) ? hydrated.vendor.branches[0] : null;
    const compactVendor = hydrated.vendor
      ? {
          id: hydrated.vendor.id,
          tradeName: hydrated.vendor.tradeName || hydrated.vendor.name || null,
          name: hydrated.vendor.name || hydrated.vendor.tradeName || null,
          slug: hydrated.vendor.slug || null,
          isVerified: Boolean(hydrated.vendor.isVerified),
          logoUrl: hydrated.vendor.logoUrl || null,
          branches: firstBranch
            ? [{ id: firstBranch.id, name: firstBranch.name, city: firstBranch.city, isActive: firstBranch.isActive !== false }]
            : [],
        }
      : null;

    return {
      id: hydrated.id,
      listingId: hydrated.listingId || hydrated.id,
      title: hydrated.title || null,
      slug: hydrated.slug || null,
      listingStatus: hydrated.listingStatus || 'PUBLISHED',
      vendorId: hydrated.vendorId || compactVendor?.id || null,
      categoryId: hydrated.categoryId || hydrated.category?.id || null,
      price: hydrated.price ?? null,
      mrp: hydrated.mrp ?? null,
      discountPercent: hydrated.discountPercent || 0,
      primaryVariantId: hydrated.primaryVariantId || compactVariants[0]?.id || null,
      branchId: hydrated.branchId || firstBranch?.id || null,
      availableQty: hydrated.availableQty ?? null,
      inStock: hydrated.inStock !== false,
      thumbnailUrl: hydrated.thumbnailUrl || null,
      imageUrl: hydrated.imageUrl || hydrated.thumbnailUrl || null,
      images: Array.isArray(hydrated.images) ? hydrated.images.slice(0, 2) : [],
      rating: hydrated.rating ?? null,
      reviewCount: hydrated.reviewCount ?? 0,
      category: hydrated.category
        ? {
            id: hydrated.category.id,
            name: hydrated.category.name || null,
            slug: hydrated.category.slug || null,
            verticalType: hydrated.category.verticalType || null,
          }
        : null,
      vendor: compactVendor,
      variants: compactVariants,
    };
  }

  _formatPost(post, { compact = false } = {}) {
    if (!post) return post;
    const authorUserMeta = post.authorUser?.userProfile?.metadata || {};
    const resolvedUserAvatar =
      post.authorUser?.avatarUrl ||
      authorUserMeta.avatarUrl ||
      resolveMediaAssetUrl(post.authorUser?.avatarMedia, { preferThumbnail: true }) ||
      null;

    const authorUser = post.authorUser
      ? compact
        ? {
            id: post.authorUser.id,
            firstName: post.authorUser.firstName || post.authorUser.displayName?.split(' ')[0] || post.authorUser.displayName || 'User',
            lastName: post.authorUser.lastName || post.authorUser.displayName?.split(' ').slice(1).join(' ') || '',
            fullName: post.authorUser.fullName || post.authorUser.displayName || 'User',
            displayName: post.authorUser.displayName || post.authorUser.fullName || 'User',
            username: post.authorUser.username || authorUserMeta.username || null,
            avatarUrl: resolvedUserAvatar,
          }
        : {
            ...post.authorUser,
            firstName: post.authorUser.firstName || post.authorUser.displayName?.split(' ')[0] || post.authorUser.displayName || 'User',
            lastName: post.authorUser.lastName || post.authorUser.displayName?.split(' ').slice(1).join(' ') || '',
            fullName: post.authorUser.fullName || post.authorUser.displayName || 'User',
            displayName: post.authorUser.displayName || post.authorUser.fullName || 'User',
            username: post.authorUser.username || authorUserMeta.username || null,
            avatarUrl: resolvedUserAvatar,
          }
      : null;

    const resolvedVendorLogo =
      post.authorVendor?.logoUrl ||
      resolveMediaAssetUrl(post.authorVendor?.logoMedia, { preferThumbnail: true }) ||
      null;

    const authorVendor = post.authorVendor
      ? {
          id: post.authorVendor.id,
          name: post.authorVendor.name || post.authorVendor.tradeName || post.authorVendor.legalName || 'Merchant',
          tradeName: post.authorVendor.tradeName || post.authorVendor.name || 'Merchant',
          legalName: post.authorVendor.legalName || post.authorVendor.name || 'Merchant',
          businessName: post.authorVendor.tradeName || post.authorVendor.legalName || post.authorVendor.name || 'Merchant',
          slug: post.authorVendor.slug || null,
          isVerified: Boolean(
            post.authorVendor.isVerified ||
            post.authorVendor.verificationStatus === 'APPROVED' ||
            post.authorVendor.verificationStatus === 'VERIFIED'
          ),
          logoUrl: resolvedVendorLogo,
        }
      : null;

    const mediaItems = Array.isArray(post.mediaItems)
      ? post.mediaItems.map((item) => {
          const asset = item.mediaAsset;
          const url = asset ? resolveMediaAssetUrl(asset) : null;
          return {
            ...item,
            mediaAsset: asset
              ? compact
                ? {
                    id: asset.id,
                    mimeType: asset.mimeType,
                    width: asset.width ?? null,
                    height: asset.height ?? null,
                    url: asset.url || url,
                    thumbnailUrl: asset.thumbnailUrl || url,
                  }
                : {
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

    const listingTags = Array.isArray(post.listingTags)
      ? post.listingTags.map((tag) => {
          const hydrated = tag.listing ? hydrateListing(tag.listing) : null;
          return {
            ...tag,
            listing: hydrated ? (compact ? this._toCompactFeedListing(hydrated) : hydrated) : null,
          };
        })
      : [];

    const taggedProducts = listingTags
      .map((t) => t.listing)
      .filter(Boolean);

    return {
      ...post,
      authorUser,
      authorVendor,
      mediaItems,
      listingTags,
      taggedProducts,
      taggedProduct: post.taggedProduct || taggedProducts[0] || null,
      image: post.image || firstMediaUrl,
    };
  }

  _formatComment(comment) {
    if (!comment) return comment;
    const userMeta = comment.user?.userProfile?.metadata || {};
    const resolvedAvatar =
      comment.user?.avatarUrl ||
      userMeta.avatarUrl ||
      resolveMediaAssetUrl(comment.user?.avatarMedia, { preferThumbnail: true }) ||
      null;

    const user = comment.user
      ? {
          ...comment.user,
          firstName: comment.user.firstName || comment.user.displayName?.split(' ')[0] || comment.user.displayName || 'User',
          lastName: comment.user.lastName || comment.user.displayName?.split(' ').slice(1).join(' ') || '',
          fullName: comment.user.fullName || comment.user.displayName || 'User',
          displayName: comment.user.displayName || comment.user.fullName || 'User',
          avatarUrl: resolvedAvatar,
        }
      : null;

    return {
      ...comment,
      authorUserId: comment.authorUserId || comment.userId,
      authorUser: user,
      user,
      replies: Array.isArray(comment.replies) ? comment.replies.map((r) => this._formatComment(r)) : [],
    };
  }

  async _getBlockedTargets(viewerUserId) {
    if (!viewerUserId || typeof this.prisma.userBlock?.findMany !== 'function') {
      return { blockedUserIds: [], blockedVendorIds: [] };
    }
    try {
      const blocks = await this.prisma.userBlock.findMany({
        where: {
          OR: [{ blockerUserId: viewerUserId }, { blockedUserId: viewerUserId }],
        },
      });
      const blockedUserIds = [
        ...new Set(
          blocks
            .map((b) => (b.blockerUserId === viewerUserId ? b.blockedUserId : b.blockerUserId))
            .filter(Boolean)
        ),
      ];
      const blockedVendorIds = [
        ...new Set(
          blocks
            .filter((b) => b.blockerUserId === viewerUserId && b.blockedVendorId)
            .map((b) => b.blockedVendorId)
        ),
      ];
      return { blockedUserIds, blockedVendorIds };
    } catch {
      return { blockedUserIds: [], blockedVendorIds: [] };
    }
  }

  async _hydratePostsForViewer(formattedPosts, viewerUserId, options = {}) {
    if (!Array.isArray(formattedPosts) || formattedPosts.length === 0) {
      return formattedPosts;
    }

    const forceBookmarked = Boolean(options.forceBookmarked);

    if (!viewerUserId) {
      return formattedPosts.map((p) => ({
        ...p,
        hasLiked: Boolean(p.hasLiked ?? p.isLiked),
        isLiked: Boolean(p.isLiked ?? p.hasLiked),
        isSaved: Boolean(p.isSaved ?? p.isBookmarked ?? forceBookmarked),
        isBookmarked: Boolean(p.isBookmarked ?? p.isSaved ?? forceBookmarked),
        isFollowing: Boolean(p.isFollowing),
        followStatus: p.followStatus || (p.isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING'),
        isOwnPost: Boolean(p.isOwnPost),
      }));
    }

    const postIds = formattedPosts.map((p) => p.id).filter(Boolean);
    const authorUserIds = [...new Set(formattedPosts.map((p) => p.authorUserId).filter((id) => id && id !== viewerUserId))];
    const authorVendorIds = [...new Set(formattedPosts.map((p) => p.authorVendorId).filter(Boolean))];

    const likedSet = new Set();
    const bookmarkedSet = new Set();
    const userFollowStatus = new Map();
    const vendorFollowStatus = new Map();

    const reactionsPromise =
      postIds.length > 0 && typeof this.prisma.postReaction?.findMany === 'function'
        ? this.prisma.postReaction
            .findMany({
              where: {
                userId: viewerUserId,
                postId: { in: postIds },
                reactionType: 'LIKE',
              },
              select: { postId: true },
            })
            .catch(() => [])
        : Promise.resolve([]);

    const bookmarksPromise =
      !forceBookmarked && postIds.length > 0 && typeof this.prisma.postBookmark?.findMany === 'function'
        ? this.prisma.postBookmark
            .findMany({
              where: {
                userId: viewerUserId,
                postId: { in: postIds },
              },
              select: { postId: true },
            })
            .catch(() => [])
        : Promise.resolve([]);

    let followsPromise = Promise.resolve([]);
    if ((authorUserIds.length > 0 || authorVendorIds.length > 0) && typeof this.prisma.userFollow?.findMany === 'function') {
      const followOr = [];
      if (authorUserIds.length > 0) followOr.push({ followingUserId: { in: authorUserIds } });
      if (authorVendorIds.length > 0) followOr.push({ followingVendorId: { in: authorVendorIds } });
      followsPromise = this.prisma.userFollow
        .findMany({
          where: {
            followerUserId: viewerUserId,
            OR: followOr,
          },
          select: { followingUserId: true, followingVendorId: true, status: true },
        })
        .catch(() => []);
    }

    const [reactions, bookmarks, follows] = await Promise.all([
      reactionsPromise,
      bookmarksPromise,
      followsPromise,
    ]);

    reactions.forEach((r) => likedSet.add(r.postId));
    bookmarks.forEach((b) => bookmarkedSet.add(b.postId));
    follows.forEach((f) => {
      const st = !f.status || f.status === 'ACCEPTED' ? 'FOLLOWING' : f.status === 'PENDING' ? 'REQUESTED' : 'NOT_FOLLOWING';
      if (f.followingUserId) userFollowStatus.set(f.followingUserId, st);
      if (f.followingVendorId) vendorFollowStatus.set(f.followingVendorId, st);
    });

    return formattedPosts.map((p) => {
      const isOwnPost = p.authorUserId === viewerUserId;
      const hasLiked = likedSet.has(p.id) || Boolean(p.hasLiked ?? p.isLiked);
      const isSaved = forceBookmarked || bookmarkedSet.has(p.id) || Boolean(p.isSaved ?? p.isBookmarked);
      let followStatus = 'NOT_FOLLOWING';
      if (isOwnPost && !p.authorVendorId) {
        followStatus = 'SELF';
      } else if (p.authorVendorId) {
        followStatus = vendorFollowStatus.get(p.authorVendorId) || 'NOT_FOLLOWING';
      } else if (p.authorUserId) {
        followStatus = userFollowStatus.get(p.authorUserId) || 'NOT_FOLLOWING';
      }

      return {
        ...p,
        hasLiked,
        isLiked: hasLiked,
        isSaved,
        isBookmarked: isSaved,
        isFollowing: followStatus === 'FOLLOWING' || followStatus === 'REQUESTED',
        followStatus,
        isOwnPost,
      };
    });
  }

  _assertPostOwnership(post, actorUserId, vendorScopes = []) {
    if (!post) {
      throw new AppError('Social post not found', 404, ErrorCodes.NOT_FOUND);
    }
    const staffVendorIds = Array.isArray(vendorScopes)
      ? vendorScopes.map((s) => s.vendorId).filter(Boolean)
      : [];
    const isDirectAuthor = post.authorUserId === actorUserId;
    const isVendorStaff = Boolean(post.authorVendorId && staffVendorIds.includes(post.authorVendorId));
    if (!isDirectAuthor && !isVendorStaff) {
      throw new AppError('Forbidden: You do not have permission to modify this post', 403, ErrorCodes.FORBIDDEN);
    }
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

    const { blockedUserIds, blockedVendorIds } = await this._getBlockedTargets(userId);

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
            listingTags: {
              include: {
                listing: {
                  include: {
                    vendor: { select: { id: true, tradeName: true, slug: true, logoMedia: true } },
                    variants: { where: { isActive: true } },
                    media: { include: { mediaAsset: true }, orderBy: { displayOrder: 'asc' } },
                  },
                },
              },
            },
            authorUser: {
              select: {
                id: true,
                displayName: true,
                avatarMediaId: true,
                avatarMedia: true,
                userProfile: { select: { metadata: true } },
              },
            },
            authorVendor: {
              select: { id: true, tradeName: true, legalName: true, slug: true, logoMediaId: true, logoMedia: true },
            },
          },
        },
      },
    });

    const visible = bookmarks.filter((b) => {
      const p = b.post;
      if (!p || p.deletedAt || p.archivedAt || p.visibility === 'ARCHIVED' || p.moderationStatus === 'REMOVED') {
        return false;
      }
      if (p.authorUserId && blockedUserIds.includes(p.authorUserId) && p.authorUserId !== userId) {
        return false;
      }
      if (p.authorVendorId && blockedVendorIds.includes(p.authorVendorId)) {
        return false;
      }
      return true;
    });

    const hydratedPosts = await this._hydratePostsForViewer(
      visible.map((b) => this._formatPost(b.post)),
      userId,
      { forceBookmarked: true }
    );

    return visible.map((b, idx) => ({
      ...b,
      post: hydratedPosts[idx],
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
      let parentComment = null;
      if (parentCommentId) {
        parentComment = await tx.postComment.findUnique({
          where: { id: parentCommentId },
        });
        if (!parentComment || parentComment.postId !== postId || parentComment.deletedAt) {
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
            select: {
              id: true,
              displayName: true,
              avatarMediaId: true,
              avatarMedia: true,
              userProfile: { select: { metadata: true } },
            },
          },
        },
      });

      await tx.socialPost.update({
        where: { id: postId },
        data: { commentCount: { increment: 1 } },
      });

      const formatted = this._formatComment(comment);
      return {
        ...formatted,
        parentAuthorUserId: parentComment?.userId || null,
      };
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
    postType = null,
    userId = null,
    authorUserId = null,
    authorVendorId = null,
    hashtag = null,
    cursor = null,
    limit = 20,
  }) {
    const take = Math.min(Math.max(Number(limit) || 20, 1), 50);

    if (feedType === 'FOLLOWING' && !userId) {
      throw new Error('Authentication required for following feed');
    }

    const [{ blockedUserIds, blockedVendorIds }, follows] = await Promise.all([
      this._getBlockedTargets(userId),
      feedType === 'FOLLOWING'
        ? this.prisma.userFollow.findMany({
            where: { followerUserId: userId, status: 'ACCEPTED' },
            select: { followingUserId: true, followingVendorId: true, status: true },
          })
        : Promise.resolve(null),
    ]);

    const where = {
      deletedAt: null,
      archivedAt: null,
      moderationStatus: 'APPROVED',
      visibility: { in: ['PUBLIC', 'FOLLOWERS_ONLY'] },
    };

    if (postType) {
      where.postType = postType;
    }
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
      const acceptedFollows = (follows || []).filter((f) => !f.status || f.status === 'ACCEPTED');
      const followingUserIds = acceptedFollows
        .map((f) => f.followingUserId)
        .filter((id) => Boolean(id) && !blockedUserIds.includes(id));
      const followingVendorIds = acceptedFollows
        .map((f) => f.followingVendorId)
        .filter((id) => Boolean(id) && !blockedVendorIds.includes(id));

      if (followingUserIds.length === 0 && followingVendorIds.length === 0) {
        return {
          items: [],
          nextCursor: null,
          hasMore: false,
        };
      }

      where.OR = [
        { authorUserId: { in: followingUserIds } },
        { authorVendorId: { in: followingVendorIds } },
      ];
    } else if (blockedUserIds.length > 0 || blockedVendorIds.length > 0) {
      where.AND = [];
      if (blockedUserIds.length > 0) {
        where.AND.push({ authorUserId: { notIn: blockedUserIds } });
      }
      if (blockedVendorIds.length > 0) {
        where.AND.push({
          OR: [
            { authorVendorId: null },
            { authorVendorId: { notIn: blockedVendorIds } },
          ],
        });
      }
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
          orderBy: { displayOrder: 'asc' },
          select: {
            id: true,
            postId: true,
            mediaAssetId: true,
            displayOrder: true,
            mediaMetadata: true,
            mediaAsset: {
              select: {
                id: true,
                s3Bucket: true,
                s3Key: true,
                mimeType: true,
                width: true,
                height: true,
              },
            },
          },
        },
        listingTags: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            postId: true,
            listingId: true,
            xCoordinate: true,
            yCoordinate: true,
            listing: {
              select: {
                id: true,
                title: true,
                slug: true,
                listingStatus: true,
                categoryId: true,
                vendorId: true,
                isAvailableOnline: true,
                category: {
                  select: {
                    id: true,
                    name: true,
                    slug: true,
                    verticalType: true,
                  },
                },
                vendor: {
                  select: {
                    id: true,
                    tradeName: true,
                    slug: true,
                    isVerified: true,
                    verificationStatus: true,
                    logoMedia: { select: { id: true, s3Bucket: true, s3Key: true } },
                    branches: {
                      where: { isActive: true },
                      take: 1,
                      orderBy: { createdAt: 'asc' },
                      select: {
                        id: true,
                        vendorId: true,
                        name: true,
                        city: true,
                        isActive: true,
                        isTemporarilyClosed: true,
                      },
                    },
                  },
                },
                variants: {
                  where: { isActive: true },
                  take: 4,
                  select: {
                    id: true,
                    listingId: true,
                    variantTitle: true,
                    vendorSku: true,
                    sellingPrice: true,
                    mrp: true,
                    isActive: true,
                    inventoryBalances: {
                      where: { branch: { isActive: true, isTemporarilyClosed: false } },
                      take: 2,
                      select: {
                        branchId: true,
                        onHandQty: true,
                        reservedQty: true,
                      },
                    },
                  },
                },
                media: {
                  take: 2,
                  orderBy: { displayOrder: 'asc' },
                  select: {
                    isPrimary: true,
                    displayOrder: true,
                    mediaAsset: { select: { id: true, s3Bucket: true, s3Key: true, mimeType: true } },
                  },
                },
              },
            },
          },
        },
        authorUser: {
          select: {
            id: true,
            displayName: true,
            avatarMediaId: true,
            avatarMedia: { select: { id: true, s3Bucket: true, s3Key: true } },
            userProfile: { select: { metadata: true } },
          },
        },
        authorVendor: {
          select: {
            id: true,
            tradeName: true,
            legalName: true,
            slug: true,
            isVerified: true,
            verificationStatus: true,
            logoMediaId: true,
            logoMedia: { select: { id: true, s3Bucket: true, s3Key: true } },
          },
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

    const formatted = items.map((p) => this._formatPost(p, { compact: true }));
    const hydrated = await this._hydratePostsForViewer(formatted, userId);

    return {
      items: hydrated,
      nextCursor,
      hasMore: Boolean(nextCursor),
    };
  }

  /**
   * Retrieve single social post by ID (API-SOC-03).
   */
  async getSocialPostById(postId, currentUserId = null) {
    const post = await this.prisma.socialPost.findUnique({
      where: { id: postId },
      include: {
        mediaItems: {
          include: { mediaAsset: true },
          orderBy: { displayOrder: 'asc' },
        },
        listingTags: {
          orderBy: { createdAt: 'asc' },
          include: {
            listing: {
              include: {
                category: true,
                vendor: {
                  select: {
                    id: true,
                    tradeName: true,
                    slug: true,
                    isVerified: true,
                    verificationStatus: true,
                    logoMedia: true,
                    branches: { where: { isActive: true }, take: 1, orderBy: { createdAt: 'asc' } },
                  },
                },
                variants: {
                  where: { isActive: true },
                  include: {
                    inventoryBalances: {
                      include: {
                        branch: { select: { id: true, name: true, city: true, isActive: true, isTemporarilyClosed: true } },
                      },
                    },
                  },
                },
                media: { include: { mediaAsset: true }, orderBy: { displayOrder: 'asc' } },
              },
            },
          },
        },
        authorUser: {
          select: {
            id: true,
            displayName: true,
            avatarMediaId: true,
            avatarMedia: true,
            userProfile: { select: { isPrivate: true, metadata: true } },
          },
        },
        authorVendor: {
          select: {
            id: true,
            tradeName: true,
            legalName: true,
            slug: true,
            isVerified: true,
            verificationStatus: true,
            logoMediaId: true,
            logoMedia: true,
          },
        },
      },
    });

    if (!post || Boolean(post.deletedAt) || post.moderationStatus === 'REMOVED') {
      return null;
    }

    const isOwner = Boolean(currentUserId && post.authorUserId === currentUserId);

    if ((post.archivedAt || post.visibility === 'ARCHIVED' || post.visibility === 'RESTRICTED') && !isOwner) {
      return null;
    }

    if (!isOwner && currentUserId) {
      const { blockedUserIds, blockedVendorIds } = await this._getBlockedTargets(currentUserId);
      if (
        (post.authorUserId && blockedUserIds.includes(post.authorUserId)) ||
        (post.authorVendorId && blockedVendorIds.includes(post.authorVendorId))
      ) {
        return null;
      }
    }

    const ownerIsPrivate = Boolean(
      post.authorUser?.userProfile?.isPrivate || post.authorUser?.userProfile?.metadata?.isPrivate
    );
    if (!isOwner && !post.authorVendorId && (post.visibility === 'FOLLOWERS_ONLY' || ownerIsPrivate)) {
      let accepted = false;
      if (currentUserId && typeof this.prisma.userFollow?.findFirst === 'function') {
        const follow = await this.prisma.userFollow.findFirst({
          where: {
            followerUserId: currentUserId,
            followingUserId: post.authorUserId,
            status: 'ACCEPTED',
          },
        }).catch(() => null);
        accepted = Boolean(follow && (!follow.status || follow.status === 'ACCEPTED'));
      }
      if (!accepted) {
        throw new AppError('This post is only visible to approved followers', 403, ErrorCodes.FORBIDDEN);
      }
    }

    const [hydrated] = await this._hydratePostsForViewer([this._formatPost(post)], currentUserId);
    return hydrated;
  }

  /**
   * Get comments on a post (API-SOC-05 query).
   * Pinned comments appear at the top, followed by chronological comments.
   */
  async getPostComments({ postId, parentCommentId = null, cursor = null, limit = 20, currentUserId = null }) {
    const take = Math.min(Math.max(Number(limit) || 20, 1), 50);
    const { blockedUserIds } = await this._getBlockedTargets(currentUserId);

    const where = {
      postId,
      parentCommentId: parentCommentId || null,
      deletedAt: null,
      moderationStatus: 'APPROVED',
    };
    if (blockedUserIds.length > 0) {
      where.userId = { notIn: blockedUserIds };
    }

    const comments = await this.prisma.postComment.findMany({
      where,
      take: take + 1,
      skip: cursor ? 1 : 0,
      cursor: cursor ? { id: cursor } : undefined,
      orderBy: [
        { isPinned: 'desc' },
        { createdAt: 'asc' },
      ],
      include: {
        user: {
          select: {
            id: true,
            displayName: true,
            avatarMediaId: true,
            avatarMedia: true,
            userProfile: { select: { metadata: true } },
          },
        },
        likes: currentUserId
          ? {
              where: { userId: currentUserId },
              select: { id: true },
            }
          : false,
        replies: {
          where: {
            deletedAt: null,
            moderationStatus: 'APPROVED',
            ...(blockedUserIds.length > 0 ? { userId: { notIn: blockedUserIds } } : {}),
          },
          orderBy: { createdAt: 'asc' },
          include: {
            user: {
              select: {
                id: true,
                displayName: true,
                avatarMediaId: true,
                avatarMedia: true,
                userProfile: { select: { metadata: true } },
              },
            },
          },
        },
      },
    });

    const visibleComments = blockedUserIds.length > 0
      ? comments.filter((c) => !blockedUserIds.includes(c.userId))
      : comments;

    let nextCursor = null;
    let items = visibleComments;
    if (visibleComments.length > take) {
      nextCursor = visibleComments[take].id;
      items = visibleComments.slice(0, take);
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

  async _resolveUserByIdOrHandle(targetUserId) {
    if (!targetUserId) return null;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(targetUserId));
    if (isUuid) {
      return this.prisma.user.findUnique({
        where: { id: targetUserId },
        include: { userProfile: true },
      });
    }
    const handle = String(targetUserId).trim().replace(/^@/, '').toLowerCase();
    let user = null;
    if (typeof this.prisma.user.findFirst === 'function') {
      user = await this.prisma.user.findFirst({
        where: {
          isActive: true,
          isSuspended: false,
          OR: [
            { userProfile: { is: { metadata: { path: ['username'], equals: handle } } } },
            { displayName: { equals: handle.replace(/_/g, ' '), mode: 'insensitive' } },
            { displayName: { equals: handle, mode: 'insensitive' } },
          ],
        },
        include: { userProfile: true },
      }).catch(() => null);
    }
    if (!user) {
      user = await this.prisma.user.findUnique({
        where: { id: targetUserId },
        include: { userProfile: true },
      }).catch(() => null);
    }
    return user;
  }

  _postOwnerInclude() {
    return {
      mediaItems: {
        include: { mediaAsset: true },
        orderBy: { displayOrder: 'asc' },
      },
      listingTags: {
        include: {
          listing: {
            include: {
              vendor: {
                select: {
                  id: true,
                  tradeName: true,
                  slug: true,
                  logoMedia: true,
                  branches: { where: { isActive: true }, take: 1, orderBy: { createdAt: 'asc' } },
                },
              },
              variants: {
                where: { isActive: true },
                include: {
                  inventoryBalances: {
                    include: {
                      branch: { select: { id: true, name: true, city: true, isActive: true, isTemporarilyClosed: true } },
                    },
                  },
                },
              },
              media: { include: { mediaAsset: true }, orderBy: { displayOrder: 'asc' } },
            },
          },
        },
      },
      authorUser: {
        select: {
          id: true,
          displayName: true,
          avatarMediaId: true,
          avatarMedia: true,
          userProfile: { select: { isPrivate: true, metadata: true } },
        },
      },
      authorVendor: {
        select: { id: true, tradeName: true, legalName: true, slug: true, logoMediaId: true, logoMedia: true },
      },
    };
  }

  /**
   * Check whether a mutual user block or user->vendor block exists.
   */
  async isBlocked({ userIdA, userIdB = null, vendorId = null }) {
    if (!userIdA || typeof this.prisma.userBlock?.findFirst !== 'function') {
      return false;
    }
    try {
      if (vendorId) {
        const block = await this.prisma.userBlock.findFirst({
          where: { blockerUserId: userIdA, blockedVendorId: vendorId },
        });
        return Boolean(block);
      }
      if (userIdB && userIdA !== userIdB) {
        const block = await this.prisma.userBlock.findFirst({
          where: {
            OR: [
              { blockerUserId: userIdA, blockedUserId: userIdB },
              { blockerUserId: userIdB, blockedUserId: userIdA },
            ],
          },
        });
        return Boolean(block);
      }
    } catch {
      return false;
    }
    return false;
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
   * Get followers list with cursor pagination and search (supports both Users and Vendor Storefronts)
   */
  async getFollowers(targetUserId, { currentUserId = null, limit = 20, cursor = null, search = '' } = {}) {
    const target = await this._resolveUserByIdOrHandle(targetUserId);
    let targetVendor = null;

    if (!target && typeof this.prisma.vendor?.findFirst === 'function') {
      const cleanId = String(targetUserId || '').trim();
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId);
      targetVendor = await this.prisma.vendor.findFirst({
        where: isUuid ? { id: cleanId } : { slug: cleanId.toLowerCase() },
        select: { id: true, tradeName: true, slug: true },
      }).catch(() => null);
    }

    if (!target && !targetVendor) {
      throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    }

    const isOwner = Boolean(target && currentUserId && currentUserId === target.id);
    const [{ blockedUserIds, blockedVendorIds }, access] = await Promise.all([
      this._getBlockedTargets(currentUserId),
      this._loadProfileAccess(target, currentUserId),
    ]);

    if (targetVendor) {
      if (blockedVendorIds.includes(targetVendor.id)) {
        throw new AppError('Storefront not found', 404, ErrorCodes.NOT_FOUND);
      }
    } else {
      const isPrivate = Boolean(target.userProfile?.isPrivate || target.userProfile?.metadata?.isPrivate);

      if (access.blocked) {
        throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
      }

      if (isPrivate && !isOwner) {
        if (!access.isAcceptedFollower) {
          throw new AppError('This account is private. Follow this account to see their followers.', 403, ErrorCodes.FORBIDDEN);
        }
      }
    }

    const where = targetVendor
      ? { followingVendorId: targetVendor.id, status: 'ACCEPTED' }
      : { followingUserId: target.id, status: 'ACCEPTED' };

    if (blockedUserIds.length > 0) {
      where.followerUserId = { notIn: blockedUserIds };
    }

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
            avatarMedia: true,
            userProfile: { select: { isPrivate: true, metadata: true } },
          },
        },
      },
    };

    if (cursor) {
      queryOptions.cursor = { id: cursor };
      queryOptions.skip = 1;
    }

    const [records, countedTotal] = await Promise.all([
      this.prisma.userFollow.findMany(queryOptions),
      this.prisma.userFollow.count({ where }).catch(() => null),
    ]);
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
          const mappedStatus = !vf.status || vf.status === 'ACCEPTED'
            ? 'FOLLOWING'
            : vf.status === 'PENDING'
            ? 'REQUESTED'
            : 'NOT_FOLLOWING';
          viewerFollowsMap[vf.followingUserId] = mappedStatus;
        });
      } catch {
        // Fallback gracefully
      }
    }

    const formatted = items.map((r) => {
      const u = r.followerUser || {};
      const status = u.id === currentUserId ? 'SELF' : (viewerFollowsMap[u.id] || 'NOT_FOLLOWING');
      const meta = u.userProfile?.metadata || {};
      const avatarUrl = meta.avatarUrl || resolveMediaAssetUrl(u.avatarMedia, { preferThumbnail: true }) || null;
      return {
        id: r.id,
        entityId: u.id,
        entityType: 'USER',
        userId: u.id,
        displayName: u.displayName || 'WYNKIE User',
        username: meta.username || u.displayName?.toLowerCase().replace(/\s+/g, '_') || 'user',
        avatarMediaId: u.avatarMediaId,
        avatarUrl,
        isPrivate: Boolean(u.userProfile?.isPrivate || meta.isPrivate),
        followStatus: status,
        followedAt: r.createdAt,
      };
    });

    const total = countedTotal ?? formatted.length;

    return {
      items: formatted,
      total,
      hasMore,
      nextCursor,
    };
  }

  /**
   * Whether the viewer is blocked by / blocking a profile, and whether they follow it when it is private.
   */
  async _loadProfileAccess(target, viewerUserId) {
    if (!target || !viewerUserId || viewerUserId === target.id) {
      return { blocked: false, isAcceptedFollower: false };
    }
    const isPrivate = Boolean(target.userProfile?.isPrivate || target.userProfile?.metadata?.isPrivate);
    const [blocked, follow] = await Promise.all([
      this.isBlocked({ userIdA: viewerUserId, userIdB: target.id }),
      isPrivate
        ? this.prisma.userFollow.findFirst({
          where: { followerUserId: viewerUserId, followingUserId: target.id, status: 'ACCEPTED' },
        })
        : null,
    ]);
    return { blocked, isAcceptedFollower: Boolean(follow) };
  }

  /**
   * Get following list with cursor pagination and search
   */
  async getFollowing(targetUserId, { currentUserId = null, limit = 20, cursor = null, search = '' } = {}) {
    const target = await this._resolveUserByIdOrHandle(targetUserId);
    if (!target) {
      throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    }

    const isPrivate = Boolean(target.userProfile?.isPrivate || target.userProfile?.metadata?.isPrivate);
    const isOwner = Boolean(currentUserId && currentUserId === target.id);

    const [{ blockedUserIds, blockedVendorIds }, access] = await Promise.all([
      this._getBlockedTargets(currentUserId),
      this._loadProfileAccess(target, currentUserId),
    ]);

    if (access.blocked) {
      throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (isPrivate && !isOwner && !access.isAcceptedFollower) {
      throw new AppError('This account is private. Follow this account to see who they follow.', 403, ErrorCodes.FORBIDDEN);
    }

    const where = {
      followerUserId: target.id,
      status: 'ACCEPTED',
    };

    if (blockedUserIds.length > 0 || blockedVendorIds.length > 0) {
      where.AND = [];
      if (blockedUserIds.length > 0) {
        where.AND.push({
          OR: [
            { followingUserId: null },
            { followingUserId: { notIn: blockedUserIds } },
          ],
        });
      }
      if (blockedVendorIds.length > 0) {
        where.AND.push({
          OR: [
            { followingVendorId: null },
            { followingVendorId: { notIn: blockedVendorIds } },
          ],
        });
      }
    }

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
            avatarMedia: true,
            userProfile: { select: { isPrivate: true, metadata: true } },
          },
        },
        followingVendor: {
          select: {
            id: true,
            tradeName: true,
            legalName: true,
            slug: true,
            logoMediaId: true,
            logoMedia: true,
            isVerified: true,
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

    const viewerUserFollowMap = {};
    const viewerVendorFollowMap = {};
    if (currentUserId && !isOwner && typeof this.prisma.userFollow?.findMany === 'function') {
      const targetUserIds = items.map((r) => r.followingUser?.id).filter(Boolean);
      const targetVendorIds = items.map((r) => r.followingVendor?.id).filter(Boolean);
      const followOr = [];
      if (targetUserIds.length > 0) followOr.push({ followingUserId: { in: targetUserIds } });
      if (targetVendorIds.length > 0) followOr.push({ followingVendorId: { in: targetVendorIds } });
      if (followOr.length > 0) {
        try {
          const viewerFollows = await this.prisma.userFollow.findMany({
            where: {
              followerUserId: currentUserId,
              OR: followOr,
            },
          });
          viewerFollows.forEach((vf) => {
            const mappedStatus = !vf.status || vf.status === 'ACCEPTED' ? 'FOLLOWING' : vf.status === 'PENDING' ? 'REQUESTED' : 'NOT_FOLLOWING';
            if (vf.followingUserId) viewerUserFollowMap[vf.followingUserId] = mappedStatus;
            if (vf.followingVendorId) viewerVendorFollowMap[vf.followingVendorId] = mappedStatus;
          });
        } catch {
          // Graceful fallback
        }
      }
    }

    const formatted = items.map((r) => {
      if (r.followingVendor) {
        const v = r.followingVendor;
        return {
          id: r.id,
          entityId: v.id,
          entityType: 'VENDOR',
          slug: v.slug || v.id,
          displayName: v.tradeName || v.legalName || 'Store',
          username: v.slug || v.tradeName?.toLowerCase().replace(/\s+/g, '_') || 'store',
          isVerified: Boolean(v.isVerified || v.verificationStatus === 'APPROVED' || v.verificationStatus === 'VERIFIED'),
          avatarMediaId: v.logoMediaId || null,
          avatarUrl: resolveMediaAssetUrl(v.logoMedia, { preferThumbnail: true }) || null,
          followStatus: isOwner ? 'FOLLOWING' : (viewerVendorFollowMap[v.id] || 'NOT_FOLLOWING'),
          followedAt: r.createdAt,
        };
      }

      const u = r.followingUser || {};
      const meta = u.userProfile?.metadata || {};
      const avatarUrl = meta.avatarUrl || resolveMediaAssetUrl(u.avatarMedia, { preferThumbnail: true }) || null;
      return {
        id: r.id,
        entityId: u.id,
        entityType: 'USER',
        displayName: u.displayName || 'WYNKIE User',
        username: meta.username || u.displayName?.toLowerCase().replace(/\s+/g, '_') || 'user',
        avatarMediaId: u.avatarMediaId,
        avatarUrl,
        isPrivate: Boolean(u.userProfile?.isPrivate || meta.isPrivate),
        followStatus: u.id === currentUserId ? 'SELF' : isOwner ? 'FOLLOWING' : (viewerUserFollowMap[u.id] || 'NOT_FOLLOWING'),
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
   * Get user posts with privacy, archive, and block enforcement
   */
  async getUserPosts(targetUserId, { currentUserId = null, limit = 18, cursor = null } = {}) {
    const target = await this._resolveUserByIdOrHandle(targetUserId);
    if (!target) {
      throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    }

    const isPrivate = Boolean(target.userProfile?.isPrivate || target.userProfile?.metadata?.isPrivate);
    const isOwner = Boolean(currentUserId && currentUserId === target.id);

    if (!isOwner && currentUserId) {
      const blocked = await this.isBlocked({ userIdA: currentUserId, userIdB: target.id });
      if (blocked) {
        return {
          isPrivate,
          isBlocked: true,
          isLocked: true,
          items: [],
          total: 0,
          hasMore: false,
          nextCursor: null,
        };
      }
    }

    if (isPrivate && !isOwner) {
      const isAcceptedFollower = currentUserId ? await this.prisma.userFollow.findFirst({
        where: {
          followerUserId: currentUserId,
          followingUserId: target.id,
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
          nextCursor: null,
        };
      }
    }

    const take = Math.min(Math.max(Number(limit) || 18, 1), 50);
    const where = {
      authorUserId: target.id,
      deletedAt: null,
      archivedAt: null,
      moderationStatus: { not: 'REMOVED' },
      visibility: isOwner ? { in: ['PUBLIC', 'FOLLOWERS_ONLY', 'RESTRICTED'] } : { in: ['PUBLIC', 'FOLLOWERS_ONLY'] },
    };

    const queryOptions = {
      where,
      take: take + 1,
      orderBy: { createdAt: 'desc' },
      include: this._postOwnerInclude(),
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

    const formatted = items.map((p) => this._formatPost(p));
    const hydrated = await this._hydratePostsForViewer(formatted, currentUserId);

    return {
      isPrivate,
      isLocked: false,
      items: hydrated,
      total,
      hasMore,
      nextCursor,
    };
  }

  /**
   * Update an owned post's caption, visibility, or listing tags (media is immutable after publication).
   */
  async updateSocialPost({
    postId,
    actorUserId,
    vendorScopes = [],
    caption,
    visibility,
    listingTags,
  }) {
    const post = await this.prisma.socialPost.findUnique({ where: { id: postId } });
    this._assertPostOwnership(post, actorUserId, vendorScopes);

    if (post.deletedAt) {
      throw new AppError('Cannot edit a deleted post. Recover it first.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    if (visibility !== undefined) {
      const validEditable = ['PUBLIC', 'FOLLOWERS_ONLY', 'RESTRICTED'];
      if (!validEditable.includes(visibility)) {
        throw new AppError(`Invalid visibility "${visibility}". Must be one of: ${validEditable.join(', ')}`, 400, ErrorCodes.VALIDATION_ERROR);
      }
      if (post.archivedAt || post.visibility === 'ARCHIVED') {
        throw new AppError('Restore archived post before changing visibility', 400, ErrorCodes.VALIDATION_ERROR);
      }
    }

    if (Array.isArray(listingTags) && listingTags.length > 0 && typeof this.prisma.vendorListing?.findMany === 'function') {
      const listingIds = listingTags.map((t) => t.listingId);
      const listings = await this.prisma.vendorListing.findMany({
        where: { id: { in: listingIds } },
      });
      if (listings.length !== listingIds.length) {
        throw new AppError('One or more tagged listings do not exist', 404, ErrorCodes.NOT_FOUND);
      }
    }

    const updateData = {};
    if (caption !== undefined) {
      updateData.caption = caption === null ? null : String(caption).trim();
    }
    if (visibility !== undefined) {
      updateData.visibility = visibility;
    }

    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(updateData).length > 0) {
        await tx.socialPost.update({
          where: { id: postId },
          data: updateData,
        });
      }

      if (Array.isArray(listingTags) && typeof tx.postListingTag?.deleteMany === 'function') {
        await tx.postListingTag.deleteMany({ where: { postId } });
        for (const tag of listingTags) {
          await tx.postListingTag.create({
            data: {
              postId,
              listingId: tag.listingId,
              xCoordinate: tag.xCoordinate ?? null,
              yCoordinate: tag.yCoordinate ?? null,
            },
          });
        }
      }
    });

    const refreshed = await this.prisma.socialPost.findUnique({
      where: { id: postId },
      include: this._postOwnerInclude(),
    });
    const [hydrated] = await this._hydratePostsForViewer([this._formatPost(refreshed)], actorUserId);
    return hydrated;
  }

  /**
   * Archive an owned post, hiding it from feeds/public profile while retaining it privately.
   */
  async archiveSocialPost({ postId, actorUserId, vendorScopes = [] }) {
    const post = await this.prisma.socialPost.findUnique({ where: { id: postId } });
    this._assertPostOwnership(post, actorUserId, vendorScopes);

    if (post.deletedAt) {
      throw new AppError('Deleted post cannot be archived', 400, ErrorCodes.VALIDATION_ERROR);
    }

    if (!post.archivedAt && post.visibility !== 'ARCHIVED') {
      const previousVisibility = ['PUBLIC', 'FOLLOWERS_ONLY', 'RESTRICTED'].includes(post.visibility)
        ? post.visibility
        : 'PUBLIC';
      await this.prisma.socialPost.update({
        where: { id: postId },
        data: {
          visibility: 'ARCHIVED',
          previousVisibility,
          archivedAt: new Date(),
        },
      });
    }

    const refreshed = await this.prisma.socialPost.findUnique({
      where: { id: postId },
      include: this._postOwnerInclude(),
    });
    const [hydrated] = await this._hydratePostsForViewer([this._formatPost(refreshed)], actorUserId);
    return hydrated;
  }

  /**
   * Restore an archived post back to its previous visibility.
   */
  async restoreSocialPost({ postId, actorUserId, vendorScopes = [] }) {
    const post = await this.prisma.socialPost.findUnique({ where: { id: postId } });
    this._assertPostOwnership(post, actorUserId, vendorScopes);

    if (post.deletedAt) {
      throw new AppError('Deleted post must be recovered from Recently Deleted first', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const targetVisibility = ['PUBLIC', 'FOLLOWERS_ONLY', 'RESTRICTED'].includes(post.previousVisibility)
      ? post.previousVisibility
      : 'PUBLIC';

    await this.prisma.socialPost.update({
      where: { id: postId },
      data: {
        visibility: targetVisibility,
        archivedAt: null,
        previousVisibility: null,
      },
    });

    const refreshed = await this.prisma.socialPost.findUnique({
      where: { id: postId },
      include: this._postOwnerInclude(),
    });
    const [hydrated] = await this._hydratePostsForViewer([this._formatPost(refreshed)], actorUserId);
    return hydrated;
  }

  /**
   * Soft-delete an owned post into a controlled 30-day Recently Deleted retention state.
   */
  async softDeleteSocialPost({ postId, actorUserId, vendorScopes = [] }) {
    const post = await this.prisma.socialPost.findUnique({ where: { id: postId } });
    this._assertPostOwnership(post, actorUserId, vendorScopes);

    const deletedAt = post.deletedAt ? new Date(post.deletedAt) : new Date();
    if (!post.deletedAt) {
      const previousVisibility = ['PUBLIC', 'FOLLOWERS_ONLY', 'RESTRICTED'].includes(post.visibility)
        ? post.visibility
        : (post.previousVisibility || 'PUBLIC');
      await this.prisma.socialPost.update({
        where: { id: postId },
        data: {
          deletedAt,
          archivedAt: null,
          previousVisibility,
        },
      });
    }

    const purgeAfter = new Date(deletedAt.getTime() + 30 * 24 * 60 * 60 * 1000);
    return {
      postId,
      status: 'RECENTLY_DELETED',
      deletedAt: deletedAt.toISOString(),
      retentionDays: 30,
      purgeAfter: purgeAfter.toISOString(),
      recoverable: true,
    };
  }

  /**
   * Recover a soft-deleted post within the 30-day retention window.
   */
  async recoverSocialPost({ postId, actorUserId, vendorScopes = [] }) {
    const post = await this.prisma.socialPost.findUnique({ where: { id: postId } });
    this._assertPostOwnership(post, actorUserId, vendorScopes);

    if (!post.deletedAt) {
      throw new AppError('Post is not in Recently Deleted', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const elapsedMs = Date.now() - new Date(post.deletedAt).getTime();
    const maxRetentionMs = 30 * 24 * 60 * 60 * 1000;
    if (elapsedMs > maxRetentionMs) {
      throw new AppError('30-day recovery window has expired for this post', 410, ErrorCodes.VALIDATION_ERROR);
    }

    const targetVisibility = ['PUBLIC', 'FOLLOWERS_ONLY', 'RESTRICTED'].includes(post.previousVisibility)
      ? post.previousVisibility
      : 'PUBLIC';

    await this.prisma.socialPost.update({
      where: { id: postId },
      data: {
        deletedAt: null,
        archivedAt: null,
        visibility: targetVisibility,
        previousVisibility: null,
      },
    });

    const refreshed = await this.prisma.socialPost.findUnique({
      where: { id: postId },
      include: this._postOwnerInclude(),
    });
    const [hydrated] = await this._hydratePostsForViewer([this._formatPost(refreshed)], actorUserId);
    return hydrated;
  }

  /**
   * List owner's archived posts.
   */
  async getOwnerArchivedPosts({ userId, vendorScopes = [], limit = 24, cursor = null }) {
    const staffVendorIds = Array.isArray(vendorScopes)
      ? vendorScopes.map((s) => s.vendorId).filter(Boolean)
      : [];
    const authorOr = [{ authorUserId: userId }];
    if (staffVendorIds.length > 0) {
      authorOr.push({ authorVendorId: { in: staffVendorIds } });
    }

    const take = Math.min(Math.max(Number(limit) || 24, 1), 50);
    const where = {
      deletedAt: null,
      AND: [
        { OR: authorOr },
        { OR: [{ archivedAt: { not: null } }, { visibility: 'ARCHIVED' }] },
      ],
    };

    const queryOptions = {
      where,
      take: take + 1,
      orderBy: { createdAt: 'desc' },
      include: this._postOwnerInclude(),
    };
    if (cursor) {
      queryOptions.cursor = { id: cursor };
      queryOptions.skip = 1;
    }

    const posts = await this.prisma.socialPost.findMany(queryOptions);
    const hasMore = posts.length > take;
    const items = hasMore ? posts.slice(0, take) : posts;
    const nextCursor = hasMore ? items[items.length - 1].id : null;

    const hydrated = await this._hydratePostsForViewer(
      items.map((p) => this._formatPost(p)),
      userId
    );
    return { items: hydrated, hasMore, nextCursor };
  }

  /**
   * List owner's recoverable soft-deleted posts within the 30-day window.
   */
  async getOwnerDeletedPosts({ userId, vendorScopes = [], limit = 24, cursor = null }) {
    const staffVendorIds = Array.isArray(vendorScopes)
      ? vendorScopes.map((s) => s.vendorId).filter(Boolean)
      : [];
    const authorOr = [{ authorUserId: userId }];
    if (staffVendorIds.length > 0) {
      authorOr.push({ authorVendorId: { in: staffVendorIds } });
    }

    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const take = Math.min(Math.max(Number(limit) || 24, 1), 50);
    const where = {
      deletedAt: { gte: cutoff },
      OR: authorOr,
    };

    const queryOptions = {
      where,
      take: take + 1,
      orderBy: { deletedAt: 'desc' },
      include: this._postOwnerInclude(),
    };
    if (cursor) {
      queryOptions.cursor = { id: cursor };
      queryOptions.skip = 1;
    }

    const posts = await this.prisma.socialPost.findMany(queryOptions);
    const hasMore = posts.length > take;
    const items = hasMore ? posts.slice(0, take) : posts;
    const nextCursor = hasMore ? items[items.length - 1].id : null;

    const hydrated = await this._hydratePostsForViewer(
      items.map((p) => this._formatPost(p)),
      userId
    );

    const annotated = hydrated.map((p) => {
      const deletedAtMs = p.deletedAt ? new Date(p.deletedAt).getTime() : Date.now();
      const purgeAfterMs = deletedAtMs + 30 * 24 * 60 * 60 * 1000;
      const daysRemaining = Math.max(0, Math.ceil((purgeAfterMs - Date.now()) / (24 * 60 * 60 * 1000)));
      return {
        ...p,
        purgeAfter: new Date(purgeAfterMs).toISOString(),
        daysRemaining,
        retentionDays: 30,
      };
    });

    return { items: annotated, hasMore, nextCursor };
  }

  /**
   * Soft-delete an owned comment (or comment on an owned post).
   */
  async deletePostComment({ commentId, actorUserId, vendorScopes = [] }) {
    const comment = await this.prisma.postComment.findUnique({
      where: { id: commentId },
      include: {
        post: {
          select: { id: true, authorUserId: true, authorVendorId: true },
        },
      },
    });
    if (!comment || comment.deletedAt) {
      throw new AppError(`Comment ${commentId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const staffVendorIds = Array.isArray(vendorScopes)
      ? vendorScopes.map((s) => s.vendorId).filter(Boolean)
      : [];
    const isCommentAuthor = comment.userId === actorUserId;
    const isPostAuthor = Boolean(
      comment.post &&
      (comment.post.authorUserId === actorUserId ||
        (comment.post.authorVendorId && staffVendorIds.includes(comment.post.authorVendorId)))
    );

    if (!isCommentAuthor && !isPostAuthor) {
      throw new AppError('Forbidden: You cannot delete another user comment', 403, ErrorCodes.FORBIDDEN);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.postComment.update({
        where: { id: commentId },
        data: { deletedAt: new Date() },
      });
      await tx.socialPost.update({
        where: { id: comment.postId },
        data: { commentCount: { decrement: 1 } },
      }).catch(() => {});
    });

    return {
      commentId,
      postId: comment.postId,
      deleted: true,
    };
  }

  /**
   * Block a user or vendor and dissolve follow edges.
   */
  async blockTarget({ blockerUserId, blockedUserId = null, blockedVendorId = null, reason = null }) {
    if ((!blockedUserId && !blockedVendorId) || (blockedUserId && blockedVendorId)) {
      throw new AppError('Specify either blockedUserId or blockedVendorId', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (blockedUserId && blockedUserId === blockerUserId) {
      throw new AppError('Self-blocking is not permitted', 400, ErrorCodes.VALIDATION_ERROR);
    }

    if (blockedUserId) {
      const user = await this.prisma.user.findUnique({ where: { id: blockedUserId } });
      if (!user || user.isActive === false) {
        throw new AppError(`User ${blockedUserId} not found`, 404, ErrorCodes.NOT_FOUND);
      }
    }
    if (blockedVendorId) {
      const vendor = await this.prisma.vendor.findUnique({ where: { id: blockedVendorId } });
      if (!vendor) {
        throw new AppError(`Vendor ${blockedVendorId} not found`, 404, ErrorCodes.NOT_FOUND);
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.userBlock.findFirst({
        where: {
          blockerUserId,
          ...(blockedUserId ? { blockedUserId } : { blockedVendorId }),
        },
      });

      const block = existing || (await tx.userBlock.create({
        data: {
          blockerUserId,
          blockedUserId,
          blockedVendorId,
          reason: reason ? String(reason).trim() : null,
        },
      }));

      // Dissolve follow links so blocked user/vendor cannot see/receive follower access
      if (blockedUserId && typeof tx.userFollow?.deleteMany === 'function') {
        await tx.userFollow.deleteMany({
          where: {
            OR: [
              { followerUserId: blockerUserId, followingUserId: blockedUserId },
              { followerUserId: blockedUserId, followingUserId: blockerUserId },
            ],
          },
        });
      }
      if (blockedVendorId && typeof tx.userFollow?.deleteMany === 'function') {
        await tx.userFollow.deleteMany({
          where: { followerUserId: blockerUserId, followingVendorId: blockedVendorId },
        });
      }

      return {
        alreadyBlocked: Boolean(existing),
        block,
        targetType: blockedVendorId ? 'VENDOR' : 'USER',
        targetId: blockedVendorId || blockedUserId,
      };
    });
  }

  /**
   * Unblock a previously blocked user or vendor.
   */
  async unblockTarget({ blockerUserId, targetId, targetType = null }) {
    if (!blockerUserId || !targetId) {
      throw new AppError('Target ID is required to unblock', 400, ErrorCodes.VALIDATION_ERROR);
    }
    const normalizedType = targetType ? String(targetType).toUpperCase() : null;
    const where = { blockerUserId };
    if (normalizedType === 'VENDOR') {
      where.blockedVendorId = targetId;
    } else if (normalizedType === 'USER') {
      where.blockedUserId = targetId;
    } else {
      where.OR = [{ blockedUserId: targetId }, { blockedVendorId: targetId }];
    }

    const result = await this.prisma.userBlock.deleteMany({ where });
    return {
      unblocked: (result?.count || 0) > 0,
      targetId,
    };
  }

  /**
   * List accounts blocked by the authenticated user.
   */
  async listBlocks(blockerUserId) {
    if (typeof this.prisma.userBlock?.findMany !== 'function') {
      return [];
    }
    const blocks = await this.prisma.userBlock.findMany({
      where: { blockerUserId },
      orderBy: { createdAt: 'desc' },
      include: {
        blockedUser: {
          select: {
            id: true,
            displayName: true,
            avatarMediaId: true,
            avatarMedia: true,
            userProfile: { select: { metadata: true } },
          },
        },
        blockedVendor: {
          select: {
            id: true,
            tradeName: true,
            legalName: true,
            slug: true,
            logoMediaId: true,
            logoMedia: true,
            isVerified: true,
            verificationStatus: true,
          },
        },
      },
    });

    return blocks.map((b) => {
      if (b.blockedVendor) {
        const v = b.blockedVendor;
        return {
          id: b.id,
          targetType: 'VENDOR',
          targetId: v.id,
          slug: v.slug || v.id,
          displayName: v.tradeName || v.legalName || 'Store',
          username: v.slug || v.tradeName?.toLowerCase().replace(/\s+/g, '_') || 'store',
          avatarUrl: resolveMediaAssetUrl(v.logoMedia, { preferThumbnail: true }) || null,
          isVerified: Boolean(v.isVerified || v.verificationStatus === 'APPROVED' || v.verificationStatus === 'VERIFIED'),
          reason: b.reason || null,
          createdAt: b.createdAt,
        };
      }
      const u = b.blockedUser || {};
      const meta = u.userProfile?.metadata || {};
      return {
        id: b.id,
        targetType: 'USER',
        targetId: b.blockedUserId || u.id,
        displayName: u.displayName || 'WYNKIE User',
        username: meta.username || u.displayName?.toLowerCase().replace(/\s+/g, '_') || 'user',
        avatarUrl: meta.avatarUrl || resolveMediaAssetUrl(u.avatarMedia, { preferThumbnail: true }) || null,
        isVerified: false,
        reason: b.reason || null,
        createdAt: b.createdAt,
      };
    });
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
            avatarMedia: true,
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
        avatarUrl: meta.avatarUrl || resolveMediaAssetUrl(u.avatarMedia, { preferThumbnail: true }) || null,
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
      throw new AppError('Follow request not found or unauthorized', 404, ErrorCodes.NOT_FOUND);
    }

    const updated = await this.prisma.userFollow.update({
      where: { id: requestId },
      data: { status: 'ACCEPTED' },
    });

    try {
      if (this.prisma.userNotification?.create) {
        const notif = await this.prisma.userNotification.create({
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
        try {
          const { sseManager } = require('../infrastructure/realtime/sseManager');
          sseManager.broadcastToUser(request.followerUserId, 'notification.received', notif);
        } catch {
          // Non-blocking SSE
        }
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
      throw new AppError('Follow request not found or unauthorized', 404, ErrorCodes.NOT_FOUND);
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
            select: { id: true, displayName: true, email: true },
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

