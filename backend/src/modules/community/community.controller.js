// =========================================================================
// ONE KEEP — Community & Social Feed Controller (MOD-12)
// =========================================================================

const SocialService = require('../../services/SocialService');
const {
  uuidSchema,
  createPostSchema,
  feedQuerySchema,
  reactionSchema,
  commentSchema,
  followSchema,
} = require('./community.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class CommunityController {
  constructor(socialService = null) {
    this.socialService = socialService || new SocialService();

    this.createPost = this.createPost.bind(this);
    this.getFeed = this.getFeed.bind(this);
    this.getPost = this.getPost.bind(this);
    this.toggleReaction = this.toggleReaction.bind(this);
    this.toggleBookmark = this.toggleBookmark.bind(this);
    this.getBookmarks = this.getBookmarks.bind(this);
    this.addComment = this.addComment.bind(this);
    this.getComments = this.getComments.bind(this);
    this.toggleFollow = this.toggleFollow.bind(this);
    this.getFollowers = this.getFollowers.bind(this);
    this.getFollowing = this.getFollowing.bind(this);
    this.getUserPosts = this.getUserPosts.bind(this);
    this.getFollowRequests = this.getFollowRequests.bind(this);
    this.acceptFollowRequest = this.acceptFollowRequest.bind(this);
    this.rejectFollowRequest = this.rejectFollowRequest.bind(this);
    this.removeFollower = this.removeFollower.bind(this);
  }

  /**
   * POST /api/v1/community/posts (API-SOC-01)
   */
  async createPost(req, res, next) {
    try {
      const parsed = createPostSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.socialService.createPost(parsed.data, req.user || {});
      return res.status(201).json(formatSuccessResponse(result, 'Post created successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/community/posts (API-SOC-02)
   */
  async getFeed(req, res, next) {
    try {
      const parsed = feedQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.socialService.getFeed(parsed.data, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Feed retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/community/posts/:id (API-SOC-03)
   */
  async getPost(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid post ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const result = await this.socialService.getPostById(req.params.id, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Post retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/community/posts/:id/reactions (API-SOC-04)
   */
  async toggleReaction(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid post ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = reactionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.socialService.toggleReaction(req.params.id, parsed.data, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Reaction toggled successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/community/posts/:id/bookmarks
   */
  async toggleBookmark(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid post ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const result = await this.socialService.toggleBookmark(req.params.id, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Bookmark updated successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/community/bookmarks
   */
  async getBookmarks(req, res, next) {
    try {
      const result = await this.socialService.getBookmarks(req.user || {}, req.query);
      return res.status(200).json(formatSuccessResponse(result, 'Bookmarks retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/community/posts/:id/comments (API-SOC-05)
   */
  async addComment(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid post ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = commentSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.socialService.addComment(req.params.id, parsed.data, req.user || {});
      return res.status(201).json(formatSuccessResponse(result, 'Comment added successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/community/posts/:id/comments
   */
  async getComments(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid post ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const result = await this.socialService.getComments(req.params.id, req.query, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Comments retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/community/comments/:id/like
   */
  async toggleCommentLike(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.id);
      if (!idParse.success) {
        throw new AppError('Invalid comment ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const result = await this.socialService.toggleCommentLike(req.params.id, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Comment like state updated', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/community/posts/:postId/comments/:commentId/pin
   */
  async setCommentPinned(req, res, next) {
    try {
      const postParse = uuidSchema.safeParse(req.params.postId);
      const commentParse = uuidSchema.safeParse(req.params.commentId);
      if (!postParse.success || !commentParse.success) {
        throw new AppError('Invalid ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const isPinned = req.body?.isPinned !== undefined ? Boolean(req.body.isPinned) : true;
      const result = await this.socialService.setCommentPinned(
        req.params.postId,
        req.params.commentId,
        isPinned,
        req.user || {}
      );
      return res.status(200).json(formatSuccessResponse(result, 'Comment pin status updated', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/community/follows/:entityId (API-SOC-06)
   */
  async toggleFollow(req, res, next) {
    try {
      const idParse = uuidSchema.safeParse(req.params.entityId);
      if (!idParse.success) {
        throw new AppError('Invalid entity ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = followSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.socialService.toggleFollow(req.params.entityId, parsed.data, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Follow state updated successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/community/users/:userId/followers
   */
  async getFollowers(req, res, next) {
    try {
      const targetUserId = req.params.userId;
      const currentUserId = req.user?.id || req.auth?.userId || null;
      const { limit, cursor, search } = req.query;
      const result = await this.socialService.getFollowers(targetUserId, { currentUserId, limit, cursor, search });
      return res.status(200).json(formatSuccessResponse(result, 'Followers retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/community/users/:userId/following
   */
  async getFollowing(req, res, next) {
    try {
      const targetUserId = req.params.userId;
      const currentUserId = req.user?.id || req.auth?.userId || null;
      const { limit, cursor, search } = req.query;
      const result = await this.socialService.getFollowing(targetUserId, { currentUserId, limit, cursor, search });
      return res.status(200).json(formatSuccessResponse(result, 'Following retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/community/users/:userId/posts
   */
  async getUserPosts(req, res, next) {
    try {
      const targetUserId = req.params.userId;
      const currentUserId = req.user?.id || req.auth?.userId || null;
      const { limit, cursor } = req.query;
      const result = await this.socialService.getUserPosts(targetUserId, { currentUserId, limit, cursor });
      return res.status(200).json(formatSuccessResponse(result, 'User posts retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/community/follow-requests
   */
  async getFollowRequests(req, res, next) {
    try {
      const userId = req.user?.id || req.auth?.userId;
      const result = await this.socialService.getFollowRequests(userId);
      return res.status(200).json(formatSuccessResponse(result, 'Follow requests retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/community/follow-requests/:id/accept
   */
  async acceptFollowRequest(req, res, next) {
    try {
      const userId = req.user?.id || req.auth?.userId;
      const result = await this.socialService.acceptFollowRequest(req.params.id, userId);
      return res.status(200).json(formatSuccessResponse(result, 'Follow request accepted', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/community/follow-requests/:id/reject
   */
  async rejectFollowRequest(req, res, next) {
    try {
      const userId = req.user?.id || req.auth?.userId;
      const result = await this.socialService.rejectFollowRequest(req.params.id, userId);
      return res.status(200).json(formatSuccessResponse(result, 'Follow request rejected', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * DELETE /api/v1/community/followers/:followerId
   */
  async removeFollower(req, res, next) {
    try {
      const userId = req.user?.id || req.auth?.userId;
      const result = await this.socialService.removeFollower(req.params.followerId, userId);
      return res.status(200).json(formatSuccessResponse(result, 'Follower removed successfully', req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = CommunityController;

