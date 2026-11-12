// =========================================================================
// ONE KEEP — Social Feed & Community Service (MOD-12)
// Handles posts, media attachments, listing tags, follows, reactions,
// nested comments, and discovery feed algorithms.
// =========================================================================

const SocialCommunityRepository = require('../repositories/SocialCommunityRepository');
const { CacheService } = require('../infrastructure/cache/cache.service');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class SocialService {
  constructor({
    socialRepo = null,
    cacheService = null,
    prisma = null,
  } = {}) {
    this.prisma = prisma || getPrismaClient();
    this.socialRepo = socialRepo || new SocialCommunityRepository(this.prisma);
    this.cacheService = cacheService || new CacheService();
  }

  async _emitNotification({
    recipientUserId,
    actorUserId = null,
    vendorId = null,
    notificationType,
    title,
    body,
    referenceType = null,
    referenceId = null,
    actionUrl = null,
  }) {
    if (!recipientUserId || (actorUserId && recipientUserId === actorUserId)) {
      return;
    }
    try {
      if (actorUserId && typeof this.socialRepo.isBlocked === 'function') {
        const blocked = await this.socialRepo.isBlocked({
          userIdA: recipientUserId,
          userIdB: actorUserId,
        });
        if (blocked) return;
      }
      if (typeof this.prisma.userNotification?.create !== 'function') {
        return;
      }
      const safeRefId = referenceId && UUID_REGEX.test(String(referenceId)) ? referenceId : null;
      const safeVendorId = vendorId && UUID_REGEX.test(String(vendorId)) ? vendorId : null;
      const notif = await this.prisma.userNotification.create({
        data: {
          recipientUserId,
          actorUserId: actorUserId || null,
          vendorId: safeVendorId,
          notificationType,
          title,
          body,
          referenceType,
          referenceId: safeRefId,
          actionUrl,
        },
      });
      try {
        const { sseManager } = require('../infrastructure/realtime/sseManager');
        sseManager.broadcastToUser(recipientUserId, 'notification.received', notif);
      } catch {
        // Non-blocking SSE
      }
    } catch {
      // Non-blocking notification persistence
    }
  }

  /**
   * Create a social feed post (API-SOC-01).
   */
  async createPost(data, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to create a post', 401, ErrorCodes.UNAUTHORIZED);
    }

    const authorUserId = userContext.id;
    let authorVendorId = data.authorVendorId || null;

    // If posting on behalf of a vendor, verify vendor membership & permissions
    if (authorVendorId) {
      const hasScope = Array.isArray(userContext.vendorScopes) &&
        userContext.vendorScopes.some((s) => s.vendorId === authorVendorId);
      const isVendorStaff = userContext.vendorId === authorVendorId || hasScope;
      const isAdmin = ['ADMIN', 'SUPER_ADMIN', 'CORE_ADMIN', 'DISTRICT_ADMIN'].includes(userContext.role);
      if (!isVendorStaff && !isAdmin) {
        throw new AppError('Unauthorized: You cannot post on behalf of this vendor', 403, ErrorCodes.FORBIDDEN);
      }
    }

    // Map post type synonyms to canonical database enum values
    let postType = data.postType || 'STANDARD';
    if (postType === 'SHORT_VIDEO') postType = 'REEL_VIDEO';
    if (postType === 'COMMUNITY_UPDATE') postType = 'ANNOUNCEMENT';
    if (postType === 'PROMOTION') postType = 'STANDARD';

    const validTypes = ['STANDARD', 'REEL_VIDEO', 'ANNOUNCEMENT', 'PRODUCT_SHOWCASE'];
    if (!validTypes.includes(postType)) {
      throw new AppError(`Invalid post type: ${data.postType}. Must be one of: ${validTypes.join(', ')}`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Validate media assets ownership if provided
    const mediaAssetIds = [...(data.mediaAssetIds || [])];

    // If media URLs/data provided without existing mediaAsset IDs, create MediaAsset records
    const rawMediaInputs = [
      ...(Array.isArray(data.mediaUrls) ? data.mediaUrls : []),
      data.mediaUrl,
      data.imageUrl,
      data.image,
    ].filter(Boolean);

    if (rawMediaInputs.length > 0 && mediaAssetIds.length === 0) {
      const crypto = require('crypto');
      for (let i = 0; i < Math.min(rawMediaInputs.length, 5); i++) {
        const raw = String(rawMediaInputs[i]);
        try {
          const isVideo = postType === 'REEL_VIDEO' || raw.includes('.mp4') || raw.startsWith('data:video');
          const sha256 = crypto.createHash('sha256').update(raw).digest('hex');
          const uniqueKey = raw.startsWith('http://') || raw.startsWith('https://')
            ? raw
            : `post-assets/${authorUserId}/${sha256.slice(0, 16)}_${Date.now()}`;

          const asset = await this.prisma.mediaAsset.create({
            data: {
              uploadedByUserId: authorUserId,
              vendorId: authorVendorId || null,
              s3Bucket: 'wynkie-public-media',
              s3Key: uniqueKey,
              originalFileName: isVideo ? `video_${i + 1}.mp4` : `image_${i + 1}.jpg`,
              mimeType: isVideo ? 'video/mp4' : 'image/jpeg',
              fileSizeBytes: BigInt(raw.length > 100 ? raw.length : 1024),
              contentSha256: sha256,
            },
          });
          mediaAssetIds.push(asset.id);
        } catch (_) {
          // If creation fails (e.g. duplicate key or constraint), continue gracefully
        }
      }
    }

    if (mediaAssetIds.length > 0) {
      const assets = await this.prisma.mediaAsset.findMany({
        where: { id: { in: mediaAssetIds } },
      });
      if (assets.length !== mediaAssetIds.length) {
        throw new AppError('One or more media assets were not found', 404, ErrorCodes.NOT_FOUND);
      }
    }

    // Validate listing tags if provided
    const listingTags = data.listingTags || [];
    if (listingTags.length > 0) {
      const listingIds = listingTags.map((t) => t.listingId);
      const listings = await this.prisma.vendorListing.findMany({
        where: { id: { in: listingIds } },
      });
      if (listings.length !== listingIds.length) {
        throw new AppError('One or more tagged listings do not exist', 404, ErrorCodes.NOT_FOUND);
      }

      // Check coordinates bounds [0, 100]
      for (const tag of listingTags) {
        if (tag.xCoordinate !== undefined && (tag.xCoordinate < 0 || tag.xCoordinate > 100)) {
          throw new AppError('xCoordinate must be between 0 and 100 percentage', 400, ErrorCodes.VALIDATION_ERROR);
        }
        if (tag.yCoordinate !== undefined && (tag.yCoordinate < 0 || tag.yCoordinate > 100)) {
          throw new AppError('yCoordinate must be between 0 and 100 percentage', 400, ErrorCodes.VALIDATION_ERROR);
        }
      }
    }

    // Extract hashtags from caption or content
    const caption = data.caption || data.content || '';
    const hashtagMatches = caption.match(/#[a-zA-Z0-9_]+/g) || [];
    const normalizedTags = [...new Set(hashtagMatches.map((t) => t.replace(/^#/, '').toLowerCase()))];

    // Create post in repository
    const post = await this.socialRepo.createSocialPost({
      authorUserId,
      authorVendorId,
      postType,
      caption,
      visibility: data.visibility || 'PUBLIC',
      mediaAssetIds,
      listingTags,
    });

    // Link hashtags transactionally
    if (normalizedTags.length > 0 && post) {
      for (const tag of normalizedTags) {
        try {
          const hashtag = await this.prisma.hashtag.upsert({
            where: { tag },
            update: { postCount: { increment: 1 } },
            create: { tag, postCount: 1 },
          });

          await this.prisma.postHashtag.create({
            data: {
              postId: post.id,
              hashtagId: hashtag.id,
            },
          }).catch(() => {});
        } catch (_) {
          // Non-blocking hashtag association
        }
      }
    }

    // Invalidate public feed cache
    await this.cacheService.delByPattern('feed:*').catch(() => {});

    return post;
  }

  /**
   * Retrieve social feed (API-SOC-02).
   */
  async getFeed(query = {}, userContext = {}) {
    const feedType = (query.feedType || 'TRENDING').toUpperCase();
    let postType = query.postType ? String(query.postType).toUpperCase() : null;
    if (postType === 'SHORT_VIDEO') postType = 'REEL_VIDEO';

    if (feedType === 'FOLLOWING' && !userContext.id) {
      throw new AppError('Authentication required to view following feed', 401, ErrorCodes.UNAUTHORIZED);
    }

    const baseArgs = {
      postType,
      userId: userContext.id || null,
      authorUserId: query.authorUserId || null,
      authorVendorId: query.authorVendorId || null,
      hashtag: query.hashtag || null,
      limit: query.limit || 20,
    };

    const primaryRes = await this.socialRepo.getSocialFeed({
      ...baseArgs,
      feedType,
      cursor: query.cursor || null,
    });

    if (
      feedType === 'FOLLOWING' &&
      query.fallbackToTrending &&
      !query.cursor &&
      (!primaryRes?.items || primaryRes.items.length === 0)
    ) {
      const fallbackRes = await this.socialRepo.getSocialFeed({
        ...baseArgs,
        feedType: 'TRENDING',
        cursor: null,
      });
      return {
        ...fallbackRes,
        feedPhase: 'DISCOVERY_FALLBACK',
      };
    }

    return {
      ...primaryRes,
      feedPhase: primaryRes?.feedPhase || (feedType === 'FOLLOWING' ? 'FOLLOWING' : 'DISCOVERY_FALLBACK'),
    };
  }

  /**
   * Retrieve a single social post (API-SOC-03).
   */
  async getPostById(postId, userContext = {}) {
    const post = await this.socialRepo.getSocialPostById(postId, userContext.id || null);
    if (!post) {
      throw new AppError(`Social post ${postId} not found`, 404, ErrorCodes.NOT_FOUND);
    }
    return post;
  }

  /**
   * Toggle reaction on a post (API-SOC-04).
   */
  async toggleReaction(postId, data = {}, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to react to posts', 401, ErrorCodes.UNAUTHORIZED);
    }

    // Verify post exists and is visible to viewer
    const post = await this.socialRepo.getSocialPostById(postId, userContext.id);
    if (!post) {
      throw new AppError(`Social post ${postId} not found or has been removed`, 404, ErrorCodes.NOT_FOUND);
    }

    const reactionType = (data.reactionType || 'LIKE').toUpperCase();
    const validReactions = ['LIKE', 'LOVE', 'HELPFUL'];
    if (!validReactions.includes(reactionType)) {
      throw new AppError(`Invalid reaction type: ${data.reactionType}. Must be one of: ${validReactions.join(', ')}`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    const result = await this.socialRepo.togglePostReaction({
      postId,
      userId: userContext.id,
      reactionType,
    });

    if (result?.action === 'ADDED' && post.authorUserId && post.authorUserId !== userContext.id) {
      const actorName = userContext.displayName || 'Someone';
      await this._emitNotification({
        recipientUserId: post.authorUserId,
        actorUserId: userContext.id,
        vendorId: post.authorVendorId || null,
        notificationType: 'POST_LIKE',
        title: 'New Post Reaction',
        body: `${actorName} liked your post.`,
        referenceType: 'SOCIAL_POST',
        referenceId: post.id,
        actionUrl: `/post/${post.id}`,
      });
    }

    return result;
  }

  /**
   * Toggle bookmark/save on a post with idempotent add/remove.
   */
  async toggleBookmark(postId, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to bookmark posts', 401, ErrorCodes.UNAUTHORIZED);
    }

    const post = await this.socialRepo.getSocialPostById(postId, userContext.id);
    if (!post) {
      throw new AppError(`Social post ${postId} not found or has been removed`, 404, ErrorCodes.NOT_FOUND);
    }

    return this.socialRepo.togglePostBookmark({
      postId,
      userId: userContext.id,
    });
  }

  /**
   * Get user bookmarked posts.
   */
  async getBookmarks(userContext = {}, query = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to view bookmarks', 401, ErrorCodes.UNAUTHORIZED);
    }

    return this.socialRepo.getUserBookmarks({
      userId: userContext.id,
      limit: query.limit ? Number(query.limit) : 50,
    });
  }

  /**
   * Add a comment or reply to a post (API-SOC-05).
   */
  async addComment(postId, data = {}, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to comment', 401, ErrorCodes.UNAUTHORIZED);
    }

    const post = await this.socialRepo.getSocialPostById(postId, userContext.id);
    if (!post) {
      throw new AppError(`Social post ${postId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    if (!data.commentText || data.commentText.trim().length === 0) {
      throw new AppError('Comment text is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const comment = await this.socialRepo.addPostComment({
      postId,
      userId: userContext.id,
      parentCommentId: data.parentCommentId || null,
      commentText: data.commentText,
    });

    const actorName = userContext.displayName || 'Someone';
    if (comment.parentAuthorUserId && comment.parentAuthorUserId !== userContext.id) {
      await this._emitNotification({
        recipientUserId: comment.parentAuthorUserId,
        actorUserId: userContext.id,
        notificationType: 'COMMENT_REPLY',
        title: 'New Comment Reply',
        body: `${actorName} replied to your comment.`,
        referenceType: 'SOCIAL_POST',
        referenceId: post.id,
        actionUrl: `/post/${post.id}`,
      });
    }

    if (
      post.authorUserId &&
      post.authorUserId !== userContext.id &&
      post.authorUserId !== comment.parentAuthorUserId
    ) {
      await this._emitNotification({
        recipientUserId: post.authorUserId,
        actorUserId: userContext.id,
        vendorId: post.authorVendorId || null,
        notificationType: 'POST_COMMENT',
        title: 'New Comment on Your Post',
        body: `${actorName} commented: "${data.commentText.trim().slice(0, 80)}"`,
        referenceType: 'SOCIAL_POST',
        referenceId: post.id,
        actionUrl: `/post/${post.id}`,
      });
    }

    return comment;
  }

  /**
   * Get comments on a post (API-SOC-05 query).
   */
  async getComments(postId, query = {}, userContext = {}) {
    const post = await this.socialRepo.getSocialPostById(postId, userContext.id || null);
    if (!post) {
      throw new AppError(`Social post ${postId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    return this.socialRepo.getPostComments({
      postId,
      parentCommentId: query.parentCommentId || null,
      cursor: query.cursor || null,
      limit: query.limit || 20,
      currentUserId: userContext.id || null,
    });
  }

  /**
   * Toggle like on a comment
   */
  async toggleCommentLike(commentId, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to like comments', 401, ErrorCodes.UNAUTHORIZED);
    }

    try {
      return await this.socialRepo.toggleCommentLike({
        commentId,
        userId: userContext.id,
      });
    } catch (err) {
      throw new AppError(err.message, 400, ErrorCodes.VALIDATION_ERROR);
    }
  }

  /**
   * Pin or unpin a comment on a social post
   */
  async setCommentPinned(postId, commentId, isPinned, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to pin comments', 401, ErrorCodes.UNAUTHORIZED);
    }

    try {
      return await this.socialRepo.setCommentPinned({
        postId,
        commentId,
        authorUserId: userContext.id,
        isPinned,
      });
    } catch (err) {
      if (err.message.includes('Only the author')) {
        throw new AppError(err.message, 403, ErrorCodes.FORBIDDEN);
      }
      throw new AppError(err.message, 400, ErrorCodes.VALIDATION_ERROR);
    }
  }

  /**
   * Toggle follow/unfollow an entity (API-SOC-06).
   */
  async toggleFollow(entityId, data = {}, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to follow entities', 401, ErrorCodes.UNAUTHORIZED);
    }

    const followerUserId = userContext.id;
    const entityType = (data.entityType || data.targetType || 'USER').toUpperCase();

    let followingUserId = null;
    let followingVendorId = null;

    if (entityType === 'VENDOR') {
      followingVendorId = entityId;
      const vendor = await this.prisma.vendor.findUnique({ where: { id: entityId } });
      if (!vendor) {
        throw new AppError(`Vendor ${entityId} not found`, 404, ErrorCodes.NOT_FOUND);
      }
      if (typeof this.socialRepo.isBlocked === 'function') {
        const blocked = await this.socialRepo.isBlocked({
          userIdA: followerUserId,
          vendorId: entityId,
        });
        if (blocked) {
          throw new AppError('Cannot follow a blocked store', 403, ErrorCodes.FORBIDDEN);
        }
      }
    } else {
      followingUserId = entityId;
      if (followerUserId === followingUserId) {
        throw new AppError('Self-following is strictly prohibited', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const user = await this.prisma.user.findUnique({ where: { id: entityId } });
      if (!user) {
        throw new AppError(`User ${entityId} not found`, 404, ErrorCodes.NOT_FOUND);
      }
      if (typeof this.socialRepo.isBlocked === 'function') {
        const blocked = await this.socialRepo.isBlocked({
          userIdA: followerUserId,
          userIdB: entityId,
        });
        if (blocked) {
          throw new AppError('Cannot follow a blocked account', 403, ErrorCodes.FORBIDDEN);
        }
      }
    }

    const existingFollow = await this.prisma.userFollow.findFirst({
      where: {
        followerUserId,
        followingUserId: followingUserId || undefined,
        followingVendorId: followingVendorId || undefined,
      },
    });

    if (existingFollow) {
      await this.socialRepo.unfollowEntity({
        followerUserId,
        followingUserId,
        followingVendorId,
      });
      return { following: false, requested: false, status: 'NONE', entityId, entityType };
    }

    // Check if target is a private user
    let desiredStatus = 'ACCEPTED';
    if (followingUserId) {
      const targetUser = await this.prisma.user.findUnique({
        where: { id: followingUserId },
        include: { userProfile: true },
      });
      const isPrivate = Boolean(targetUser?.userProfile?.isPrivate || targetUser?.userProfile?.metadata?.isPrivate);
      if (isPrivate) {
        desiredStatus = 'PENDING';
      }
    }

    await this.socialRepo.followEntity({
      followerUserId,
      followingUserId,
      followingVendorId,
      status: desiredStatus,
    });

    // Send non-blocking notification + SSE
    if (followingUserId) {
      if (desiredStatus === 'PENDING') {
        await this._emitNotification({
          recipientUserId: followingUserId,
          actorUserId: followerUserId,
          notificationType: 'FOLLOW_REQUEST',
          title: 'New Follow Request',
          body: `${userContext.displayName || 'Someone'} requested to follow you.`,
          referenceType: 'USER',
          referenceId: followerUserId,
          actionUrl: `/profile`,
        });
      } else {
        await this._emitNotification({
          recipientUserId: followingUserId,
          actorUserId: followerUserId,
          notificationType: 'NEW_FOLLOWER',
          title: 'New Follower',
          body: `${userContext.displayName || 'Someone'} started following you.`,
          referenceType: 'USER',
          referenceId: followerUserId,
          actionUrl: `/u/${followerUserId}`,
        });
      }
    }

    return {
      following: desiredStatus === 'ACCEPTED',
      requested: desiredStatus === 'PENDING',
      status: desiredStatus,
      entityId,
      entityType,
    };
  }

  async updatePost(postId, data = {}, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to edit a post', 401, ErrorCodes.UNAUTHORIZED);
    }
    const updated = await this.socialRepo.updateSocialPost({
      postId,
      actorUserId: userContext.id,
      vendorScopes: userContext.vendorScopes || [],
      caption: data.caption,
      visibility: data.visibility,
      listingTags: data.listingTags,
    });
    await this.cacheService.delByPattern('feed:*').catch(() => {});
    return updated;
  }

  async archivePost(postId, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to archive a post', 401, ErrorCodes.UNAUTHORIZED);
    }
    const archived = await this.socialRepo.archiveSocialPost({
      postId,
      actorUserId: userContext.id,
      vendorScopes: userContext.vendorScopes || [],
    });
    await this.cacheService.delByPattern('feed:*').catch(() => {});
    return archived;
  }

  async restorePost(postId, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to restore a post', 401, ErrorCodes.UNAUTHORIZED);
    }
    const restored = await this.socialRepo.restoreSocialPost({
      postId,
      actorUserId: userContext.id,
      vendorScopes: userContext.vendorScopes || [],
    });
    await this.cacheService.delByPattern('feed:*').catch(() => {});
    return restored;
  }

  async deletePost(postId, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to delete a post', 401, ErrorCodes.UNAUTHORIZED);
    }
    const result = await this.socialRepo.softDeleteSocialPost({
      postId,
      actorUserId: userContext.id,
      vendorScopes: userContext.vendorScopes || [],
    });
    await this.cacheService.delByPattern('feed:*').catch(() => {});
    return result;
  }

  async recoverPost(postId, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to recover a post', 401, ErrorCodes.UNAUTHORIZED);
    }
    const recovered = await this.socialRepo.recoverSocialPost({
      postId,
      actorUserId: userContext.id,
      vendorScopes: userContext.vendorScopes || [],
    });
    await this.cacheService.delByPattern('feed:*').catch(() => {});
    return recovered;
  }

  async getArchivedPosts(query = {}, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to view archived posts', 401, ErrorCodes.UNAUTHORIZED);
    }
    return this.socialRepo.getOwnerArchivedPosts({
      userId: userContext.id,
      vendorScopes: userContext.vendorScopes || [],
      limit: query.limit || 24,
      cursor: query.cursor || null,
    });
  }

  async getDeletedPosts(query = {}, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to view recently deleted posts', 401, ErrorCodes.UNAUTHORIZED);
    }
    return this.socialRepo.getOwnerDeletedPosts({
      userId: userContext.id,
      vendorScopes: userContext.vendorScopes || [],
      limit: query.limit || 24,
      cursor: query.cursor || null,
    });
  }

  async deleteComment(commentId, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to delete a comment', 401, ErrorCodes.UNAUTHORIZED);
    }
    const result = await this.socialRepo.deletePostComment({
      commentId,
      actorUserId: userContext.id,
      vendorScopes: userContext.vendorScopes || [],
    });
    await this.cacheService.delByPattern('feed:*').catch(() => {});
    return result;
  }

  async blockTarget(data = {}, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to block an account', 401, ErrorCodes.UNAUTHORIZED);
    }
    const targetType = (data.targetType || (data.blockedVendorId ? 'VENDOR' : 'USER')).toUpperCase();
    const targetId = data.targetId || data.blockedVendorId || data.blockedUserId;
    const result = await this.socialRepo.blockTarget({
      blockerUserId: userContext.id,
      blockedUserId: targetType === 'USER' ? targetId : null,
      blockedVendorId: targetType === 'VENDOR' ? targetId : null,
      reason: data.reason || null,
    });
    await this.cacheService.delByPattern('feed:*').catch(() => {});
    return result;
  }

  async unblockTarget(targetId, options = {}, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to unblock an account', 401, ErrorCodes.UNAUTHORIZED);
    }
    const result = await this.socialRepo.unblockTarget({
      blockerUserId: userContext.id,
      targetId,
      targetType: options.targetType || null,
    });
    await this.cacheService.delByPattern('feed:*').catch(() => {});
    return result;
  }

  async listBlocks(userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to view blocked accounts', 401, ErrorCodes.UNAUTHORIZED);
    }
    return this.socialRepo.listBlocks(userContext.id);
  }

  async getFollowers(targetUserId, options = {}) {
    return this.socialRepo.getFollowers(targetUserId, options);
  }

  async getFollowing(targetUserId, options = {}) {
    return this.socialRepo.getFollowing(targetUserId, options);
  }

  async getUserPosts(targetUserId, options = {}) {
    return this.socialRepo.getUserPosts(targetUserId, options);
  }

  async getFollowRequests(userId) {
    return this.socialRepo.getFollowRequests(userId);
  }

  async acceptFollowRequest(requestId, targetUserId) {
    return this.socialRepo.acceptFollowRequest(requestId, targetUserId);
  }

  async rejectFollowRequest(requestId, targetUserId) {
    return this.socialRepo.rejectFollowRequest(requestId, targetUserId);
  }

  async removeFollower(followerUserId, ownerUserId) {
    return this.socialRepo.removeFollower(followerUserId, ownerUserId);
  }
}

module.exports = SocialService;
