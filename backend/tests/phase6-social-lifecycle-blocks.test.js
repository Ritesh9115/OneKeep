// =========================================================================
// WYNKIE — Phase 6 Priority 4 Test Suite
// Social Post Lifecycle (Edit/Archive/Restore/Delete/Recover),
// Private Profile & Viewer Hydration, User/Vendor Blocking,
// Comment Deletion, Report Targets, and Notification Formatting/SSE Replay.
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const SocialCommunityRepository = require('../src/repositories/SocialCommunityRepository');
const SocialService = require('../src/services/SocialService');
const CommunityController = require('../src/modules/community/community.controller');
const UserRepository = require('../src/repositories/UserRepository');
const StoryRepository = require('../src/repositories/StoryRepository');
const NotificationOutboxRepository = require('../src/repositories/NotificationOutboxRepository');
const { SSEManager } = require('../src/infrastructure/realtime/sseManager');

function createPhase6SocialHarness() {
  const state = {
    users: new Map(),
    userProfiles: new Map(),
    vendors: new Map(),
    socialPosts: new Map(),
    postMedia: new Map(),
    postListingTags: new Map(),
    postReactions: new Map(),
    postBookmarks: new Map(),
    postComments: new Map(),
    userFollows: new Map(),
    userBlocks: new Map(),
    userNotifications: new Map(),
    stories: new Map(),
    hashtags: new Map(),
    postHashtags: new Map(),
  };

  function hydratePost(post, include = {}) {
    if (!post) return null;
    const res = { ...post };
    if (include?.authorUser) {
      const u = state.users.get(post.authorUserId);
      if (u) {
        const prof = state.userProfiles.get(u.id) || null;
        res.authorUser = { ...u, avatarMedia: null, userProfile: prof };
      } else {
        res.authorUser = null;
      }
    }
    if (include?.authorVendor) {
      const v = post.authorVendorId ? state.vendors.get(post.authorVendorId) : null;
      res.authorVendor = v ? { ...v, logoMedia: null } : null;
    }
    if (include?.mediaItems) {
      res.mediaItems = Array.from(state.postMedia.values())
        .filter((m) => m.postId === post.id)
        .sort((a, b) => a.displayOrder - b.displayOrder);
    }
    if (include?.listingTags) {
      res.listingTags = Array.from(state.postListingTags.values()).filter((t) => t.postId === post.id);
    }
    return res;
  }

  function matchPostWhere(p, where = {}) {
    if (!where) return true;
    if (where.id && p.id !== where.id) return false;
    if (where.authorUserId) {
      if (typeof where.authorUserId === 'string' && p.authorUserId !== where.authorUserId) return false;
      if (where.authorUserId.in && !where.authorUserId.in.includes(p.authorUserId)) return false;
      if (where.authorUserId.notIn && where.authorUserId.notIn.includes(p.authorUserId)) return false;
    }
    if (where.authorVendorId !== undefined) {
      if (where.authorVendorId === null && p.authorVendorId !== null) return false;
      if (typeof where.authorVendorId === 'string' && p.authorVendorId !== where.authorVendorId) return false;
      if (where.authorVendorId?.in && !where.authorVendorId.in.includes(p.authorVendorId)) return false;
      if (where.authorVendorId?.notIn && where.authorVendorId.notIn.includes(p.authorVendorId)) return false;
    }
    if (where.postType && p.postType !== where.postType) return false;
    if (where.deletedAt === null && p.deletedAt !== null) return false;
    if (where.deletedAt?.gte && (!p.deletedAt || new Date(p.deletedAt) < new Date(where.deletedAt.gte))) return false;
    if (where.archivedAt === null && p.archivedAt !== null) return false;
    if (where.archivedAt?.not === null && p.archivedAt === null) return false;
    if (where.moderationStatus) {
      if (typeof where.moderationStatus === 'string' && p.moderationStatus !== where.moderationStatus) return false;
      if (where.moderationStatus.not && p.moderationStatus === where.moderationStatus.not) return false;
    }
    if (where.visibility) {
      if (typeof where.visibility === 'string' && p.visibility !== where.visibility) return false;
      if (where.visibility.in && !where.visibility.in.includes(p.visibility)) return false;
      if (where.visibility.not && p.visibility === where.visibility.not) return false;
    }
    if (where.OR && !where.OR.some((sub) => matchPostWhere(p, sub))) return false;
    if (where.AND && !where.AND.every((sub) => matchPostWhere(p, sub))) return false;
    return true;
  }

  const client = {
    user: {
      findUnique: async ({ where, include }) => {
        const u = state.users.get(where.id);
        if (!u) return null;
        const res = { ...u, avatarMedia: null };
        if (include?.userProfile) res.userProfile = state.userProfiles.get(u.id) || null;
        return res;
      },
      findFirst: async ({ where, include }) => {
        const arr = Array.from(state.users.values());
        for (const u of arr) {
          if (where?.id && u.id === where.id) {
            return { ...u, avatarMedia: null, userProfile: include?.userProfile ? state.userProfiles.get(u.id) || null : undefined };
          }
        }
        return null;
      },
    },
    vendor: {
      findUnique: async ({ where }) => state.vendors.get(where.id) || null,
    },
    vendorMembership: {
      findFirst: async () => null,
    },
    mediaAsset: {
      findMany: async () => [],
    },
    vendorListing: {
      findMany: async () => [],
    },
    hashtag: {
      upsert: async ({ where, create }) => {
        if (!state.hashtags.has(where.tag)) {
          state.hashtags.set(where.tag, { id: crypto.randomUUID(), tag: where.tag, postCount: create.postCount || 1 });
        }
        return state.hashtags.get(where.tag);
      },
    },
    postHashtag: {
      create: async ({ data }) => {
        state.postHashtags.set(`${data.postId}:${data.hashtagId}`, data);
        return data;
      },
    },
    socialPost: {
      findUnique: async ({ where, include }) => hydratePost(state.socialPosts.get(where.id), include),
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const post = {
          id,
          authorUserId: data.authorUserId,
          authorVendorId: data.authorVendorId || null,
          postType: data.postType || 'STANDARD',
          caption: data.caption || null,
          visibility: data.visibility || 'PUBLIC',
          previousVisibility: data.previousVisibility || null,
          moderationStatus: data.moderationStatus || 'APPROVED',
          isPinned: false,
          likeCount: 0,
          commentCount: 0,
          shareCount: 0,
          archivedAt: null,
          deletedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.socialPosts.set(id, post);
        return post;
      },
      update: async ({ where, data }) => {
        const post = state.socialPosts.get(where.id);
        if (!post) throw new Error('SocialPost not found');
        if (data.likeCount?.increment) post.likeCount += data.likeCount.increment;
        else if (data.likeCount?.decrement) post.likeCount = Math.max(0, post.likeCount - data.likeCount.decrement);
        if (data.commentCount?.increment) post.commentCount += data.commentCount.increment;
        else if (data.commentCount?.decrement) post.commentCount = Math.max(0, post.commentCount - data.commentCount.decrement);
        for (const k of ['caption', 'visibility', 'previousVisibility', 'archivedAt', 'deletedAt', 'moderationStatus']) {
          if (data[k] !== undefined) post[k] = data[k];
        }
        post.updatedAt = new Date();
        return { ...post };
      },
      findMany: async ({ where, take = 20, include }) => {
        const matches = Array.from(state.socialPosts.values())
          .filter((p) => matchPostWhere(p, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, take);
        return matches.map((p) => hydratePost(p, include));
      },
      count: async ({ where }) => {
        return Array.from(state.socialPosts.values()).filter((p) => matchPostWhere(p, where)).length;
      },
    },
    postMedia: {
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const rec = { id, ...data };
        state.postMedia.set(id, rec);
        return rec;
      },
    },
    postListingTag: {
      deleteMany: async ({ where }) => {
        for (const [k, v] of state.postListingTags.entries()) {
          if (v.postId === where.postId) state.postListingTags.delete(k);
        }
      },
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const rec = { id, ...data };
        state.postListingTags.set(id, rec);
        return rec;
      },
    },
    postReaction: {
      findUnique: async ({ where }) => {
        const t = where.postId_userId_reactionType;
        for (const r of state.postReactions.values()) {
          if (r.postId === t.postId && r.userId === t.userId && r.reactionType === t.reactionType) return r;
        }
        return null;
      },
      findMany: async ({ where }) => {
        return Array.from(state.postReactions.values()).filter((r) => {
          if (where.userId && r.userId !== where.userId) return false;
          if (where.reactionType && r.reactionType !== where.reactionType) return false;
          if (where.postId?.in && !where.postId.in.includes(r.postId)) return false;
          return true;
        });
      },
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const r = { id, ...data, createdAt: new Date() };
        state.postReactions.set(id, r);
        return r;
      },
      delete: async ({ where }) => {
        const r = state.postReactions.get(where.id);
        state.postReactions.delete(where.id);
        return r;
      },
    },
    postBookmark: {
      findUnique: async ({ where }) => {
        const t = where.postId_userId;
        for (const b of state.postBookmarks.values()) {
          if (b.postId === t.postId && b.userId === t.userId) return b;
        }
        return null;
      },
      findMany: async ({ where, include }) => {
        return Array.from(state.postBookmarks.values())
          .filter((b) => {
            if (where.userId && b.userId !== where.userId) return false;
            if (where.postId?.in && !where.postId.in.includes(b.postId)) return false;
            return true;
          })
          .map((b) => ({
            ...b,
            post: include?.post ? hydratePost(state.socialPosts.get(b.postId), include.post.include) : undefined,
          }));
      },
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const b = { id, ...data, createdAt: new Date() };
        state.postBookmarks.set(id, b);
        return b;
      },
      delete: async ({ where }) => {
        state.postBookmarks.delete(where.id);
      },
    },
    postComment: {
      findUnique: async ({ where, include }) => {
        const c = state.postComments.get(where.id);
        if (!c) return null;
        const res = { ...c };
        if (include?.post) res.post = state.socialPosts.get(c.postId) || null;
        return res;
      },
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const c = {
          id,
          ...data,
          likeCount: 0,
          isPinned: false,
          deletedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.postComments.set(id, c);
        return { ...c, user: state.users.get(data.userId) || null };
      },
      update: async ({ where, data }) => {
        const c = state.postComments.get(where.id);
        if (!c) throw new Error('Comment not found');
        if (data.deletedAt !== undefined) c.deletedAt = data.deletedAt;
        if (data.isPinned !== undefined) c.isPinned = data.isPinned;
        return c;
      },
      findMany: async ({ where }) => {
        return Array.from(state.postComments.values())
          .filter((c) => {
            if (where.postId && c.postId !== where.postId) return false;
            if (where.deletedAt === null && c.deletedAt !== null) return false;
            if (where.parentCommentId === null && c.parentCommentId !== null) return false;
            if (where.userId?.notIn && where.userId.notIn.includes(c.userId)) return false;
            return true;
          })
          .map((c) => ({ ...c, user: state.users.get(c.userId) || null, replies: [], likes: [] }));
      },
    },
    userFollow: {
      findFirst: async ({ where }) => {
        for (const f of state.userFollows.values()) {
          if (where.followerUserId && f.followerUserId !== where.followerUserId) continue;
          if (where.followingUserId && f.followingUserId !== where.followingUserId) continue;
          if (where.followingVendorId && f.followingVendorId !== where.followingVendorId) continue;
          if (where.status && f.status !== where.status) continue;
          return f;
        }
        return null;
      },
      findMany: async ({ where }) => {
        return Array.from(state.userFollows.values())
          .filter((f) => {
            if (where.followerUserId && f.followerUserId !== where.followerUserId) return false;
            if (where.followingUserId) {
              if (typeof where.followingUserId === 'string' && f.followingUserId !== where.followingUserId) return false;
              if (where.followingUserId.in && !where.followingUserId.in.includes(f.followingUserId)) return false;
            }
            if (where.status && f.status !== where.status) return false;
            if (where.OR) {
              const ok = where.OR.some((c) => {
                if (c.followingUserId?.in && c.followingUserId.in.includes(f.followingUserId)) return true;
                if (c.followingVendorId?.in && c.followingVendorId.in.includes(f.followingVendorId)) return true;
                return false;
              });
              if (!ok) return false;
            }
            return true;
          })
          .map((f) => ({
            ...f,
            followerUser: state.users.get(f.followerUserId) || null,
            followingUser: f.followingUserId ? state.users.get(f.followingUserId) || null : null,
            followingVendor: f.followingVendorId ? state.vendors.get(f.followingVendorId) || null : null,
          }));
      },
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const f = { id, ...data, createdAt: new Date() };
        state.userFollows.set(id, f);
        return f;
      },
      deleteMany: async ({ where }) => {
        let count = 0;
        for (const [id, f] of state.userFollows.entries()) {
          let match = true;
          if (where.OR) {
            match = where.OR.some((sub) =>
              (!sub.followerUserId || f.followerUserId === sub.followerUserId) &&
              (!sub.followingUserId || f.followingUserId === sub.followingUserId)
            );
          } else {
            if (where.followerUserId && f.followerUserId !== where.followerUserId) match = false;
            if (where.followingUserId && f.followingUserId !== where.followingUserId) match = false;
            if (where.followingVendorId && f.followingVendorId !== where.followingVendorId) match = false;
          }
          if (match) {
            state.userFollows.delete(id);
            count++;
          }
        }
        return { count };
      },
      count: async ({ where }) => {
        return Array.from(state.userFollows.values()).filter((f) => {
          if (where.followingUserId && f.followingUserId !== where.followingUserId) return false;
          if (where.followerUserId && f.followerUserId !== where.followerUserId) return false;
          if (where.status && f.status !== where.status) return false;
          return true;
        }).length;
      },
    },
    userBlock: {
      findFirst: async ({ where }) => {
        for (const b of state.userBlocks.values()) {
          if (where.OR) {
            const matched = where.OR.some((sub) =>
              (!sub.blockerUserId || b.blockerUserId === sub.blockerUserId) &&
              (!sub.blockedUserId || b.blockedUserId === sub.blockedUserId)
            );
            if (matched) return b;
          } else {
            if (where.blockerUserId && b.blockerUserId !== where.blockerUserId) continue;
            if (where.blockedUserId && b.blockedUserId !== where.blockedUserId) continue;
            if (where.blockedVendorId && b.blockedVendorId !== where.blockedVendorId) continue;
            return b;
          }
        }
        return null;
      },
      findMany: async ({ where }) => {
        return Array.from(state.userBlocks.values())
          .filter((b) => {
            if (where.OR) {
              return where.OR.some((sub) =>
                (sub.blockerUserId && b.blockerUserId === sub.blockerUserId) ||
                (sub.blockedUserId && b.blockedUserId === sub.blockedUserId)
              );
            }
            if (where.blockerUserId && b.blockerUserId !== where.blockerUserId) return false;
            return true;
          })
          .map((b) => ({
            ...b,
            blockedUser: b.blockedUserId ? state.users.get(b.blockedUserId) || null : null,
            blockedVendor: b.blockedVendorId ? state.vendors.get(b.blockedVendorId) || null : null,
          }));
      },
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const b = { id, ...data, createdAt: new Date() };
        state.userBlocks.set(id, b);
        return b;
      },
      deleteMany: async ({ where }) => {
        let count = 0;
        for (const [id, b] of state.userBlocks.entries()) {
          if (where.blockerUserId && b.blockerUserId !== where.blockerUserId) continue;
          if (where.blockedUserId && b.blockedUserId !== where.blockedUserId) continue;
          if (where.blockedVendorId && b.blockedVendorId !== where.blockedVendorId) continue;
          if (where.OR && !where.OR.some((sub) =>
            (sub.blockedUserId && b.blockedUserId === sub.blockedUserId) ||
            (sub.blockedVendorId && b.blockedVendorId === sub.blockedVendorId)
          )) continue;
          state.userBlocks.delete(id);
          count++;
        }
        return { count };
      },
    },
    userNotification: {
      findUnique: async ({ where }) => state.userNotifications.get(where.id) || null,
      findMany: async ({ where }) => {
        return Array.from(state.userNotifications.values())
          .filter((n) => {
            if (where.recipientUserId && n.recipientUserId !== where.recipientUserId) return false;
            if (where.createdAt?.gt && n.createdAt <= where.createdAt.gt) return false;
            return true;
          })
          .map((n) => ({
            ...n,
            actorUser: n.actorUserId ? { ...state.users.get(n.actorUserId), avatarMedia: null, userProfile: null } : null,
            vendor: n.vendorId ? { ...state.vendors.get(n.vendorId), logoMedia: null } : null,
          }));
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const n = { id, ...data, isRead: false, readAt: null, createdAt: data.createdAt || new Date() };
        state.userNotifications.set(id, n);
        return n;
      },
    },
    story: {
      findMany: async ({ where }) => {
        return Array.from(state.stories.values()).filter((s) => {
          if (where?.authorUserId?.notIn && where.authorUserId.notIn.includes(s.authorUserId)) return false;
          if (where?.AND) {
            for (const sub of where.AND) {
              if (sub.authorUserId?.notIn?.includes(s.authorUserId)) return false;
              if (sub.OR && sub.OR.some((o) => o.authorVendorId?.notIn?.includes(s.authorVendorId))) {
                const nullOk = sub.OR.some((o) => o.authorVendorId === null && s.authorVendorId === null);
                if (!nullOk) return false;
              }
            }
          }
          return true;
        });
      },
      count: async ({ where }) => {
        return (await client.story.findMany({ where })).length;
      },
    },
  };
  client.$transaction = async (fn) => fn(client);

  return { state, client };
}

