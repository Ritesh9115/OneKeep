// =========================================================================
// ONE KEEP — Transactional Outbox & Background Processing Service (MOD-13)
// Enforces machine authentication, SKIP LOCKED batch claiming, exponential retry,
// dead-letter handling, core admin queue metrics, and atomic event persistence.
// =========================================================================

const crypto = require('crypto');
const NotificationOutboxRepository = require('../repositories/NotificationOutboxRepository');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

class OutboxService {
  /**
   * @param {Object} [options]
   * @param {NotificationOutboxRepository} [options.repo]
   * @param {import('@prisma/client').PrismaClient} [options.prisma]
   * @param {string} [options.workerSecret]
   */
  constructor({ repo = null, prisma = null, workerSecret = null } = {}) {
    this.prisma = prisma || getPrismaClient();
    this.repo = repo || new NotificationOutboxRepository(this.prisma);
    this.workerSecret = workerSecret || process.env.OUTBOX_WORKER_SECRET || 'wynkie-worker-internal-secret-2026';
  }

  /**
   * Timing-safe verification of machine/worker credentials.
   */
  isAuthorizedWorker(secretHeader, userContext = {}) {
    // 1. Check machine worker secret header
    if (secretHeader && typeof secretHeader === 'string' && this.workerSecret) {
      try {
        const a = Buffer.from(secretHeader.trim());
        const b = Buffer.from(this.workerSecret.trim());
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          return true;
        }
      } catch (_) {}
    }

    // 2. Check JWT role (CORE_ADMIN or SYSTEM_WORKER)
    if (['CORE_ADMIN', 'SYSTEM_WORKER'].includes(userContext.role)) {
      return true;
    }

    return false;
  }

  /**
   * Enforce worker authentication guard.
   */
  verifyWorkerAccess(req) {
    const secretHeader = req.headers ? (req.headers['x-worker-secret'] || req.headers['x-internal-secret']) : null;
    const userContext = req.user || {};

    if (!this.isAuthorizedWorker(secretHeader, userContext)) {
      throw new AppError(
        'Unauthorized: Machine worker secret or SYSTEM_WORKER credentials required',
        401,
        ErrorCodes.UNAUTHORIZED
      );
    }
  }

  // =========================================================================
  // 1. WORKER EVENT OPERATIONS (CLAIM, COMPLETE, FAIL)
  // =========================================================================

  /**
   * Concurrently claim a batch of pending events using FOR UPDATE SKIP LOCKED (API-NOT-08).
   */
  async claimEvents(data = {}, req = {}) {
    this.verifyWorkerAccess(req);

    const batchSize = Math.min(Math.max(Number(data.batchSize) || 10, 1), 50);
    const claimedBy = data.claimedBy || 'worker-1';

    const events = await this.repo.claimOutboxEvents({
      batchSize,
      claimedBy,
    });

    return {
      claimedCount: events.length,
      claimedBy,
      events,
    };
  }

  /**
   * Mark an outbox event as successfully processed and published (API-NOT-09).
   */
  async completeEvent(eventId, data = {}, req = {}) {
    this.verifyWorkerAccess(req);

    const event = await this.prisma.transactionalOutboxEvent.findUnique({
      where: { id: eventId },
    });

    if (!event) {
      throw new AppError(`Outbox event ${eventId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    if (event.status === 'PUBLISHED') {
      return { isDuplicate: true, event }; // Idempotent completion
    }

    const updated = await this.repo.completeOutboxEvent({
      eventId,
      claimedBy: data.claimedBy || null,
    });

    return { completed: true, event: updated };
  }

  /**
   * Record dispatch failure, increment attempt count, and apply exponential backoff (API-NOT-10).
   */
  async failEvent(eventId, data = {}, req = {}) {
    this.verifyWorkerAccess(req);

    if (!data.errorMessage || typeof data.errorMessage !== 'string') {
      throw new AppError('errorMessage is required when recording outbox failure', 400, ErrorCodes.VALIDATION_ERROR);
    }

    try {
      const updated = await this.repo.failOutboxEvent({
        eventId,
        errorMessage: data.errorMessage,
        retryDelaySeconds: Number(data.retryDelaySeconds) || 10,
        claimedBy: data.claimedBy || null,
      });

      return {
        id: updated.id,
        status: updated.status,
        attemptCount: updated.attemptCount,
        maxAttempts: updated.maxAttempts,
        nextRetryAt: updated.nextRetryAt,
      };
    } catch (err) {
      if (err.statusCode === 404 || err.message.includes('not found')) {
        throw new AppError(`Outbox event ${eventId} not found`, 404, ErrorCodes.NOT_FOUND);
      }
      throw err;
    }
  }

  /**
   * Recover stale claims where worker crashed during processing.
   */
  async recoverStaleClaims(staleThresholdMinutes = 5, req = {}) {
    this.verifyWorkerAccess(req);
    return this.repo.recoverStaleClaims({ staleThresholdMinutes });
  }

  // =========================================================================
  // 2. SYSTEM OPERATIONS & QUEUE METRICS (API-NOT-11, API-NOT-12)
  // =========================================================================

  /**
   * Retrieve aggregate operational metrics for outbox queue (API-NOT-11).
   * Core Admin only.
   */
  async getMetrics(userContext = {}) {
    if (userContext.role !== 'CORE_ADMIN' && !userContext.isCoreAdmin) {
      throw new AppError('Forbidden: Only CORE_ADMIN can access system outbox metrics', 403, ErrorCodes.FORBIDDEN);
    }

    return this.repo.getOutboxMetrics();
  }

  /**
   * Replay dead-letter events back to PENDING status for re-dispatch (API-NOT-12).
   * Core Admin only.
   */
  async replayDeadLetter(data = {}, userContext = {}) {
    if (userContext.role !== 'CORE_ADMIN' && !userContext.isCoreAdmin) {
      throw new AppError('Forbidden: Only CORE_ADMIN can replay dead-letter outbox events', 403, ErrorCodes.FORBIDDEN);
    }

    return this.repo.replayDeadLetterEvents({
      eventIds: data.eventIds || null,
      limit: data.limit || 50,
    });
  }

  // =========================================================================
  // 3. REUSABLE OUTBOX EVENT PUBLISHING HELPER
  // =========================================================================

  /**
   * Reusable outbox event publisher executed within a business transaction.
   * Invariant: Caller controls the business transaction; outbox record commits or rolls back together.
   */
  async publishEvent(tx, {
    aggregateType,
    aggregateId,
    eventType,
    idempotencyKey,
    payload,
  }) {
    if (!tx) {
      throw new Error('A valid Prisma transaction client (tx) is required for atomic outbox event persistence');
    }
    if (!aggregateType || !aggregateId || !eventType || !idempotencyKey) {
      throw new Error('aggregateType, aggregateId, eventType, and idempotencyKey are mandatory outbox fields');
    }

    return this.repo.enqueueOutboxEvent({
      aggregateType,
      aggregateId,
      eventType,
      idempotencyKey,
      payload: payload || {},
      tx,
    });
  }
}

module.exports = OutboxService;

