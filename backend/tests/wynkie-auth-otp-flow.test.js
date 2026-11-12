const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const AuthService = require('../src/modules/auth/auth.service');
const UserRepository = require('../src/repositories/UserRepository');
const SessionService = require('../src/modules/auth/session.service');
const { verifyToken } = require('../src/infrastructure/auth/supabaseAuth');

describe('WYNKIE Authentication Flows (OTP & Password Recovery)', () => {
  let authService;
  let challenges;
  let users;
  let sessions;
  let sentEmails;

  beforeEach(() => {
    challenges = new Map();
    users = new Map();
    sessions = new Map();
    sentEmails = [];

    const mockPrisma = {
      otpChallenge: {
        create: async ({ data }) => {
          const id = `otp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
          const record = { id, createdAt: new Date(), ...data };
          challenges.set(id, record);
          return record;
        },
        findFirst: async ({ where }) => {
          for (const ch of Array.from(challenges.values()).reverse()) {
            if (ch.phoneNumber === where.phoneNumber && ch.purpose === where.purpose) {
              if (where.consumedAt === null && ch.consumedAt) continue;
              if (where.expiresAt && where.expiresAt.gt && ch.expiresAt <= where.expiresAt.gt) continue;
              return ch;
            }
          }
          return null;
        },
        update: async ({ where, data }) => {
          const ch = challenges.get(where.id);
          if (ch) {
            Object.assign(ch, data);
            return ch;
          }
          throw new Error('Not found');
        },
      },
      user: {
        findUnique: async ({ where, include }) => {
          let u = null;
          if (where.id) u = users.get(where.id) || null;
          else if (where.email) {
            u = Array.from(users.values()).find((x) => x.email === where.email) || null;
          } else if (where.phoneNumber) {
            u = Array.from(users.values()).find((x) => x.phoneNumber === where.phoneNumber) || null;
          }
          if (!u) return null;
          return {
            ...u,
            userProfile: { preferredLanguage: 'en' },
            platformRoles: [],
            vendorMemberships: [],
          };
        },
      },
      authSession: {
        findFirst: async ({ where }) => {
          for (const s of sessions.values()) {
            if (where.supabaseSessionId && s.supabaseSessionId === where.supabaseSessionId) {
              return s;
            }
          }
          return null;
        },
        create: async ({ data }) => {
          const id = `sess_${Date.now()}`;
          const record = { id, ...data };
          sessions.set(id, record);
          return record;
        },
      },
      $transaction: async (fn) => {
        const tx = {
          user: {
            findUnique: async ({ where }) => {
              if (where.id) return users.get(where.id) || null;
              if (where.email) return Array.from(users.values()).find((x) => x.email === where.email) || null;
              if (where.phoneNumber) return Array.from(users.values()).find((x) => x.phoneNumber === where.phoneNumber) || null;
              return null;
            },
            create: async ({ data }) => {
              const u = {
                id: data.id || crypto.randomUUID(),
                phoneNumber: data.phoneNumber || null,
                email: data.email || null,
                displayName: data.displayName || null,
                isActive: true,
                isSuspended: false,
                lastLoginAt: new Date(),
                createdAt: new Date(),
              };
              users.set(u.id, u);
              return u;
            },
            update: async ({ where, data }) => {
              const u = users.get(where.id);
              if (u) {
                Object.assign(u, data);
                return u;
              }
              throw new Error('Not found');
            },
          },
          userProfile: {
            create: async ({ data }) => data,
          },
          authIdentity: {
            findFirst: async () => null,
            create: async ({ data }) => data,
          },
          userPlatformRole: {
            create: async ({ data }) => data,
          },
          platformRole: {
            findUnique: async () => ({ id: 'role_customer', roleCode: 'CUSTOMER' }),
          },
        };
        return fn(tx);
      },
    };

    const mockEmailService = {
      sendAuthenticationEmail: async (params) => {
        sentEmails.push(params);
        return { id: 'mock_mail_id' };
      },
      sendAccountSecurityNotification: async (params) => {
        sentEmails.push(params);
        return { id: 'mock_security_id' };
      },
    };

    const userRepo = new UserRepository(mockPrisma);
    const sessionService = new SessionService(mockPrisma);
    authService = new AuthService({
      userRepository: userRepo,
      sessionService,
      emailService: mockEmailService,
    });
  });

  it('rejects OTP dispatch when identifier is missing', async () => {
    await assert.rejects(
      () => authService.sendOtp({ identifier: '' }),
      /Phone number or email address is required/
    );
  });

  it('dispatches Phone OTP and returns challengeId with testOtpCode in dev', async () => {
    const result = await authService.sendOtp({
      identifier: '9876543210',
      purpose: 'LOGIN',
    });

    assert.equal(result.success, true);
    assert.equal(result.type, 'PHONE');
    assert.ok(result.challengeId);
    assert.ok(result.targetMasked.includes('*'));
    assert.ok(result.testOtpCode, 'testOtpCode must be returned in non-prod');
    assert.equal(result.expiresInSeconds, 300);
  });

  it('verifies Phone OTP, registers new user, and generates valid JWT session', async () => {
    const phone = '+919876543210';
    const sendRes = await authService.sendOtp({ identifier: phone });
    const otp = sendRes.testOtpCode;

    // Reject wrong OTP
    await assert.rejects(
      () => authService.verifyOtp({ identifier: phone, otp: '111111' }),
      /Invalid or expired verification code/
    );

    // Accept valid OTP
    const verifyRes = await authService.verifyOtp({
      identifier: phone,
      otp,
      displayName: 'Aarav Tester',
    });

    assert.equal(verifyRes.success, true);
    assert.ok(verifyRes.token, 'Must return signed JWT token');
    assert.ok(verifyRes.user, 'Must return user profile');
    assert.equal(verifyRes.user.phoneNumber, phone);
    assert.equal(verifyRes.user.displayName, 'Aarav Tester');
    assert.ok(verifyRes.session.id, 'Must return application session ID');

    // Cryptographically verify the issued JWT token
    const tokenClaims = await verifyToken(verifyRes.token);
    assert.equal(tokenClaims.phoneNumber, phone);
    assert.equal(tokenClaims.userId, verifyRes.user.id);
  });

  it('dispatches Email OTP and triggers branded transactional email', async () => {
    const email = 'priya.sharma@example.com';
    const sendRes = await authService.sendOtp({ identifier: email, purpose: 'LOGIN' });

    assert.equal(sendRes.success, true);
    assert.equal(sendRes.type, 'EMAIL');
    assert.ok(sendRes.testOtpCode);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].to, email);
    assert.equal(sentEmails[0].actionType, 'signup');
    assert.equal(sentEmails[0].token, sendRes.testOtpCode);

    // Verify email OTP
    const verifyRes = await authService.verifyOtp({
      identifier: email,
      otp: sendRes.testOtpCode,
    });

    assert.equal(verifyRes.success, true);
    assert.equal(verifyRes.user.email, email);
  });

  it('handles Password Reset request and confirmation with security notification', async () => {
    // 1. First register a user
    const email = 'user.reset@example.com';
    const regRes = await authService.sendOtp({ identifier: email });
    await authService.verifyOtp({ identifier: email, otp: regRes.testOtpCode });
    sentEmails.length = 0; // Clear email log

    // 2. Request password reset
    const resetReq = await authService.requestPasswordReset({ email });
    assert.equal(resetReq.success, true);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].actionType, 'recovery');
    const resetOtp = sentEmails[0].token;

    // 3. Confirm password reset
    const confirmRes = await authService.confirmPasswordReset({
      email,
      otp: resetOtp,
      newPassword: 'StrongPassword@2026',
    });

    assert.equal(confirmRes.success, true);
    // Security notification dispatched
    assert.equal(sentEmails.length, 2);
    assert.equal(sentEmails[1].actionType, 'password_changed_notification');
  });

  it('discovers public auth provider readiness without exposing secrets and reflects Google toggle', async () => {
    const prevUrl = process.env.SUPABASE_URL;
    const prevKey = process.env.SUPABASE_ANON_KEY;
    try {
      process.env.SUPABASE_URL = 'https://example-project.supabase.co';
      process.env.SUPABASE_ANON_KEY = 'public-anon-key-only';
      authService._providerCache = null;

      const disabledRes = await authService.getAuthProviders({
        fetchImpl: async () => ({
          ok: true,
          json: async () => ({ external: { google: false, email: true } }),
        }),
      });
      assert.equal(disabledRes.google.enabled, false);
      assert.equal(disabledRes.google.authorizeUrlBase, null);
      assert.equal(disabledRes.google.reason, 'GOOGLE_PROVIDER_DISABLED_IN_SUPABASE');

      authService._providerCache = null;
      const enabledRes = await authService.getAuthProviders({
        fetchImpl: async () => ({
          ok: true,
          json: async () => ({ external: { google: true, email: true } }),
        }),
      });
      assert.equal(enabledRes.google.enabled, true);
      assert.equal(enabledRes.google.authorizeUrlBase, 'https://example-project.supabase.co');
      assert.equal(enabledRes.google.reason, null);
    } finally {
      process.env.SUPABASE_URL = prevUrl;
      process.env.SUPABASE_ANON_KEY = prevKey;
      authService._providerCache = null;
    }
  });
});
