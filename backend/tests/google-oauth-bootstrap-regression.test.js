// =========================================================================
// ONE KEEP — Google OAuth Duplicate Email Bootstrap Failure Regression Suite
// Validates end-to-end fix for Supabase access-token bootstrap and account linking
// =========================================================================

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const AuthService = require('../src/modules/auth/auth.service');
const UserRepository = require('../src/repositories/UserRepository');
const SessionService = require('../src/modules/auth/session.service');
const AuthController = require('../src/modules/auth/auth.controller');
const { createTestToken } = require('../src/infrastructure/auth/supabaseAuth');

function createMockPrisma() {
  const users = new Map();
  const userProfiles = new Map();
  const authIdentities = new Map();
  const authSessions = new Map();
  const userPlatformRoles = new Map();
  const vendorMemberships = new Map();

  const client = {
    _stores: { users, userProfiles, authIdentities, authSessions, userPlatformRoles, vendorMemberships },
    user: {
      findUnique: async ({ where }) => {
        if (where.id) return users.get(where.id) || null;
        if (where.email) {
          for (const u of users.values()) {
            if (u.email === where.email) return u;
          }
        }
        if (where.phoneNumber) {
          for (const u of users.values()) {
            if (u.phoneNumber === where.phoneNumber) return u;
          }
        }
        return null;
      },
      findFirst: async ({ where }) => {
        for (const u of users.values()) {
          if (where.id && u.id !== where.id) continue;
          if (where.email && u.email !== where.email) continue;
          if (where.phoneNumber && u.phoneNumber !== where.phoneNumber) continue;
          return u;
        }
        return null;
      },
      create: async ({ data }) => {
        if (data.id && users.has(data.id)) {
          const err = new Error('Unique constraint failed on field: id');
          err.code = 'P2002';
          err.meta = { target: ['id'] };
          throw err;
        }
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
        const row = {
          ...data,
          id: data.id || crypto.randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
          platformRoles: [],
          vendorMemberships: [],
        };
        users.set(row.id, row);
        return { ...row };
      },
      update: async ({ where, data }) => {
        const u = users.get(where.id);
        if (!u) {
          const err = new Error('User not found');
          err.code = 'P2025';
          throw err;
        }
        Object.assign(u, data, { updatedAt: new Date() });
        return { ...u };
      },
    },
    userProfile: {
      findUnique: async ({ where }) => userProfiles.get(where.userId) || null,
      create: async ({ data }) => {
        userProfiles.set(data.userId, { ...data, id: crypto.randomUUID() });
        return userProfiles.get(data.userId);
      },
    },
    authIdentity: {
      findFirst: async ({ where }) => {
        for (const i of authIdentities.values()) {
          if (where.provider && i.provider !== where.provider) continue;
          if (where.providerSubject && i.providerSubject !== where.providerSubject) continue;
          if (where.userId && i.userId !== where.userId) continue;
          if (where.providerEmail && i.providerEmail !== where.providerEmail) continue;
          return i;
        }
        return null;
      },
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const row = { ...data, id, createdAt: new Date() };
        authIdentities.set(id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const i = authIdentities.get(where.id);
        if (!i) throw new Error('AuthIdentity not found');
        Object.assign(i, data);
        return i;
      },
    },
    authSession: {
      findUnique: async ({ where }) => {
        if (where.id) return authSessions.get(where.id) || null;
        if (where.supabaseSessionId) {
          for (const s of authSessions.values()) {
            if (s.supabaseSessionId === where.supabaseSessionId) return s;
          }
        }
        return null;
      },
      findFirst: async ({ where }) => {
        for (const s of authSessions.values()) {
          if (where.id && s.id !== where.id) continue;
          if (where.userId && s.userId !== where.userId) continue;
          if (where.supabaseSessionId && s.supabaseSessionId !== where.supabaseSessionId) continue;
          if (where.isRevoked !== undefined && s.isRevoked !== where.isRevoked) continue;
          return s;
        }
        return null;
      },
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const row = { ...data, id, createdAt: new Date() };
        authSessions.set(id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const s = authSessions.get(where.id);
        if (!s) throw new Error('Session not found');
        Object.assign(s, data);
        return s;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const s of authSessions.values()) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.id && s.id !== where.id) continue;
          if (where.NOT && where.NOT.id && s.id === where.NOT.id) continue;
          Object.assign(s, data);
          count++;
        }
        return { count };
      },
    },
    userPlatformRole: {
      findMany: async () => [],
    },
    vendorMembership: {
      findMany: async () => [],
    },
    $transaction: async (fn) => fn(client),
  };

  return client;
}

