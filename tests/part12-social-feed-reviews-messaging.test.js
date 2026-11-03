// =========================================================================
// WYNKIE — Part 12: Social Feed, Reviews & Messaging Test Suite (MOD-12)
// Comprehensive testing for Social Feed, Reviews, Messaging, Moderation,
// and 100-request high-concurrency races.
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Prisma } = require('@prisma/client');

const SocialCommunityRepository = require('../src/repositories/SocialCommunityRepository');
const ReviewRepository = require('../src/repositories/ReviewRepository');
const MessagingRepository = require('../src/repositories/MessagingRepository');

const SocialService = require('../src/services/SocialService');
const ReviewService = require('../src/services/ReviewService');
const MessagingService = require('../src/services/MessagingService');
const ModerationService = require('../src/services/ModerationService');

const CommunityController = require('../src/modules/community/community.controller');
const ReviewController = require('../src/modules/reviews/reviews.controller');
const MessagingController = require('../src/modules/messaging/messaging.controller');
const ModerationController = require('../src/modules/moderation/moderation.controller');

/**
 * Creates an in-memory mock Prisma harness for Part 12 models matching schema.prisma
 */
function createPart12Harness() {
  const state = {
    users: new Map(),
    vendors: new Map(),
    vendorListings: new Map(),
    customerOrders: new Map(),
    orderItems: new Map(),
    serviceBookings: new Map(),
    rentalBookings: new Map(),
    mediaAssets: new Map(),
    socialPosts: new Map(),
    postMedia: new Map(),
    postListingTags: new Map(),
    userFollows: new Map(),
    postReactions: new Map(),
    postComments: new Map(),
    hashtags: new Map(),
    postHashtags: new Map(),
    verifiedReviews: new Map(),
    reviewResponses: new Map(),
    vendorConversations: new Map(),
    conversationParticipants: new Map(),
    conversationMessages: new Map(),
    contentReports: new Map(),
    moderationActions: new Map(),
    vendorBranches: new Map(),
  };

  let txMutex = Promise.resolve();

  const client = {
    user: {
      findUnique: async ({ where }) => state.users.get(where.id) || null,
    },
    vendor: {
      findUnique: async ({ where }) => state.vendors.get(where.id) || null,
    },
    vendorBranch: {
      findUnique: async ({ where }) => state.vendorBranches.get(where.id) || null,
    },
    vendorListing: {
      findUnique: async ({ where }) => state.vendorListings.get(where.id) || null,
      findMany: async ({ where }) => {
        if (where?.id?.in) {
          return where.id.in.map((id) => state.vendorListings.get(id)).filter(Boolean);
        }
        return Array.from(state.vendorListings.values());
      },
    },
    customerOrder: {
      findUnique: async ({ where, include }) => {
        const o = state.customerOrders.get(where.id);
        if (!o) return null;
        const res = { ...o };
        if (include?.vendorOrders) {
          res.vendorOrders = o.vendorOrders || [];
        }
        return res;
      },
    },
    orderItem: {
      findUnique: async ({ where, include }) => state.orderItems.get(where.id) || null,
    },
    serviceBooking: {
      findUnique: async ({ where, include }) => state.serviceBookings.get(where.id) || null,
    },
    rentalBooking: {
      findUnique: async ({ where, include }) => state.rentalBookings.get(where.id) || null,
    },
    mediaAsset: {
      findUnique: async ({ where }) => state.mediaAssets.get(where.id) || null,
      findMany: async ({ where }) => {
        if (where?.id?.in) {
          return where.id.in.map((id) => state.mediaAssets.get(id)).filter(Boolean);
        }
        return Array.from(state.mediaAssets.values());
      },
    },
    socialPost: {
      findUnique: async ({ where, include }) => {
        const post = state.socialPosts.get(where.id);
        if (!post) return null;
        const res = { ...post };
        if (include?.authorUser) res.authorUser = state.users.get(post.authorUserId) || null;
        if (include?.authorVendor) res.authorVendor = state.vendors.get(post.authorVendorId) || null;
        if (include?.mediaItems) {
          res.mediaItems = Array.from(state.postMedia.values())
            .filter((m) => m.postId === post.id)
            .sort((a, b) => a.displayOrder - b.displayOrder);
        }
        if (include?.listingTags) {
          res.listingTags = Array.from(state.postListingTags.values())
            .filter((t) => t.postId === post.id);
        }
        return res;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const now = new Date();
        const post = {
          id,
          authorUserId: data.authorUserId,
          authorVendorId: data.authorVendorId || null,
          postType: data.postType || 'STANDARD',
          caption: data.caption || null,
          visibility: data.visibility || 'PUBLIC',
          moderationStatus: data.moderationStatus || 'APPROVED',
          isPinned: data.isPinned || false,
          likeCount: 0,
          commentCount: 0,
          shareCount: 0,
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        state.socialPosts.set(id, post);
        return post;
      },
      update: async ({ where, data }) => {
        const post = state.socialPosts.get(where.id);
        if (!post) throw new Error('Social post not found');
        if (data.likeCount !== undefined) {
          if (typeof data.likeCount === 'object') {
            if (data.likeCount.increment) post.likeCount += data.likeCount.increment;
            if (data.likeCount.decrement) post.likeCount = Math.max(0, post.likeCount - data.likeCount.decrement);
          } else {
            post.likeCount = data.likeCount;
          }
        }
        if (data.commentCount !== undefined) {
          if (typeof data.commentCount === 'object') {
            if (data.commentCount.increment) post.commentCount += data.commentCount.increment;
            if (data.commentCount.decrement) post.commentCount = Math.max(0, post.commentCount - data.commentCount.decrement);
          } else {
            post.commentCount = data.commentCount;
          }
        }
        if (data.moderationStatus !== undefined) post.moderationStatus = data.moderationStatus;
        if (data.visibility !== undefined) post.visibility = data.visibility;
        if (data.deletedAt !== undefined) post.deletedAt = data.deletedAt;
        post.updatedAt = new Date();
        state.socialPosts.set(post.id, post);
        return post;
      },
      findMany: async ({ where, orderBy, take = 20, include, cursor, skip = 0 }) => {
        let posts = Array.from(state.socialPosts.values()).filter((p) => p.deletedAt === null && p.moderationStatus !== 'REMOVED');
        if (where?.authorUserId) posts = posts.filter((p) => p.authorUserId === where.authorUserId);
        if (where?.authorVendorId) posts = posts.filter((p) => p.authorVendorId === where.authorVendorId);
        if (where?.authorUserId?.in) posts = posts.filter((p) => where.authorUserId.in.includes(p.authorUserId));
        if (where?.authorVendorId?.in) posts = posts.filter((p) => where.authorVendorId.in.includes(p.authorVendorId));
        if (where?.OR && Array.isArray(where.OR)) {
          posts = posts.filter((p) => {
            return where.OR.some((cond) => {
              if (cond.authorUserId?.in && cond.authorUserId.in.includes(p.authorUserId)) return true;
              if (cond.authorVendorId?.in && cond.authorVendorId.in.includes(p.authorVendorId)) return true;
              return false;
            });
          });
        }

        posts.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        const slice = posts.slice(skip, skip + take);
        return Promise.all(slice.map((p) => client.socialPost.findUnique({ where: { id: p.id }, include })));
      },
      count: async ({ where }) => {
        let posts = Array.from(state.socialPosts.values()).filter((p) => p.deletedAt === null && p.moderationStatus !== 'REMOVED');
        return posts.length;
      },
    },
    postMedia: {
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const media = { id, postId: data.postId, mediaAssetId: data.mediaAssetId, displayOrder: data.displayOrder || 0, createdAt: new Date() };
        state.postMedia.set(id, media);
        return media;
      },
    },
    postListingTag: {
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const tag = { id, postId: data.postId, listingId: data.listingId, xCoordinate: data.xCoordinate || null, yCoordinate: data.yCoordinate || null, createdAt: new Date() };
        state.postListingTags.set(id, tag);
        return tag;
      },
    },
    postReaction: {
      findUnique: async ({ where }) => {
        const target = where.postId_userId_reactionType;
        if (!target) return null;
        for (const r of state.postReactions.values()) {
          if (r.postId === target.postId && r.userId === target.userId && r.reactionType === target.reactionType) {
            return r;
          }
        }
        return null;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const reaction = { id, postId: data.postId, userId: data.userId, reactionType: data.reactionType || 'LIKE', createdAt: new Date() };
        state.postReactions.set(id, reaction);
        return reaction;
      },
      delete: async ({ where }) => {
        const r = state.postReactions.get(where.id);
        if (r) state.postReactions.delete(where.id);
        return r;
      },
      count: async ({ where }) => {
        let r = Array.from(state.postReactions.values());
        if (where?.postId) r = r.filter((x) => x.postId === where.postId);
        return r.length;
      },
    },
    postComment: {
      findUnique: async ({ where }) => state.postComments.get(where.id) || null,
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const comment = {
          id,
          postId: data.postId,
          userId: data.userId,
          parentCommentId: data.parentCommentId || null,
          commentText: data.commentText,
          moderationStatus: 'APPROVED',
          deletedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.postComments.set(id, comment);
        return comment;
      },
      findMany: async ({ where, take = 50, include }) => {
        let comments = Array.from(state.postComments.values()).filter((c) => c.deletedAt === null && c.moderationStatus !== 'REMOVED');
        if (where?.postId) comments = comments.filter((c) => c.postId === where.postId);
        if (where?.parentCommentId !== undefined) {
          comments = comments.filter((c) => c.parentCommentId === where.parentCommentId);
        }
        comments.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        return comments.slice(0, take).map((c) => ({
          ...c,
          user: state.users.get(c.userId) || null,
        }));
      },
      count: async ({ where }) => {
        let c = Array.from(state.postComments.values()).filter((c) => c.deletedAt === null && c.moderationStatus !== 'REMOVED');
        if (where?.postId) c = c.filter((x) => x.postId === where.postId);
        return c.length;
      },
    },
    hashtag: {
      upsert: async ({ where, update, create }) => {
        let h = state.hashtags.get(where.tag);
        if (h) {
          h.postCount += 1;
        } else {
          h = { id: crypto.randomUUID(), tag: create.tag, postCount: 1, createdAt: new Date() };
          state.hashtags.set(h.tag, h);
        }
        return h;
      },
    },
    postHashtag: {
      create: async ({ data }) => {
        const key = `${data.postId}_${data.hashtagId}`;
        state.postHashtags.set(key, data);
        return data;
      },
    },
    userFollow: {
      findFirst: async ({ where }) => {
        for (const f of state.userFollows.values()) {
          if (f.followerUserId !== where.followerUserId) continue;
          if (where.followingUserId && f.followingUserId !== where.followingUserId) continue;
          if (where.followingVendorId && f.followingVendorId !== where.followingVendorId) continue;
          return f;
        }
        return null;
      },
      create: async ({ data }) => {
        if (data.followerUserId && data.followingUserId && data.followerUserId === data.followingUserId) {
          throw new Error('Self-following is strictly prohibited');
        }
        const id = data.id || crypto.randomUUID();
        const follow = {
          id,
          followerUserId: data.followerUserId,
          followingUserId: data.followingUserId || null,
          followingVendorId: data.followingVendorId || null,
          createdAt: new Date(),
        };
        state.userFollows.set(id, follow);
        return follow;
      },
      deleteMany: async ({ where }) => {
        let count = 0;
        for (const [id, f] of state.userFollows.entries()) {
          if (f.followerUserId !== where.followerUserId) continue;
          if (where.followingUserId && f.followingUserId !== where.followingUserId) continue;
          if (where.followingVendorId && f.followingVendorId !== where.followingVendorId) continue;
          state.userFollows.delete(id);
          count++;
        }
        return { count };
      },
      findMany: async ({ where }) => {
        let list = Array.from(state.userFollows.values());
        if (where?.followerUserId) list = list.filter((f) => f.followerUserId === where.followerUserId);
        return list;
      },
    },
    verifiedReview: {
      findUnique: async ({ where, include }) => {
        const review = state.verifiedReviews.get(where.id);
        if (!review) return null;
        const res = { ...review };
        if (include?.response) {
          for (const resp of state.reviewResponses.values()) {
            if (resp.reviewId === review.id) {
              res.response = {
                ...resp,
                responder: state.users.get(resp.responderUserId) || null,
              };
              break;
            }
          }
        }
        if (include?.reviewer) {
          res.reviewer = state.users.get(review.reviewerUserId) || null;
        }
        return res;
      },
      findFirst: async ({ where }) => {
        for (const rev of state.verifiedReviews.values()) {
          if (where.orderItemId && rev.orderItemId === where.orderItemId && rev.reviewerUserId === where.reviewerUserId) {
            return rev;
          }
          if (where.serviceBookingId && rev.serviceBookingId === where.serviceBookingId && rev.reviewerUserId === where.reviewerUserId) {
            return rev;
          }
          if (where.rentalBookingId && rev.rentalBookingId === where.rentalBookingId && rev.reviewerUserId === where.reviewerUserId) {
            return rev;
          }
        }
        return null;
      },
      create: async ({ data }) => {
        // Enforce unique constraints on transaction + reviewer
        for (const rev of state.verifiedReviews.values()) {
          if (data.orderItemId && rev.orderItemId === data.orderItemId && rev.reviewerUserId === data.reviewerUserId) {
            const err = new Error('Unique constraint failed on uq_vr_order_item_reviewer');
            err.code = 'P2002';
            throw err;
          }
        }

        const id = data.id || crypto.randomUUID();
        const now = new Date();
        const review = {
          id,
          reviewerUserId: data.reviewerUserId,
          vendorId: data.vendorId,
          vendorListingId: data.vendorListingId || null,
          orderItemId: data.orderItemId || null,
          serviceBookingId: data.serviceBookingId || null,
          rentalBookingId: data.rentalBookingId || null,
          reviewType: data.reviewType || 'ORDER_ITEM',
          ratingValue: data.ratingValue,
          title: data.title || null,
          reviewText: data.reviewText || null,
          status: data.status || 'PUBLISHED',
          isVerifiedPurchase: data.isVerifiedPurchase ?? true,
          verifiedAt: data.verifiedAt || now,
          helpfulCount: 0,
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        state.verifiedReviews.set(id, review);
        return review;
      },
      findMany: async ({ where, skip = 0, take = 20, include, cursor }) => {
        let revs = Array.from(state.verifiedReviews.values()).filter((r) => r.deletedAt === null && r.status !== 'REMOVED');
        if (where?.vendorId) revs = revs.filter((r) => r.vendorId === where.vendorId);
        if (where?.ratingValue) revs = revs.filter((r) => r.ratingValue === where.ratingValue);
        revs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        const slice = revs.slice(skip, skip + take);
        return Promise.all(slice.map((r) => client.verifiedReview.findUnique({ where: { id: r.id }, include })));
      },
      count: async ({ where }) => {
        let revs = Array.from(state.verifiedReviews.values()).filter((r) => r.deletedAt === null && r.status !== 'REMOVED');
        if (where?.vendorId) revs = revs.filter((r) => r.vendorId === where.vendorId);
        return revs.length;
      },
      aggregate: async ({ where, _avg, _count }) => {
        let revs = Array.from(state.verifiedReviews.values()).filter((r) => r.deletedAt === null && r.status !== 'REMOVED');
        if (where?.vendorId) revs = revs.filter((r) => r.vendorId === where.vendorId);
        const count = revs.length;
        const avg = count > 0 ? revs.reduce((acc, r) => acc + r.ratingValue, 0) / count : null;
        return {
          _count: { id: count },
          _avg: { ratingValue: avg },
        };
      },
      update: async ({ where, data }) => {
        const rev = state.verifiedReviews.get(where.id);
        if (!rev) throw new Error('Review not found');
        if (data.helpfulCount?.increment) rev.helpfulCount += data.helpfulCount.increment;
        if (data.status !== undefined) rev.status = data.status;
        state.verifiedReviews.set(rev.id, rev);
        return rev;
      },
    },
    reviewResponse: {
      findUnique: async ({ where }) => {
        for (const resp of state.reviewResponses.values()) {
          if (resp.reviewId === where.reviewId) return resp;
        }
        return null;
      },
      create: async ({ data }) => {
        for (const resp of state.reviewResponses.values()) {
          if (resp.reviewId === data.reviewId) {
            throw new Error(`Review ${data.reviewId} already has a vendor response`);
          }
        }
        const id = data.id || crypto.randomUUID();
        const response = {
          id,
          reviewId: data.reviewId,
          vendorId: data.vendorId,
          responderUserId: data.responderUserId,
          responseText: data.responseText,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.reviewResponses.set(id, response);
        return response;
      },
    },
    vendorConversation: {
      findUnique: async ({ where, include }) => {
        const conv = state.vendorConversations.get(where.id);
        if (!conv) return null;
        const res = { ...conv };
        if (include?.participants) {
          res.participants = Array.from(state.conversationParticipants.values())
            .filter((p) => p.conversationId === conv.id);
        }
        if (include?.vendor) {
          res.vendor = state.vendors.get(conv.vendorId) || null;
        }
        if (include?.customer) {
          res.customer = state.users.get(conv.customerUserId) || null;
        }
        return res;
      },
      findFirst: async ({ where }) => {
        for (const c of state.vendorConversations.values()) {
          if (where.vendorId && c.vendorId !== where.vendorId) continue;
          if (where.customerUserId && c.customerUserId !== where.customerUserId) continue;
          if (where.contextType && c.contextType !== where.contextType) continue;
          if (where.contextOrderId && c.contextOrderId !== where.contextOrderId) continue;
          if (where.contextBookingId && c.contextBookingId !== where.contextBookingId) continue;
          return c;
        }
        return null;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const now = new Date();
        const conv = {
          id,
          conversationNumber: data.conversationNumber,
          customerUserId: data.customerUserId,
          vendorId: data.vendorId,
          branchId: data.branchId || null,
          contextType: data.contextType || 'GENERAL_INQUIRY',
          contextOrderId: data.contextOrderId || null,
          contextBookingId: data.contextBookingId || null,
          contextListingId: data.contextListingId || null,
          status: 'ACTIVE',
          lastMessageAt: now,
          customerUnreadCount: 0,
          vendorUnreadCount: 0,
          createdAt: now,
          updatedAt: now,
        };
        state.vendorConversations.set(id, conv);
        return conv;
      },
      update: async ({ where, data }) => {
        const conv = state.vendorConversations.get(where.id);
        if (!conv) throw new Error('Conversation not found');
        if (data.lastMessageAt) conv.lastMessageAt = data.lastMessageAt;
        if (data.customerUnreadCount !== undefined) {
          if (typeof data.customerUnreadCount === 'object' && data.customerUnreadCount.increment) {
            conv.customerUnreadCount += data.customerUnreadCount.increment;
          } else {
            conv.customerUnreadCount = data.customerUnreadCount;
          }
        }
        if (data.vendorUnreadCount !== undefined) {
          if (typeof data.vendorUnreadCount === 'object' && data.vendorUnreadCount.increment) {
            conv.vendorUnreadCount += data.vendorUnreadCount.increment;
          } else {
            conv.vendorUnreadCount = data.vendorUnreadCount;
          }
        }
        conv.updatedAt = new Date();
        state.vendorConversations.set(conv.id, conv);
        return conv;
      },
      findMany: async ({ where, skip = 0, take = 20, include, orderBy }) => {
        let convs = Array.from(state.vendorConversations.values()).filter((c) => c.status !== 'ARCHIVED');
        convs.sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime());
        const slice = convs.slice(skip, skip + take);
        return Promise.all(slice.map((c) => client.vendorConversation.findUnique({ where: { id: c.id }, include })));
      },
    },
    conversationParticipant: {
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const p = {
          id,
          conversationId: data.conversationId,
          userId: data.userId,
          role: data.role || 'CUSTOMER',
          lastReadMessageId: null,
          lastReadAt: new Date(),
          isActive: true,
          createdAt: new Date(),
        };
        state.conversationParticipants.set(id, p);
        return p;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const p of state.conversationParticipants.values()) {
          if (p.conversationId === where.conversationId && p.userId === where.userId) {
            if (data.lastReadAt) p.lastReadAt = data.lastReadAt;
            count++;
          }
        }
        return { count };
      },
    },
    conversationMessage: {
      findFirst: async ({ where }) => {
        for (const m of state.conversationMessages.values()) {
          if (where.conversationId && m.conversationId !== where.conversationId) continue;
          if (where.clientMessageId && m.clientMessageId !== where.clientMessageId) continue;
          return m;
        }
        return null;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const msg = {
          id,
          conversationId: data.conversationId,
          senderUserId: data.senderUserId,
          senderType: data.senderType,
          messageText: data.messageText,
          mediaAssetId: data.mediaAssetId || null,
          isRead: false,
          readAt: null,
          isEdited: false,
          deletedAt: null,
          clientMessageId: data.clientMessageId || null,
          createdAt: new Date(),
        };
        state.conversationMessages.set(id, msg);
        return msg;
      },
      findMany: async ({ where, take = 50, include, orderBy, cursor, skip = 0 }) => {
        let msgs = Array.from(state.conversationMessages.values()).filter((m) => m.conversationId === where.conversationId && m.deletedAt === null);
        msgs.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        const slice = msgs.slice(skip, skip + take);
        return slice.map((m) => ({
          ...m,
          senderUser: state.users.get(m.senderUserId) || null,
        }));
      },
      count: async ({ where }) => {
        let msgs = Array.from(state.conversationMessages.values()).filter((m) => m.conversationId === where.conversationId && m.deletedAt === null);
        return msgs.length;
      },
    },
    contentReport: {
      findUnique: async ({ where }) => {
        if (where.reporterUserId_targetType_targetId) {
          const t = where.reporterUserId_targetType_targetId;
          for (const r of state.contentReports.values()) {
            if (r.reporterUserId === t.reporterUserId && r.targetType === t.targetType && r.targetId === t.targetId) {
              return r;
            }
          }
          return null;
        }
        return state.contentReports.get(where.id) || null;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const report = {
          id,
          reporterUserId: data.reporterUserId,
          targetType: data.targetType,
          targetId: data.targetId,
          reasonCategory: data.reasonCategory,
          details: data.details || null,
          status: 'PENDING',
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.contentReports.set(id, report);
        return report;
      },
      update: async ({ where, data }) => {
        const report = state.contentReports.get(where.id);
        if (!report) throw new Error('Report not found');
        if (data.status) report.status = data.status;
        report.updatedAt = new Date();
        state.contentReports.set(report.id, report);
        return report;
      },
      findMany: async ({ where, skip = 0, take = 20, include, orderBy }) => {
        let list = Array.from(state.contentReports.values());
        if (where?.status) list = list.filter((r) => r.status === where.status);
        if (where?.targetType) list = list.filter((r) => r.targetType === where.targetType);
        list.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return list.slice(skip, skip + take).map((r) => ({
          ...r,
          reporter: state.users.get(r.reporterUserId) || null,
        }));
      },
      count: async ({ where }) => {
        let list = Array.from(state.contentReports.values());
        if (where?.status) list = list.filter((r) => r.status === where.status);
        if (where?.targetType) list = list.filter((r) => r.targetType === where.targetType);
        return list.length;
      },
    },
    moderationAction: {
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const action = {
          id,
          reportId: data.reportId || null,
          moderatorUserId: data.moderatorUserId,
          targetType: data.targetType,
          targetId: data.targetId,
          actionType: data.actionType,
          actionNotes: data.actionNotes,
          createdAt: new Date(),
        };
        state.moderationActions.set(id, action);
        return action;
      },
    },
    $transaction: async (fn, opts = {}) => {
      // Execute atomically
      const prevMutex = txMutex;
      let release;
      txMutex = new Promise((resolve) => {
        release = resolve;
      });
      await prevMutex;
      try {
        if (typeof fn === 'function') {
          return await fn(client);
        } else if (Array.isArray(fn)) {
          const results = [];
          for (const p of fn) {
            results.push(await p);
          }
          return results;
        }
      } finally {
        release();
      }
    },
  };

  return { client, state };
}

