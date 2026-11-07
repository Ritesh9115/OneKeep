// =========================================================================
// WYNKIE — Supabase Auth Send Email Hook Controller
// Securely verifies Standard Webhooks signatures and dispatches purpose-specific
// WYNKIE emails via Resend with exact sender routing
// =========================================================================

const { verifyStandardWebhookSignature } = require('./webhook-verifier');
const { emailService, EmailService } = require('../../infrastructure/email/email.service');
const { prisma: defaultPrisma } = require('../../infrastructure/prisma/client');
const { logger } = require('../../infrastructure/logger/logger');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

// In-memory LRU cache for processed webhook event IDs to prevent duplicate sends
const processedEvents = new Map();
const MAX_PROCESSED_EVENTS = 5000;
const EVENT_TTL_MS = 60 * 60 * 1000; // 1 hour

function markEventProcessed(eventId) {
  if (!eventId) return;
  const now = Date.now();
  if (processedEvents.size >= MAX_PROCESSED_EVENTS) {
    // Purge expired entries
    for (const [id, timestamp] of processedEvents.entries()) {
      if (now - timestamp > EVENT_TTL_MS) {
        processedEvents.delete(id);
      }
    }
  }
  processedEvents.set(eventId, now);
}

function isEventProcessed(eventId) {
  if (!eventId) return false;
  const timestamp = processedEvents.get(eventId);
  if (!timestamp) return false;
  if (Date.now() - timestamp > EVENT_TTL_MS) {
    processedEvents.delete(eventId);
    return false;
  }
  return true;
}

const SUPPORTED_AUTH_ACTIONS = new Set([
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
  'reauthentication',
]);

const SUPPORTED_SECURITY_NOTIFICATIONS = new Set([
  'password_changed_notification',
  'email_changed_notification',
  'phone_changed_notification',
  'identity_linked_notification',
  'identity_unlinked_notification',
  'mfa_factor_enrolled_notification',
  'mfa_factor_unenrolled_notification',
]);

class SupabaseAuthEmailController {
  /**
   * @param {Object} [deps]
   * @param {EmailService} [deps.emailService]
   * @param {string} [deps.hookSecret]
   * @param {Object} [deps.prisma]
   */
  constructor({ emailService: mailer = emailService, hookSecret = null, prisma = null } = {}) {
    this.mailer = mailer;
    this.hookSecret = hookSecret;
    this.prisma = prisma;
  }

  getSecret() {
    return this.hookSecret || process.env.SEND_EMAIL_HOOK_SECRET || '';
  }