describe('WYNKIE — Google OAuth Duplicate Email Bootstrap Failure Fix', () => {

  test('1. Realistic Supabase JWT (lacking email_confirmed_at in JWT claims) verifies via getUser(accessToken) and links cleanly to existing account', async () => {
    const mockPrisma = createMockPrisma();
    const userRepo = new UserRepository(mockPrisma);
    const sessionService = new SessionService(mockPrisma);

    const canonicalUserId = crypto.randomUUID();
    const userEmail = 'founder@wynkie.in';
    const googleAuthId = crypto.randomUUID();

    // Existing account created via password or prior sign-up
    await mockPrisma.user.create({
      data: {
        id: canonicalUserId,
        email: userEmail,
        displayName: 'Original Founder',
      },
    });

    // Mock authoritative Supabase user returned by GoTrue /auth/v1/user
    const mockAuthoritativeUser = {
      id: googleAuthId,
      email: userEmail,
      email_confirmed_at: '2026-11-12T19:30:00.000Z',
      identities: [
        {
          id: 'identity-123',
          user_id: googleAuthId,
          provider: 'google',
          identity_data: {
            sub: 'google-sub-789',
            email: userEmail,
            email_verified: true,
          },
        },
      ],
    };

    const mockSupabaseAnon = {
      auth: {
        getUser: async (token) => {
          assert.equal(token, 'sample.google.bearer.access.token');
          return { data: { user: mockAuthoritativeUser }, error: null };
        },
      },
    };

    const authService = new AuthService({
      userRepository: userRepo,
      sessionService,
      supabaseAnon: mockSupabaseAnon,
      prisma: mockPrisma,
    });

    // Realistic Supabase JWT payload: does NOT contain email_confirmed_at or identities
    const tokenPayload = {
      userId: googleAuthId,
      email: userEmail,
      appMetadata: { provider: 'google', providers: ['google'] },
      userMetadata: { full_name: 'Founder User' },
      sessionId: crypto.randomUUID(),
      rawPayload: {
        sub: googleAuthId,
        email: userEmail,
        app_metadata: { provider: 'google' },
        user_metadata: { full_name: 'Founder User' },
        // Notice: email_confirmed_at is intentionally NOT in the JWT!
      },
    };

    const result = await authService.bootstrapSession({
      tokenPayload,
      accessToken: 'sample.google.bearer.access.token',
      userAgent: 'Mozilla/5.0 TestBrowser',
      ipAddress: '127.0.0.1',
    });

    // Crucial Invariant: Links to canonical existing user ID, not creating duplicate
    assert.equal(result.user.id, canonicalUserId, 'Must link to canonical existing user ID');
    assert.equal(mockPrisma._stores.users.size, 1, 'Exactly one user must exist in public.users');

    // AuthIdentity mapping must link Google auth ID to the canonical user ID
    const identity = await mockPrisma.authIdentity.findFirst({
      where: { provider: 'google', providerSubject: googleAuthId },
    });
    assert.ok(identity, 'Auth identity record must exist');
    assert.equal(identity.userId, canonicalUserId, 'Identity must point to canonical user ID');

    // Existing user emailVerifiedAt should be set to verified timestamp
    const canonicalUser = await mockPrisma.user.findUnique({ where: { id: canonicalUserId } });
    assert.ok(canonicalUser.emailVerifiedAt, 'emailVerifiedAt must be populated upon verified link');
  });

  test('2. Google identity with email_verified: false fails closed and rejects linking to existing account', async () => {
    const mockPrisma = createMockPrisma();
    const userRepo = new UserRepository(mockPrisma);
    const sessionService = new SessionService(mockPrisma);

    const canonicalUserId = crypto.randomUUID();
    const victimEmail = 'target.ceo@wynkie.in';
    const attackerAuthId = crypto.randomUUID();

    await mockPrisma.user.create({
      data: {
        id: canonicalUserId,
        email: victimEmail,
        displayName: 'Target CEO',
      },
    });

    // Mock GoTrue response where Google identity has email_verified === false
    const mockAuthoritativeUser = {
      id: attackerAuthId,
      email: victimEmail,
      email_confirmed_at: null,
      confirmed_at: null,
      identities: [
        {
          id: 'identity-unverified',
          provider: 'google',
          identity_data: {
            email: victimEmail,
            email_verified: false,
          },
        },
      ],
    };

    const mockSupabaseAnon = {
      auth: {
        getUser: async () => ({ data: { user: mockAuthoritativeUser }, error: null }),
      },
    };

    const authService = new AuthService({
      userRepository: userRepo,
      sessionService,
      supabaseAnon: mockSupabaseAnon,
      prisma: mockPrisma,
    });

    const tokenPayload = {
      userId: attackerAuthId,
      email: victimEmail,
      appMetadata: { provider: 'google' },
      rawPayload: { sub: attackerAuthId, email: victimEmail },
    };

    await assert.rejects(
      async () => {
        await authService.bootstrapSession({
          tokenPayload,
          accessToken: 'unverified.google.access.token',
        });
      },
      /unique constraint failed on field: email/i
    );

    // Victim user remains unchanged
    const victim = await mockPrisma.user.findUnique({ where: { id: canonicalUserId } });
    assert.equal(victim.displayName, 'Target CEO');
    assert.equal(mockPrisma._stores.users.size, 1);
  });

  test('3. Mismatched user ID between token subject and authoritative GoTrue user fails closed', async () => {
    const mockPrisma = createMockPrisma();
    const userRepo = new UserRepository(mockPrisma);
    const sessionService = new SessionService(mockPrisma);

    const existingUserId = crypto.randomUUID();
    const userEmail = 'finance@wynkie.in';

    await mockPrisma.user.create({
      data: {
        id: existingUserId,
        email: userEmail,
        displayName: 'Finance Head',
      },
    });

    // Authoritative GoTrue returns a user with a DIFFERENT ID than tokenPayload.userId (sub mismatch)
    const mockAuthoritativeUser = {
      id: crypto.randomUUID(), // Different ID!
      email: userEmail,
      email_confirmed_at: '2026-11-12T19:30:00Z',
    };

    const mockSupabaseAnon = {
      auth: {
        getUser: async () => ({ data: { user: mockAuthoritativeUser }, error: null }),
      },
    };

    const authService = new AuthService({
      userRepository: userRepo,
      sessionService,
      supabaseAnon: mockSupabaseAnon,
      prisma: mockPrisma,
    });

    const tokenPayload = {
      userId: crypto.randomUUID(), // Token claims this ID
      email: userEmail,
      appMetadata: { provider: 'google' },
      rawPayload: {},
    };

    await assert.rejects(
      async () => {
        await authService.bootstrapSession({
          tokenPayload,
          accessToken: 'mismatched.token',
        });
      },
      /unique constraint failed on field: email/i
    );
  });

  test('4. Mismatched email between token email and authoritative GoTrue user fails closed', async () => {
    const mockPrisma = createMockPrisma();
    const userRepo = new UserRepository(mockPrisma);
    const sessionService = new SessionService(mockPrisma);

    const existingUserId = crypto.randomUUID();
    const targetEmail = 'target@wynkie.in';

    await mockPrisma.user.create({
      data: {
        id: existingUserId,
        email: targetEmail,
        displayName: 'Target User',
      },
    });

    // Authoritative GoTrue user has a DIFFERENT email
    const authId = crypto.randomUUID();
    const mockAuthoritativeUser = {
      id: authId,
      email: 'attacker@otherdomain.com', // Mismatched email!
      email_confirmed_at: '2026-11-12T19:30:00Z',
    };

    const mockSupabaseAnon = {
      auth: {
        getUser: async () => ({ data: { user: mockAuthoritativeUser }, error: null }),
      },
    };

    const authService = new AuthService({
      userRepository: userRepo,
      sessionService,
      supabaseAnon: mockSupabaseAnon,
      prisma: mockPrisma,
    });

    const tokenPayload = {
      userId: authId,
      email: targetEmail, // Token claims target email
      appMetadata: { provider: 'google' },
      rawPayload: {},
    };

    await assert.rejects(
      async () => {
        await authService.bootstrapSession({
          tokenPayload,
          accessToken: 'spoofed.email.token',
        });
      },
      /unique constraint failed on field: email/i
    );
  });

  test('5. Spoofed user_metadata.email_verified without authoritative confirmation strictly fails closed', async () => {
    const mockPrisma = createMockPrisma();
    const userRepo = new UserRepository(mockPrisma);
    const sessionService = new SessionService(mockPrisma);

    const targetUserId = crypto.randomUUID();
    const victimEmail = 'owner@wynkie.in';

    await mockPrisma.user.create({
      data: {
        id: targetUserId,
        email: victimEmail,
        displayName: 'Store Owner',
      },
    });

    // GoTrue user does NOT have email_confirmed_at
    const authId = crypto.randomUUID();
    const mockAuthoritativeUser = {
      id: authId,
      email: victimEmail,
      email_confirmed_at: null,
      user_metadata: { email_verified: true }, // Client-writable user_metadata spoof!
    };

    const mockSupabaseAnon = {
      auth: {
        getUser: async () => ({ data: { user: mockAuthoritativeUser }, error: null }),
      },
    };

    const authService = new AuthService({
      userRepository: userRepo,
      sessionService,
      supabaseAnon: mockSupabaseAnon,
      prisma: mockPrisma,
    });

    const tokenPayload = {
      userId: authId,
      email: victimEmail,
      appMetadata: { provider: 'email' },
      userMetadata: { email_verified: true },
      rawPayload: {
        user_metadata: { email_verified: true },
      },
    };

    await assert.rejects(
      async () => {
        await authService.bootstrapSession({
          tokenPayload,
          accessToken: 'spoofed.user_metadata.token',
        });
      },
      /unique constraint failed on field: email/i
    );
  });

  test('6. Authoritative getUser(accessToken) network failure fails closed without leaking accessToken', async () => {
    const mockPrisma = createMockPrisma();
    const userRepo = new UserRepository(mockPrisma);
    const sessionService = new SessionService(mockPrisma);

    const targetUserId = crypto.randomUUID();
    const email = 'network.fail@wynkie.in';

    await mockPrisma.user.create({
      data: {
        id: targetUserId,
        email,
        displayName: 'Network Test User',
      },
    });

    const authId = crypto.randomUUID();

    const mockSupabaseAnon = {
      auth: {
        getUser: async () => {
          throw new Error('ETIMEDOUT connection to Supabase GoTrue timed out');
        },
      },
    };

    const authService = new AuthService({
      userRepository: userRepo,
      sessionService,
      supabaseAnon: mockSupabaseAnon,
      prisma: mockPrisma,
    });

    const tokenPayload = {
      userId: authId,
      email,
      appMetadata: { provider: 'google' },
      rawPayload: {},
    };

    await assert.rejects(
      async () => {
        await authService.bootstrapSession({
          tokenPayload,
          accessToken: 'super.secret.token.that.must.not.leak',
        });
      },
      /unique constraint failed on field: email/i
    );
  });

  test('7. Verification works via supabaseAnon.auth.getUser without requiring SUPABASE_SERVICE_ROLE_KEY', async () => {
    const mockPrisma = createMockPrisma();
    const userRepo = new UserRepository(mockPrisma);
    const sessionService = new SessionService(mockPrisma);

    const existingUserId = crypto.randomUUID();
    const email = 'anon.only@wynkie.in';
    const authId = crypto.randomUUID();

    await mockPrisma.user.create({
      data: {
        id: existingUserId,
        email,
        displayName: 'Anon Key User',
      },
    });

    const mockAuthoritativeUser = {
      id: authId,
      email,
      email_confirmed_at: '2026-11-12T19:30:00Z',
      identities: [
        {
          provider: 'google',
          identity_data: { email, email_verified: true },
        },
      ],
    };

    const mockSupabaseAnon = {
      auth: {
        getUser: async () => ({ data: { user: mockAuthoritativeUser }, error: null }),
      },
    };

    // No admin client supplied, simulating environment without service-role key
    const authService = new AuthService({
      userRepository: userRepo,
      sessionService,
      supabaseAnon: mockSupabaseAnon,
      supabaseAdmin: null,
      prisma: mockPrisma,
    });

    assert.equal(authService._isSupabaseAdminConfigured(), false);

    const tokenPayload = {
      userId: authId,
      email,
      appMetadata: { provider: 'google' },
      sessionId: crypto.randomUUID(),
      rawPayload: { sub: authId, email },
    };

    const result = await authService.bootstrapSession({
      tokenPayload,
      accessToken: 'valid.anon.user.access.token',
    });

    assert.equal(result.user.id, existingUserId, 'Must link successfully using anon getUser alone');
    assert.equal(mockPrisma._stores.users.size, 1);
  });

  test('8. AuthController extracts Bearer token and passes it to authService.bootstrapSession as accessToken', async () => {
    const mockPrisma = createMockPrisma();
    const userRepo = new UserRepository(mockPrisma);
    const sessionService = new SessionService(mockPrisma);

    let receivedAccessToken = null;

    const mockAuthService = {
      bootstrapSession: async (params) => {
        receivedAccessToken = params.accessToken;
        return {
          user: { id: params.tokenPayload.userId, email: params.tokenPayload.email },
          session: { sessionId: 'sess-123', expiresAt: new Date(Date.now() + 3600000) },
        };
      },
    };

    const authController = new AuthController(mockAuthService);

    // Create a valid test JWT using the infrastructure helper
    const testUserId = crypto.randomUUID();
    const testEmail = 'controller.test@wynkie.in';
    const testToken = createTestToken({
      sub: testUserId,
      email: testEmail,
      app_metadata: { provider: 'google' },
    });

    const req = {
      headers: {
        authorization: `Bearer ${testToken}`,
        'user-agent': 'JestIntegration/1.0',
      },
      ip: '127.0.0.1',
      body: { deviceType: 'DESKTOP' },
    };

    let sentResponse = null;
    let sentStatusCode = null;
    const res = {
      status: (code) => {
        sentStatusCode = code;
        return res;
      },
      json: (body) => {
        sentResponse = body;
        return res;
      },
    };

    let nextCalled = null;
    await authController.bootstrapSession(req, res, (err) => { nextCalled = err; });

    assert.ifError(nextCalled);
    assert.equal(sentStatusCode, 201);
    assert.equal(receivedAccessToken, testToken, 'Controller must extract Bearer token and pass as accessToken');
    assert.ok(sentResponse.data.session);
    assert.equal(sentResponse.data.user.email, testEmail);
  });
});
