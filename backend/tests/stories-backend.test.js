// =========================================================================
// ONE KEEP — Stories Backend Verification & Implementation Test Suite (Part 14)
// Tests: creation, 24h expiration, view tracking, authorized deletion,
// expired story exclusion, and vendor/user association.
// =========================================================================

const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const StoryRepository = require('../src/repositories/StoryRepository');
const StoryService = require('../src/modules/stories/story.service');
const { AppError } = require('../src/shared/errors/AppError');

function createMockPrisma(stories = new Map(), storyViews = new Map()) {
  const client = {
    _stores: { stories, storyViews },
    story: {
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const row = {
          ...data,
          id,
          viewCount: data.viewCount || 0,
          isActive: data.isActive !== undefined ? data.isActive : true,
          deletedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          authorUser: { id: data.authorUserId, fullName: 'Test Creator' },
          authorVendor: data.authorVendorId ? { id: data.authorVendorId, tradeName: 'Test Vendor', slug: 'test-vendor' } : null,
        };
        stories.set(id, row);
        return row;
      },
      findUnique: async ({ where }) => {
        const row = stories.get(where.id);
        if (!row || row.deletedAt) return null;
        return row;
      },
      findMany: async ({ where, take = 30, skip = 0 }) => {
        const now = new Date();
        const results = [];
        for (const s of stories.values()) {
          if (s.deletedAt) continue;
          if (where.isActive !== undefined && s.isActive !== where.isActive) continue;
          if (where.expiresAt?.gt && s.expiresAt <= where.expiresAt.gt) continue;
          if (where.authorVendorId && s.authorVendorId !== where.authorVendorId) continue;
          if (where.authorUserId && s.authorUserId !== where.authorUserId) continue;
          if (where.category && s.category !== where.category) continue;
          if (where.visibility && s.visibility !== where.visibility) continue;
          if (where.OR) {
            const matches = where.OR.some((cond) => {
              if (cond.visibility && s.visibility === cond.visibility) return true;
              if (cond.authorUserId && s.authorUserId === cond.authorUserId) return true;
              return false;
            });
            if (!matches) continue;
          }
          results.push({ ...s, _count: { views: s.viewCount } });
        }
        return results.slice(skip, skip + take);
      },
      count: async ({ where }) => {
        let count = 0;
        for (const s of stories.values()) {
          if (s.deletedAt) continue;
          if (where.isActive !== undefined && s.isActive !== where.isActive) continue;
          if (where.expiresAt?.gt && s.expiresAt <= where.expiresAt.gt) continue;
          if (where.authorVendorId && s.authorVendorId !== where.authorVendorId) continue;
          if (where.authorUserId && s.authorUserId !== where.authorUserId) continue;
          if (where.category && s.category !== where.category) continue;
          if (where.visibility && s.visibility !== where.visibility) continue;
          if (where.OR) {
            const matches = where.OR.some((cond) => {
              if (cond.visibility && s.visibility === cond.visibility) return true;
              if (cond.authorUserId && s.authorUserId === cond.authorUserId) return true;
              return false;
            });
            if (!matches) continue;
          }
          count++;
        }
        return count;
      },
      update: async ({ where, data }) => {
        const row = stories.get(where.id);
        if (!row) throw new Error('Story not found');
        if (data.viewCount?.increment) {
          row.viewCount = (row.viewCount || 0) + data.viewCount.increment;
        }
        if (data.isActive !== undefined) row.isActive = data.isActive;
        if (data.deletedAt !== undefined) row.deletedAt = data.deletedAt;
        row.updatedAt = new Date();
        stories.set(where.id, row);
        return row;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const [id, s] of stories.entries()) {
          if (where.isActive !== undefined && s.isActive !== where.isActive) continue;
          if (where.expiresAt?.lte && s.expiresAt > where.expiresAt.lte) continue;
          s.isActive = data.isActive;
          count++;
        }
        return { count };
      },
    },
    storyView: {
      findUnique: async ({ where }) => {
        const key = `${where.storyId_viewerId.storyId}_${where.storyId_viewerId.viewerId}`;
        return storyViews.get(key) || null;
      },
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const key = `${data.storyId}_${data.viewerId}`;
        const row = { id, ...data, viewedAt: new Date() };
        storyViews.set(key, row);
        return row;
      },
    },
    $transaction: async (fn) => fn(client),
  };
  return client;
}

