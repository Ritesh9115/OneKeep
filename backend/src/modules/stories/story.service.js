// =========================================================================
// ONE KEEP — Story Service (Part 14)
// Business logic for 24h ephemeral stories, active feeds, and view recording
// =========================================================================

const { AppError, ERROR_CODES } = require('../../shared/errors/AppError');
const { DEMO_STORIES } = require('../../infrastructure/demo/demoData');

class StoryService {
  /**
   * @param {Object} options
   * @param {import('../../repositories/StoryRepository')} options.storyRepo
   */
  constructor({ storyRepo }) {
    this.storyRepo = storyRepo;
  }

  /**
   * Create an ephemeral story (defaults to 24-hour expiration)
   */
  async createStory({
    authorUserId,
    authorVendorId = null,
    mediaUrl,
    mediaAssetId = null,
    mediaType = 'IMAGE',
    caption = null,
    category = 'general',
    visibility = 'PUBLIC',
    durationHours = 24,
    vendorScopes = [],
    isCoreAdmin = false,
  }) {
    if (!authorUserId) {
      throw AppError.unauthorized('Authentication required to create a story');
    }

    if (authorVendorId && !isCoreAdmin) {
      const hasVendorScope =
        Array.isArray(vendorScopes) &&
        vendorScopes.some((vs) => vs.vendorId === authorVendorId);
      if (!hasVendorScope) {
        throw AppError.forbidden('Unauthorized: You cannot publish stories on behalf of this vendor');
      }
    }

    const expiresAt = new Date(Date.now() + durationHours * 60 * 60 * 1000);

    return this.storyRepo.createStory({
      authorUserId,
      authorVendorId,
      mediaAssetId,
      mediaUrl,
      mediaType,
      caption,
      category,
      visibility,
      expiresAt,
    });
  }

  /**
   * List active, non-expired stories with privacy filtering
   */
  async listActiveStories(params = {}, actorUserId = null, isCoreAdmin = false) {
    const isDemoMode = process.env.NODE_ENV !== 'production' && process.env.DEMO_MODE === 'true';
    try {
      if (isDemoMode || !this.storyRepo?.prisma) {
        if (isDemoMode) {
          return {
            stories: DEMO_STORIES.map((s) => ({ ...s, isDemo: true })),
            total: DEMO_STORIES.length,
            isDemo: true,
          };
        }
      }

      return await this.storyRepo.findActiveStories({
        ...params,
        actorUserId,
        isCoreAdmin,
      });
    } catch (err) {
      if (isDemoMode) {
        return {
          stories: DEMO_STORIES.map((s) => ({ ...s, isDemo: true })),
          total: DEMO_STORIES.length,
          isDemo: true,
        };
      }
      throw new AppError(
        'Stories feed temporarily unavailable due to database connectivity issue',
        503,
        ERROR_CODES.DATABASE_UNAVAILABLE,
        { originalError: err.message }
      );
    }
  }

  /**
   * Get single story by ID with privacy authorization
   */
  async getStoryById(storyId, actorUserId = null, isCoreAdmin = false) {
    const story = await this.storyRepo.findById(storyId, actorUserId, isCoreAdmin);
    if (!story) {
      throw AppError.notFound('Story not found or expired');
    }
    return story;
  }

  /**
   * Record a view on a story
   */
  async recordView(storyId, viewerId) {
    if (!viewerId) {
      throw AppError.unauthorized('Authentication required to record a story view');
    }

    return this.storyRepo.recordView(storyId, viewerId);
  }

  /**
   * Delete a story (owner, authorized vendor member, or CORE_ADMIN only)
   */
  async deleteStory(storyId, actorUserId, isCoreAdmin = false, vendorScopes = []) {
    if (!actorUserId) {
      throw AppError.unauthorized('Authentication required to delete a story');
    }

    return this.storyRepo.deleteStory(storyId, actorUserId, isCoreAdmin, vendorScopes);
  }
}

module.exports = StoryService;

