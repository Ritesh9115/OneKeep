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
        authorUserId: options.authorUserId,
        authorVendorId: options.authorVendorId,
        hashtag: options.hashtag,
        cursor: options.cursor,
        limit: options.limit || 20,
      },
      signal,
    });
    return {
      posts: res.data?.items || res.data?.posts || (Array.isArray(res.data) ? res.data : []),
      nextCursor: res.data?.nextCursor || res.meta?.cursor,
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
   * Toggle follow user or vendor
   */
  async toggleFollow(entityId) {
    const res = await apiRequest(`/community/follows/${entityId}`, {
      method: 'POST',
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
   * Fetch reels feed
   */
  async getReels(options = {}, signal) {
    try {
      const res = await apiRequest('/community/posts', {
        method: 'GET',
        params: {
          feedType: options.feedType || 'TRENDING',
          limit: options.limit || 20,
        },
        signal,
      });
      const list = res?.data?.items || res?.data?.posts || (Array.isArray(res?.data) ? res.data : []);
      if (list && list.length > 0) {
        return list;
      }
    } catch {
      // fallback
    }
    return null;
  },
};

