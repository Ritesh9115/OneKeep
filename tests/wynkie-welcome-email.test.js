// =========================================================================
// WYNKIE — Verified Signup Welcome Email Test Suite
// Verifies welcome email is sent ONLY after server-confirmed email verification,
// suppresses duplicate welcome emails idempotently via PostgreSQL outbox,
// and rejects unverified users from receiving premature welcome emails
// =========================================================================

const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const AuthService = require('../src/modules/auth/auth.service');
const { EmailService } = require('../src/infrastructure/email/email.service');

describe('WYNKIE Verified Welcome Email Lifecycle', () => {
  let mockUserRepo;
  let mockSessionService;
  let mockPrisma;
  let mockEmailService;
  let authService;
  let welcomeSentMails;
  let outboxEvents;

  beforeEach(() => {
    welcomeSentMails = [];
    outboxEvents = new Map();

    // In-memory mock Prisma Client
    mockPrisma = {
      transactionalOutboxEvent: {
        findUnique: async ({ where }) => outboxEvents.get(where.idempotencyKey) || null,
        create: async ({ data }) => {
          if (outboxEvents.has(data.idempotencyKey)) {
            const err = new Error('Unique constraint failed on the fields: (`idempotency_key`)');
            err.code = 'P2002';
            throw err;
          }
          const record = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
          outboxEvents.set(data.idempotencyKey, record);
          return record;
        },
      },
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
  });

  test('Verified user receives welcome email from welcome@wynkie.in upon first session bootstrap', async () => {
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
    assert.strictEqual(welcomeSentMails.length, 1);
    assert.strictEqual(welcomeSentMails[0].from, 'Wynkie <welcome@wynkie.in>');
    assert.strictEqual(welcomeSentMails[0].to, 'aarav@wynkie.in');
    assert.strictEqual(outboxEvents.has(`welcome_email:${userId}`), true);
  });

  test('Unverified user does NOT receive premature welcome email', async () => {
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

    // Login 1: Triggers welcome email
    await authService.bootstrapSession({ tokenPayload });
    assert.strictEqual(welcomeSentMails.length, 1);

    // Login 2: Re-login from mobile device
    await authService.bootstrapSession({ tokenPayload, deviceType: 'MOBILE_IOS' });
    assert.strictEqual(welcomeSentMails.length, 1, 'Second login must not send second welcome email');

    // Login 3: Re-login from desktop browser
    await authService.bootstrapSession({ tokenPayload, deviceType: 'DESKTOP' });
    assert.strictEqual(welcomeSentMails.length, 1, 'Third login must not send duplicate welcome email');
  });

  test('Client-supplied email_verified flags are ignored; only server-confirmed token is trusted', async () => {
    const userId = crypto.randomUUID();
    mockUserRepo.bootstrapUserFromAuth = async ({ authId, email }) => ({
      id: authId,
      email,
      emailVerifiedAt: null,
      isSuspended: false,
    });

    // Attacker sends client-side payload with email_verified: true, but no server email_confirmed_at
    const maliciousPayload = {
      userId,
      email: 'spoofed@wynkie.in',
      userMetadata: { email_verified: true }, // Client metadata
      rawPayload: { email_confirmed_at: null }, // Actual server confirmation is absent
    };

    await authService.bootstrapSession({ tokenPayload: maliciousPayload });

    assert.strictEqual(welcomeSentMails.length, 0, 'Client-supplied flag must never trigger welcome email');
  });
});

