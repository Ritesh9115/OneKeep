const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const http = require('http');
const { PassThrough } = require('stream');
const AuthService = require('../src/modules/auth/auth.service');
const AuthController = require('../src/modules/auth/auth.controller');
const UserRepository = require('../src/repositories/UserRepository');
const SessionService = require('../src/modules/auth/session.service');
const { createTestToken } = require('../src/infrastructure/auth/supabaseAuth');
const {
  encryptRefreshPayload,
  decryptRefreshPayload,
  REFRESH_COOKIE_NAME,
} = require('../src/modules/auth/sessionCookie');
const {
  verifyStandardWebhookSignature,
  generateTestWebhookSignature,
} = require('../src/modules/webhooks/webhook-verifier');

describe('WYNKIE Authentication Flows (Email/Password, 7+ Day Persistent Refresh & Recovery)', () => {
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
        findUnique: async ({ where }) => {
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
        findFirst: async ({ where }) => {
          if (where?.OR) {
            for (const cond of where.OR) {
              for (const u of users.values()) {
                if (cond.id && u.id === cond.id) return u;
                if (cond.email && u.email === cond.email) return u;
                if (cond.phoneNumber && u.phoneNumber === cond.phoneNumber) return u;
              }
            }
          }
          return null;
        },
      },
      authIdentity: {
        findFirst: async () => null,
      },
      authSession: {
        findUnique: async ({ where }) => sessions.get(where.id) || null,
        findFirst: async ({ where }) => {
          for (const s of sessions.values()) {
            if (where.supabaseSessionId && s.supabaseSessionId === where.supabaseSessionId) {
              return s;
            }
          }
          return null;
        },
        create: async ({ data }) => {
          if (data.supabaseSessionId) {
            for (const s of sessions.values()) {
              if (s.supabaseSessionId === data.supabaseSessionId) {
                const err = new Error('Unique constraint failed on field: supabase_session_id');
                err.code = 'P2002';
                err.meta = { target: ['supabase_session_id'] };
                throw err;
              }
            }
          }
          const id = crypto.randomUUID();
          const record = { id, createdAt: new Date(), ...data };
          sessions.set(id, record);
          return record;
        },
        update: async ({ where, data }) => {
          const s = sessions.get(where.id);
          if (s) {
            Object.assign(s, data);
            return s;
          }
          return null;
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
            findFirst: async ({ where }) => {
              if (where?.OR) {
                for (const cond of where.OR) {
                  for (const u of users.values()) {
                    if (cond.id && u.id === cond.id) return u;
                    if (cond.email && u.email === cond.email) return u;
                    if (cond.phoneNumber && u.phoneNumber === cond.phoneNumber) return u;
                  }
                }
              }
              return null;
            },
            create: async ({ data }) => {
              if (data.email) {
                for (const u of users.values()) {
                  if (u.email === data.email) {
                    const err = new Error('Unique constraint failed on field: email');
                    err.code = 'P2002';
                    err.meta = { target: ['email'] };
                    throw err;
                  }
                }
              }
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
            findUnique: async () => null,
            create: async ({ data }) => data,
          },
          authIdentity: {
            findFirst: async () => null,
            create: async ({ data }) => data,
            update: async ({ data }) => data,
            updateMany: async () => ({ count: 1 }),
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

  it('disables Phone OTP login completely when no SMS provider is configured', async () => {
    await assert.rejects(
      () => authService.sendOtp({ identifier: '9876543210', purpose: 'LOGIN' }),
      /Phone OTP login is disabled/
    );

    await assert.rejects(
      () => authService.verifyOtp({ identifier: '+919876543210', otp: '123456' }),
      /Phone OTP login is disabled/
    );
  });

  it('seals and unseals HttpOnly refresh session cookies cleanly', () => {
    const sealed = encryptRefreshPayload({
      sessionId: 'sess-123',
      refreshToken: 'rt_supabase_secret',
      userId: 'user-123',
    });
    assert.ok(sealed.startsWith('v1.'));
    assert.ok(!sealed.includes('rt_supabase_secret'));

    const unsealed = decryptRefreshPayload(sealed);
    assert.deepEqual(unsealed, {
      sessionId: 'sess-123',
      refreshToken: 'rt_supabase_secret',
      userId: 'user-123',
    });

    assert.equal(decryptRefreshPayload(`${sealed}tamper`), null);
  });

  it('persists >= 7-day sessions (30 days), rotates Supabase tokens on refresh, and blocks revoked sessions', async () => {
    const userId = crypto.randomUUID();
    const initialAccessToken = createTestToken({ sub: userId, email: 'persist@example.com' });
    const rotatedAccessToken = createTestToken({ sub: userId, email: 'persist@example.com' });

    const mockAnon = {
      auth: {
        signInWithPassword: async () => ({
          data: {
            user: {
              id: userId,
              email: 'persist@example.com',
              user_metadata: { display_name: 'Persistent Buyer' },
              app_metadata: { provider: 'email' },
            },
            session: {
              access_token: initialAccessToken,
              refresh_token: 'rt_initial_1',
            },
          },
          error: null,
        }),
        refreshSession: async ({ refresh_token }) => {
          assert.equal(refresh_token, 'rt_initial_1');
          return {
            data: {
              session: {
                access_token: rotatedAccessToken,
                refresh_token: 'rt_rotated_2',
              },
            },
            error: null,
          };
        },
      },
    };

    const userRepo = new UserRepository(authService.userRepo.prisma);
    const svc = new AuthService({
      userRepository: userRepo,
      sessionService: authService.sessionService,
      emailService: authService.emailService,
      supabaseAnon: mockAnon,
    });
    const controller = new AuthController(svc);

    // Capture cookies set by controller without leaking refresh token into JSON
    const cookiesSet = [];
    const req = {
      body: { email: 'persist@example.com', password: 'StrongPassword@2026' },
      headers: { host: 'shop.wynkie.in', 'x-forwarded-proto': 'https', 'user-agent': 'Vitest/1.0' },
      ip: '127.0.0.1',
    };
    let jsonPayload = null;
    const res = {
      cookie: (name, val, opts) => cookiesSet.push({ name, val, opts }),
      clearCookie: () => {},
      status: () => res,
      json: (body) => {
        jsonPayload = body;
        return body;
      },
    };

    await controller.loginWithPassword(req, res, (err) => {
      throw err;
    });

    assert.equal(jsonPayload.success, true);
    assert.equal(jsonPayload.data.token, initialAccessToken);
    assert.equal(jsonPayload.data._refreshToken, undefined);

    const rtCookie = cookiesSet.find((c) => c.name === REFRESH_COOKIE_NAME);
    assert.ok(rtCookie, 'Expected HttpOnly refresh cookie to be set');
    assert.equal(rtCookie.opts.httpOnly, true);
    assert.equal(rtCookie.opts.secure, true);
    assert.ok(rtCookie.opts.maxAge >= 7 * 24 * 60 * 60 * 1000, 'Session cookie maxAge must be >= 7 days');

    // Verify PostgreSQL AuthSession ceiling is >= 7 days (30 days)
    const sessionExpiryMs = new Date(jsonPayload.data.session.expiresAt).getTime() - Date.now();
    assert.ok(sessionExpiryMs >= 7 * 24 * 60 * 60 * 1000);

    // Refresh using HttpOnly cookie
    const refreshedCookies = [];
    let refreshResponse = null;
    await controller.refreshSession(
      {
        headers: {
          cookie: `${REFRESH_COOKIE_NAME}=${encodeURIComponent(rtCookie.val)}`,
          host: 'shop.wynkie.in',
          'x-forwarded-proto': 'https',
        },
      },
      {
        cookie: (name, val, opts) => refreshedCookies.push({ name, val, opts }),
        clearCookie: () => {},
        status: () => ({ json: (b) => { refreshResponse = b; } }),
      },
      (err) => {
        throw err;
      }
    );

    assert.equal(refreshResponse.success, true);
    assert.equal(refreshResponse.data.token, rotatedAccessToken);
    assert.equal(refreshResponse.data.user.displayName, 'Persistent Buyer');
    assert.equal(refreshedCookies[0].name, REFRESH_COOKIE_NAME);

    // Revoking session immediately blocks refresh
    await svc.revokeSession(userId, jsonPayload.data.session.id);
    await assert.rejects(
      () => svc.refreshSession(decryptRefreshPayload(refreshedCookies[0].val)),
      /Session has been revoked/
    );
  });

  it('handles unverified email sign-in errors and duplicate email signup cleanly', async () => {
    const mockAnon = {
      auth: {
        signInWithPassword: async () => ({
          data: { user: null, session: null },
          error: { code: 'email_not_confirmed', message: 'Email not confirmed' },
        }),
        signUp: async () => ({
          data: { user: { id: crypto.randomUUID(), identities: [] }, session: null },
          error: null,
        }),
      },
    };

    const svc = new AuthService({
      userRepository: authService.userRepo,
      sessionService: authService.sessionService,
      emailService: authService.emailService,
      supabaseAnon: mockAnon,
    });

    await assert.rejects(
      () => svc.loginWithPassword({ email: 'unverified@example.com', password: 'Password123!' }),
      /verify your email address/
    );

    const existingRes = await svc.signupWithPassword({ email: 'existing@example.com', password: 'Password123!' });
    assert.equal(existingRes.success, true);
    assert.equal(existingRes.requiresEmailVerification, true);
    assert.match(existingRes.message, /if this email is eligible for registration/i);
    assert.doesNotMatch(existingRes.message, /email was sent|verification link has been sent/i);
  });

  it('handles Password Reset request and confirmation with security notification', async () => {
    const email = 'user.reset@example.com';
    const user = await authService.userRepo.bootstrapUserFromAuth({
      authId: crypto.randomUUID(),
      email,
      displayName: 'Reset User',
      provider: 'email',
    });
    assert.ok(user.id);
    sentEmails.length = 0;

    const resetReq = await authService.requestPasswordReset({ email });
    assert.equal(resetReq.success, true);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].actionType, 'recovery');
    const resetOtp = sentEmails[0].token;

    const confirmRes = await authService.confirmPasswordReset({
      email,
      otp: resetOtp,
      newPassword: 'StrongPassword@2026',
    });

    assert.equal(confirmRes.success, true);
    assert.equal(sentEmails.length, 2);
    assert.equal(sentEmails[1].actionType, 'password_changed_notification');
  });

  it('discovers public auth provider readiness without exposing secrets and disables phoneOtp', async () => {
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
      assert.equal(disabledRes.phoneOtp.enabled, false);
      assert.equal(disabledRes.sessionPolicy.minPersistentDays, 7);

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

  it('coalesces simultaneous /auth/refresh calls to prevent multi-tab rotation races and allows cookie-backed logout', async () => {
    const userId = crypto.randomUUID();
    const initialAccessToken = createTestToken({ sub: userId, email: 'multitab@example.com' });
    const rotatedAccessToken = createTestToken({ sub: userId, email: 'multitab@example.com' });
    let upstreamRefreshCount = 0;

    const mockAnon = {
      auth: {
        signInWithPassword: async () => ({
          data: {
            user: {
              id: userId,
              email: 'multitab@example.com',
              user_metadata: { display_name: 'Multi Tab Buyer' },
              app_metadata: { provider: 'email' },
            },
            session: {
              access_token: initialAccessToken,
              refresh_token: 'rt_single_1',
            },
          },
          error: null,
        }),
        refreshSession: async ({ refresh_token }) => {
          upstreamRefreshCount += 1;
          await new Promise((r) => setTimeout(r, 15));
          assert.equal(refresh_token, 'rt_single_1');
          return {
            data: {
              session: {
                access_token: rotatedAccessToken,
                refresh_token: 'rt_single_2',
              },
            },
            error: null,
          };
        },
      },
    };

    const svc = new AuthService({
      userRepository: authService.userRepo,
      sessionService: authService.sessionService,
      emailService: authService.emailService,
      supabaseAnon: mockAnon,
    });
    const controller = new AuthController(svc);

    const cookiesSet = [];
    let loginBody = null;
    await controller.loginWithPassword(
      {
        body: { email: 'multitab@example.com', password: 'StrongPassword@2026' },
        headers: { host: 'localhost:4000' },
        ip: '127.0.0.1',
      },
      {
        cookie: (name, val, opts) => cookiesSet.push({ name, val, opts }),
        clearCookie: () => {},
        status: () => ({ json: (b) => { loginBody = b; } }),
      },
      (err) => { throw err; }
    );

    const unsealed = decryptRefreshPayload(cookiesSet[0].val);
    const [r1, r2] = await Promise.all([svc.refreshSession(unsealed), svc.refreshSession(unsealed)]);
    assert.equal(upstreamRefreshCount, 1, 'Expected simultaneous refresh requests to hit upstream Supabase only once');
    assert.equal(r1.token, rotatedAccessToken);
    assert.equal(r2.token, rotatedAccessToken);

    // Cookie-only logout succeeds cleanly even without an active Bearer JWT and revokes session
    const clearedCookies = [];
    let logoutBody = null;
    await controller.logout(
      {
        auth: null,
        headers: {
          cookie: `${REFRESH_COOKIE_NAME}=${encodeURIComponent(cookiesSet[0].val)}`,
          host: 'localhost:4000',
        },
      },
      {
        clearCookie: (name) => clearedCookies.push(name),
        status: () => ({ json: (b) => { logoutBody = b; } }),
      },
      (err) => { throw err; }
    );

    assert.equal(logoutBody.success, true);
    assert.ok(clearedCookies.includes(REFRESH_COOKIE_NAME));
    await assert.rejects(() => svc.refreshSession(unsealed), /Session has been revoked/);
    assert.equal(loginBody.success, true);
  });

  it('verifies Standard Webhooks signatures for both v1,whsec_ and whsec_ secret formats', () => {
    const rawKey = crypto.randomBytes(32).toString('base64');
    const whsecSecret = `whsec_${rawKey}`;
    const v1Secret = `v1,whsec_${rawKey}`;
    const body = JSON.stringify({ user: { email: 'buyer@wynkie.in' }, email_data: { email_action_type: 'signup' } });
    const msgId = 'msg_123456';
    const ts = Math.floor(Date.now() / 1000);

    const sig = generateTestWebhookSignature(msgId, ts, body, whsecSecret);
    const headers = {
      'webhook-id': msgId,
      'webhook-timestamp': String(ts),
      'webhook-signature': sig,
    };

    const wrongSecret = `v1,whsec_${crypto.randomBytes(32).toString('base64')}`;
    assert.equal(verifyStandardWebhookSignature(body, headers, whsecSecret), true);
    assert.equal(verifyStandardWebhookSignature(body, headers, v1Secret), true);
    assert.equal(verifyStandardWebhookSignature(body, headers, wrongSecret), false);
  });

  it('handles Google OAuth session bootstrap linking to existing email without unique identifier error (P2002)', async () => {
    const existingUserId = crypto.randomUUID();
    const googleAuthId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    const email = 'google.user@wynkie.in';

    // 1. Create existing user with email in DB
    users.set(existingUserId, {
      id: existingUserId,
      email,
      displayName: 'Existing Wynkie Member',
      isActive: true,
      isSuspended: false,
      createdAt: new Date(),
    });

    // 2. Google OAuth signs in: Supabase returns tokenPayload with verified email provenance
    const tokenPayload = {
      userId: googleAuthId,
      email,
      sessionId,
      userMetadata: { full_name: 'Google User' },
      appMetadata: { provider: 'google' },
      rawPayload: {
        email_confirmed_at: '2026-11-12T18:00:00.000Z',
        identities: [
          {
            provider: 'google',
            identity_data: { email, email_verified: true, sub: 'google-sub-123' },
          },
        ],
      },
    };

    // 3. Bootstrap session through AuthService
    const result = await authService.bootstrapSession({
      tokenPayload,
      deviceType: 'WEB',
    });

    assert.ok(result);
    assert.equal(result.user.id, existingUserId, 'Bootstrapped user ID must resolve to the canonical existing user');
    assert.equal(users.size, 1, 'Must not create a duplicate user record');
    assert.ok(result.session.sessionId, 'Application session must be returned');

    // 4. Repeated bootstrap call with identical sessionId returns same session without P2002
    const repeated = await authService.bootstrapSession({
      tokenPayload,
      deviceType: 'WEB',
    });
    assert.equal(repeated.session.sessionId, result.session.sessionId);
    assert.equal(repeated.user.id, existingUserId);
  });

  it('handles 2 simultaneous bootstrap requests for a previously unseen user without P2002', async () => {
    const newAuthId = crypto.randomUUID();
    const email = 'new.unseen.user@wynkie.in';
    const sessionId = crypto.randomUUID();

    const tokenPayload = {
      userId: newAuthId,
      email,
      sessionId,
      userMetadata: { full_name: 'Unseen User' },
      appMetadata: { provider: 'google' },
    };

    const [b1, b2] = await Promise.all([
      authService.bootstrapSession({ tokenPayload, deviceType: 'WEB' }),
      authService.bootstrapSession({ tokenPayload, deviceType: 'WEB' }),
    ]);

    assert.equal(b1.user.id, b2.user.id);
    assert.equal(b1.session.sessionId, b2.session.sessionId);
    assert.equal(users.size, 1);
  });

  it('handles 2 simultaneous bootstrap requests for an existing user without duplicate rows', async () => {
    const existingUserId = crypto.randomUUID();
    const googleAuthId = crypto.randomUUID();
    const email = 'existing.concurrent@wynkie.in';

    users.set(existingUserId, {
      id: existingUserId,
      email,
      displayName: 'Pre-existing Member',
      isActive: true,
      isSuspended: false,
      createdAt: new Date(),
    });

    const tokenPayload = {
      userId: googleAuthId,
      email,
      sessionId: crypto.randomUUID(),
      userMetadata: { full_name: 'Existing Member Google' },
      appMetadata: { provider: 'google' },
      rawPayload: {
        email_confirmed_at: '2026-11-12T18:00:00.000Z',
        identities: [
          {
            provider: 'google',
            identity_data: { email, email_verified: true, sub: 'google-sub-456' },
          },
        ],
      },
    };

    const [b1, b2] = await Promise.all([
      authService.bootstrapSession({ tokenPayload, deviceType: 'WEB' }),
      authService.bootstrapSession({ tokenPayload, deviceType: 'WEB' }),
    ]);

    assert.equal(b1.user.id, existingUserId);
    assert.equal(b2.user.id, existingUserId);
    assert.equal(users.size, 1);
  });

  it('strictly prevents revoked AuthSession from being revived by repeated bootstrap', async () => {
    const userId = crypto.randomUUID();
    const supabaseSessionId = crypto.randomUUID();

    users.set(userId, {
      id: userId,
      email: 'revocation.test@wynkie.in',
      displayName: 'Revocation Test User',
      isActive: true,
      isSuspended: false,
      createdAt: new Date(),
    });

    const tokenPayload = {
      userId,
      email: 'revocation.test@wynkie.in',
      sessionId: supabaseSessionId,
      userMetadata: { full_name: 'Revocation Test User' },
      appMetadata: { provider: 'google' },
    };

    // 1. Initial bootstrap
    const b1 = await authService.bootstrapSession({ tokenPayload, deviceType: 'WEB' });
    assert.ok(b1.session.sessionId);

    // 2. User logs out -> session is revoked
    await authService.sessionService.revokeSession(userId, b1.session.sessionId, 'USER_LOGOUT');

    // 3. Repeated bootstrap with the same token/session MUST FAIL and NEVER un-revoke
    await assert.rejects(
      async () => {
        await authService.bootstrapSession({ tokenPayload, deviceType: 'WEB' });
      },
      (err) => err.code === 'SESSION_REVOKED' || /Session has been revoked/i.test(err.message)
    );

    // Verify session in store remains strictly revoked
    const stored = sessions.get(b1.session.sessionId);
    assert.equal(stored.isRevoked, true);
  });

  it('creates a fresh valid session for a legitimate new login after previous session revocation', async () => {
    const userId = crypto.randomUUID();
    const oldSupabaseSessionId = crypto.randomUUID();
    const newSupabaseSessionId = crypto.randomUUID();

    users.set(userId, {
      id: userId,
      email: 'newlogin@wynkie.in',
      displayName: 'Re-login User',
      isActive: true,
      isSuspended: false,
      createdAt: new Date(),
    });

    // 1. Old session created and revoked
    const oldPayload = {
      userId,
      email: 'newlogin@wynkie.in',
      sessionId: oldSupabaseSessionId,
      userMetadata: { full_name: 'Re-login User' },
      appMetadata: { provider: 'google' },
    };
    const bOld = await authService.bootstrapSession({ tokenPayload: oldPayload, deviceType: 'WEB' });
    await authService.sessionService.revokeSession(userId, bOld.session.sessionId, 'USER_LOGOUT');

    // 2. User signs in again: Supabase issues new sessionId
    const newPayload = {
      userId,
      email: 'newlogin@wynkie.in',
      sessionId: newSupabaseSessionId,
      userMetadata: { full_name: 'Re-login User' },
      appMetadata: { provider: 'google' },
    };
    const bNew = await authService.bootstrapSession({ tokenPayload: newPayload, deviceType: 'WEB' });

    assert.notEqual(bNew.session.sessionId, bOld.session.sessionId, 'New login must produce distinct session ID');
    assert.equal(sessions.get(bNew.session.sessionId).isRevoked, false, 'New session must be active');
    assert.equal(sessions.get(bOld.session.sessionId).isRevoked, true, 'Old session must remain revoked');
  });

  it('strictly prevents spoofed user_metadata.email_verified from linking unverified email to existing account', async () => {
    const victimUserId = crypto.randomUUID();
    const attackerAuthId = crypto.randomUUID();
    const victimEmail = 'victim.security@wynkie.in';

    users.set(victimUserId, {
      id: victimUserId,
      email: victimEmail,
      displayName: 'Legitimate Account Owner',
      isActive: true,
      isSuspended: false,
      createdAt: new Date(),
    });

    // Attacker crafts an unconfirmed email signup token with spoofed user_metadata.email_verified = true
    const spoofedTokenPayload = {
      userId: attackerAuthId,
      email: victimEmail,
      sessionId: crypto.randomUUID(),
      userMetadata: {
        email_verified: true, // Spoofed client-supplied metadata
        full_name: 'Malicious Impersonator',
      },
      appMetadata: {
        provider: 'email', // Email/password provider (not Google OAuth)
      },
      rawPayload: {
        // Missing email_confirmed_at because email has NOT been confirmed with GoTrue
        user_metadata: { email_verified: true },
      },
    };

    // Bootstrap must reject the attempt due to unverified email collision and fail closed
    await assert.rejects(
      async () => {
        await authService.bootstrapSession({
          tokenPayload: spoofedTokenPayload,
          deviceType: 'WEB',
        });
      },
      /unique constraint/i
    );

    // Ensure victim account was untouched
    const victim = users.get(victimUserId);
    assert.equal(victim.displayName, 'Legitimate Account Owner', 'Victim account profile must not be overwritten');
    assert.equal(users.size, 1, 'Attacker record must not be created');
  });

  it('allows legitimate server-verified email login to link to existing account when email_confirmed_at is present', async () => {
    const existingUserId = crypto.randomUUID();
    const newAuthId = crypto.randomUUID();
    const verifiedEmail = 'verified.owner@wynkie.in';

    users.set(existingUserId, {
      id: existingUserId,
      email: verifiedEmail,
      displayName: 'Verified Member',
      isActive: true,
      isSuspended: false,
      createdAt: new Date(),
    });

    const verifiedTokenPayload = {
      userId: newAuthId,
      email: verifiedEmail,
      sessionId: crypto.randomUUID(),
      userMetadata: { full_name: 'Verified Member Updated' },
      appMetadata: { provider: 'email' },
      rawPayload: {
        email_confirmed_at: '2026-11-12T18:00:00.000Z', // Cryptographically server-authoritative timestamp
      },
    };

    const result = await authService.bootstrapSession({
      tokenPayload: verifiedTokenPayload,
      deviceType: 'WEB',
    });

    assert.ok(result);
    assert.equal(result.user.id, existingUserId, 'Must link to canonical existing user ID');
    assert.equal(users.size, 1, 'Must not duplicate user rows');
  });

  it('strictly prevents Google identity without verified email from linking to existing account (no provider shortcut)', async () => {
    const existingUserId = crypto.randomUUID();
    const attackerAuthId = crypto.randomUUID();
    const targetEmail = 'target.unverified@wynkie.in';

    users.set(existingUserId, {
      id: existingUserId,
      email: targetEmail,
      displayName: 'Legitimate Target User',
      isActive: true,
      isSuspended: false,
      createdAt: new Date(),
    });

    // Google identity where email_verified is explicitly false (or email_confirmed_at is null)
    const unverifiedGooglePayload = {
      userId: attackerAuthId,
      email: targetEmail,
      sessionId: crypto.randomUUID(),
      userMetadata: { full_name: 'Unverified Google User' },
      appMetadata: { provider: 'google' }, // Provider is Google, but email is NOT verified!
      rawPayload: {
        email_confirmed_at: null,
        confirmed_at: null,
        identities: [
          {
            provider: 'google',
            identity_data: { email: targetEmail, email_verified: false, sub: 'unverified-google-id' },
          },
        ],
      },
    };

    // Must fail closed because email is not verified, even though provider is 'google'
    await assert.rejects(
      async () => {
        await authService.bootstrapSession({
          tokenPayload: unverifiedGooglePayload,
          deviceType: 'WEB',
        });
      },
      /unique constraint/i
    );

    // Target user must not be modified
    const target = users.get(existingUserId);
    assert.equal(target.displayName, 'Legitimate Target User');
    assert.equal(users.size, 1);
  });

  it('allows Google identity with verified email to link cleanly to existing account', async () => {
    const existingUserId = crypto.randomUUID();
    const googleAuthId = crypto.randomUUID();
    const targetEmail = 'target.googleverified@wynkie.in';

    users.set(existingUserId, {
      id: existingUserId,
      email: targetEmail,
      displayName: 'Legitimate Target User',
      isActive: true,
      isSuspended: false,
      createdAt: new Date(),
    });

    // Google identity with server-authoritative verified email
    const verifiedGooglePayload = {
      userId: googleAuthId,
      email: targetEmail,
      sessionId: crypto.randomUUID(),
      userMetadata: { full_name: 'Verified Google User' },
      appMetadata: { provider: 'google' },
      rawPayload: {
        email_confirmed_at: '2026-11-12T19:00:00.000Z',
        identities: [
          {
            provider: 'google',
            identity_data: { email: targetEmail, email_verified: true, sub: 'google-sub-789' },
          },
        ],
      },
    };

    const result = await authService.bootstrapSession({
      tokenPayload: verifiedGooglePayload,
      deviceType: 'WEB',
    });

    assert.ok(result);
    assert.equal(result.user.id, existingUserId, 'Must link to canonical existing user');
    assert.equal(users.size, 1, 'Must not duplicate rows');
  });

  it('rejects Google identity if identity_data email does not match token email being linked', async () => {
    const existingUserId = crypto.randomUUID();
    const googleAuthId = crypto.randomUUID();
    const victimEmail = 'victim.mismatch@wynkie.in';

    users.set(existingUserId, {
      id: existingUserId,
      email: victimEmail,
      displayName: 'Victim User',
      isActive: true,
      isSuspended: false,
      createdAt: new Date(),
    });

    // Identity data has email_verified: true, but for a DIFFERENT email address!
    const mismatchedPayload = {
      userId: googleAuthId,
      email: victimEmail,
      sessionId: crypto.randomUUID(),
      userMetadata: { full_name: 'Mismatched User' },
      appMetadata: { provider: 'google' },
      rawPayload: {
        email_confirmed_at: null,
        identities: [
          {
            provider: 'google',
            identity_data: { email: 'different.email@attacker.com', email_verified: true, sub: 'attacker-sub' },
          },
        ],
      },
    };

    // Must fail closed because identity email does not match victimEmail
    await assert.rejects(
      async () => {
        await authService.bootstrapSession({
          tokenPayload: mismatchedPayload,
          deviceType: 'WEB',
        });
      },
      /unique constraint/i
    );

    const victim = users.get(existingUserId);
    assert.equal(victim.displayName, 'Victim User');
    assert.equal(users.size, 1);
  });

  it('safely handles getUserById() failure and fails closed without treating error as verification success', async () => {
    const existingUserId = crypto.randomUUID();
    const googleAuthId = crypto.randomUUID();
    const targetEmail = 'target.apifailure@wynkie.in';

    users.set(existingUserId, {
      id: existingUserId,
      email: targetEmail,
      displayName: 'API Failure Target',
      isActive: true,
      isSuspended: false,
      createdAt: new Date(),
    });

    // Mock admin client whose getUserById throws network / 500 error
    authService.supabaseAdmin = {
      auth: {
        admin: {
          getUserById: async () => {
            throw new Error('Supabase GoTrue network connection timeout');
          },
        },
      },
    };

    const tokenPayload = {
      userId: googleAuthId,
      email: targetEmail,
      sessionId: crypto.randomUUID(),
      userMetadata: { full_name: 'Unconfirmed User' },
      appMetadata: { provider: 'google' },
      rawPayload: {
        // No local confirmed timestamps
      },
    };

    // Must fail closed when getUserById fails, rejecting account linking
    await assert.rejects(
      async () => {
        await authService.bootstrapSession({
          tokenPayload,
          deviceType: 'WEB',
        });
      },
      /unique constraint/i
    );

    const target = users.get(existingUserId);
    assert.equal(target.displayName, 'API Failure Target');
    assert.equal(users.size, 1);
  });
});
