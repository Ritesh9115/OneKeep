// =========================================================================
// WYNKIE — Social Feed, Posts & Interactions API Service
// =========================================================================

import { apiRequest } from './apiClient';

export const socialService = {
  /**
   * Fetch social feed (Following, Trending, or Discovery)
   */
  async getFeed(options = {}, signal) {
    const res = await apiRequest('/community/posts', {
      method: 'GET',
      params: {
        feedType: options.feedType || 'TRENDING',
        postType: options.postType,
        authorUserId: options.authorUserId,
        authorVendorId: options.authorVendorId,
        hashtag: options.hashtag,
        cursor: options.cursor,
        limit: options.limit || 20,
        fallbackToTrending: options.fallbackToTrending ? 'true' : undefined,
      },
      signal,
    });
    return {
      posts: res.data?.items || res.data?.posts || (Array.isArray(res.data) ? res.data : []),
      nextCursor: res.data?.nextCursor || res.meta?.cursor || null,
      hasMore: res.data?.hasMore ?? Boolean(res.data?.nextCursor || res.meta?.cursor),
      feedPhase: res.data?.feedPhase || null,
    };
  },

  /**
   * Toggle reaction on a post (LIKE, LOVE, HELPFUL)
   */
  async toggleReaction(postId, reactionType = 'LIKE') {
    const res = await apiRequest(`/community/posts/${postId}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ reactionType }),
    });
    return res.data;
  },

  /**
   * Toggle bookmark on a post (Save / Unsave)
   */
  async toggleBookmark(postId) {
    const res = await apiRequest(`/community/posts/${postId}/bookmarks`, {
      method: 'POST',
    });
    return res.data;
  },

  /**
   * Get authenticated user's bookmarked posts
   */
  async getBookmarks(signal) {
    const res = await apiRequest('/community/bookmarks', {
      method: 'GET',
      signal,
    });
    return res.data || [];
  },

  /**
   * Add a comment to a post
   */
  async addComment(postId, commentText, parentCommentId) {
    const res = await apiRequest(`/community/posts/${postId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ commentText, parentCommentId }),
    });
    return res.data;
  },

  /**
   * Get comments for a post
   */
  async getComments(postId, signal) {
    const res = await apiRequest(`/community/posts/${postId}/comments`, {
      method: 'GET',
      signal,
    });
    return res.data?.items || res.data?.comments || (Array.isArray(res.data) ? res.data : []);
  },

  /**
   * Toggle like on a comment
   */
  async toggleCommentLike(commentId) {
    const res = await apiRequest(`/community/comments/${commentId}/like`, {
      method: 'POST',
    });
    return res.data;
  },

  /**
   * Pin or unpin a comment on a social post (Author only)
   */
  async setCommentPinned(postId, commentId, isPinned = true) {
    const res = await apiRequest(`/community/posts/${postId}/comments/${commentId}/pin`, {
      method: 'POST',
      body: JSON.stringify({ isPinned }),
    });
    return res.data;
  },

  /**
   * Toggle follow user or vendor
   */
  async toggleFollow(entityId, entityType = 'USER') {
    const res = await apiRequest(`/community/follows/${encodeURIComponent(entityId)}`, {
      method: 'POST',
      body: JSON.stringify({ entityType: entityType === 'VENDOR' ? 'VENDOR' : 'USER' }),
    });
    return res.data;
  },

  /**
   * Get followers of a user (privacy-protected)
   */
  async getFollowers(userId, { limit, cursor, search } = {}, signal) {
    const res = await apiRequest(`/community/users/${userId}/followers`, {
      method: 'GET',
      params: { limit, cursor, search },
      signal,
    });
    return res.data;
  },

  /**
   * Get accounts followed by a user (privacy-protected)
   */
  async getFollowing(userId, { limit, cursor, search } = {}, signal) {
    const res = await apiRequest(`/community/users/${userId}/following`, {
      method: 'GET',
      params: { limit, cursor, search },
      signal,
    });
    return res.data;
  },

  /**
   * Get posts published by a user (privacy-protected)
   */
  async getUserPosts(userId, { limit, cursor } = {}, signal) {
    const res = await apiRequest(`/community/users/${userId}/posts`, {
      method: 'GET',
      params: { limit, cursor },
      signal,
    });
    return res.data;
  },

  /**
   * Get pending follow requests for the authenticated user
   */
  async getFollowRequests(signal) {
    const res = await apiRequest('/community/follow-requests', {
      method: 'GET',
      signal,
    });
    return res.data?.requests || res.data || [];
  },

  /**
   * Accept a pending follow request
   */
  async acceptFollowRequest(requestId) {
    const res = await apiRequest(`/community/follow-requests/${requestId}/accept`, {
      method: 'POST',
    });
    return res.data;
  },

  /**
   * Reject a pending follow request
   */
  async rejectFollowRequest(requestId) {
    const res = await apiRequest(`/community/follow-requests/${requestId}/reject`, {
      method: 'POST',
    });
    return res.data;
  },

  /**
   * Remove an accepted follower from the authenticated user's account
   */
  async removeFollower(followerId) {
    const res = await apiRequest(`/community/followers/${followerId}`, {
      method: 'DELETE',
    });
    return res.data;
  },

  /**
   * Fetch single social post by ID
   */
  async getPostById(postId, signal) {
    const res = await apiRequest(`/community/posts/${encodeURIComponent(postId)}`, {
      method: 'GET',
      signal,
    });
    return res.data;
  },

  /**
   * Update owned social post caption, visibility, or listing tags (media is immutable)
   */
  async updatePost(postId, payload) {
    const res = await apiRequest(`/community/posts/${encodeURIComponent(postId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return res.data;
  },

  /**
   * Archive an owned social post
   */
  async archivePost(postId) {
    const res = await apiRequest(`/community/posts/${encodeURIComponent(postId)}/archive`, {
      method: 'POST',
    });
    return res.data;
  },

  /**
   * Restore an archived social post
   */
  async restorePost(postId) {
    const res = await apiRequest(`/community/posts/${encodeURIComponent(postId)}/restore`, {
      method: 'POST',
    });
    return res.data;
  },

  /**
   * Move an owned post to Recently Deleted (30-day recovery window)
   */
  async deletePost(postId) {
    const res = await apiRequest(`/community/posts/${encodeURIComponent(postId)}`, {
      method: 'DELETE',
    });
    return res.data;
  },

  /**
   * Recover a recently deleted post within 30 days
   */
  async recoverPost(postId) {
    const res = await apiRequest(`/community/posts/${encodeURIComponent(postId)}/recover`, {
      method: 'POST',
    });
    return res.data;
  },

  /**
   * List owner's archived posts
   */
  async getArchivedPosts({ limit = 24, cursor = null } = {}, signal) {
    const res = await apiRequest('/community/posts/archived', {
      method: 'GET',
      params: { limit, cursor: cursor || undefined },
      signal,
    });
    return res.data || { items: [], nextCursor: null, hasMore: false };
  },

  /**
   * List owner's recently deleted recoverable posts
   */
  async getDeletedPosts({ limit = 24, cursor = null } = {}, signal) {
    const res = await apiRequest('/community/posts/deleted', {
      method: 'GET',
      params: { limit, cursor: cursor || undefined },
      signal,
    });
    return res.data || { items: [], nextCursor: null, hasMore: false };
  },

  /**
   * Delete an owned comment (or comment on an owned post)
   */
  async deleteComment(commentId) {
    const res = await apiRequest(`/community/comments/${encodeURIComponent(commentId)}`, {
      method: 'DELETE',
    });
    return res.data;
  },

  /**
   * Submit a moderation report for a post, comment, user profile, or storefront
   */
  async submitReport({ targetType, targetId, reasonCategory, details = null }) {
    const res = await apiRequest('/moderation/reports', {
      method: 'POST',
      body: JSON.stringify({
        targetType,
        targetId,
        reasonCategory,
        ...(details ? { details } : {}),
      }),
    });
    return res.data;
  },

  /**
   * List accounts and vendors blocked by the current user
   */
  async listBlocks(signal) {
    const res = await apiRequest('/community/blocks', {
      method: 'GET',
      signal,
    });
    return res.data?.items || [];
  },

  /**
   * Block a user or vendor storefront
   */
  async blockTarget({ targetId, targetType = 'USER', reason = null }) {
    const res = await apiRequest('/community/blocks', {
      method: 'POST',
      body: JSON.stringify({
        targetId,
        targetType: targetType === 'VENDOR' ? 'VENDOR' : 'USER',
        ...(reason ? { reason } : {}),
      }),
    });
    return res.data;
  },

  /**
   * Unblock a previously blocked user or vendor storefront
   */
  async unblockTarget(targetId, targetType = 'USER') {
    const res = await apiRequest(`/community/blocks/${encodeURIComponent(targetId)}`, {
      method: 'DELETE',
      params: { targetType: targetType === 'VENDOR' ? 'VENDOR' : 'USER' },
    });
    return res.data;
  },

  /**
   * Create a new post or reel
   */
  async createPost(payload) {
    const res = await apiRequest('/community/posts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  },

  /**
   * Fetch reels / Wynks feed (returns Array with non-enumerable _pageMeta for cursor pagination)
   */
  async getReels(options = {}, signal) {
    const res = await apiRequest('/community/posts', {
      method: 'GET',
      params: {
        feedType: options.feedType || 'TRENDING',
        postType: options.postType || 'REEL_VIDEO',
        authorUserId: options.authorUserId,
        authorVendorId: options.authorVendorId,
        cursor: options.cursor,
        limit: options.limit || 8,
      },
      signal,
    });
    const list = res?.data?.items || res?.data?.posts || (Array.isArray(res?.data) ? res.data : []);
    const items = Array.isArray(list) ? list : [];
    const nextCursor = res?.data?.nextCursor || res?.meta?.cursor || null;
    Object.defineProperty(items, '_pageMeta', {
      value: {
        nextCursor,
        hasMore: res?.data?.hasMore ?? Boolean(nextCursor),
      },
      enumerable: false,
    });
    return items;
  },

  /**
   * Fetch cursor-paginated reels / Wynks page
   */
  async getReelsPage(options = {}, signal) {
    const items = await this.getReels(options, signal);
    const meta = items?._pageMeta || {};
    return {
      items,
      nextCursor: meta.nextCursor || null,
      hasMore: Boolean(meta.hasMore),
    };
  },
};