describe('WYNKIE — Part 14: Stories & Ephemeral Media Architecture', () => {
  let mockPrisma;
  let storyRepo;
  let storyService;

  beforeEach(() => {
    mockPrisma = createMockPrisma();
    storyRepo = new StoryRepository(mockPrisma);
    storyService = new StoryService({ storyRepo });
  });

  test('1. Creates ephemeral story with strict 24-hour default expiration', async () => {
    const userId = crypto.randomUUID();
    const vendorId = crypto.randomUUID();

    const before = Date.now();
    const story = await storyService.createStory({
      authorUserId: userId,
      authorVendorId: vendorId,
      vendorScopes: [{ vendorId }],
      mediaUrl: 'https://images.unsplash.com/photo-fresh-mangoes.jpg',
      caption: 'Fresh Alphonso mangoes arrived today!',
      category: 'deals',
    });

    assert.ok(story.id, 'Story must have unique ID');
    assert.equal(story.authorUserId, userId);
    assert.equal(story.authorVendorId, vendorId);
    assert.equal(story.isActive, true);
    assert.equal(story.viewCount, 0);

    const expiresAtMs = new Date(story.expiresAt).getTime();
    const twentyFourHoursMs = 24 * 60 * 60 * 1000;
    const diff = expiresAtMs - before;

    // Tolerance of 1000ms
    assert.ok(
      Math.abs(diff - twentyFourHoursMs) < 1000,
      'Story expiration must be exactly 24 hours from creation'
    );
  });

  test('2. Filters out expired stories from active feed', async () => {
    const userId = crypto.randomUUID();

    // Active story
    await storyRepo.createStory({
      authorUserId: userId,
      mediaUrl: 'https://example.com/active.jpg',
      expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000), // 12h remaining
    });

    // Expired story (2 hours ago)
    await storyRepo.createStory({
      authorUserId: userId,
      mediaUrl: 'https://example.com/expired.jpg',
      expiresAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
    });

    const feed = await storyService.listActiveStories();
    assert.equal(feed.stories.length, 1, 'Feed must only return non-expired stories');
    assert.equal(feed.stories[0].mediaUrl, 'https://example.com/active.jpg');
  });

  test('3. Idempotent story view tracking with atomic view count increment', async () => {
    const creatorId = crypto.randomUUID();
    const viewer1Id = crypto.randomUUID();
    const viewer2Id = crypto.randomUUID();

    const story = await storyService.createStory({
      authorUserId: creatorId,
      mediaUrl: 'https://example.com/promo.jpg',
    });

    // Viewer 1 views the story
    const view1 = await storyService.recordView(story.id, viewer1Id);
    assert.equal(view1.isNew, true);

    // Fetch story
    let currentStory = await storyRepo.findById(story.id);
    assert.equal(currentStory.viewCount, 1);

    // Viewer 1 views AGAIN (should NOT increment viewCount twice)
    const view1Repeat = await storyService.recordView(story.id, viewer1Id);
    assert.equal(view1Repeat.isNew, false);

    currentStory = await storyRepo.findById(story.id);
    assert.equal(currentStory.viewCount, 1, 'Duplicate views must be idempotent');

    // Viewer 2 views the story
    const view2 = await storyService.recordView(story.id, viewer2Id);
    assert.equal(view2.isNew, true);

    currentStory = await storyRepo.findById(story.id);
    assert.equal(currentStory.viewCount, 2, 'Distinct viewer must increment viewCount');
  });

  test('4. Authorization: User cannot delete another user story; admin can delete any story', async () => {
    const ownerUserId = crypto.randomUUID();
    const attackerUserId = crypto.randomUUID();
    const adminUserId = crypto.randomUUID();

    const story = await storyService.createStory({
      authorUserId: ownerUserId,
      mediaUrl: 'https://example.com/owner-story.jpg',
    });

    // Attacker attempts deletion -> strictly rejected with 403 Forbidden
    await assert.rejects(
      async () => {
        await storyService.deleteStory(story.id, attackerUserId, false);
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 403);
        assert.equal(err.errorCode, 'FORBIDDEN');
        return true;
      }
    );

    // Owner can delete their own story
    const deletedByOwner = await storyService.deleteStory(story.id, ownerUserId, false);
    assert.equal(deletedByOwner.isActive, false);
    assert.ok(deletedByOwner.deletedAt);

    // Create another story to verify admin override
    const story2 = await storyService.createStory({
      authorUserId: ownerUserId,
      mediaUrl: 'https://example.com/owner-story-2.jpg',
    });

    // Admin can delete with isCoreAdmin = true
    const deletedByAdmin = await storyService.deleteStory(story2.id, adminUserId, true);
    assert.equal(deletedByAdmin.isActive, false);
  });

  test('5. Background deactivation marks expired stories as inactive', async () => {
    const userId = crypto.randomUUID();

    // Past expiry
    await mockPrisma.story.create({
      data: {
        authorUserId: userId,
        mediaUrl: 'https://example.com/past-expiry.jpg',
        expiresAt: new Date(Date.now() - 3600000),
        isActive: true,
      },
    });

    const cleanupResult = await storyRepo.deactivateExpiredStories();
    assert.equal(cleanupResult.count, 1);

    const activeList = await storyRepo.findActiveStories();
    assert.equal(activeList.total, 0);
  });

  test('6. Story Privacy: Guest can access public stories but cannot see private stories in feed', async () => {
    const authorId = crypto.randomUUID();

    // 1 Public story
    await storyRepo.createStory({
      authorUserId: authorId,
      mediaUrl: 'https://example.com/public.jpg',
      visibility: 'PUBLIC',
    });

    // 1 Private story
    await storyRepo.createStory({
      authorUserId: authorId,
      mediaUrl: 'https://example.com/private.jpg',
      visibility: 'PRIVATE',
    });

    // Guest request (no actorUserId)
    const guestFeed = await storyRepo.findActiveStories({ actorUserId: null });
    assert.equal(guestFeed.stories.length, 1, 'Guest must only see public stories');
    assert.equal(guestFeed.stories[0].visibility, 'PUBLIC');
    assert.equal(guestFeed.stories[0].mediaUrl, 'https://example.com/public.jpg');
  });

  test('7. Story Privacy: Unauthorized users cannot retrieve private story media (HTTP 403)', async () => {
    const authorId = crypto.randomUUID();
    const unauthorizedUserId = crypto.randomUUID();

    const privateStory = await storyRepo.createStory({
      authorUserId: authorId,
      mediaUrl: 'https://example.com/private-vault.jpg',
      visibility: 'PRIVATE',
    });

    // Guest request -> throws 403 Forbidden
    await assert.rejects(
      async () => {
        await storyRepo.findById(privateStory.id, null);
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 403);
        assert.equal(err.message, 'Unauthorized access to private story media');
        return true;
      }
    );

    // Another authenticated user (not author) -> throws 403 Forbidden
    await assert.rejects(
      async () => {
        await storyRepo.findById(privateStory.id, unauthorizedUserId);
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 403);
        assert.equal(err.message, 'Unauthorized access to private story media');
        return true;
      }
    );
  });

  test('8. Story Privacy: Permitted author can retrieve their own private stories', async () => {
    const authorId = crypto.randomUUID();

    const privateStory = await storyRepo.createStory({
      authorUserId: authorId,
      mediaUrl: 'https://example.com/author-private.jpg',
      visibility: 'PRIVATE',
    });

    // Author accesses their own private story
    const retrieved = await storyRepo.findById(privateStory.id, authorId);
    assert.ok(retrieved);
    assert.equal(retrieved.id, privateStory.id);
    assert.equal(retrieved.visibility, 'PRIVATE');

    // Author listing active stories can see their own private stories
    const authorFeed = await storyRepo.findActiveStories({ actorUserId: authorId });
    assert.equal(authorFeed.stories.length, 1);
    assert.equal(authorFeed.stories[0].id, privateStory.id);
  });

  test('9. Story Expiration: Expired stories cannot be retrieved by anyone, including author', async () => {
    const authorId = crypto.randomUUID();

    const expiredStory = await storyRepo.createStory({
      authorUserId: authorId,
      mediaUrl: 'https://example.com/expired-story.jpg',
      visibility: 'PUBLIC',
      expiresAt: new Date(Date.now() - 60000), // Expired 1 min ago
    });

    // findById returns null for expired story
    const byIdAsAuthor = await storyRepo.findById(expiredStory.id, authorId);
    assert.equal(byIdAsAuthor, null, 'Expired story must not be returned by findById even to author');

    const byIdAsGuest = await storyRepo.findById(expiredStory.id, null);
    assert.equal(byIdAsGuest, null, 'Expired story must not be returned by findById to guest');

    // Service layer throws 404 Not Found for expired stories
    await assert.rejects(
      async () => {
        await storyService.getStoryById(expiredStory.id, authorId);
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 404);
        return true;
      }
    );
  });

  test('10. Story Lifecycle: Deleted stories cannot be retrieved, and guest views are strictly rejected', async () => {
    const authorId = crypto.randomUUID();

    const story = await storyRepo.createStory({
      authorUserId: authorId,
      mediaUrl: 'https://example.com/delete-test.jpg',
      visibility: 'PUBLIC',
    });

    // Soft delete the story
    await storyService.deleteStory(story.id, authorId, false);

    // Cannot find deleted story by ID
    const byId = await storyRepo.findById(story.id, authorId);
    assert.equal(byId, null, 'Deleted story must return null in findById');

    await assert.rejects(
      async () => {
        await storyService.getStoryById(story.id, authorId);
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 404);
        return true;
      }
    );

    // Guest view attempt on any story is strictly rejected (401 Unauthorized)
    await assert.rejects(
      async () => {
        await storyService.recordView(story.id, null);
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 401);
        assert.equal(err.message, 'Authentication required to record a story view');
        return true;
      }
    );
  });
});
