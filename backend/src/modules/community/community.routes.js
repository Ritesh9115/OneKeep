// =========================================================================
// ONE KEEP — Community & Social Feed Express Routes (MOD-12)
// =========================================================================

const express = require('express');
const CommunityController = require('./community.controller');
const { authenticate, optionalAuth } = require('../../middleware/auth/authenticate');
const { requireActiveUser } = require('../../middleware/auth/authorize');
const {
  generalRateLimiter,
  socialPostRateLimiter,
  socialCommentRateLimiter,
  socialReactionRateLimiter,
  sensitiveActionRateLimiter,
} = require('../../middleware/rate-limit/redisRateLimiter');

const controller = new CommunityController();
const router = express.Router();

// Public / Authenticated Discovery
// API-SOC-02: Get feed (trending, following, author, hashtag)
router.get(
  '/posts',
  optionalAuth,
  generalRateLimiter,
  controller.getFeed
);

// Backward-compatibility alias for API-SOC-02 (/community/feed)
router.get(
  '/feed',
  optionalAuth,
  generalRateLimiter,
  controller.getFeed
);

// Owner-only private post recovery buckets (must precede GET /posts/:id)
router.get(
  '/posts/archived',
  authenticate,
  requireActiveUser,
  generalRateLimiter,
  controller.getArchivedPosts
);

router.get(
  '/posts/deleted',
  authenticate,
  requireActiveUser,
  generalRateLimiter,
  controller.getDeletedPosts
);

// API-SOC-03: Get post details
router.get(
  '/posts/:id',
  optionalAuth,
  generalRateLimiter,
  controller.getPost
);

// Get post comments
router.get(
  '/posts/:id/comments',
  optionalAuth,
  generalRateLimiter,
  controller.getComments
);

// Authenticated Author Actions
// API-SOC-01: Create post
router.post(
  '/posts',
  authenticate,
  requireActiveUser,
  socialPostRateLimiter,
  controller.createPost
);

// Post Management Lifecycle (Owner / Vendor Staff enforced in repository)
router.patch(
  '/posts/:id',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.updatePost
);

router.post(
  '/posts/:id/archive',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.archivePost
);

router.post(
  '/posts/:id/restore',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.restorePost
);

router.delete(
  '/posts/:id',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.deletePost
);

router.post(
  '/posts/:id/recover',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.recoverPost
);

// API-SOC-04: Toggle reaction (LIKE, LOVE, HELPFUL)
router.post(
  '/posts/:id/reactions',
  authenticate,
  requireActiveUser,
  socialReactionRateLimiter,
  controller.toggleReaction
);

// API-SOC-07: Toggle bookmark (save / unsave)
router.post(
  '/posts/:id/bookmarks',
  authenticate,
  requireActiveUser,
  socialReactionRateLimiter,
  controller.toggleBookmark
);

router.post(
  '/posts/:id/bookmark',
  authenticate,
  requireActiveUser,
  socialReactionRateLimiter,
  controller.toggleBookmark
);

// Get user bookmarks
router.get(
  '/bookmarks',
  authenticate,
  requireActiveUser,
  generalRateLimiter,
  controller.getBookmarks
);

// API-SOC-05: Add comment or reply
router.post(
  '/posts/:id/comments',
  authenticate,
  requireActiveUser,
  socialCommentRateLimiter,
  controller.addComment
);

// Toggle comment like
router.post(
  '/comments/:id/like',
  authenticate,
  requireActiveUser,
  socialReactionRateLimiter,
  controller.toggleCommentLike
);

// Pin/unpin comment on post (Author only)
router.post(
  '/posts/:postId/comments/:commentId/pin',
  authenticate,
  requireActiveUser,
  socialReactionRateLimiter,
  controller.setCommentPinned
);

// Soft-delete owned comment or comment on owned post
router.delete(
  '/comments/:id',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.deleteComment
);

// User / Vendor Blocking
router.get(
  '/blocks',
  authenticate,
  requireActiveUser,
  generalRateLimiter,
  controller.listBlocks
);

router.post(
  '/blocks',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.blockTarget
);

router.delete(
  '/blocks/:targetId',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.unblockTarget
);

// Moderation report alias under /community/reports
router.post(
  '/reports',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.submitReport
);

// API-SOC-06: Toggle follow user or vendor
router.post(
  '/follows/:entityId',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.toggleFollow
);

// User Profile Social Graph Endpoints
// Followers list (privacy-protected)
router.get(
  '/users/:userId/followers',
  optionalAuth,
  generalRateLimiter,
  controller.getFollowers
);

// Following list (privacy-protected)
router.get(
  '/users/:userId/following',
  optionalAuth,
  generalRateLimiter,
  controller.getFollowing
);

// User published posts grid (privacy-protected)
router.get(
  '/users/:userId/posts',
  optionalAuth,
  generalRateLimiter,
  controller.getUserPosts
);

// Follow requests management for private profile owners
router.get(
  '/follow-requests',
  authenticate,
  requireActiveUser,
  generalRateLimiter,
  controller.getFollowRequests
);

router.post(
  '/follow-requests/:id/accept',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.acceptFollowRequest
);

router.post(
  '/follow-requests/:id/reject',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.rejectFollowRequest
);

// Remove follower
router.delete(
  '/followers/:followerId',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.removeFollower
);

module.exports = router;