  /**
   * HTTP POST handler for Supabase Send Email Auth Hook
   */
  handleAuthEmailHook = async (req, res, next) => {
    try {
      const secret = this.getSecret();
      if (!secret) {
        if (process.env.NODE_ENV === 'production') {
          throw new AppError('SEND_EMAIL_HOOK_SECRET is not configured in production', 500, ErrorCodes.INTERNAL_ERROR);
        }
      }

      // 1. Extract raw body buffer
      const rawBody = req.rawBody || Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}));

      // 2. Verify Standard Webhooks signature
      if (secret) {
        const isValid = verifyStandardWebhookSignature(rawBody, req.headers, secret);
        if (!isValid) {
          throw new AppError('Invalid or missing webhook signature', 401, ErrorCodes.UNAUTHORIZED);
        }
      } else if (process.env.NODE_ENV === 'production') {
        throw new AppError('Authentication required: webhook signature validation failed', 401, ErrorCodes.UNAUTHORIZED);
      }

      // 3. Parse and validate payload
      const payload = Buffer.isBuffer(rawBody) ? JSON.parse(rawBody.toString('utf-8')) : (req.body || {});
      const { user, email_data } = payload;

      if (!user || typeof user !== 'object') {
        throw new AppError('Invalid hook payload: "user" object is required', 400, ErrorCodes.VALIDATION_ERROR);
      }

      if (!email_data || typeof email_data !== 'object') {
        throw new AppError('Invalid hook payload: "email_data" object is required', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const actionType = email_data.email_action_type;
      if (!actionType || typeof actionType !== 'string') {
        throw new AppError('Invalid hook payload: "email_action_type" is required', 400, ErrorCodes.VALIDATION_ERROR);
      }

      // 4. Reliable Deduplication Check using webhook-id (L1 In-Memory + L2 PostgreSQL)
      const webhookId = req.headers['webhook-id'] || req.headers['Webhook-Id'] || null;
      let webhookRecord = null;

      if (webhookId) {
        // L1: Fast in-memory check
        if (isEventProcessed(webhookId)) {
          logger.info(`[AuthHook] Idempotent replay detected in L1 memory for webhookId: ${webhookId}. Skipping dispatch.`);
          return res.status(200).json({});
        }

        // L2: Persistent PostgreSQL check
        if (this.prisma?.webhookEvent?.findUnique) {
          try {
            const existing = await this.prisma.webhookEvent.findUnique({
              where: {
                gatewayProvider_eventId: {
                  gatewayProvider: 'SUPABASE_AUTH',
                  eventId: webhookId,
                },
              },
            });

            if (existing && (existing.status === 'PROCESSED' || existing.status === 'RECEIVED')) {
              logger.info(`[AuthHook] Idempotent replay detected in PostgreSQL for webhookId: ${webhookId}. Skipping dispatch.`);
              markEventProcessed(webhookId);
              return res.status(200).json({});
            }
          } catch (dbErr) {
            logger.warn(`[AuthHook] Non-fatal DB deduplication check warning: ${dbErr.message}`);
          }
        }

        // Atomic reservation in PostgreSQL to prevent multi-instance race conditions
        if (this.prisma?.webhookEvent?.create) {
          try {
            webhookRecord = await this.prisma.webhookEvent.create({
              data: {
                gatewayProvider: 'SUPABASE_AUTH',
                eventId: webhookId,
                eventType: actionType,
                status: 'RECEIVED',
                payloadJson: {
                  actionType,
                  userId: user.id || null,
                  recipientMasked: EmailService.maskEmail(user.email || user.new_email),
                  timestamp: req.headers['webhook-timestamp'] || null,
                  // SECURITY INVARIANT: Zero plaintext tokens, hashes, or OTPs are logged!
                },
              },
            });
          } catch (dbErr) {
            if (dbErr.code === 'P2002' || dbErr.message?.includes('Unique constraint') || dbErr.message?.includes('uq_we_provider_event')) {
              logger.info(`[AuthHook] Concurrent duplicate suppressed via PostgreSQL unique constraint for webhookId: ${webhookId}`);
              markEventProcessed(webhookId);
              return res.status(200).json({});
            }
            logger.warn(`[AuthHook] DB event reservation warning: ${dbErr.message}`);
          }
        }
      }

      // 5. Explicit Action Routing with Error Handling
      try {
        if (SUPPORTED_AUTH_ACTIONS.has(actionType)) {
          await this._handleAuthenticationAction(user, email_data, actionType);
        } else if (SUPPORTED_SECURITY_NOTIFICATIONS.has(actionType)) {
          await this._handleSecurityNotification(user, email_data, actionType);
        } else {
          throw new AppError(`Unsupported email action type: "${actionType}"`, 400, ErrorCodes.VALIDATION_ERROR);
        }
      } catch (dispatchErr) {
        if (webhookRecord && this.prisma?.webhookEvent?.update) {
          try {
            await this.prisma.webhookEvent.update({
              where: { id: webhookRecord.id },
              data: {
                status: 'FAILED',
                processingError: dispatchErr.message,
              },
            });
          } catch (_) {}
        }
        throw dispatchErr;
      }

      // 6. Mark event as processed in DB and L1 cache
      if (webhookRecord && this.prisma?.webhookEvent?.update) {
        try {
          await this.prisma.webhookEvent.update({
            where: { id: webhookRecord.id },
            data: {
              status: 'PROCESSED',
              processedAt: new Date(),
            },
          });
        } catch (_) {}
      }

      if (webhookId) {
        markEventProcessed(webhookId);
      }

      // 7. Supabase Auth Hook response contract: HTTP 200 with empty JSON object
      return res.status(200).json({});
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Handles authentication actions (signup, recovery, magiclink, invite, reauthentication, email_change)
   * Dispatches from: Wynkie <no-reply@wynkie.in>
   */
  async _handleAuthenticationAction(user, emailData, actionType) {
    const {
      token,
      token_hash,
      redirect_to,
      site_url,
      token_new,
      token_hash_new,
    } = emailData;

    // Critical: Secure Email Change Handling
    if (actionType === 'email_change') {
      const currentEmail = user.email;
      const newEmail = user.new_email;

      if (newEmail && token_new) {
        // Secure Email Change ENABLED: Supabase generates TWO OTPs
        // 1. Current address (user.email): token + token_hash_new
        // 2. New address (user.new_email): token_new + token_hash
        // Note: The _new suffix is intentionally counterintuitive in Supabase GoTrue!
        logger.info(`[AuthHook] Dispatching dual secure email-change tokens to ${EmailService.maskEmail(currentEmail)} and ${EmailService.maskEmail(newEmail)}`);

        await Promise.all([
          this.mailer.sendAuthenticationEmail({
            to: currentEmail,
            actionType: 'email_change',
            token,
            tokenHash: token_hash_new,
            redirectTo: redirect_to,
            siteUrl: site_url,
          }),
          this.mailer.sendAuthenticationEmail({
            to: newEmail,
            actionType: 'email_change',
            token: token_new,
            tokenHash: token_hash,
            redirectTo: redirect_to,
            siteUrl: site_url,
          }),
        ]);
        return;
      }

      // Secure Email Change DISABLED: Single token flow
      const targetEmail = newEmail || currentEmail;
      logger.info(`[AuthHook] Dispatching single email-change token to ${EmailService.maskEmail(targetEmail)}`);
      await this.mailer.sendAuthenticationEmail({
        to: targetEmail,
        actionType: 'email_change',
        token,
        tokenHash: token_hash,
        redirectTo: redirect_to,
        siteUrl: site_url,
      });
      return;
    }

    // Standard Auth Action
    const recipient = user.email;
    if (!recipient) {
      throw new AppError('User recipient email is missing in auth payload', 400, ErrorCodes.VALIDATION_ERROR);
    }

    logger.info(`[AuthHook] Dispatching ${actionType} email to ${EmailService.maskEmail(recipient)}`);

    await this.mailer.sendAuthenticationEmail({
      to: recipient,
      actionType,
      token,
      tokenHash: token_hash,
      redirectTo: redirect_to,
      siteUrl: site_url,
    });
  }

  /**
   * Handles Supabase account security notifications
   * Dispatches from: Wynkie Updates <updates@wynkie.in>
   */
  async _handleSecurityNotification(user, emailData, actionType) {
    const recipient = user.email;
    if (!recipient) {
      throw new AppError('User recipient email is missing in security notification payload', 400, ErrorCodes.VALIDATION_ERROR);
    }

    logger.info(`[AuthHook] Dispatching security notification "${actionType}" to ${EmailService.maskEmail(recipient)}`);

    await this.mailer.sendAccountSecurityNotification({
      to: recipient,
      actionType,
      metadata: emailData,
    });
  }
}

module.exports = {
  SupabaseAuthEmailController,
  markEventProcessed,
  isEventProcessed,
  SUPPORTED_AUTH_ACTIONS,
  SUPPORTED_SECURITY_NOTIFICATIONS,
};

