// =========================================================================
// ONE KEEP — Content Moderation & Abuse Reporting Service (MOD-12)
// User reports, administrator review, content removal/tombstones,
// and immutable audit logging.
// =========================================================================

const SocialCommunityRepository = require('../repositories/SocialCommunityRepository');
const { CacheService } = require('../infrastructure/cache/cache.service');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

class ModerationService {
  constructor({
    socialRepo = null,
    cacheService = null,
    prisma = null,
  } = {}) {
    this.prisma = prisma || getPrismaClient();
    this.socialRepo = socialRepo || new SocialCommunityRepository(this.prisma);
    this.cacheService = cacheService || new CacheService();
  }

  /**
   * Submit a content abuse or policy violation report (API-MOD-01).
   */
  async submitReport(data, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to submit reports', 401, ErrorCodes.UNAUTHORIZED);
    }

    const reporterUserId = userContext.id;
    const targetType = (data.targetType || '').toUpperCase();
    const targetId = data.targetId;
    const reasonCategory = (data.reasonCategory || '').toUpperCase();

    const validTargets = [
      'SOCIAL_POST',
      'POST_COMMENT',
      'PRODUCT_REVIEW',
      'USER_PROFILE',
      'VENDOR_PROFILE',
      'CONVERSATION_MESSAGE',
    ];
    if (!validTargets.includes(targetType)) {
      throw new AppError(`Invalid target type: ${data.targetType}. Must be one of: ${validTargets.join(', ')}`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    const validCategories = [
      'SPAM',
      'HARASSMENT',
      'HATE_SPEECH',
      'FRAUD',
      'INAPPROPRIATE_CONTENT',
      'COUNTERFEIT',
      'OTHER',
    ];
    if (!validCategories.includes(reasonCategory)) {
      throw new AppError(`Invalid reason category: ${data.reasonCategory}. Must be one of: ${validCategories.join(', ')}`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Verify target entity exists
    if (targetType === 'SOCIAL_POST') {
      const post = await this.prisma.socialPost.findUnique({ where: { id: targetId } });
      if (!post || post.deletedAt) throw new AppError(`Social post ${targetId} not found`, 404, ErrorCodes.NOT_FOUND);
    } else if (targetType === 'POST_COMMENT') {
      const comment = await this.prisma.postComment.findUnique({ where: { id: targetId } });
      if (!comment || comment.deletedAt) throw new AppError(`Comment ${targetId} not found`, 404, ErrorCodes.NOT_FOUND);
    } else if (targetType === 'PRODUCT_REVIEW') {
      const review = await this.prisma.verifiedReview.findUnique({ where: { id: targetId } });
      if (!review || review.deletedAt) throw new AppError(`Review ${targetId} not found`, 404, ErrorCodes.NOT_FOUND);
    } else if (targetType === 'USER_PROFILE') {
      const user = await this.prisma.user.findUnique({ where: { id: targetId } });
      if (!user || user.isActive === false) throw new AppError(`User ${targetId} not found`, 404, ErrorCodes.NOT_FOUND);
    } else if (targetType === 'VENDOR_PROFILE') {
      const vendor = await this.prisma.vendor.findUnique({ where: { id: targetId } });
      if (!vendor) throw new AppError(`Vendor ${targetId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    return this.socialRepo.reportContent({
      reporterUserId,
      targetType,
      targetId,
      reasonCategory,
      details: data.details || null,
    });
  }

  /**
   * Apply an administrative moderation action (API-MOD-02).
   */
  async takeAction(data, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required for administrative actions', 401, ErrorCodes.UNAUTHORIZED);
    }

    const isAuthorized = ['ADMIN', 'SUPER_ADMIN', 'CORE_ADMIN', 'DISTRICT_ADMIN'].includes(userContext.role);
    if (!isAuthorized) {
      throw new AppError('Unauthorized: Only platform or district administrators can take moderation actions', 403, ErrorCodes.FORBIDDEN);
    }

    const targetType = (data.targetType || '').toUpperCase();
    const actionType = (data.actionType || '').toUpperCase();

    const validActions = ['CONTENT_REMOVED', 'CONTENT_HIDDEN', 'WARNING_ISSUED', 'DISMISSED', 'NO_ACTION'];
    if (!validActions.includes(actionType)) {
      throw new AppError(`Invalid action type: ${data.actionType}. Must be one of: ${validActions.join(', ')}`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    if (!data.actionNotes || data.actionNotes.trim().length === 0) {
      throw new AppError('actionNotes is mandatory for immutable moderation audit history', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const action = await this.socialRepo.applyModerationAction({
      reportId: data.reportId || null,
      moderatorUserId: userContext.id,
      targetType,
      targetId: data.targetId,
      actionType,
      actionNotes: data.actionNotes,
    });

    if (actionType === 'CONTENT_REMOVED' || actionType === 'CONTENT_HIDDEN') {
      await this.cacheService.delByPattern('feed:*').catch(() => {});
      await this.cacheService.delByPattern('reviews:*').catch(() => {});
    }

    return action;
  }

  /**
   * Retrieve the moderation queue for pending reports (Admin discovery).
   */
  async getReportQueue(query = {}, userContext = {}) {
    const isAuthorized = ['ADMIN', 'SUPER_ADMIN', 'CORE_ADMIN', 'DISTRICT_ADMIN'].includes(userContext.role);
    if (!isAuthorized) {
      throw new AppError('Unauthorized: Only administrators can view the moderation queue', 403, ErrorCodes.FORBIDDEN);
    }

    return this.socialRepo.getContentReports({
      status: query.status || 'PENDING',
      targetType: query.targetType || null,
      skip: query.skip || 0,
      take: query.take || 20,
    });
  }
}

module.exports = ModerationService;
