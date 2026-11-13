// =========================================================================
// WYNKIE — Verified Signup Welcome Email Test Suite
// Verifies welcome email is sent ONLY after server-confirmed email verification,
// suppresses duplicate welcome emails idempotently via PostgreSQL outbox,
// and ensures reliable asynchronous dispatch via OutboxWorker with retry recovery.
// =========================================================================

const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const AuthService = require('../src/modules/auth/auth.service');
const { EmailService } = require('../src/infrastructure/email/email.service');
const OutboxWorker = require('../src/workers/outboxWorker');
const NotificationOutboxRepository = require('../src/repositories/NotificationOutboxRepository');

describe('WYNKIE Verified Welcome Email Lifecycle', () => {
  let mockUserRepo;
  let mockSessionService;
  let mockPrisma;
  let mockEmailService;
  let authService;
  let worker;
  let notificationRepo;
  let welcomeSentMails;
  let outboxEvents;

  beforeEach(() => {
    welcomeSentMails = [];
    outboxEvents = new Map();

    // In-memory mock Prisma Client
    mockPrisma = {
      transactionalOutboxEvent: {
        findUnique: async ({ where }) => {
          if (where.id) {
            for (const ev of outboxEvents.values()) {
              if (ev.id === where.id) return ev;
            }
            return null;
          }
          return outboxEvents.get(where.idempotencyKey) || null;
        },
        create: async ({ data }) => {
          if (outboxEvents.has(data.idempotencyKey)) {
            const err = new Error('Unique constraint failed on the fields: (`idempotency_key`)');
            err.code = 'P2002';
            throw err;
          }
          const record = {
            id: crypto.randomUUID(),
            attemptCount: 0,
            maxAttempts: 5,
            status: data.status || 'PENDING',
            claimedBy: null,
            claimedAt: null,
            publishedAt: null,
            ...data,
            createdAt: new Date(),
          };
          outboxEvents.set(data.idempotencyKey, record);
          return record;
        },
        update: async ({ where, data }) => {
          let target = null;
          for (const ev of outboxEvents.values()) {
            if (ev.id === where.id) {
              target = ev;
              break;
            }
          }
          if (!target) {
            const err = new Error('Outbox event not found');
            err.code = 'P2025';
            throw err;
          }
          Object.assign(target, data);
          return target;
        },
      },
      $transaction: async (fn) => fn(mockPrisma),
    };

    // Mock EmailService tracking welcome dispatches
    mockEmailService = new EmailService({ apiKey: '' });
    const originalSend = mockEmailService._send.bind(mockEmailService);
    mockEmailService._send = async (params) => {
      welcomeSentMails.push(params);
      return originalSend(params);
    };

    // Mock UserRepository
    mockUserRepo = {
      bootstrapUserFromAuth: async ({ authId, email, displayName }) => ({
        id: authId,
        email,
        displayName: displayName || 'Test User',
        emailVerifiedAt: new Date(),
        isSuspended: false,
      }),
      findUserWithRolesAndPermissions: async (userId) => ({
        user: { id: userId, email: 'user@wynkie.in', displayName: 'Test User' },
        platformRoles: [],
        permissions: [],
        districtJurisdictionCode: null,
        vendorScopes: [],
        isActive: true,
      }),
    };

    // Mock SessionService
    mockSessionService = {
      createSession: async () => ({
        sessionId: crypto.randomUUID(),
        sessionToken: 'test-session-token',
        expiresAt: new Date(Date.now() + 86400000),
      }),
    };

    authService = new AuthService({
      userRepository: mockUserRepo,
      sessionService: mockSessionService,
      emailService: mockEmailService,
    });
    authService.prisma = mockPrisma;

    notificationRepo = new NotificationOutboxRepository(mockPrisma);
    worker = new OutboxWorker({
      prisma: mockPrisma,
      repo: notificationRepo,
      email: mockEmailService,
      workerId: 'worker-welcome-test',
    });
  });

  test('Verified user enqueues PENDING outbox event upon first session bootstrap, and OutboxWorker dispatches welcome email and marks it PUBLISHED', async () => {
    const userId = crypto.randomUUID();
    const tokenPayload = {
      userId,
      email: 'aarav@wynkie.in',
      rawPayload: {
        email_confirmed_at: new Date().toISOString(),
      },
    };

    const result = await authService.bootstrapSession({ tokenPayload });
    assert.ok(result.session);

    // 1. Outbox event created in PENDING state
    assert.strictEqual(outboxEvents.has(`welcome_email:${userId}`), true);
    const event = outboxEvents.get(`welcome_email:${userId}`);
    assert.strictEqual(event.status, 'PENDING');
    assert.strictEqual(event.eventType, 'USER_WELCOME_EMAIL');

    // Email not sent synchronously
    assert.strictEqual(welcomeSentMails.length, 0);

    // 2. OutboxWorker processes the pending event
    await worker.processEvent(event);

    // 3. Email dispatched and event transitioned to PUBLISHED
    assert.strictEqual(welcomeSentMails.length, 1);
    assert.strictEqual(welcomeSentMails[0].from, 'Wynkie <welcome@wynkie.in>');
    assert.strictEqual(welcomeSentMails[0].to, 'aarav@wynkie.in');
    assert.strictEqual(event.status, 'PUBLISHED');
  });

  test('Unverified user does NOT receive premature welcome email or outbox event', async () => {
    const userId = crypto.randomUUID();
    // Simulate user with unverified email (email_confirmed_at is null)
    mockUserRepo.bootstrapUserFromAuth = async ({ authId, email }) => ({
      id: authId,
      email,
      emailVerifiedAt: null, // Not verified
      isSuspended: false,
    });

    const tokenPayload = {
      userId,
      email: 'unverified@wynkie.in',
      rawPayload: {
        email_confirmed_at: null, // Null in JWT
      },
    };

    await authService.bootstrapSession({ tokenPayload });

    assert.strictEqual(welcomeSentMails.length, 0, 'Unverified user must not receive welcome email');
    assert.strictEqual(outboxEvents.has(`welcome_email:${userId}`), false);
  });

  test('Subsequent logins/bootstraps for same user suppress duplicate welcome email (idempotency)', async () => {
    const userId = crypto.randomUUID();
    const tokenPayload = {
      userId,
      email: 'priya@wynkie.in',
      rawPayload: {
        email_confirmed_at: new Date().toISOString(),
      },
    };

    // Login 1: Enqueues welcome email
    await authService.bootstrapSession({ tokenPayload });
    assert.strictEqual(outboxEvents.size, 1);
    const event = outboxEvents.get(`welcome_email:${userId}`);

    // Worker dispatches
    await worker.processEvent(event);
    assert.strictEqual(welcomeSentMails.length, 1);
    assert.strictEqual(event.status, 'PUBLISHED');

    // Login 2: Re-login from mobile device
    await authService.bootstrapSession({ tokenPayload, deviceType: 'MOBILE_IOS' });
    assert.strictEqual(outboxEvents.size, 1, 'Second login must not enqueue duplicate outbox event');

    // Login 3: Re-login from desktop browser
    await authService.bootstrapSession({ tokenPayload, deviceType: 'DESKTOP' });
    assert.strictEqual(outboxEvents.size, 1, 'Third login must not enqueue duplicate outbox event');
    assert.strictEqual(welcomeSentMails.length, 1, 'No duplicate emails sent');
  });

  test('Email delivery failure triggers retry policy without permanently losing the welcome email', async () => {
    const userId = crypto.randomUUID();
    const tokenPayload = {
      userId,
      email: 'retry-test@wynkie.in',
      rawPayload: {
        email_confirmed_at: new Date().toISOString(),
      },
    };

    await authService.bootstrapSession({ tokenPayload });
    const event = outboxEvents.get(`welcome_email:${userId}`);
    assert.strictEqual(event.status, 'PENDING');

    // Simulate transient provider outage
    let failProvider = true;
    mockEmailService.sendWelcomeEmail = async () => {
      if (failProvider) {
        throw new Error('Resend 500 Service Unavailable');
      }
      welcomeSentMails.push({ from: 'Wynkie <welcome@wynkie.in>', to: 'retry-test@wynkie.in' });
    };

    // Attempt 1: Worker tries to process and fails
    await worker.processEvent(event);
    assert.strictEqual(event.status, 'PENDING', 'Event must remain PENDING for retry, not marked PUBLISHED');
    assert.strictEqual(event.attemptCount, 1);
    assert.strictEqual(welcomeSentMails.length, 0);
    assert.ok(event.nextRetryAt > new Date());

    // Provider recovers
    failProvider = false;

    // Attempt 2: Worker retries successfully
    await worker.processEvent(event);
    assert.strictEqual(event.status, 'PUBLISHED', 'Event must be marked PUBLISHED after recovery');
    assert.strictEqual(welcomeSentMails.length, 1);
  });

  test('Client-supplied email_verified flags are ignored; only server-confirmed token is trusted', async () => {
    const userId = crypto.randomUUID();
    mockUserRepo.bootstrapUserFromAuth = async ({ authId, email }) => ({
      id: authId,
      email,
      emailVerifiedAt: null,
      isSuspended: false,
    });

    // Attacker crafts client payload claiming email_verified: true
    const tokenPayload = {
      userId,
      email: 'attacker@evil.com',
      userMetadata: { email_verified: true },
      rawPayload: {
        email_confirmed_at: null, // Untrusted: server confirmation missing
        user_metadata: { email_verified: true },
      },
    };

    await authService.bootstrapSession({ tokenPayload });

    assert.strictEqual(welcomeSentMails.length, 0, 'Spoofed email_verified in client metadata must not trigger welcome email');
    assert.strictEqual(outboxEvents.has(`welcome_email:${userId}`), false);
  });
});
