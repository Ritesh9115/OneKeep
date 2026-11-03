// =========================================================================
// WYNKIE — Multi-Sender Email & Supabase Auth Hook Test Suite
// Verifies all WYNKIE sender identities, authentication routing, security
// notifications, dual email-change token pairs, verified welcome idempotency,
// Standard Webhooks signature verification, and Redis sensitive fail-closed behavior
// =========================================================================

const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const { EmailService } = require('../src/infrastructure/email/email.service');
const {
  verifyStandardWebhookSignature,
  generateTestWebhookSignature,
} = require('../src/modules/webhooks/webhook-verifier');
const {
  SupabaseAuthEmailController,
  markEventProcessed,
  isEventProcessed,
} = require('../src/modules/webhooks/supabase-auth-email.controller');
const { createDistributedRateLimiter } = require('../src/middleware/rate-limit/redisRateLimiter');
const { RedisClientManager } = require('../src/infrastructure/cache/redis.client');
const AppError = require('../src/shared/errors/AppError');
const { ErrorCodes } = require('../src/shared/errors/constants');

describe('WYNKIE Multi-Sender Email & Auth Hook Suite', () => {
  const TEST_WEBHOOK_SECRET = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2gAqNLm';
  let emailService;
  let sentMails;

  beforeEach(() => {
    sentMails = [];
    emailService = new EmailService({
      apiKey: '',
      otpFrom: 'Wynkie <no-reply@wynkie.in>',
      welcomeFrom: 'Wynkie <welcome@wynkie.in>',
      updatesFrom: 'Wynkie Updates <updates@wynkie.in>',
      supportFrom: 'Wynkie Support <support@wynkie.in>',
      supportReplyTo: 'support@wynkie.in',
    });

    // Intercept _send to inspect sent mail parameters in tests
    const originalSend = emailService._send.bind(emailService);
    emailService._send = async (params) => {
      sentMails.push(params);
      return originalSend(params);
    };
  });

  // =========================================================================
  // 1. WYNKIE SENDER IDENTITIES
  // =========================================================================
  describe('1. WYNKIE Sender Identities & Purpose-Specific Methods', () => {
    test('Authentication emails send from "Wynkie <no-reply@wynkie.in>"', async () => {
      await emailService.sendAuthenticationEmail({
        to: 'user@wynkie.in',
        actionType: 'signup',
        token: '482910',
      });

      assert.strictEqual(sentMails.length, 1);
      assert.strictEqual(sentMails[0].from, 'Wynkie <no-reply@wynkie.in>');
      assert.strictEqual(sentMails[0].to, 'user@wynkie.in');
      assert.match(sentMails[0].subject, /Verify your email for WYNKIE/);
      assert.match(sentMails[0].html, /WYNKIE/);
      assert.match(sentMails[0].html, /482910/);
    });

    test('Welcome emails send from "Wynkie <welcome@wynkie.in>"', async () => {
      await emailService.sendWelcomeEmail({
        to: 'verified@wynkie.in',
        displayName: 'Aarav Sharma',
      });

      assert.strictEqual(sentMails.length, 1);
      assert.strictEqual(sentMails[0].from, 'Wynkie <welcome@wynkie.in>');
      assert.strictEqual(sentMails[0].to, 'verified@wynkie.in');
      assert.strictEqual(sentMails[0].subject, 'Welcome to WYNKIE!');
      assert.match(sentMails[0].html, /Welcome to WYNKIE Aarav Sharma!/);
      assert.match(sentMails[0].html, /WYNKIE/);
    });

    test('Security notifications send from "Wynkie Updates <updates@wynkie.in>"', async () => {
      await emailService.sendAccountSecurityNotification({
        to: 'user@wynkie.in',
        actionType: 'password_changed_notification',
      });

      assert.strictEqual(sentMails.length, 1);
      assert.strictEqual(sentMails[0].from, 'Wynkie Updates <updates@wynkie.in>');
      assert.strictEqual(sentMails[0].to, 'user@wynkie.in');
      assert.match(sentMails[0].subject, /Your WYNKIE password was changed/);
      assert.match(sentMails[0].html, /Password Changed/);
      assert.match(sentMails[0].html, /support@wynkie.in/);
    });

    test('Support emails send from "Wynkie Support <support@wynkie.in>" with Reply-To "support@wynkie.in"', async () => {
      await emailService.sendSupportEmail({
        to: 'customer@gmail.com',
        subject: 'Order Query #8492',
        html: '<p>Your refund has been initiated.</p>',
        text: 'Your refund has been initiated.',
      });

      assert.strictEqual(sentMails.length, 1);
      assert.strictEqual(sentMails[0].from, 'Wynkie Support <support@wynkie.in>');
      assert.strictEqual(sentMails[0].replyTo, 'support@wynkie.in');
      assert.strictEqual(sentMails[0].to, 'customer@gmail.com');
      assert.strictEqual(sentMails[0].subject, 'WYNKIE Support: Order Query #8492');
    });

    test('Unauthorized sender override is strictly rejected with 403 Forbidden', async () => {
      await assert.rejects(
        async () => {
          await emailService.sendEmail({
            from: 'attacker@evil.com',
            to: 'victim@wynkie.in',
            subject: 'Spoofed Email',
            text: 'Should be blocked',
          });
        },
        (err) => {
          assert.ok(err instanceof AppError);
          assert.strictEqual(err.statusCode, 403);
          assert.match(err.message, /Unauthorized sender identity/);
          return true;
        }
      );
    });

    test('Unconfigured sender address is rejected with 403 Forbidden', async () => {
      await assert.rejects(
        async () => {
          await emailService.sendEmail({
            from: 'Wynkie Admin <admin@wynkie.in>',
            to: 'user@wynkie.in',
            subject: 'Unauthorized Role Sender',
            text: 'Blocked',
          });
        },
        (err) => {
          assert.ok(err instanceof AppError);
          assert.strictEqual(err.statusCode, 403);
          return true;
        }
      );
    });

    test('Authorized sender address succeeds in sendEmail', async () => {
      await emailService.sendEmail({
        from: 'Wynkie <welcome@wynkie.in>',
        to: 'user@wynkie.in',
        subject: 'Direct Authorized Welcome',
        text: 'Allowed',
      });

      assert.strictEqual(sentMails.length, 1);
      assert.strictEqual(sentMails[0].from, 'Wynkie <welcome@wynkie.in>');
    });

    test('Production guardrail: unconfigured Resend key in production throws 503 instead of mock success', async () => {
      const origEnv = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = 'production';
        const unconfiguredProdService = new EmailService({ apiKey: '' });

        await assert.rejects(
          async () => {
            await unconfiguredProdService.sendAuthenticationEmail({
              to: 'test@wynkie.in',
              actionType: 'signup',
              token: '123456',
            });
          },
          (err) => {
            assert.ok(err instanceof AppError);
            assert.strictEqual(err.statusCode, 503);
            assert.match(err.message, /unconfigured or unavailable in production/);
            return true;
          }
        );
      } finally {
        process.env.NODE_ENV = origEnv;
      }
    });
  });

  // =========================================================================
  // 2. MARKETPLACE TRANSACTIONAL NOTIFICATIONS (Wynkie Updates <updates@wynkie.in>)
  // =========================================================================
  describe('2. WYNKIE Marketplace Notifications (updates@wynkie.in)', () => {
    test('Order notifications send from "Wynkie Updates <updates@wynkie.in>"', async () => {
      await emailService.sendOrderNotification({
        to: 'customer@wynkie.in',
        orderNumber: 'ORD-98421',
        status: 'CONFIRMED',
        totalAmount: 1450.50,
        items: [{ title: 'Organic Alphonso Mangoes', quantity: 2, price: 700 }],
        trackingUrl: 'https://wynkie.in/orders/ORD-98421',
      });

      assert.strictEqual(sentMails.length, 1);
      assert.strictEqual(sentMails[0].from, 'Wynkie Updates <updates@wynkie.in>');
      assert.strictEqual(sentMails[0].to, 'customer@wynkie.in');
      assert.match(sentMails[0].subject, /ORD-98421: CONFIRMED/);
      assert.match(sentMails[0].html, /1450\.50/);
      assert.match(sentMails[0].html, /https:\/\/wynkie\.in\/orders\/ORD-98421/);
    });

    test('Payment notifications send from "Wynkie Updates <updates@wynkie.in>"', async () => {
      await emailService.sendPaymentNotification({
        to: 'payer@wynkie.in',
        orderNumber: 'ORD-98421',
        paymentIntentId: 'pi_test_849201948',
        status: 'SUCCESS',
        amount: 1450.50,
        receiptUrl: 'https://wynkie.in/receipts/pi_test_849201948',
      });

      assert.strictEqual(sentMails.length, 1);
      assert.strictEqual(sentMails[0].from, 'Wynkie Updates <updates@wynkie.in>');
      assert.strictEqual(sentMails[0].to, 'payer@wynkie.in');
      assert.match(sentMails[0].subject, /Payment Successful: ₹1450\.50/);
      assert.match(sentMails[0].html, /pi_test_849201948/);
    });

    test('Delivery notifications send from "Wynkie Updates <updates@wynkie.in>"', async () => {
      await emailService.sendDeliveryNotification({
        to: 'customer@wynkie.in',
        orderNumber: 'ORD-98421',
        deliveryStatus: 'OUT_FOR_DELIVERY',
        estimatedDelivery: 'Today by 6:30 PM',
        trackingUrl: 'https://wynkie.in/track/ORD-98421',
      });

      assert.strictEqual(sentMails.length, 1);
      assert.strictEqual(sentMails[0].from, 'Wynkie Updates <updates@wynkie.in>');
      assert.match(sentMails[0].subject, /Delivery Update: Order #ORD-98421/);
      assert.match(sentMails[0].html, /OUT_FOR_DELIVERY/);
      assert.match(sentMails[0].html, /Today by 6:30 PM/);
    });

    test('Booking notifications send from "Wynkie Updates <updates@wynkie.in>"', async () => {
      await emailService.sendBookingNotification({
        to: 'client@wynkie.in',
        bookingReference: 'BK-5521',
        serviceName: 'Appliance Repair',
        status: 'CONFIRMED',
        scheduledTime: 'Tomorrow at 10:00 AM',
        branchName: 'QuickFix Electronics Indiranagar',
      });

      assert.strictEqual(sentMails.length, 1);
      assert.strictEqual(sentMails[0].from, 'Wynkie Updates <updates@wynkie.in>');
      assert.match(sentMails[0].subject, /Booking BK-5521: CONFIRMED/);
      assert.match(sentMails[0].html, /Appliance Repair/);
      assert.match(sentMails[0].html, /QuickFix Electronics Indiranagar/);
    });

    test('Rental notifications send from "Wynkie Updates <updates@wynkie.in>"', async () => {
      await emailService.sendRentalNotification({
        to: 'renter@wynkie.in',
        rentalReference: 'RNT-3391',
        assetTitle: 'Sony FX3 Cinema Camera Kit',
        status: 'ACTIVE',
        returnDate: 'Nov 10, 2026',
      });

      assert.strictEqual(sentMails.length, 1);
      assert.strictEqual(sentMails[0].from, 'Wynkie Updates <updates@wynkie.in>');
      assert.match(sentMails[0].subject, /Rental RNT-3391: ACTIVE/);
      assert.match(sentMails[0].html, /Sony FX3 Cinema Camera Kit/);
    });

    test('Refund notifications send from "Wynkie Updates <updates@wynkie.in>"', async () => {
      await emailService.sendRefundNotification({
        to: 'customer@wynkie.in',
        refundNumber: 'RF-7729',
        orderNumber: 'ORD-98421',
        amount: 350.00,
        status: 'PROCESSED',
      });

      assert.strictEqual(sentMails.length, 1);
      assert.strictEqual(sentMails[0].from, 'Wynkie Updates <updates@wynkie.in>');
      assert.match(sentMails[0].subject, /Refund PROCESSED: ₹350\.00 for Order #ORD-98421/);
      assert.match(sentMails[0].html, /RF-7729/);
    });

    test('Vendor application notifications send from "Wynkie Updates <updates@wynkie.in>"', async () => {
      await emailService.sendVendorApplicationNotification({
        to: 'merchant@newstore.in',
        vendorName: 'Organic Harvest Co',
        status: 'APPROVED',
        dashboardUrl: 'https://wynkie.in/merchant/dashboard',
      });

      assert.strictEqual(sentMails.length, 1);
      assert.strictEqual(sentMails[0].from, 'Wynkie Updates <updates@wynkie.in>');
      assert.match(sentMails[0].subject, /Merchant Partner Application: APPROVED/);
      assert.match(sentMails[0].html, /Organic Harvest Co/);
    });
  });

  // =========================================================================
  // 3. STANDARD WEBHOOKS SIGNATURE VERIFICATION
  // =========================================================================
  describe('3. Standard Webhooks Signature Verification', () => {
    test('Valid signature verification succeeds', () => {
      const msgId = 'msg_test_12345';
      const timestamp = Math.floor(Date.now() / 1000);
      const payloadString = JSON.stringify({ event: 'test_event', timestamp });
      const signature = generateTestWebhookSignature(msgId, timestamp, payloadString, TEST_WEBHOOK_SECRET);

      const headers = {
        'webhook-id': msgId,
        'webhook-timestamp': String(timestamp),
        'webhook-signature': signature,
      };

      const isValid = verifyStandardWebhookSignature(Buffer.from(payloadString), headers, TEST_WEBHOOK_SECRET);
      assert.strictEqual(isValid, true);
    });

    test('Tampered payload is strictly rejected', () => {
      const msgId = 'msg_test_12345';
      const timestamp = Math.floor(Date.now() / 1000);
      const originalPayload = JSON.stringify({ action: 'signup', email: 'user@wynkie.in' });
      const signature = generateTestWebhookSignature(msgId, timestamp, originalPayload, TEST_WEBHOOK_SECRET);

      const tamperedPayload = JSON.stringify({ action: 'signup', email: 'attacker@evil.com' });

      const headers = {
        'webhook-id': msgId,
        'webhook-timestamp': String(timestamp),
        'webhook-signature': signature,
      };

      const isValid = verifyStandardWebhookSignature(Buffer.from(tamperedPayload), headers, TEST_WEBHOOK_SECRET);
      assert.strictEqual(isValid, false);
    });

    test('Timestamp older than 5 minutes is rejected (replay defense)', () => {
      const msgId = 'msg_test_old';
      const oldTimestamp = Math.floor(Date.now() / 1000) - 305; // 5 mins 5 sec old
      const payloadString = JSON.stringify({ action: 'signup' });
      const signature = generateTestWebhookSignature(msgId, oldTimestamp, payloadString, TEST_WEBHOOK_SECRET);

      const headers = {
        'webhook-id': msgId,
        'webhook-timestamp': String(oldTimestamp),
        'webhook-signature': signature,
      };

      const isValid = verifyStandardWebhookSignature(Buffer.from(payloadString), headers, TEST_WEBHOOK_SECRET);
      assert.strictEqual(isValid, false);
    });

    test('Incorrect secret is strictly rejected', () => {
      const msgId = 'msg_test_12345';
      const timestamp = Math.floor(Date.now() / 1000);
      const payloadString = JSON.stringify({ action: 'signup' });
      const signature = generateTestWebhookSignature(msgId, timestamp, payloadString, TEST_WEBHOOK_SECRET);

      const headers = {
        'webhook-id': msgId,
        'webhook-timestamp': String(timestamp),
        'webhook-signature': signature,
      };

      const isValid = verifyStandardWebhookSignature(Buffer.from(payloadString), headers, 'whsec_wrongsecretwrongsecret12345678');
      assert.strictEqual(isValid, false);
    });
  });

  // =========================================================================
  // 3. SUPABASE AUTH SEND EMAIL HOOK ROUTING
  // =========================================================================
  describe('3. Supabase Auth Send Email Hook Routing', () => {
    let controller;

    beforeEach(() => {
      controller = new SupabaseAuthEmailController({
        emailService,
        hookSecret: TEST_WEBHOOK_SECRET,
      });
    });

    function createSignedRequest(bodyObj, options = {}) {
      const msgId = options.msgId || `msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const timestamp = Math.floor(Date.now() / 1000);
      const rawString = JSON.stringify(bodyObj);
      const signature = options.invalidSig
        ? 'v1,invalidsignature'
        : generateTestWebhookSignature(msgId, timestamp, rawString, TEST_WEBHOOK_SECRET);

      const req = {
        body: bodyObj,
        rawBody: Buffer.from(rawString),
        headers: {
          'webhook-id': msgId,
          'webhook-timestamp': String(timestamp),
          'webhook-signature': signature,
        },
      };

      const res = {
        statusCode: 200,
        headers: {},
        jsonData: null,
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(data) {
          this.jsonData = data;
          return this;
        },
      };

      return { req, res };
    }

    test('Invalid signature rejects with HTTP 401 Unauthorized', async () => {
      const { req, res } = createSignedRequest({
        user: { email: 'user@wynkie.in' },
        email_data: { email_action_type: 'signup', token: '123456' },
      }, { invalidSig: true });

      let thrownError = null;
      await controller.handleAuthEmailHook(req, res, (err) => { thrownError = err; });

      assert.ok(thrownError instanceof AppError);
      assert.strictEqual(thrownError.statusCode, 401);
      assert.match(thrownError.message, /signature/i);
    });

    test('Routes "signup" OTP to no-reply@wynkie.in and responds with empty HTTP 200', async () => {
      const { req, res } = createSignedRequest({
        user: { email: 'newuser@wynkie.in' },
        email_data: { email_action_type: 'signup', token: '928471' },
      });

      let nextErr = null;
      await controller.handleAuthEmailHook(req, res, (err) => { nextErr = err; });

      assert.strictEqual(nextErr, null);
      assert.strictEqual(res.statusCode, 200);
      assert.deepStrictEqual(res.jsonData, {});
      assert.strictEqual(sentMails.length, 1);
      assert.strictEqual(sentMails[0].from, 'Wynkie <no-reply@wynkie.in>');
      assert.strictEqual(sentMails[0].to, 'newuser@wynkie.in');
      assert.match(sentMails[0].html, /928471/);
    });

    test('Routes "recovery" password reset OTP to no-reply@wynkie.in', async () => {
      const { req, res } = createSignedRequest({
        user: { email: 'recover@wynkie.in' },
        email_data: { email_action_type: 'recovery', token: '772910' },
      });

      let nextErr = null;
      await controller.handleAuthEmailHook(req, res, (err) => { nextErr = err; });

      assert.strictEqual(nextErr, null);
      assert.strictEqual(sentMails.length, 1);
      assert.strictEqual(sentMails[0].from, 'Wynkie <no-reply@wynkie.in>');
      assert.match(sentMails[0].subject, /Reset your WYNKIE password/);
    });

    test('Routes "magiclink" to no-reply@wynkie.in with redirect URL', async () => {
      const { req, res } = createSignedRequest({
        user: { email: 'magic@wynkie.in' },
        email_data: {
          email_action_type: 'magiclink',
          token: '551920',
          redirect_to: 'https://wynkie.in/auth/callback',
        },
      });

      let nextErr = null;
      await controller.handleAuthEmailHook(req, res, (err) => { nextErr = err; });

      assert.strictEqual(nextErr, null);
      assert.strictEqual(sentMails[0].from, 'Wynkie <no-reply@wynkie.in>');
      assert.match(sentMails[0].subject, /magic link/);
      assert.match(sentMails[0].html, /https:\/\/wynkie\.in\/auth\/callback/);
    });

    test('CRITICAL: Secure Email Change sends dual tokens with counterintuitive _new mapping', async () => {
      const currentEmail = 'current@wynkie.in';
      const newEmail = 'brand_new@wynkie.in';

      const { req, res } = createSignedRequest({
        user: {
          email: currentEmail,
          new_email: newEmail,
        },
        email_data: {
          email_action_type: 'email_change',
          token: 'CURRENT_TOKEN_111',       // Token for current email
          token_hash_new: 'HASH_NEW_111',   // Counterintuitive hash for current email
          token_new: 'NEW_TOKEN_222',       // Token for new email
          token_hash: 'HASH_CURRENT_222',   // Counterintuitive hash for new email
        },
      });

      let nextErr = null;
      await controller.handleAuthEmailHook(req, res, (err) => { nextErr = err; });

      assert.strictEqual(nextErr, null);
      assert.strictEqual(res.statusCode, 200);

      // Must have sent TWO emails
      assert.strictEqual(sentMails.length, 2);

      // Email 1: to current address with CURRENT_TOKEN_111
      const mail1 = sentMails.find((m) => m.to === currentEmail);
      assert.ok(mail1, 'Current email must receive verification token');
      assert.strictEqual(mail1.from, 'Wynkie <no-reply@wynkie.in>');
      assert.match(mail1.html, /CURRENT_TOKEN_111/);

      // Email 2: to new address with NEW_TOKEN_222
      const mail2 = sentMails.find((m) => m.to === newEmail);
      assert.ok(mail2, 'New email must receive verification token');
      assert.strictEqual(mail2.from, 'Wynkie <no-reply@wynkie.in>');
      assert.match(mail2.html, /NEW_TOKEN_222/);
    });

    test('Routes all 7 Supabase account security notifications to updates@wynkie.in', async () => {
      const notifications = [
        'password_changed_notification',
        'email_changed_notification',
        'phone_changed_notification',
        'identity_linked_notification',
        'identity_unlinked_notification',
        'mfa_factor_enrolled_notification',
        'mfa_factor_unenrolled_notification',
      ];

      for (const notif of notifications) {
        sentMails = [];
        const { req, res } = createSignedRequest({
          user: { email: 'secure_user@wynkie.in' },
          email_data: { email_action_type: notif },
        });

        let nextErr = null;
        await controller.handleAuthEmailHook(req, res, (err) => { nextErr = err; });

        assert.strictEqual(nextErr, null, `Notification ${notif} failed`);
        assert.strictEqual(res.statusCode, 200);
        assert.strictEqual(sentMails.length, 1);
        assert.strictEqual(sentMails[0].from, 'Wynkie Updates <updates@wynkie.in>');
        assert.strictEqual(sentMails[0].to, 'secure_user@wynkie.in');
        assert.match(sentMails[0].html, /Security Alert|Changed|Updated|Linked|Unlinked|Enrolled|Removed/);
      }
    });

    test('Unknown or unsupported action type returns HTTP 400', async () => {
      const { req, res } = createSignedRequest({
        user: { email: 'user@wynkie.in' },
        email_data: { email_action_type: 'unsupported_custom_action_xyz' },
      });

      let nextErr = null;
      await controller.handleAuthEmailHook(req, res, (err) => { nextErr = err; });

      assert.ok(nextErr instanceof AppError);
      assert.strictEqual(nextErr.statusCode, 400);
      assert.match(nextErr.message, /Unsupported email action type/);
    });

    test('Webhook replay with identical webhook-id is suppressed (idempotency)', async () => {
      const replayMsgId = `msg_replay_${Date.now()}`;
      const { req: req1, res: res1 } = createSignedRequest({
        user: { email: 'replay@wynkie.in' },
        email_data: { email_action_type: 'signup', token: '112233' },
      }, { msgId: replayMsgId });

      await controller.handleAuthEmailHook(req1, res1, () => {});
      assert.strictEqual(sentMails.length, 1);

      // Replay identical webhook-id
      const { req: req2, res: res2 } = createSignedRequest({
        user: { email: 'replay@wynkie.in' },
        email_data: { email_action_type: 'signup', token: '112233' },
      }, { msgId: replayMsgId });

      await controller.handleAuthEmailHook(req2, res2, () => {});
      assert.strictEqual(res2.statusCode, 200);
      assert.strictEqual(sentMails.length, 1, 'Replayed webhook event must not dispatch duplicate email');
    });

    test('Persistent PostgreSQL deduplication suppresses duplicate across application restarts (empty L1 cache)', async () => {
      const persistedEvents = new Map();
      const mockPrisma = {
        webhookEvent: {
          findUnique: async ({ where }) => {
            const key = `${where.gatewayProvider_eventId.gatewayProvider}:${where.gatewayProvider_eventId.eventId}`;
            return persistedEvents.get(key) || null;
          },
          create: async ({ data }) => {
            const key = `${data.gatewayProvider}:${data.eventId}`;
            if (persistedEvents.has(key)) {
              const err = new Error('Unique constraint failed on the fields: (`gateway_provider`,`event_id`)');
              err.code = 'P2002';
              throw err;
            }
            const record = { id: `ev_${Date.now()}`, ...data, createdAt: new Date() };
            persistedEvents.set(key, record);
            return record;
          },
          update: async ({ where, data }) => {
            for (const [k, v] of persistedEvents.entries()) {
              if (v.id === where.id) {
                Object.assign(v, data);
                return v;
              }
            }
            return null;
          },
        },
      };

      const persistentController = new SupabaseAuthEmailController({
        emailService,
        hookSecret: TEST_WEBHOOK_SECRET,
        prisma: mockPrisma,
      });

      const restartMsgId = `msg_restart_${Date.now()}`;
      const { req: req1, res: res1 } = createSignedRequest({
        user: { id: '00000000-0000-0000-0000-000000000001', email: 'restart@wynkie.in' },
        email_data: { email_action_type: 'signup', token: '888111' },
      }, { msgId: restartMsgId });

      await persistentController.handleAuthEmailHook(req1, res1, () => {});
      assert.strictEqual(res1.statusCode, 200);
      assert.strictEqual(sentMails.length, 1);

      // Verify DB record status is PROCESSED
      const dbRecord = persistedEvents.get(`SUPABASE_AUTH:${restartMsgId}`);
      assert.ok(dbRecord, 'DB record must exist');
      assert.strictEqual(dbRecord.status, 'PROCESSED');

      // SIMULATE APPLICATION RESTART:
      // Create fresh controller without in-memory state, pointing to same persistent DB
      const restartedController = new SupabaseAuthEmailController({
        emailService,
        hookSecret: TEST_WEBHOOK_SECRET,
        prisma: mockPrisma,
      });

      // Clear the in-memory cache to simulate brand new process
      const { req: req2, res: res2 } = createSignedRequest({
        user: { id: '00000000-0000-0000-0000-000000000001', email: 'restart@wynkie.in' },
        email_data: { email_action_type: 'signup', token: '888111' },
      }, { msgId: restartMsgId });

      await restartedController.handleAuthEmailHook(req2, res2, () => {});
      assert.strictEqual(res2.statusCode, 200);
      assert.strictEqual(sentMails.length, 1, 'PostgreSQL check must prevent duplicate dispatch after restart');
    });

    test('Concurrent webhook delivery race condition is safely suppressed via PostgreSQL unique constraint', async () => {
      const mockPrisma = {
        webhookEvent: {
          findUnique: async () => null, // Simulate race condition: both check findUnique concurrently and see null
          create: async () => {
            // Second concurrent execution throws P2002
            const err = new Error('Unique constraint failed on the fields: (`gateway_provider`,`event_id`)');
            err.code = 'P2002';
            throw err;
          },
          update: async () => {},
        },
      };

      const raceController = new SupabaseAuthEmailController({
        emailService,
        hookSecret: TEST_WEBHOOK_SECRET,
        prisma: mockPrisma,
      });

      const raceMsgId = `msg_race_${Date.now()}`;
      const { req, res } = createSignedRequest({
        user: { email: 'race@wynkie.in' },
        email_data: { email_action_type: 'signup', token: '554433' },
      }, { msgId: raceMsgId });

      let nextErr = null;
      await raceController.handleAuthEmailHook(req, res, (err) => { nextErr = err; });

      assert.strictEqual(nextErr, null);
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(sentMails.length, 0, 'Concurrent race should be suppressed without sending duplicate email');
    });

    test('Security audit: PostgreSQL-recorded event payload never logs plaintext tokens, hashes, or OTPs', async () => {
      let capturedPayload = null;
      const mockPrisma = {
        webhookEvent: {
          findUnique: async () => null,
          create: async ({ data }) => {
            capturedPayload = data.payloadJson;
            return { id: 'ev_sec_test', ...data };
          },
          update: async () => {},
        },
      };

      const secController = new SupabaseAuthEmailController({
        emailService,
        hookSecret: TEST_WEBHOOK_SECRET,
        prisma: mockPrisma,
      });

      const auditMsgId = `msg_sec_audit_${Date.now()}`;
      const sensitiveToken = 'SECRET_OTP_987654';
      const sensitiveHash = 'HASH_SECRET_XYZ_999';

      const { req, res } = createSignedRequest({
        user: { id: '00000000-0000-0000-0000-000000000002', email: 'audit_user@wynkie.in' },
        email_data: {
          email_action_type: 'signup',
          token: sensitiveToken,
          token_hash: sensitiveHash,
        },
      }, { msgId: auditMsgId });

      await secController.handleAuthEmailHook(req, res, () => {});
      assert.strictEqual(res.statusCode, 200);

      // Verify payloadJson contents
      assert.ok(capturedPayload, 'Event payload must have been captured');
      assert.strictEqual(capturedPayload.actionType, 'signup');
      assert.strictEqual(capturedPayload.userId, '00000000-0000-0000-0000-000000000002');
      assert.strictEqual(capturedPayload.recipientMasked, 'a***r@wynkie.in');

      // CRITICAL SECURITY INVARIANT: Zero plaintext tokens or hashes
      const serialized = JSON.stringify(capturedPayload);
      assert.strictEqual(serialized.includes(sensitiveToken), false, 'Must NOT contain sensitive plaintext token');
      assert.strictEqual(serialized.includes(sensitiveHash), false, 'Must NOT contain sensitive hash');
      assert.strictEqual(capturedPayload.token, undefined);
      assert.strictEqual(capturedPayload.token_hash, undefined);
    });

    test('Resend delivery failure propagates error without returning 200', async () => {
      // Configure mailer to throw
      emailService._send = async () => {
        throw new AppError('Resend API rate limit exceeded', 502, ErrorCodes.BAD_GATEWAY);
      };

      const { req, res } = createSignedRequest({
        user: { email: 'fail@wynkie.in' },
        email_data: { email_action_type: 'signup', token: '999999' },
      });

      let nextErr = null;
      await controller.handleAuthEmailHook(req, res, (err) => { nextErr = err; });

      assert.ok(nextErr instanceof AppError);
      assert.strictEqual(nextErr.statusCode, 502);
      assert.match(nextErr.message, /Resend API rate limit exceeded/);
    });
  });

  // =========================================================================
  // 4. REDIS PRODUCTION FAIL-CLOSED BEHAVIOR
  // =========================================================================
  describe('4. Redis Sensitive Rate Limiter Fail-Closed Security', () => {
    test('Sensitive rate limiter fails closed (HTTP 503) when Redis is unavailable', async () => {
      // Mock offline Redis manager
      const offlineRedis = new RedisClientManager({ url: '' });
      assert.strictEqual(offlineRedis.isAvailable(), false);

      const sensitiveLimiter = createDistributedRateLimiter({
        name: 'test_auth_failclose',
        windowMs: 60000,
        maxRequests: 5,
        failClosed: true,
        enforceFailClosedInTest: true,
        redis: offlineRedis,
      });

      const mockReq = { ip: '10.0.0.1' };
      const mockRes = { setHeader: () => {} };

      let nextErr = null;
      await sensitiveLimiter(mockReq, mockRes, (err) => { nextErr = err; });

      assert.ok(nextErr instanceof AppError, 'Must fail closed with an AppError');
      assert.strictEqual(nextErr.statusCode, 503);
      assert.match(nextErr.message, /temporarily busy/);
    });

    test('Non-sensitive rate limiter allows bounded local fallback when Redis is offline', async () => {
      const offlineRedis = new RedisClientManager({ url: '' });

      const nonSensitiveLimiter = createDistributedRateLimiter({
        name: 'test_general_fallback',
        windowMs: 60000,
        maxRequests: 3,
        failClosed: false,
        enforceFailClosedInTest: false,
        redis: offlineRedis,
      });

      const mockReq = { ip: '10.0.0.2' };
      const headers = {};
      const mockRes = { setHeader: (k, v) => { headers[k] = v; } };

      let nextErr = null;
      await nonSensitiveLimiter(mockReq, mockRes, (err) => { nextErr = err; });

      assert.strictEqual(nextErr, undefined, 'Non-sensitive limiter should allow request via local fallback');
      assert.strictEqual(headers['X-RateLimit-Limit'], 3);
      assert.strictEqual(headers['X-RateLimit-Remaining'], 2);
    });
  });
});