describe('Phase 6 Priority 4: Social Lifecycle, Blocks, Hydration & Notifications', () => {
  let state;
  let client;
  let socialRepo;
  let socialService;
  let userRepo;
  let storyRepo;
  let notifRepo;
  let controller;

  const aliceId = crypto.randomUUID();
  const bobId = crypto.randomUUID();
  const charlieId = crypto.randomUUID();
  const vendorId = crypto.randomUUID();

  beforeEach(() => {
    ({ state, client } = createPhase6SocialHarness());
    state.users.set(aliceId, { id: aliceId, displayName: 'Alice', isActive: true, isSuspended: false, createdAt: new Date() });
    state.users.set(bobId, { id: bobId, displayName: 'Bob', isActive: true, isSuspended: false, createdAt: new Date() });
    state.users.set(charlieId, { id: charlieId, displayName: 'Charlie', isActive: true, isSuspended: false, createdAt: new Date() });
    state.userProfiles.set(bobId, { userId: bobId, isPrivate: true, metadata: { username: 'bob_private' } });
    state.vendors.set(vendorId, { id: vendorId, tradeName: 'FreshBakery', legalName: 'Fresh Bakery LLP', slug: 'freshbakery', isVerified: true, verificationStatus: 'APPROVED' });

    socialRepo = new SocialCommunityRepository(client);
    socialService = new SocialService({ socialRepo, prisma: client });
    userRepo = new UserRepository(client);
    storyRepo = new StoryRepository(client);
    notifRepo = new NotificationOutboxRepository(client);
    controller = new CommunityController(socialService);
  });

  it('Enforces post ownership on edit, archive, restore, delete, recover and blocks media replacement', async () => {
    const post = await socialService.createPost(
      { postType: 'STANDARD', caption: 'Original #bakery caption', visibility: 'PUBLIC' },
      { id: aliceId, displayName: 'Alice' }
    );

    // Unauthorized edit by Bob fails 403
    await assert.rejects(
      () => socialService.updatePost(post.id, { caption: 'Hacked' }, { id: bobId }),
      (err) => err.statusCode === 403
    );

    // Unauthorized archive/delete/restore/recover fail 403
    await assert.rejects(() => socialService.archivePost(post.id, { id: bobId }), (e) => e.statusCode === 403);
    await assert.rejects(() => socialService.deletePost(post.id, { id: bobId }), (e) => e.statusCode === 403);

    // Media replacement via PATCH controller returns 400
    let passedErr = null;
    await controller.updatePost(
      { params: { id: post.id }, body: { mediaAssetIds: [crypto.randomUUID()] }, user: { id: aliceId } },
      { status: () => ({ json: () => {} }) },
      (e) => { passedErr = e; }
    );
    assert.equal(passedErr.statusCode, 400);

    // Owner edit works
    const edited = await socialService.updatePost(
      post.id,
      { caption: 'Updated caption', visibility: 'FOLLOWERS_ONLY' },
      { id: aliceId }
    );
    assert.equal(edited.caption, 'Updated caption');
    assert.equal(edited.visibility, 'FOLLOWERS_ONLY');

    // Archive hides post from TRENDING feed and public profile grid, visible in Archive
    await socialService.archivePost(post.id, { id: aliceId });
    const feedAfterArchive = await socialService.getFeed({ feedType: 'TRENDING' }, { id: charlieId });
    assert.equal(feedAfterArchive.items.length, 0);

    const profileGridArchived = await socialService.getUserPosts(aliceId, { currentUserId: aliceId });
    assert.equal(profileGridArchived.items.length, 0);

    const archivedList = await socialService.getArchivedPosts({}, { id: aliceId });
    assert.equal(archivedList.items.length, 1);
    assert.equal(archivedList.items[0].id, post.id);

    // Restore returns previous FOLLOWERS_ONLY visibility
    const restored = await socialService.restorePost(post.id, { id: aliceId });
    assert.equal(restored.visibility, 'FOLLOWERS_ONLY');
    assert.equal(restored.archivedAt, null);

    // Delete moves to 30-day Recently Deleted retention state
    const deletedMeta = await socialService.deletePost(post.id, { id: aliceId });
    assert.equal(deletedMeta.status, 'RECENTLY_DELETED');
    assert.equal(deletedMeta.retentionDays, 30);
    assert.equal(deletedMeta.recoverable, true);

    const deletedList = await socialService.getDeletedPosts({}, { id: aliceId });
    assert.equal(deletedList.items.length, 1);
    assert.ok(deletedList.items[0].daysRemaining >= 29);

    // Recover restores post cleanly
    const recovered = await socialService.recoverPost(post.id, { id: aliceId });
    assert.equal(recovered.deletedAt, null);
    assert.equal(recovered.visibility, 'FOLLOWERS_ONLY');

    // Delete again and backdate past 30 days -> recover fails 410
    await socialService.deletePost(post.id, { id: aliceId });
    state.socialPosts.get(post.id).deletedAt = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
    await assert.rejects(() => socialService.recoverPost(post.id, { id: aliceId }), (e) => e.statusCode === 410);
  });

  it('Enforces vendor staff scope on vendor-authored post management', async () => {
    const vendorPost = await socialService.createPost(
      { postType: 'STANDARD', caption: 'Fresh sourdough', authorVendorId: vendorId },
      { id: aliceId, vendorScopes: [{ vendorId }] }
    );

    // Another staff member of same vendor can edit & archive
    const updated = await socialService.updatePost(
      vendorPost.id,
      { caption: 'Updated sourdough' },
      { id: charlieId, vendorScopes: [{ vendorId }] }
    );
    assert.equal(updated.caption, 'Updated sourdough');

    // Non-staff Bob cannot archive
    await assert.rejects(
      () => socialService.archivePost(vendorPost.id, { id: bobId, vendorScopes: [] }),
      (e) => e.statusCode === 403
    );
  });

  it('Hydrates viewer flags (hasLiked, isSaved, followStatus, isOwnPost) and enforces private profile post ACL', async () => {
    const alicePost = await socialService.createPost(
      { postType: 'STANDARD', caption: 'Public Alice', visibility: 'PUBLIC' },
      { id: aliceId, displayName: 'Alice' }
    );
    const bobPrivatePost = await socialService.createPost(
      { postType: 'STANDARD', caption: 'Private Bob', visibility: 'PUBLIC' },
      { id: bobId, displayName: 'Bob' }
    );

    // Alice cannot view private Bob's post directly before accepted follow
    await assert.rejects(
      () => socialService.getPostById(bobPrivatePost.id, { id: aliceId }),
      (e) => e.statusCode === 403
    );

    // Charlie follows Alice, likes & bookmarks Alice's post
    await socialService.toggleFollow(aliceId, { entityType: 'USER' }, { id: charlieId, displayName: 'Charlie' });
    await socialService.toggleReaction(alicePost.id, { reactionType: 'LIKE' }, { id: charlieId, displayName: 'Charlie' });
    await socialService.toggleBookmark(alicePost.id, { id: charlieId });

    const fetchedByCharlie = await socialService.getPostById(alicePost.id, { id: charlieId });
    assert.equal(fetchedByCharlie.hasLiked, true);
    assert.equal(fetchedByCharlie.isSaved, true);
    assert.equal(fetchedByCharlie.followStatus, 'FOLLOWING');
    assert.equal(fetchedByCharlie.isOwnPost, false);

    // Notifications emitted to Alice for follow & like
    const aliceNotifs = await notifRepo.getUserNotifications({ userId: aliceId });
    assert.equal(aliceNotifs.items.length, 2);

    // Owner view marks isOwnPost = true, followStatus = SELF
    const fetchedByAlice = await socialService.getPostById(alicePost.id, { id: aliceId });
    assert.equal(fetchedByAlice.isOwnPost, true);
    assert.equal(fetchedByAlice.followStatus, 'SELF');
  });

  it('Enforces bidirectional user blocking & vendor blocking across profiles, feeds, follows, comments and stories', async () => {
    const charliePost = await socialService.createPost(
      { postType: 'STANDARD', caption: 'Charlie post', visibility: 'PUBLIC' },
      { id: charlieId, displayName: 'Charlie' }
    );
    const storyId = crypto.randomUUID();
    state.stories.set(storyId, {
      id: storyId,
      authorUserId: charlieId,
      authorVendorId: null,
      mediaUrl: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
      isActive: true,
      deletedAt: null,
      expiresAt: new Date(Date.now() + 3600000),
      createdAt: new Date(),
    });

    await socialService.toggleFollow(charlieId, { entityType: 'USER' }, { id: aliceId, displayName: 'Alice' });
    const comment = await socialService.addComment(
      charliePost.id,
      { commentText: 'Nice post!' },
      { id: charlieId, displayName: 'Charlie' }
    );

    // Alice blocks Charlie
    await socialService.blockTarget({ targetId: charlieId, targetType: 'USER', reason: 'Spam' }, { id: aliceId });

    // Mutual follow dissolved
    const followingAlice = await socialService.getFollowing(aliceId, { currentUserId: aliceId });
    assert.equal(followingAlice.items.length, 0);

    // Follow blocked user fails 403
    await assert.rejects(
      () => socialService.toggleFollow(charlieId, { entityType: 'USER' }, { id: aliceId }),
      (e) => e.statusCode === 403
    );

    // Blocked user's public profile hidden from blocked user (returns null) and shows locked to blocker
    const profileSeenByCharlie = await userRepo.getUserPublicProfile(aliceId, charlieId);
    assert.equal(profileSeenByCharlie, null);
    const profileSeenByAlice = await userRepo.getUserPublicProfile(charlieId, aliceId);
    assert.equal(profileSeenByAlice.isBlockedByViewer, true);
    assert.equal(profileSeenByAlice.isLocked, true);

    // Blocked user's post excluded from Alice's feed & getPostById returns 404
    const aliceFeed = await socialService.getFeed({ feedType: 'RECENT' }, { id: aliceId });
    assert.equal(aliceFeed.items.length, 0);
    await assert.rejects(() => socialService.getPostById(charliePost.id, { id: aliceId }), (e) => e.statusCode === 404);

    // Stories exclude blocked user
    const activeStories = await storyRepo.findActiveStories({ actorUserId: aliceId });
    assert.equal(activeStories.stories.length, 0);

    // Block vendor also dissolves follow & prevents re-follow
    await socialService.blockTarget({ targetId: vendorId, targetType: 'VENDOR' }, { id: aliceId });
    await assert.rejects(
      () => socialService.toggleFollow(vendorId, { entityType: 'VENDOR' }, { id: aliceId }),
      (e) => e.statusCode === 403
    );

    // Alice cannot delete Charlie's comment, only Charlie (comment author) or post author
    await assert.rejects(() => socialService.deleteComment(comment.id, { id: aliceId }), (e) => e.statusCode === 403);
    const delRes = await socialService.deleteComment(comment.id, { id: charlieId });
    assert.equal(delRes.deleted, true);

    // Unblock restores access
    const blocksList = await socialService.listBlocks({ id: aliceId });
    assert.equal(blocksList.length, 2);
    await socialService.unblockTarget(charlieId, { targetType: 'USER' }, { id: aliceId });
    await socialService.unblockTarget(vendorId, { targetType: 'VENDOR' }, { id: aliceId });
    const feedAfterUnblock = await socialService.getFeed({ feedType: 'RECENT' }, { id: aliceId });
    assert.equal(feedAfterUnblock.items.length, 1);
  });

  it('SSEManager._replayUserNotifications queries using recipientUserId', async () => {
    const notif1Id = crypto.randomUUID();
    const notif2Id = crypto.randomUUID();
    const t1 = new Date(Date.now() - 5000);
    const t2 = new Date(Date.now() - 1000);
    state.userNotifications.set(notif1Id, {
      id: notif1Id,
      recipientUserId: aliceId,
      notificationType: 'POST_LIKE',
      title: 'First',
      body: 'First',
      createdAt: t1,
    });
    state.userNotifications.set(notif2Id, {
      id: notif2Id,
      recipientUserId: aliceId,
      notificationType: 'POST_COMMENT',
      title: 'Second',
      body: 'Second',
      createdAt: t2,
    });

    const sent = [];
    const mockRes = { write: (chunk) => sent.push(chunk) };
    const sse = new SSEManager({ redis: null });
    await sse._replayUserNotifications({ userId: aliceId, lastEventId: notif1Id, res: mockRes, prisma: client });
    sse.close();

    assert.equal(sent.length, 1);
    assert.ok(sent[0].includes('notification.received'));
    assert.ok(sent[0].includes(notif2Id));
  });

  it('SSEManager.registerUserClient unregisters cleanly when req closes without throwing', async () => {
    const { EventEmitter } = require('events');
    const req = new EventEmitter();
    req.headers = {};
    req.query = {};
    const chunks = [];
    const res = {
      writeHead() {},
      write(chunk) {
        chunks.push(chunk);
      },
    };
    const sse = new SSEManager({ redis: null });
    const clientId = await sse.registerUserClient({
      req,
      res,
      userContext: { id: aliceId },
      prisma: client,
    });
    assert.ok(clientId);
    assert.equal(sse.userClients.get(aliceId)?.size, 1);

    req.emit('close');
    assert.equal(sse.userClients.has(aliceId), false);
    sse.close();
  });

  it('filters social feed by postType=REEL_VIDEO via controller/service/repo', async () => {
    const standardPost = await socialService.createPost(
      { postType: 'STANDARD', caption: 'Standard neighborhood photo' },
      { id: aliceId }
    );
    const reelPost = await socialService.createPost(
      { postType: 'REEL_VIDEO', caption: 'Vertical shopping Wynk' },
      { id: aliceId }
    );

    const req = {
      query: { feedType: 'RECENT', postType: 'REEL_VIDEO', limit: '20' },
      user: { id: charlieId },
      id: 'req-wynks-filter',
    };
    const jsonPayload = {};
    const res = {
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        Object.assign(jsonPayload, body);
        return body;
      },
    };
    await controller.getFeed(req, res, (err) => {
      throw err;
    });

    assert.equal(res.statusCode, 200);
    assert.equal(jsonPayload.data.items.length, 1);
    assert.equal(jsonPayload.data.items[0].id, reelPost.id);
    assert.notEqual(jsonPayload.data.items[0].id, standardPost.id);
  });

  it('Phase 7.1: supports single-request FOLLOWING->TRENDING fallback, compact listing payload, and Server-Timing header', async () => {
    const trendingPost = await socialService.createPost(
      { postType: 'STANDARD', caption: 'Neighborhood trending discovery post' },
      { id: aliceId }
    );
    const sampleListing = {
      id: 'listing-1',
      title: 'Artisan Croissant',
      slug: 'artisan-croissant',
      description: 'Long description omitted in compact feed',
      price: 120,
      mrp: 150,
      inStock: true,
      availableQty: 3,
      vendorId,
      vendor: { id: vendorId, tradeName: 'Artisan Bakery', slug: 'artisan-bakery', city: 'Noida', verificationStatus: 'VERIFIED' },
      variants: [{ id: 'var-1', sellingPrice: 120, mrp: 150, availableQty: 3, inStock: true, inventoryBalances: [{ onHandQty: 4, reservedQty: 1 }] }],
      media: [{ isPrimary: true, mediaAsset: { url: 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=800' } }],
      images: ['https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=800'],
    };
    state.postListingTags.set('tag-1', {
      id: 'tag-1',
      postId: trendingPost.id,
      listingId: sampleListing.id,
      isPrimary: true,
      listing: sampleListing,
    });

    const compactListing = socialRepo._toCompactFeedListing(sampleListing);
    assert.equal(compactListing.id, 'listing-1');
    assert.equal(compactListing.price, 120);
    assert.equal(compactListing.inStock, true);
    assert.equal(compactListing.description, undefined);
    assert.equal(compactListing.variants.length, 1);
    assert.equal(compactListing.variants[0].inventoryBalances, undefined);
    assert.equal(compactListing.media, undefined);

    const headers = {};
    const jsonPayload = {};
    const req = {
      query: { feedType: 'FOLLOWING', fallbackToTrending: 'true', limit: '6' },
      user: { id: charlieId }, // charlie follows nobody in this fresh test
      id: 'req-phase7-1-fallback',
    };
    const res = {
      setHeader(name, val) {
        headers[name] = val;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        Object.assign(jsonPayload, body);
        return body;
      },
    };

    await controller.getFeed(req, res, (err) => {
      throw err;
    });

    assert.equal(res.statusCode, 200);
    assert.match(headers['Server-Timing'], /^app;dur=\d+\.\d$/);
    assert.equal(jsonPayload.data.feedPhase, 'DISCOVERY_FALLBACK');
    assert.equal(jsonPayload.data.items.length, 1);
    assert.equal(jsonPayload.data.items[0].id, trendingPost.id);
    assert.equal(jsonPayload.data.items[0].taggedProduct.id, 'listing-1');
    assert.equal(jsonPayload.data.items[0].taggedProduct.variants.length, 1);
    assert.equal(jsonPayload.data.items[0].taggedProduct.variants[0].inventoryBalances, undefined);
  });
});
