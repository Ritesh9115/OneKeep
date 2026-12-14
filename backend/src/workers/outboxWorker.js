// =========================================================================
// ONE KEEP — Background Transactional Outbox Worker Daemon (MOD-13)
// Concurrently claims batches via PostgreSQL FOR UPDATE SKIP LOCKED,
// dispatches in-app notifications and multi-sender Resend emails,
// performs exponential backoff on transient errors, and recovers stale claims.
// =========================================================================

const crypto = require('crypto');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const NotificationOutboxRepository = require('../repositories/NotificationOutboxRepository');
const { emailService } = require('../infrastructure/email/email.service');
const { logger } = require('../infrastructure/logger/logger');
const {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_CATEGORIES,
  isCriticalEvent,
  getEventCategory,
} = require('../shared/constants/notificationEvents');

class OutboxWorker {
  constructor({
    prisma = null,
    repo = null,
    email = null,
    workerId = null,
    batchSize = 10,
    pollIntervalMs = 1000,
    staleCheckIntervalMs = 60000,
  } = {}) {
    this.prisma = prisma || getPrismaClient({ isWorker: true });
    this.repo = repo || new NotificationOutboxRepository(this.prisma);
    this.emailService = email || emailService;
    this.workerId = workerId || `worker-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
    this.batchSize = batchSize;
    this.pollIntervalMs = pollIntervalMs;
    this.staleCheckIntervalMs = staleCheckIntervalMs;

    this.isRunning = false;
    this.isStopping = false;
    this.isProcessing = false;
    this.lastStaleCheck = 0;
  }

  /**
   * Start the worker daemon polling loop.
   */
  async start() {
    this.isRunning = true;
    this.isStopping = false;
    logger.info(`[OutboxWorker] Started daemon ${this.workerId} (batchSize=${this.batchSize}, poll=${this.pollIntervalMs}ms)`);

    while (this.isRunning) {
      try {
        await this.pollCycle();
      } catch (err) {
        logger.error(`[OutboxWorker] Unexpected error in poll cycle: ${err.message}`, { stack: err.stack });
      }

      if (this.isRunning) {
        await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
      }
    }

    logger.info(`[OutboxWorker] Stopped daemon ${this.workerId}`);
  }

  /**
   * Stop the worker gracefully.
   */
  async stop() {
    this.isStopping = true;
    this.isRunning = false;
    let waitCount = 0;
    while (this.isProcessing && waitCount < 50) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      waitCount++;
    }
  }

  /**
   * Single poll and dispatch cycle.
   */
  async pollCycle() {
    const now = Date.now();

    // 1. Periodically check and recover stale claims (where a worker crashed)
    if (now - this.lastStaleCheck > this.staleCheckIntervalMs) {
      this.lastStaleCheck = now;
      try {
        const { recoveredCount } = await this.repo.recoverStaleClaims({ staleThresholdMinutes: 5 });
        if (recoveredCount > 0) {
          logger.warn(`[OutboxWorker] Recovered ${recoveredCount} stale outbox claims`);
        }
      } catch (err) {
        logger.error(`[OutboxWorker] Failed to recover stale claims: ${err.message}`);
      }
    }

    // 2. Claim batch of pending outbox events using FOR UPDATE SKIP LOCKED
    this.isProcessing = true;
    let events = [];
    try {
      events = await this.repo.claimOutboxEvents({
        batchSize: this.batchSize,
        claimedBy: this.workerId,
      });
    } catch (err) {
      logger.error(`[OutboxWorker] Failed to claim events: ${err.message}`);
      this.isProcessing = false;
      return;
    }

    if (!events || events.length === 0) {
      this.isProcessing = false;
      return;
    }

    logger.debug(`[OutboxWorker] Claimed ${events.length} events for processing`);

    // 3. Process each event outside the database claim transaction
    for (const event of events) {
      if (this.isStopping) break;
      await this.processEvent(event);
    }

    this.isProcessing = false;
  }

  /**
   * Process a single outbox event.
   */
  async processEvent(event) {
    try {
      const payload = typeof event.payload === 'string' ? JSON.parse(event.payload) : (event.payload || {});
      const eventType = event.eventType;
      const isCritical = isCriticalEvent(eventType);
      const category = getEventCategory(eventType);

      const recipientUserId = payload.recipientUserId || payload.userId || null;
      const recipientEmail = payload.recipientEmail || payload.email || null;

      // Check recipient preferences if a recipient user ID is present
      let inAppEnabled = true;
      let emailEnabled = true;

      if (recipientUserId && !isCritical) {
        try {
          const prefs = await this.repo.getUserPreferences({ userId: recipientUserId });
          for (const p of prefs) {
            if (p.category === category) {
              if (p.channel === NOTIFICATION_CHANNELS.IN_APP) inAppEnabled = p.isEnabled;
              if (p.channel === NOTIFICATION_CHANNELS.EMAIL) emailEnabled = p.isEnabled;
            }
          }
        } catch (_) {}
      }

      // Handle USER_WELCOME_EMAIL as a mandatory, guaranteed delivery event
      if (eventType === 'USER_WELCOME_EMAIL') {
        if (!recipientEmail) {
          throw new Error(`Missing recipient email for outbox event ${event.id} (USER_WELCOME_EMAIL)`);
        }
        if (!this.emailService) {
          throw new Error(`Email service unavailable for outbox event ${event.id} (USER_WELCOME_EMAIL)`);
        }
        if (process.env.NODE_ENV === 'production' && !this.emailService.isConfigured()) {
          throw new Error(`Email service unconfigured in production for outbox event ${event.id} (USER_WELCOME_EMAIL)`);
        }
        await this.emailService.sendWelcomeEmail({
          to: recipientEmail,
          displayName: payload.displayName || null,
          portal: payload.portal || 'SHOP',
        });
      } else if (eventType === 'POS_LATE_UPI_REFUND') {
        const PosService = require('../modules/pos/pos.service');
        const posService = new PosService({ prisma: this.repo.prisma });
        await posService.processLateUpiRefundOutbox(payload);
      } else if (eventType === 'POS_REFUND_RECONCILE') {
        const PosService = require('../modules/pos/pos.service');
        const posService = new PosService({ prisma: this.repo.prisma });
        await posService.reconcilePosRefundStatus(payload.posReturnId);
      } else if (eventType === 'GROUP_CONTRIBUTION_REFUND') {
        const GroupCommerceService = require('../modules/group-commerce/groupCommerce.service');
        const gcService = new GroupCommerceService({ prisma: this.repo.prisma });
        await gcService.processContributionRefundOutbox(payload);
      } else if (eventType === 'GROUP_CONTRIBUTION_RECONCILE') {
        const GroupCommerceService = require('../modules/group-commerce/groupCommerce.service');
        const gcService = new GroupCommerceService({ prisma: this.repo.prisma });
        await gcService.reconcileContributionStatus(payload);
      } else if (eventType === 'GROUP_VENDOR_REJECTION_REFUND') {
        const GroupCommerceService = require('../modules/group-commerce/groupCommerce.service');
        const gcService = new GroupCommerceService({ prisma: this.repo.prisma });
        await gcService.processVendorRejectionRefundOutbox(payload);
      } else if (eventType === 'DELIVERY_SOS_ALERT') {
        const responderIds = Array.isArray(payload.recipientUserIds) ? payload.recipientUserIds.filter(Boolean) : [];
        if (responderIds.length === 0) {
          throw new Error(`No eligible responders resolved for DELIVERY_SOS_ALERT outbox event ${event.id}`);
        }
        for (const uid of responderIds) {
          await this.repo.enqueueNotification({
            recipientUserId: uid,
            actorUserId: payload.actorUserId || null,
            notificationType: 'DELIVERY_SOS_ALERT',
            title: payload.title || `URGENT SOS: ${payload.incidentNumber || 'Delivery Incident'}`,
            body:
              payload.body ||
              `Safety alert (${payload.incidentType || 'SOS'}) in authorized scope. Open Admin Delivery Operations to review and acknowledge.`,
            referenceType: 'DELIVERY_SAFETY_INCIDENT',
            referenceId: event.aggregateId || payload.incidentId || null,
            actionUrl: payload.actionUrl || '/intelligence/delivery',
          });
        }
      } else if (Array.isArray(payload.recipientUserIds) && payload.recipientUserIds.length > 0) {
        for (const uid of payload.recipientUserIds.filter(Boolean)) {
          await this.repo.enqueueNotification({
            recipientUserId: uid,
            actorUserId: payload.actorUserId || null,
            notificationType: eventType,
            title: payload.title || payload.subject || `Notification: ${eventType}`,
            body: payload.body || payload.message || 'You have a new operational update.',
            referenceType: payload.referenceType || event.aggregateType || null,
            referenceId: payload.referenceId || event.aggregateId || null,
            actionUrl: payload.actionUrl || null,
          });
        }
      } else {
        // A. Deliver In-App Notification if enabled or critical
        if (recipientUserId && inAppEnabled) {
          await this.repo.enqueueNotification({
            recipientUserId,
            actorUserId: payload.actorUserId || null,
            vendorId: payload.vendorId || null,
            notificationType: eventType,
            title: payload.title || payload.subject || `Notification: ${eventType}`,
            body: payload.body || payload.message || 'You have a new update regarding your account or order.',
            referenceType: payload.referenceType || event.aggregateType || null,
            referenceId: payload.referenceId || event.aggregateId || null,
            actionUrl: payload.actionUrl || null,
          }).catch((err) => {
            logger.warn(`[OutboxWorker] In-app notification creation error: ${err.message}`);
          });
        }

        // B. Deliver Email Notification via multi-sender Resend engine if enabled or critical
        if (recipientEmail && emailEnabled && this.emailService) {
          await this.emailService.sendNotification({
            to: recipientEmail,
            subject: payload.subject || payload.title || `Notification: ${eventType}`,
            heading: payload.heading || `${eventType}: ${payload.title || 'Update'}`,
            message: payload.body || payload.message || 'You have an update regarding your transaction.',
            actionUrl: payload.actionUrl || null,
            actionText:
              payload.actionText ||
              (String(eventType || '').startsWith('VENDOR_APPLICATION_') ? 'Open Vendor Portal' : undefined),
          });
        }
      }

      // C. Acknowledge and complete outbox event
      await this.repo.completeOutboxEvent({
        eventId: event.id,
        claimedBy: this.workerId,
      });

      logger.debug(`[OutboxWorker] Completed event ${event.id} (${eventType})`);
    } catch (err) {
      logger.error(`[OutboxWorker] Failed event ${event.id} (${event.eventType}): ${err.message}`);

      try {
        await this.repo.failOutboxEvent({
          eventId: event.id,
          errorMessage: err.message,
          retryDelaySeconds: 10,
          claimedBy: this.workerId,
        });
      } catch (failErr) {
        logger.error(`[OutboxWorker] Could not record event failure for ${event.id}: ${failErr.message}`);
      }
    }
  }
}

// Standalone executable execution
if (require.main === module) {
  const worker = new OutboxWorker();

  const handleShutdown = async (signal) => {
    logger.info(`[OutboxWorker] Received ${signal}. Shutting down worker...`);
    await worker.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => handleShutdown('SIGINT'));
  process.on('SIGTERM', () => handleShutdown('SIGTERM'));

  worker.start().catch((err) => {
    logger.error(`[OutboxWorker] Fatal startup error: ${err.message}`, { stack: err.stack });
    process.exit(1);
  });
}

module.exports = OutboxWorker;