describe('ONE KEEP — Part 12: Social Feed, Reviews & Messaging Test Suite (MOD-12)', () => {
  let harness;
  let socialRepo;
  let reviewRepo;
  let messagingRepo;
  let socialService;
  let reviewService;
  let messagingService;
  let moderationService;

  const mockCache = {
    get: async () => null,
    set: async () => true,
    del: async () => true,
    delByPattern: async () => true,
  };

  const testUser1 = { id: crypto.randomUUID(), firstName: 'Alice', lastName: 'Customer', email: 'alice@example.com', role: 'CUSTOMER', isActive: true };
  const testUser2 = { id: crypto.randomUUID(), firstName: 'Bob', lastName: 'Customer', email: 'bob@example.com', role: 'CUSTOMER', isActive: true };
  const vendorStaffUser = { id: crypto.randomUUID(), firstName: 'Val', lastName: 'Staff', email: 'vendor@example.com', role: 'VENDOR_OWNER', vendorId: crypto.randomUUID(), isActive: true };
  const adminUser = { id: crypto.randomUUID(), firstName: 'Admin', lastName: 'Core', email: 'admin@onekeep.io', role: 'CORE_ADMIN', isCoreAdmin: true, isActive: true };
  const testVendor = { id: vendorStaffUser.vendorId, name: 'Artisan Bakery', slug: 'artisan-bakery' };
  const testBranch = { id: crypto.randomUUID(), vendorId: testVendor.id, name: 'Main Branch' };

  beforeEach(() => {
    harness = createPart12Harness();
    harness.state.users.set(testUser1.id, testUser1);
    harness.state.users.set(testUser2.id, testUser2);
    harness.state.users.set(vendorStaffUser.id, vendorStaffUser);
    harness.state.users.set(adminUser.id, adminUser);
    harness.state.vendors.set(testVendor.id, testVendor);
    harness.state.vendorBranches.set(testBranch.id, testBranch);

    socialRepo = new SocialCommunityRepository(harness.client);
    reviewRepo = new ReviewRepository(harness.client);
    messagingRepo = new MessagingRepository(harness.client);

    socialService = new SocialService({ socialRepo, cacheService: mockCache, prisma: harness.client });
    reviewService = new ReviewService({ reviewRepo, cacheService: mockCache, prisma: harness.client });
    messagingService = new MessagingService({ messagingRepo, prisma: harness.client });
    moderationService = new ModerationService({ socialRepo, prisma: harness.client });
  });

  // =========================================================================
  // SUBDOMAIN 1: COMMUNITY & SOCIAL FEED (API-SOC-01 to API-SOC-06)
  // =========================================================================
  describe('Subdomain 1: Social Feed & Community APIs', () => {
    it('API-SOC-01: Creates social post with hashtags, media attachments, and listing tags', async () => {
      const listingId = crypto.randomUUID();
      const mediaId = crypto.randomUUID();
      harness.state.vendorListings.set(listingId, { id: listingId, vendorId: testVendor.id, title: 'Sourdough' });
      harness.state.mediaAssets.set(mediaId, { id: mediaId, url: 'https://cloudinary.com/bread.jpg' });

      const post = await socialService.createPost({
        postType: 'STANDARD',
        caption: 'Check out our freshly baked sourdough bread! #bakery #fresh',
        mediaAssetIds: [mediaId],
        listingTags: [{ listingId, xCoordinate: 25.5, yCoordinate: 50.0 }],
      }, testUser1);

      assert.ok(post.id);
      assert.equal(post.caption, 'Check out our freshly baked sourdough bread! #bakery #fresh');
      assert.equal(post.mediaItems.length, 1);
      assert.equal(post.listingTags.length, 1);
      assert.equal(post.listingTags[0].listingId, listingId);
    });

    it('API-SOC-01: Rejects posting on behalf of vendor if user is not authorized staff', async () => {
      await assert.rejects(
        async () => {
          await socialService.createPost({
            postType: 'ANNOUNCEMENT',
            caption: 'Unauthorized announcement',
            authorVendorId: testVendor.id,
          }, testUser1); // testUser1 is not vendor staff
        },
        (err) => {
          assert.equal(err.statusCode, 403);
          return true;
        }
      );
    });

    it('API-SOC-01: Allows authorized vendor staff to publish vendor post', async () => {
      const post = await socialService.createPost({
        postType: 'ANNOUNCEMENT',
        caption: 'Holiday hours announcement!',
        authorVendorId: testVendor.id,
      }, vendorStaffUser);

      assert.ok(post.id);
      assert.equal(post.authorVendorId, testVendor.id);
      assert.equal(post.postType, 'ANNOUNCEMENT');
    });

    it('API-SOC-02: Retrieves TRENDING social feed with pagination', async () => {
      const p1 = await socialService.createPost({
        postType: 'STANDARD',
        caption: 'Post 1 for trending',
      }, testUser1);

      const p2 = await socialService.createPost({
        postType: 'STANDARD',
        caption: 'Post 2 for trending',
      }, testUser2);

      const feed = await socialService.getFeed({ feedType: 'TRENDING', limit: 10 });
      assert.ok(feed.items.length >= 2);
      assert.equal(feed.hasMore, false);
    });

    it('API-SOC-02: Retrieves FOLLOWING feed strictly composed of followed accounts', async () => {
      // testUser1 follows vendorStaffUser
      await socialService.toggleFollow(vendorStaffUser.id, { targetType: 'USER' }, testUser1);

      const p1 = await socialService.createPost({ postType: 'STANDARD', caption: 'Followed creator post' }, vendorStaffUser);
      const p2 = await socialService.createPost({ postType: 'STANDARD', caption: 'Unfollowed creator post' }, testUser2);

      const feed = await socialService.getFeed({ feedType: 'FOLLOWING' }, testUser1);
      assert.equal(feed.items.length, 1);
      assert.equal(feed.items[0].id, p1.id);
    });

    it('API-SOC-03: Retrieves post details by ID', async () => {
      const post = await socialService.createPost({ postType: 'STANDARD', caption: 'Details check' }, testUser1);

      const details = await socialService.getPostById(post.id, testUser2);
      assert.equal(details.id, post.id);
      assert.equal(details.caption, 'Details check');
      assert.equal(details.authorUser.id, testUser1.id);
    });

    it('API-SOC-04: Idempotently toggles reactions (LIKE -> ADDED, LIKE -> REMOVED)', async () => {
      const post = await socialService.createPost({ postType: 'STANDARD', caption: 'Reaction testing' }, testUser1);

      // Add LIKE
      const res1 = await socialService.toggleReaction(post.id, { reactionType: 'LIKE' }, testUser2);
      assert.equal(res1.action, 'ADDED');
      assert.equal(res1.reactionType, 'LIKE');
      let p = await socialRepo.getSocialPostById(post.id);
      assert.equal(p.likeCount, 1);

      // Toggle LIKE again -> REMOVED
      const res2 = await socialService.toggleReaction(post.id, { reactionType: 'LIKE' }, testUser2);
      assert.equal(res2.action, 'REMOVED');
      p = await socialRepo.getSocialPostById(post.id);
      assert.equal(p.likeCount, 0);
    });

    it('API-SOC-05: Adds nested comments and updates comment count', async () => {
      const post = await socialService.createPost({ postType: 'STANDARD', caption: 'Discussion thread' }, testUser1);

      const c1 = await socialService.addComment(post.id, { commentText: 'Top level comment' }, testUser2);
      assert.ok(c1.id);
      assert.equal(c1.postId, post.id);

      const c2 = await socialService.addComment(post.id, { commentText: 'Nested reply', parentCommentId: c1.id }, testUser1);
      assert.ok(c2.id);
      assert.equal(c2.parentCommentId, c1.id);

      const p = await socialRepo.getSocialPostById(post.id);
      assert.equal(p.commentCount, 2);
    });

    it('API-SOC-06: Toggles follow and enforces self-follow prohibition', async () => {
      // testUser1 follows testUser2
      const f1 = await socialService.toggleFollow(testUser2.id, { targetType: 'USER' }, testUser1);
      assert.equal(f1.following, true);

      // Unfollow
      const f2 = await socialService.toggleFollow(testUser2.id, { targetType: 'USER' }, testUser1);
      assert.equal(f2.following, false);

      // Prohibit self-follow (chk_uf_no_self_follow)
      await assert.rejects(
        async () => {
          await socialService.toggleFollow(testUser1.id, { targetType: 'USER' }, testUser1);
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /self-following/i);
          return true;
        }
      );
    });
  });

  // =========================================================================
  // SUBDOMAIN 2: VERIFIED REVIEWS & RATINGS (API-REV-01 to API-REV-04)
  // =========================================================================
  describe('Subdomain 2: Verified Customer Reviews & Ratings APIs', () => {
    it('API-REV-01: Successfully submits verified review for completed (DELIVERED) order item', async () => {
      const orderItemId = crypto.randomUUID();
      harness.state.orderItems.set(orderItemId, {
        id: orderItemId,
        vendorOrder: {
          vendorId: testVendor.id,
          fulfillmentStatus: 'DELIVERED',
          paymentStatus: 'PAID',
          customerOrder: {
            userId: testUser1.id,
          },
        },
        listingVariant: null,
      });

      const review = await reviewService.createReview({
        vendorId: testVendor.id,
        orderItemId,
        rating: 5,
        title: 'Amazing Sourdough!',
        reviewText: 'Crispy crust and chewy crumb. Will definitely buy again.',
      }, testUser1);

      assert.ok(review.id);
      assert.equal(review.ratingValue, 5);
      assert.equal(review.isVerifiedPurchase, true);
    });

    it('API-REV-01: Rejects review if order item is not DELIVERED or paid', async () => {
      const orderItemId = crypto.randomUUID();
      harness.state.orderItems.set(orderItemId, {
        id: orderItemId,
        vendorOrder: {
          vendorId: testVendor.id,
          fulfillmentStatus: 'CANCELLED',
          paymentStatus: 'FAILED',
          customerOrder: {
            userId: testUser1.id,
          },
        },
      });

      await assert.rejects(
        async () => {
          await reviewService.createReview({
            vendorId: testVendor.id,
            orderItemId,
            rating: 4,
          }, testUser1);
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /fulfillment status must be DELIVERED/i);
          return true;
        }
      );

      // Test unpaid order item (DELIVERED but paymentStatus != PAID)
      const unpaidItemId = crypto.randomUUID();
      harness.state.orderItems.set(unpaidItemId, {
        id: unpaidItemId,
        vendorOrder: {
          vendorId: testVendor.id,
          fulfillmentStatus: 'DELIVERED',
          paymentStatus: 'PENDING',
          customerOrder: { userId: testUser1.id },
        },
      });

      await assert.rejects(
        async () => {
          await reviewService.createReview({
            vendorId: testVendor.id,
            orderItemId: unpaidItemId,
            rating: 4,
          }, testUser1);
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /payment status must be PAID/i);
          return true;
        }
      );
    });

    it('API-REV-01: Validates service booking review eligibility (strictly COMPLETED)', async () => {
      const pendingBookingId = crypto.randomUUID();
      harness.state.serviceBookings.set(pendingBookingId, {
        id: pendingBookingId,
        customerId: testUser1.id,
        vendorId: testVendor.id,
        bookingStatus: 'CONFIRMED',
      });

      await assert.rejects(
        async () => {
          await reviewService.createReview({
            vendorId: testVendor.id,
            serviceBookingId: pendingBookingId,
            reviewType: 'SERVICE_BOOKING',
            rating: 5,
          }, testUser1);
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /booking status must be COMPLETED/i);
          return true;
        }
      );

      // Completed booking succeeds
      const completedBookingId = crypto.randomUUID();
      harness.state.serviceBookings.set(completedBookingId, {
        id: completedBookingId,
        customerId: testUser1.id,
        vendorId: testVendor.id,
        bookingStatus: 'COMPLETED',
      });

      const review = await reviewService.createReview({
        vendorId: testVendor.id,
        serviceBookingId: completedBookingId,
        reviewType: 'SERVICE_BOOKING',
        rating: 5,
        title: 'Outstanding plumbing service',
      }, testUser1);

      assert.ok(review.id);
      assert.equal(review.serviceBookingId, completedBookingId);
      assert.equal(review.ratingValue, 5);
    });

    it('API-REV-01: Validates rental booking review eligibility (strictly RETURNED or COMPLETED)', async () => {
      const activeRentalId = crypto.randomUUID();
      harness.state.rentalBookings.set(activeRentalId, {
        id: activeRentalId,
        customerId: testUser1.id,
        vendorId: testVendor.id,
        bookingStatus: 'HANDED_OVER',
      });

      await assert.rejects(
        async () => {
          await reviewService.createReview({
            vendorId: testVendor.id,
            rentalBookingId: activeRentalId,
            reviewType: 'RENTAL_BOOKING',
            rating: 4,
          }, testUser1);
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /rental booking status must be RETURNED or COMPLETED/i);
          return true;
        }
      );

      // RETURNED rental succeeds
      const returnedRentalId = crypto.randomUUID();
      harness.state.rentalBookings.set(returnedRentalId, {
        id: returnedRentalId,
        customerId: testUser1.id,
        vendorId: testVendor.id,
        bookingStatus: 'RETURNED',
      });

      const rentalReview = await reviewService.createReview({
        vendorId: testVendor.id,
        rentalBookingId: returnedRentalId,
        reviewType: 'RENTAL_BOOKING',
        rating: 4,
        title: 'Great camera rental experience',
      }, testUser1);

      assert.ok(rentalReview.id);
      assert.equal(rentalReview.rentalBookingId, returnedRentalId);
      assert.equal(rentalReview.ratingValue, 4);
    });

    it('API-REV-01: Enforces 1-to-1 review limit per transaction via partial unique constraint', async () => {
      const orderItemId = crypto.randomUUID();
      harness.state.orderItems.set(orderItemId, {
        id: orderItemId,
        vendorOrder: {
          vendorId: testVendor.id,
          fulfillmentStatus: 'DELIVERED',
          paymentStatus: 'PAID',
          customerOrder: { userId: testUser1.id },
        },
      });

      // First review succeeds
      await reviewService.createReview({ vendorId: testVendor.id, orderItemId, rating: 5 }, testUser1);

      // Second review for same order item fails
      await assert.rejects(
        async () => {
          await reviewService.createReview({ vendorId: testVendor.id, orderItemId, rating: 4 }, testUser1);
        },
        (err) => {
          assert.equal(err.statusCode, 409);
          assert.match(err.message, /already submitted a review/i);
          return true;
        }
      );
    });

    it('API-REV-02 & API-REV-03: Lists reviews with real-time aggregates and retrieves details', async () => {
      const o1 = crypto.randomUUID();
      const o2 = crypto.randomUUID();
      harness.state.orderItems.set(o1, { id: o1, vendorOrder: { vendorId: testVendor.id, fulfillmentStatus: 'DELIVERED', paymentStatus: 'PAID', customerOrder: { userId: testUser1.id } } });
      harness.state.orderItems.set(o2, { id: o2, vendorOrder: { vendorId: testVendor.id, fulfillmentStatus: 'DELIVERED', paymentStatus: 'PAID', customerOrder: { userId: testUser2.id } } });

      const r1 = await reviewService.createReview({ vendorId: testVendor.id, orderItemId: o1, rating: 5 }, testUser1);
      await reviewService.createReview({ vendorId: testVendor.id, orderItemId: o2, rating: 3 }, testUser2);

      const list = await reviewService.listReviews({ vendorId: testVendor.id });
      assert.equal(list.aggregate.reviewCount, 2);
      assert.equal(list.aggregate.averageRating, 4.0);
      assert.equal(list.items.length, 2);

      const single = await reviewService.getReviewById(r1.id);
      assert.equal(single.id, r1.id);
      assert.equal(single.ratingValue, 5);
    });

    it('API-REV-04: Authorized vendor submits official response with single-response constraint', async () => {
      const orderItemId = crypto.randomUUID();
      harness.state.orderItems.set(orderItemId, { id: orderItemId, vendorOrder: { vendorId: testVendor.id, fulfillmentStatus: 'DELIVERED', paymentStatus: 'PAID', customerOrder: { userId: testUser1.id } } });
      const rev = await reviewService.createReview({ vendorId: testVendor.id, orderItemId, rating: 5 }, testUser1);

      const resp = await reviewService.createReviewResponse(rev.id, {
        responseText: 'Thank you for your patronage! We appreciate your feedback.',
      }, vendorStaffUser);

      assert.ok(resp.id);
      assert.equal(resp.reviewId, rev.id);
      assert.equal(resp.responseText, 'Thank you for your patronage! We appreciate your feedback.');

      // Rejects duplicate response
      await assert.rejects(
        async () => {
          await reviewService.createReviewResponse(rev.id, { responseText: 'Second response attempt' }, vendorStaffUser);
        },
        (err) => {
          assert.equal(err.statusCode, 409);
          assert.match(err.message, /already been published/i);
          return true;
        }
      );
    });
  });

  // =========================================================================
  // SUBDOMAIN 3: CUSTOMER-VENDOR MESSAGING (API-MSG-01 to API-MSG-04)
  // =========================================================================
  describe('Subdomain 3: Customer-Vendor Messaging APIs', () => {
    it('API-MSG-01: Initiates conversation linked to an order and creates participant rows', async () => {
      const orderId = crypto.randomUUID();
      harness.state.customerOrders.set(orderId, {
        id: orderId,
        userId: testUser1.id,
        vendorOrders: [{ vendorId: testVendor.id }],
      });

      const res = await messagingService.createConversation({
        vendorId: testVendor.id,
        contextType: 'ORDER_INQUIRY',
        contextOrderId: orderId,
      }, testUser1);

      assert.ok(res.conversation.id);
      assert.equal(res.conversation.vendorId, testVendor.id);
      assert.equal(res.conversation.contextOrderId, orderId);
      assert.equal(res.isNew, true);

      // Resuming same context returns existing conversation
      const resume = await messagingService.createConversation({
        vendorId: testVendor.id,
        contextType: 'ORDER_INQUIRY',
        contextOrderId: orderId,
      }, testUser1);
      assert.equal(resume.conversation.id, res.conversation.id);
      assert.equal(resume.isNew, false);
    });

    it('API-MSG-02 & API-MSG-03: Lists user conversations and retrieves message history', async () => {
      const convRes = await messagingService.createConversation({
        vendorId: testVendor.id,
        contextType: 'GENERAL_INQUIRY',
      }, testUser1);
      const convId = convRes.conversation.id;

      // testUser1 sends message
      await messagingService.sendMessage(convId, { messageText: 'First customer message' }, testUser1);

      // Lists conversations
      const list = await messagingService.listConversations({}, testUser1);
      assert.equal(list.items.length, 1);
      assert.equal(list.items[0].id, convId);

      // Retrieves messages
      const history = await messagingService.getMessages(convId, { limit: 20 }, testUser1);
      assert.equal(history.items.length, 1);
      assert.equal(history.items[0].messageText, 'First customer message');
    });

    it('API-MSG-04: Idempotently persists messages with clientMessageId deduplication', async () => {
      const convRes = await messagingService.createConversation({
        vendorId: testVendor.id,
        contextType: 'GENERAL_INQUIRY',
      }, testUser1);
      const convId = convRes.conversation.id;

      const clientMsgId = crypto.randomUUID();
      const send1 = await messagingService.sendMessage(convId, {
        messageText: 'Idempotent test message',
        clientMessageId: clientMsgId,
      }, testUser1);

      assert.ok(send1.message.id);
      assert.equal(send1.isDuplicate, false);
      assert.equal(send1.message.messageText, 'Idempotent test message');

      // Replay identical message
      const replay = await messagingService.sendMessage(convId, {
        messageText: 'Idempotent test message',
        clientMessageId: clientMsgId,
      }, testUser1);

      assert.equal(replay.message.id, send1.message.id);
      assert.equal(replay.isDuplicate, true);

      // Verify only 1 message exists in state
      const count = await harness.client.conversationMessage.count({ where: { conversationId: convId } });
      assert.equal(count, 1);

      // Replay with different message content must fail with 409 Conflict
      await assert.rejects(
        async () => {
          await messagingService.sendMessage(convId, {
            messageText: 'Tampered different message text',
            clientMessageId: clientMsgId,
          }, testUser1);
        },
        (err) => {
          assert.equal(err.statusCode, 409);
          assert.match(err.message, /Idempotency conflict/i);
          return true;
        }
      );
    });

    it('API-MSG-01: Initiates conversation linked to a rental booking with customer ownership validation', async () => {
      const rentalOfferingId = crypto.randomUUID();
      const listingId = crypto.randomUUID();
      const rentalBookingId = crypto.randomUUID();

      harness.state.rentalBookings.set(rentalBookingId, {
        id: rentalBookingId,
        customerId: testUser1.id,
        vendorId: testVendor.id,
        branchId: testBranch.id,
        bookingStatus: 'RESERVED',
        rentalOffering: {
          id: rentalOfferingId,
          listingId,
        },
      });

      // Customer 2 cannot start conversation for Customer 1's rental
      await assert.rejects(
        async () => {
          await messagingService.createConversation({
            vendorId: testVendor.id,
            contextRentalBookingId: rentalBookingId,
          }, testUser2);
        },
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /did not book this rental/i);
          return true;
        }
      );

      // Authorized customer creates rental inquiry
      const res = await messagingService.createConversation({
        vendorId: testVendor.id,
        contextRentalBookingId: rentalBookingId,
      }, testUser1);

      assert.ok(res.conversation.id);
      assert.equal(res.conversation.contextType, 'RENTAL_INQUIRY');
      assert.equal(res.conversation.contextListingId, listingId);
      assert.equal(res.conversation.branchId, testBranch.id);
    });

    it('API-MSG-04: Rejects unauthorized user who is not a conversation participant', async () => {
      const convRes = await messagingService.createConversation({
        vendorId: testVendor.id,
        contextType: 'GENERAL_INQUIRY',
      }, testUser1);
      const convId = convRes.conversation.id;

      await assert.rejects(
        async () => {
          await messagingService.sendMessage(convId, { messageText: 'Intruder message' }, testUser2);
        },
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /not authorized/i);
          return true;
        }
      );
    });
  });

  // =========================================================================
  // SUBDOMAIN 4: CONTENT MODERATION & ABUSE REPORTING (API-MOD-01, API-MOD-02)
  // =========================================================================
  describe('Subdomain 4: Content Moderation & Abuse Reporting', () => {
    it('API-MOD-01: Submits abuse report for inappropriate social post', async () => {
      const post = await socialService.createPost({ postType: 'STANDARD', caption: 'Scam advertisement link' }, testUser2);

      const res = await moderationService.submitReport({
        targetType: 'SOCIAL_POST',
        targetId: post.id,
        reasonCategory: 'SPAM',
        details: 'Phishing website link in post',
      }, testUser1);

      assert.ok(res.report.id);
      assert.equal(res.report.status, 'PENDING');
      assert.equal(res.report.reasonCategory, 'SPAM');
    });

    it('API-MOD-02: Platform administrator removes reported content and logs immutable audit record', async () => {
      const post = await socialService.createPost({ postType: 'STANDARD', caption: 'Offensive speech' }, testUser2);
      const repRes = await moderationService.submitReport({
        targetType: 'SOCIAL_POST',
        targetId: post.id,
        reasonCategory: 'HARASSMENT',
      }, testUser1);

      const action = await moderationService.takeAction({
        targetType: 'SOCIAL_POST',
        targetId: post.id,
        actionType: 'CONTENT_REMOVED',
        actionNotes: 'Violates platform community guidelines on harassment.',
        reportId: repRes.report.id,
      }, adminUser);

      assert.ok(action.id);
      assert.equal(action.actionType, 'CONTENT_REMOVED');

      // Verify post is marked removed and deleted
      const p = await harness.client.socialPost.findUnique({ where: { id: post.id } });
      assert.equal(p.moderationStatus, 'REMOVED');
      assert.ok(p.deletedAt !== null);

      // Verify report status is updated to ACTION_TAKEN
      const rep = await harness.client.contentReport.findUnique({ where: { id: repRes.report.id } });
      assert.equal(rep.status, 'ACTION_TAKEN');
    });

    it('API-MOD-02: Moderation action CONTENT_HIDDEN sets FLAGGED and RESTRICTED without soft deleting', async () => {
      const post = await socialService.createPost({ postType: 'STANDARD', caption: 'Borderline sensitive content' }, testUser2);
      const repRes = await moderationService.submitReport({
        targetType: 'SOCIAL_POST',
        targetId: post.id,
        reasonCategory: 'INAPPROPRIATE_CONTENT',
      }, testUser1);

      const action = await moderationService.takeAction({
        targetType: 'SOCIAL_POST',
        targetId: post.id,
        actionType: 'CONTENT_HIDDEN',
        actionNotes: 'Restricting discovery visibility while under review.',
        reportId: repRes.report.id,
      }, adminUser);

      assert.ok(action.id);
      assert.equal(action.actionType, 'CONTENT_HIDDEN');

      const p = await harness.client.socialPost.findUnique({ where: { id: post.id } });
      assert.equal(p.moderationStatus, 'FLAGGED');
      assert.equal(p.visibility, 'RESTRICTED');
      assert.equal(p.deletedAt, null);

      const rep = await harness.client.contentReport.findUnique({ where: { id: repRes.report.id } });
      assert.equal(rep.status, 'ACTION_TAKEN');
    });

    it('API-MOD-02: Moderation action WARNING_ISSUED updates status to FLAGGED without deleting', async () => {
      const post = await socialService.createPost({ postType: 'STANDARD', caption: 'Minor copyright notice' }, testUser2);
      const repRes = await moderationService.submitReport({
        targetType: 'SOCIAL_POST',
        targetId: post.id,
        reasonCategory: 'OTHER',
      }, testUser1);

      const action = await moderationService.takeAction({
        targetType: 'SOCIAL_POST',
        targetId: post.id,
        actionType: 'WARNING_ISSUED',
        actionNotes: 'Warning issued to author to cite sources.',
        reportId: repRes.report.id,
      }, adminUser);

      assert.ok(action.id);
      assert.equal(action.actionType, 'WARNING_ISSUED');

      const p = await harness.client.socialPost.findUnique({ where: { id: post.id } });
      assert.equal(p.moderationStatus, 'FLAGGED');
      assert.equal(p.deletedAt, null);
    });

    it('API-MOD-02: Moderation action DISMISSED marks report DISMISSED and leaves content untouched', async () => {
      const post = await socialService.createPost({ postType: 'STANDARD', caption: 'Harmless organic post' }, testUser2);
      const repRes = await moderationService.submitReport({
        targetType: 'SOCIAL_POST',
        targetId: post.id,
        reasonCategory: 'SPAM',
        details: 'Frivolous false spam report',
      }, testUser1);

      const action = await moderationService.takeAction({
        targetType: 'SOCIAL_POST',
        targetId: post.id,
        actionType: 'DISMISSED',
        actionNotes: 'Content adheres fully to guidelines. Frivolous report dismissed.',
        reportId: repRes.report.id,
      }, adminUser);

      assert.ok(action.id);
      assert.equal(action.actionType, 'DISMISSED');

      const p = await harness.client.socialPost.findUnique({ where: { id: post.id } });
      assert.equal(p.moderationStatus, 'APPROVED');
      assert.equal(p.deletedAt, null);

      const rep = await harness.client.contentReport.findUnique({ where: { id: repRes.report.id } });
      assert.equal(rep.status, 'DISMISSED');
    });

    it('Discovery Queue: Administrator retrieves pending reports queue with filtering', async () => {
      const p = await socialService.createPost({ postType: 'STANDARD', caption: 'Test post' }, testUser2);
      await moderationService.submitReport({ targetType: 'SOCIAL_POST', targetId: p.id, reasonCategory: 'FRAUD' }, testUser1);

      const queue = await moderationService.getReportQueue({ status: 'PENDING' }, adminUser);
      assert.ok(queue.reports.length >= 1);
      assert.equal(queue.reports[0].reasonCategory, 'FRAUD');

      // Non-admin cannot access queue
      await assert.rejects(
        async () => {
          await moderationService.getReportQueue({ status: 'PENDING' }, testUser1);
        },
        (err) => {
          assert.equal(err.statusCode, 403);
          return true;
        }
      );
    });
  });

  // =========================================================================
  // SUBDOMAIN 5: HIGH-CONCURRENCY RACE CONDITIONS (100 PARALLEL OPS)
  // =========================================================================
  describe('Subdomain 5: Concurrency Safety & Parallel Race Conditions', () => {
    it('Concurrency 1: 100 concurrent duplicate reaction operations maintain accurate counters', async () => {
      const post = await socialService.createPost({ postType: 'STANDARD', caption: 'Viral post' }, testUser1);

      // 50 users simultaneously react to the post with 2 operations each (total 100 parallel calls)
      const mockUsers = Array.from({ length: 50 }, (_, i) => ({
        id: crypto.randomUUID(),
        firstName: `Fan${i}`,
        lastName: 'User',
        email: `fan_${i}@example.com`,
        role: 'CUSTOMER',
        isActive: true,
      }));
      mockUsers.forEach((u) => harness.state.users.set(u.id, u));

      // Fire 100 operations in parallel
      const promises = [];
      for (const u of mockUsers) {
        promises.push(socialService.toggleReaction(post.id, { reactionType: 'LIKE' }, u));
        promises.push(socialService.toggleReaction(post.id, { reactionType: 'LIKE' }, u));
      }

      await Promise.all(promises);

      // Because each user performed 2 toggles (LIKE -> ADDED, then LIKE -> REMOVED),
      // each user's net reaction state is 0!
      const p = await harness.client.socialPost.findUnique({ where: { id: post.id } });
      const totalReactions = await harness.client.postReaction.count({ where: { postId: post.id } });
      assert.equal(p.likeCount, totalReactions);
      assert.equal(p.likeCount, 0);
    });

    it('Concurrency 2: 100 duplicate message submissions with same clientMessageId persist exactly 1 message', async () => {
      const convRes = await messagingService.createConversation({
        vendorId: testVendor.id,
        contextType: 'GENERAL_INQUIRY',
      }, testUser1);
      const convId = convRes.conversation.id;

      const sharedClientMessageId = crypto.randomUUID();
      const parallelRequests = Array.from({ length: 100 }, () =>
        messagingService.sendMessage(convId, {
          messageText: 'Payment confirmation question',
          clientMessageId: sharedClientMessageId,
        }, testUser1)
      );

      const results = await Promise.all(parallelRequests);

      // All 100 calls returned successfully
      assert.equal(results.length, 100);

      // Every returned message has the exact same message ID
      const initialId = results[0].message.id;
      for (const r of results) {
        assert.equal(r.message.id, initialId);
      }

      // Exactly 1 message persisted in storage
      const count = await harness.client.conversationMessage.count({ where: { conversationId: convId } });
      assert.equal(count, 1);
    });

    it('Concurrency 3: 100 simultaneous review attempts for same transaction persist exactly 1 review', async () => {
      const orderItemId = crypto.randomUUID();
      harness.state.orderItems.set(orderItemId, {
        id: orderItemId,
        vendorOrder: {
          vendorId: testVendor.id,
          fulfillmentStatus: 'DELIVERED',
          paymentStatus: 'PAID',
          customerOrder: { userId: testUser1.id },
        },
      });

      const parallelReviews = Array.from({ length: 100 }, () =>
        reviewService.createReview({
          vendorId: testVendor.id,
          orderItemId,
          rating: 5,
          title: 'Concurrent review submission',
          reviewText: 'Great product!',
        }, testUser1).then(
          (res) => ({ success: true, res }),
          (err) => ({ success: false, err })
        )
      );

      const outcomes = await Promise.all(parallelReviews);

      const successes = outcomes.filter((o) => o.success);
      const failures = outcomes.filter((o) => !o.success);

      // Exactly 1 review succeeded
      assert.equal(successes.length, 1);
      // Exactly 99 review attempts failed with 409 Conflict
      assert.equal(failures.length, 99);
      for (const f of failures) {
        assert.equal(f.err.statusCode, 409);
      }

      // Exactly 1 review in database
      const count = await harness.client.verifiedReview.count({ where: { vendorId: testVendor.id } });
      assert.equal(count, 1);
    });
  });
});
