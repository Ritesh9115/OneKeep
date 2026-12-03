// =========================================================================
// ONE KEEP — Story Repository (Part 14)
// Encapsulates database operations for ephemeral stories and view tracking
// =========================================================================

const { AppError, ERROR_CODES } = require('../shared/errors/AppError');
const { resolveMediaUrl, resolveMediaAssetUrl } = require('../shared/utils/mediaUrl');

class StoryRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  _formatStory(story) {
    if (!story) return null;
    const authorUserMeta = story.authorUser?.userProfile?.metadata || {};
    const avatarUrl =
      story.authorUser?.avatarUrl ||
      authorUserMeta.avatarUrl ||
      resolveMediaAssetUrl(story.authorUser?.avatarMedia, { preferThumbnail: true }) ||
      null;
    const vendorLogoUrl =
      story.authorVendor?.logoUrl ||
      resolveMediaAssetUrl(story.authorVendor?.logoMedia, { preferThumbnail: true }) ||
      null;
    const resolvedMediaUrl =
      resolveMediaUrl(story.mediaUrl) ||
      resolveMediaAssetUrl(story.mediaAsset) ||
      null;

    return {
      ...story,
      mediaUrl: resolvedMediaUrl,
      authorUser: story.authorUser
        ? {
            ...story.authorUser,
            fullName: story.authorUser.displayName || story.authorUser.fullName || 'User',
            avatarUrl,
          }
        : null,
      authorVendor: story.authorVendor
        ? {
            ...story.authorVendor,
            logoUrl: vendorLogoUrl,
          }
        : null,
    };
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

    const story = await this.prisma.story.create({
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
        mediaAsset: true,
        authorUser: {
          select: {
            id: true,
            displayName: true,
            avatarMedia: true,
            userProfile: { select: { metadata: true } },
          },
        },
        authorVendor: {
          select: {
            id: true,
            tradeName: true,
            slug: true,
            logoMedia: true,
          },
        },
      },
    });

    return this._formatStory(story);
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

    let blockedUserIds = [];
    let blockedVendorIds = [];
    const followedUserIds = new Set();
    const followedVendorIds = new Set();

    if (actorUserId) {
      const blocksPromise =
        typeof this.prisma.userBlock?.findMany === 'function'
          ? this.prisma.userBlock
              .findMany({
                where: {
                  OR: [{ blockerUserId: actorUserId }, { blockedUserId: actorUserId }],
                },
              })
              .catch(() => [])
          : Promise.resolve([]);

      const followsPromise =
        typeof this.prisma.userFollow?.findMany === 'function'
          ? this.prisma.userFollow
              .findMany({
                where: { followerUserId: actorUserId },
                select: { followingUserId: true, followingVendorId: true, status: true },
              })
              .catch(() => [])
          : Promise.resolve([]);

      const [blocks, follows] = await Promise.all([blocksPromise, followsPromise]);

      blockedUserIds = [
        ...new Set(
          blocks
            .map((b) => (b.blockerUserId === actorUserId ? b.blockedUserId : b.blockerUserId))
            .filter(Boolean)
        ),
      ];
      blockedVendorIds = [
        ...new Set(
          blocks
            .filter((b) => b.blockerUserId === actorUserId && b.blockedVendorId)
            .map((b) => b.blockedVendorId)
        ),
      ];

      for (const f of follows) {
        if (f.status && f.status !== 'ACCEPTED') continue;
        if (f.followingUserId) followedUserIds.add(f.followingUserId);
        if (f.followingVendorId) followedVendorIds.add(f.followingVendorId);
      }
    }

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

    if (blockedUserIds.length > 0 || blockedVendorIds.length > 0) {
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
          mediaAsset: true,
          authorUser: {
            select: {
              id: true,
              displayName: true,
              avatarMedia: true,
              userProfile: { select: { metadata: true } },
            },
          },
          authorVendor: {
            select: {
              id: true,
              tradeName: true,
              slug: true,
              logoMedia: true,
            },
          },
        },
      }),
      this.prisma.story.count({ where }),
    ]);

    const formattedStories = stories.map((s) => {
      const formatted = this._formatStory(s);
      if (!actorUserId) return formatted;
      const isOwn = s.authorUserId === actorUserId;
      const isFollowed = Boolean(
        (s.authorVendorId && followedVendorIds.has(s.authorVendorId)) ||
        (s.authorUserId && followedUserIds.has(s.authorUserId))
      );
      return {
        ...formatted,
        isOwn,
        isFollowed,
      };
    });

    return { stories: formattedStories, total };
  }

  /**
   * Find story by ID with privacy authorization
   */
  async findById(id, actorUserId = null, isCoreAdmin = false) {
    const story = await this.prisma.story.findUnique({
      where: { id },
      include: {
        mediaAsset: true,
        authorUser: {
          select: {
            id: true,
            displayName: true,
            avatarMedia: true,
            userProfile: { select: { metadata: true } },
          },
        },
        authorVendor: {
          select: {
            id: true,
            tradeName: true,
            slug: true,
            logoMedia: true,
          },
        },
      },
    });

    if (!story || story.deletedAt) {
      return null;
    }

    const formattedStory = this._formatStory(story);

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
  async deleteStory(id, actorUserId, isCoreAdmin = false, vendorScopes = []) {
    const story = await this.prisma.story.findUnique({
      where: { id },
    });

    if (!story) {
      throw AppError.notFound('Story not found');
    }

    const isAuthorizedVendorMember = Boolean(
      story.authorVendorId &&
      Array.isArray(vendorScopes) &&
      vendorScopes.some((vs) => vs.vendorId === story.authorVendorId)
    );

    if (story.authorUserId !== actorUserId && !isCoreAdmin && !isAuthorizedVendorMember) {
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

