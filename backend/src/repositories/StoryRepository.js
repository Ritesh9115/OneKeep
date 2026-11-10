// =========================================================================
// ONE KEEP — Story Repository (Part 14)
// Encapsulates database operations for ephemeral stories and view tracking
// =========================================================================

const { AppError, ERROR_CODES } = require('../shared/errors/AppError');

class StoryRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Create an ephemeral story (defaults to 24-hour expiration)
   */
  async createStory({
    authorUserId,
    authorVendorId = null,
    mediaAssetId = null,
    mediaUrl,
    mediaType = 'IMAGE',
    caption = null,
    category = 'general',
    visibility = 'PUBLIC',
    expiresAt = null,
  }) {
    if (!authorUserId) {
      throw AppError.badRequest('authorUserId is required');
    }
    if (!mediaUrl) {
      throw AppError.badRequest('mediaUrl is required');
    }

    const defaultExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const finalExpiresAt = expiresAt ? new Date(expiresAt) : defaultExpiresAt;

    return this.prisma.story.create({
      data: {
        authorUserId,
        authorVendorId,
        mediaAssetId,
        mediaUrl,
        mediaType,
        caption,
        category,
        visibility,
        expiresAt: finalExpiresAt,
        isActive: true,
      },
      include: {
        authorUser: {
          select: {
            id: true,
            displayName: true,
          },
        },
        authorVendor: {
          select: {
            id: true,
            tradeName: true,
            slug: true,
          },
        },
      },
    });

    return {
      ...story,
      authorUser: story.authorUser
        ? { ...story.authorUser, fullName: story.authorUser.displayName || 'User' }
        : null,
    };
  }

  /**
   * Find active, non-expired stories
   */
  async findActiveStories({
    limit = 30,
    offset = 0,
    vendorId = null,
    userId = null,
    category = null,
    actorUserId = null,
    isCoreAdmin = false,
  } = {}) {
    const now = new Date();
    const where = {
      isActive: true,
      deletedAt: null,
      expiresAt: { gt: now },
    };

    // Story Privacy: Guests and unauthorized users can ONLY view public stories
    if (!actorUserId && !isCoreAdmin) {
      where.visibility = 'PUBLIC';
    } else if (actorUserId && !isCoreAdmin) {
      // Authenticated users can view PUBLIC stories or their own PRIVATE stories
      where.OR = [
        { visibility: 'PUBLIC' },
        { authorUserId: actorUserId },
      ];
    }
    // isCoreAdmin can view all active stories

    if (vendorId) where.authorVendorId = vendorId;
    if (userId) where.authorUserId = userId;
    if (category && category !== 'all') where.category = category;

    const [stories, total] = await Promise.all([
      this.prisma.story.findMany({
        where,
        take: limit,
        skip: offset,
        orderBy: { createdAt: 'desc' },
        include: {
          authorUser: {
            select: {
              id: true,
              displayName: true,
            },
          },
          authorVendor: {
            select: {
              id: true,
              tradeName: true,
              slug: true,
            },
          },
          _count: {
            select: { views: true },
          },
        },
      }),
      this.prisma.story.count({ where }),
    ]);

    const formattedStories = stories.map((s) => ({
      ...s,
      authorUser: s.authorUser
        ? { ...s.authorUser, fullName: s.authorUser.displayName || 'User' }
        : null,
    }));

    return { stories: formattedStories, total };
  }

  /**
   * Find story by ID with privacy authorization
   */
  async findById(id, actorUserId = null, isCoreAdmin = false) {
    const story = await this.prisma.story.findUnique({
      where: { id },
      include: {
        authorUser: {
          select: {
            id: true,
            displayName: true,
          },
        },
        authorVendor: {
          select: {
            id: true,
            tradeName: true,
            slug: true,
          },
        },
      },
    });

    if (!story || story.deletedAt) {
      return null;
    }

    const formattedStory = {
      ...story,
      authorUser: story.authorUser
        ? { ...story.authorUser, fullName: story.authorUser.displayName || 'User' }
        : null,
    };

    // Expired stories cannot be retrieved
    if (story.expiresAt <= new Date() || !story.isActive) {
      return null;
    }

    // Privacy guard: private stories require author or admin authorization
    if (story.visibility === 'PRIVATE' && story.authorUserId !== actorUserId && !isCoreAdmin) {
      throw AppError.forbidden('Unauthorized access to private story media');
    }

    return formattedStory;
  }

  /**
   * Record a unique story view
   */
  async recordView(storyId, viewerId) {
    if (!storyId || !viewerId) {
      throw AppError.badRequest('storyId and viewerId are required');
    }

    return this.prisma.$transaction(async (tx) => {
      // Check existing view
      const existing = await tx.storyView.findUnique({
        where: {
          storyId_viewerId: { storyId, viewerId },
        },
      });

      if (existing) {
        return { viewed: true, isNew: false, view: existing };
      }

      // Create new view record
      const newView = await tx.storyView.create({
        data: {
          storyId,
          viewerId,
        },
      });

      // Increment view count atomically
      await tx.story.update({
        where: { id: storyId },
        data: {
          viewCount: { increment: 1 },
        },
      });

      return { viewed: true, isNew: true, view: newView };
    });
  }

  /**
   * Soft delete story with ownership / admin authorization
   */
  async deleteStory(id, actorUserId, isCoreAdmin = false) {
    const story = await this.prisma.story.findUnique({
      where: { id },
    });

    if (!story) {
      throw AppError.notFound('Story not found');
    }

    if (story.authorUserId !== actorUserId && !isCoreAdmin) {
      throw AppError.forbidden('You are not authorized to delete this story');
    }

    return this.prisma.story.update({
      where: { id },
      data: {
        isActive: false,
        deletedAt: new Date(),
      },
    });
  }

  /**
   * Background cleanup for expired stories
   */
  async deactivateExpiredStories() {
    return this.prisma.story.updateMany({
      where: {
        isActive: true,
        expiresAt: { lte: new Date() },
      },
      data: {
        isActive: false,
      },
    });
  }
}

module.exports = StoryRepository;

