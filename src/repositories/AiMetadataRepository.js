// =========================================================================
// ONE KEEP — AI Interaction & Search Metadata Repository
// Provider-neutral database persistence for AI shopping assistant sessions,
// message turns, tool execution audits, and semantic query logs.
// =========================================================================

const { getPrismaClient } = require('../infrastructure/prisma/client');

class AiMetadataRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} [prisma]
   */
  constructor(prisma) {
    this._prisma = prisma;
  }

  get prisma() {
    return this._prisma || getPrismaClient();
  }

  /**
   * Create a new persistent AI interaction session.
   */
  async createSession({
    userId,
    vendorId = null,
    sessionType = 'SHOPPING_ASSISTANT',
    title = null,
  }) {
    const validTypes = ['SHOPPING_ASSISTANT', 'VENDOR_COPILOT', 'SUPPORT_BOT'];
    if (!validTypes.includes(sessionType)) {
      throw new Error(`Invalid session type: ${sessionType}. Must be one of: ${validTypes.join(', ')}`);
    }

    return this.prisma.aiInteractionSession.create({
      data: {
        userId,
        vendorId,
        sessionType,
        title,
        status: 'ACTIVE',
      },
    });
  }

  /**
   * Record a conversation message turn within an AI session.
   */
  async recordMessage({
    sessionId,
    role,
    contentText,
    intentDetected = null,
    structuredPayload = null,
    referencedProductId = null,
    referencedListingId = null,
    referencedBranchId = null,
  }) {
    const validRoles = ['USER', 'ASSISTANT', 'SYSTEM', 'TOOL'];
    if (!validRoles.includes(role)) {
      throw new Error(`Invalid role: ${role}. Must be one of: ${validRoles.join(', ')}`);
    }

    return this.prisma.$transaction(async (tx) => {
      const msg = await tx.aiInteractionMessage.create({
        data: {
          sessionId,
          role,
          contentText,
          intentDetected,
          structuredPayload,
          referencedProductId,
          referencedListingId,
          referencedBranchId,
        },
      });

      await tx.aiInteractionSession.update({
        where: { id: sessionId },
        data: { lastInteractionAt: new Date() },
      });

      return msg;
    });
  }

  /**
   * Record a deterministic AI tool execution event with idempotency.
   */
  async recordToolExecution({
    sessionId,
    toolName,
    idempotencyKey,
    parameters,
    status = 'SUCCESS',
    resultSummary = null,
    executionDurationMs = null,
  }) {
    const existing = await this.prisma.aiToolExecution.findUnique({
      where: { idempotencyKey },
    });
    if (existing) {
      return { isDuplicate: true, execution: existing };
    }

    const execution = await this.prisma.aiToolExecution.create({
      data: {
        sessionId,
        toolName,
        idempotencyKey,
        parameters,
        status,
        resultSummary,
        executionDurationMs,
      },
    });

    return { isDuplicate: false, execution };
  }

  /**
   * Log an AI or conversational semantic search query and feedback.
   */
  async logSearchQuery({
    userId = null,
    sessionId = null,
    rawQuery,
    normalizedQuery = null,
    resultsCount = 0,
    userFeedback = null,
    feedbackNotes = null,
  }) {
    if (!rawQuery || rawQuery.trim().length === 0) {
      throw new Error('Search query cannot be empty');
    }

    return this.prisma.aiSearchQueryLog.create({
      data: {
        userId,
        sessionId,
        rawQuery: rawQuery.trim(),
        normalizedQuery: normalizedQuery || rawQuery.trim().toLowerCase(),
        resultsCount,
        userFeedback,
        feedbackNotes,
      },
    });
  }
}

module.exports = AiMetadataRepository;

