// =========================================================================
// ONE KEEP — Story Controller (Part 14)
// HTTP handlers for ephemeral stories feed, creation, views, and deletions
// =========================================================================

const { createStorySchema, listStoriesQuerySchema } = require('./story.validation');
const { AppError } = require('../../shared/errors/AppError');

class StoryController {
  /**
   * @param {import('./story.service')} storyService
   */
  constructor(storyService) {
    this.storyService = storyService;
  }

  _isCoreAdmin(req) {
    return Boolean(
      req.auth?.roles?.includes('CORE_ADMIN') ||
      req.auth?.platformRoles?.includes('CORE_ADMIN')
    );
  }

  async listStories(req, res, next) {
    try {
      const parsed = listStoriesQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw AppError.validation('Invalid stories query parameters', parsed.error.format());
      }

      const actorUserId = req.auth?.userId || null;
      const isCoreAdmin = this._isCoreAdmin(req);
      const result = await this.storyService.listActiveStories(parsed.data, actorUserId, isCoreAdmin);
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async getStory(req, res, next) {
    try {
      const { id } = req.params;
      const actorUserId = req.auth?.userId || null;
      const isCoreAdmin = this._isCoreAdmin(req);
      const story = await this.storyService.getStoryById(id, actorUserId, isCoreAdmin);
      return res.status(200).json({
        status: 'success',
        data: { story },
      });
    } catch (err) {
      next(err);
    }
  }

  async createStory(req, res, next) {
    try {
      const parsed = createStorySchema.safeParse(req.body);
      if (!parsed.success) {
        throw AppError.validation('Invalid story creation payload', parsed.error.format());
      }

      const userId = req.auth?.userId;
      if (!userId) {
        throw AppError.unauthorized('Authentication required to create story');
      }

      const story = await this.storyService.createStory({
        authorUserId: userId,
        ...parsed.data,
        vendorScopes: req.auth?.vendorScopes || [],
        isCoreAdmin: this._isCoreAdmin(req),
      });

      return res.status(201).json({
        status: 'success',
        data: { story },
      });
    } catch (err) {
      next(err);
    }
  }

  async recordView(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.auth?.userId;
      if (!userId) {
        throw AppError.unauthorized('Authentication required to record story view');
      }

      const result = await this.storyService.recordView(id, userId);
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async deleteStory(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.auth?.userId;
      if (!userId) {
        throw AppError.unauthorized('Authentication required to delete story');
      }

      const isCoreAdmin = this._isCoreAdmin(req);
      await this.storyService.deleteStory(id, userId, isCoreAdmin, req.auth?.vendorScopes || []);

      return res.status(200).json({
        status: 'success',
        message: 'Story deleted successfully',
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = StoryController;

