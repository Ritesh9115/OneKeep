// =========================================================================
// ONE KEEP — Phase 0 & Phase 1 Performance & Security Regression Suite
// Verifies Server-Timing sanitization, 1-query RBAC CTE parity,
// debounced AuthSession lastActivityAt updates, and zero duplicate hydration.
// =========================================================================

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const http = require('http');
const { PassThrough } = require('stream');
const express = require('express');

const UserRepository = require('../src/repositories/UserRepository');
const SessionService = require('../src/modules/auth/session.service');
const AuthService = require('../src/modules/auth/auth.service');
const AuthController = require('../src/modules/auth/auth.controller');
const { serverTimingMiddleware } = require('../src/middleware/timing/serverTiming');

describe('Phase 0 & Phase 1 — Auth/RBAC Consolidation & Server-Timing', () => {
  test('1. Consolidated $queryRaw path in UserRepository produces exact parity with ORM path in 1 query', async () => {
    const userId = crypto.randomUUID();
    const roleId = crypto.randomUUID();
    const vendorId = crypto.randomUUID();
    const branchId = crypto.randomUUID();
    const vendorRoleId = crypto.randomUUID();
    const now = new Date();

    const ormUserRecord = {
      id: userId,
      phoneNumber: '+919999999999',
      phoneVerifiedAt: now,
      email: 'vendor.owner@wynkie.in',
      emailVerifiedAt: now,
      displayName: 'Store Owner',
      avatarMediaId: null,
      isActive: true,
      isSuspended: false,
      suspensionReason: null,
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
      userProfile: {
        id: crypto.randomUUID(),
        userId,
        preferredLanguage: 'en',
        marketingOptIn: false,
        notificationEmail: true,
        notificationSms: true,
        notificationPush: true,
        isPrivate: false,
        metadata: { username: 'store_owner', fullName: 'Store Owner', bio: 'Fresh goods' },
        createdAt: now,
        updatedAt: now,
      },
      avatarMedia: null,
      platformRoles: [
        {
          id: crypto.randomUUID(),
          userId,
          roleId,
          districtJurisdictionCode: 'IN-UP-GBN',
          district: { districtCode: 'IN-UP-GBN', name: 'Noida' },
          role: {
            id: roleId,
            roleCode: 'VENDOR_OWNER',
            isActive: true,
            permissions: [
              { permission: { permissionKey: 'order:read', isActive: true } },
              { permission: { permissionKey: 'deprecated:perm', isActive: false } },
            ],
          },
        },
      ],
      vendorMemberships: [
        {
          id: crypto.randomUUID(),
          userId,
          vendorId,
          vendorRoleId,
          status: 'ACTIVE',
          isAllBranches: false,
          vendor: {
            id: vendorId,
            slug: 'fresh-mart',
            tradeName: 'Fresh Mart',
            legalName: 'Fresh Mart Pvt Ltd',
            status: 'ACTIVE',
            verificationStatus: 'VERIFIED',
            isVerified: true,
          },
          vendorRole: {
            id: vendorRoleId,
            roleCode: 'BRANCH_MANAGER',
            isActive: true,
            permissions: [{ permission: { permissionKey: 'inventory:adjust', isActive: true } }],
          },
          branchScopes: [{ id: crypto.randomUUID(), branchId, isActive: true }],
        },
      ],
    };

    let rawCallCount = 0;
    const rawMockPrisma = {
      $queryRaw: async () => {
        rawCallCount += 1;
        return [
          {
            id: ormUserRecord.id,
            phoneNumber: ormUserRecord.phoneNumber,
            phoneVerifiedAt: ormUserRecord.phoneVerifiedAt,
            email: ormUserRecord.email,
            emailVerifiedAt: ormUserRecord.emailVerifiedAt,
            displayName: ormUserRecord.displayName,
            avatarMediaId: ormUserRecord.avatarMediaId,
            isActive: ormUserRecord.isActive,
            isSuspended: ormUserRecord.isSuspended,
            suspensionReason: ormUserRecord.suspensionReason,
            lastLoginAt: ormUserRecord.lastLoginAt,
            createdAt: ormUserRecord.createdAt,
            updatedAt: ormUserRecord.updatedAt,
            userProfile: ormUserRecord.userProfile,
            avatarMedia: null,
            platform_roles_json: ormUserRecord.platformRoles,
            vendor_memberships_json: ormUserRecord.vendorMemberships,
          },
        ];
      },
    };

    const ormMockPrisma = {
      user: {
        findUnique: async () => ormUserRecord,
      },
    };

    const rawRepo = new UserRepository(rawMockPrisma);
    const ormRepo = new UserRepository(ormMockPrisma);

    const rawContext = await rawRepo.findUserWithRolesAndPermissions(userId);
    const ormContext = await ormRepo.findUserWithRolesAndPermissions(userId);

    assert.equal(rawCallCount, 1, 'Consolidated path must execute exactly 1 $queryRaw query');
    assert.deepEqual(rawContext.platformRoles, ormContext.platformRoles);
    assert.deepEqual(rawContext.permissions, ormContext.permissions);
    assert.equal(rawContext.districtJurisdictionCode, ormContext.districtJurisdictionCode);
    assert.deepEqual(rawContext.vendorScopes, ormContext.vendorScopes);
    assert.equal(rawContext.isActive, ormContext.isActive);
    assert.equal(rawContext.isSuspended, ormContext.isSuspended);
    assert.equal(rawContext.user.username, ormContext.user.username);
    assert.equal(rawContext.user.bio, ormContext.user.bio);
  });

  test('2. SessionService debounces lastActivityAt writes (<5m skipped, >=5m updated) while strictly enforcing revocation/expiry', async () => {
    let updateCalls = 0;
    const now = new Date();
    const twoMinutesAgo = new Date(now.getTime() - 2 * 60 * 1000);
    const tenMinutesAgo = new Date(now.getTime() - 10 * 60 * 1000);
    const future = new Date(now.getTime() + 86400000);

    const sessionRow = {
      id: crypto.randomUUID(),
      userId: crypto.randomUUID(),
      supabaseSessionId: 'supa-sid-debounce-1',
      deviceType: 'WEB',
      deviceLabel: 'Chrome',
      isRevoked: false,
      expiresAt: future,
      lastActivityAt: twoMinutesAgo,
    };

    const mockPrisma = {
      authSession: {
        findFirst: async () => ({ ...sessionRow }),
        findUnique: async () => ({ ...sessionRow }),
        update: async () => {
          updateCalls += 1;
          return { ...sessionRow };
        },
      },
    };

    const sessionService = new SessionService(mockPrisma);

    // 1. Fresh activity (< 5 min ago): MUST NOT emit DB write
    await sessionService.findOrCreateByProviderSession({
      userId: sessionRow.userId,
      providerSessionId: sessionRow.supabaseSessionId,
      deviceType: 'WEB',
      deviceLabel: 'Chrome',
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(updateCalls, 0, 'Recent session read (<5m) must skip lastActivityAt UPDATE');

    // 2. Stale activity (>= 5 min ago): MUST emit debounced UPDATE
    sessionRow.lastActivityAt = tenMinutesAgo;
    await sessionService.findOrCreateByProviderSession({
      userId: sessionRow.userId,
      providerSessionId: sessionRow.supabaseSessionId,
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(updateCalls, 1, 'Stale session read (>=5m) must trigger debounced UPDATE');

    // 3. Revoked session MUST still fail immediately regardless of debounce window
    sessionRow.isRevoked = true;
    sessionRow.lastActivityAt = now;
    await assert.rejects(
      () => sessionService.findOrCreateByProviderSession({
        userId: sessionRow.userId,
        providerSessionId: sessionRow.supabaseSessionId,
      }),
      /Session has been revoked/i
    );

    // 4. Expired session MUST still fail immediately
    sessionRow.isRevoked = false;
    sessionRow.expiresAt = new Date(now.getTime() - 1000);
    await assert.rejects(
      () => sessionService.findOrCreateByProviderSession({
        userId: sessionRow.userId,
        providerSessionId: sessionRow.supabaseSessionId,
      }),
      /Session has expired/i
    );
  });

  test('3. AuthController.getMe and AuthService eliminate duplicate findUserWithRolesAndPermissions calls', async () => {
    const userId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    let rbacLookupCalls = 0;

    const fakeContext = {
      user: {
        id: userId,
        email: 'customer@wynkie.in',
        phoneNumber: null,
        displayName: 'Customer',
        fullName: 'Customer',
        username: 'customer',
        bio: '',
        location: '',
        avatarMediaId: null,
        avatarUrl: null,
        isPrivate: false,
        hideWynksProductSuggestions: false,
        userProfile: null,
        lastLoginAt: new Date(),
        isActive: true,
        isSuspended: false,
      },
      platformRoles: ['CUSTOMER'],
      permissions: ['order:create'],
      districtJurisdictionCode: null,
      vendorScopes: [],
      isActive: true,
      isSuspended: false,
    };

    const mockUserRepo = {
      prisma: {},
      findUserWithRolesAndPermissions: async () => {
        rbacLookupCalls += 1;
        return fakeContext;
      },
      bootstrapUserFromAuth: async () => fakeContext.user,
    };

    const mockSessionService = {
      createSession: async () => ({
        sessionId,
        sessionToken: 'supa-sid',
        expiresAt: new Date(Date.now() + 86400000),
      }),
      validateSession: async () => ({
        id: sessionId,
        userId,
        expiresAt: new Date(Date.now() + 86400000),
        isRevoked: false,
      }),
    };

    const mockAnon = {
      auth: {
        getUser: async () => ({
          data: { user: { id: userId, email: 'customer@wynkie.in', email_confirmed_at: new Date().toISOString() } },
          error: null,
        }),
        refreshSession: async () => ({
          data: { session: { access_token: 'new-at', refresh_token: 'new-rt' } },
          error: null,
        }),
      },
    };

    const authService = new AuthService({
      userRepository: mockUserRepo,
      sessionService: mockSessionService,
      supabaseAnon: mockAnon,
      prisma: {},
    });
    const controller = new AuthController(authService);

    // A. getMe with req.auth populated performs ZERO additional RBAC queries
    let jsonPayload = null;
    const req = {
      auth: {
        userId,
        user: fakeContext.user,
        roles: fakeContext.platformRoles,
        permissions: fakeContext.permissions,
        districtCode: null,
        vendorScopes: [],
        sessionId,
      },
    };
    const res = {
      status() { return this; },
      json(payload) { jsonPayload = payload; return this; },
    };
    await controller.getMe(req, res, (err) => { throw err; });
    assert.equal(rbacLookupCalls, 0, 'getMe controller must reuse req.auth with 0 extra DB queries');
    assert.equal(jsonPayload.data.id, userId);
    assert.deepEqual(jsonPayload.data.roles, ['CUSTOMER']);

    // B. bootstrapSession performs exactly 1 RBAC query (down from 2)
    await authService.bootstrapSession({
      tokenPayload: {
        userId,
        email: 'customer@wynkie.in',
        sessionId: 'supa-sid',
        rawPayload: { email_confirmed_at: new Date().toISOString() },
      },
      accessToken: 'at',
    });
    assert.equal(rbacLookupCalls, 1, 'bootstrapSession must call findUserWithRolesAndPermissions exactly once');

    // C. refreshSession performs exactly 1 RBAC query (down from 2)
    await authService.refreshSession({ sessionId, userId, refreshToken: 'rt-1' });
    assert.equal(rbacLookupCalls, 2, 'refreshSession must call findUserWithRolesAndPermissions exactly once');
  });

  test('4. serverTimingMiddleware emits sanitized Server-Timing header without PII or SQL text', async () => {
    const app = express();
    app.use(serverTimingMiddleware);
    app.get('/test-timing', (req, res) => {
      res.status(200).json({ ok: true });
    });

    const prevFlag = process.env.ENABLE_SERVER_TIMING;
    process.env.ENABLE_SERVER_TIMING = 'true';

    try {
      const result = await new Promise((resolve) => {
        const reqSocket = new PassThrough();
        const req = new http.IncomingMessage(reqSocket);
        req.method = 'GET';
        req.url = '/test-timing';
        req.headers = { host: 'localhost' };

        const resSocket = new PassThrough();
        const res = new http.ServerResponse(req);
        res.assignSocket(resSocket);

        res.on('finish', () => {
          resolve({ status: res.statusCode, header: res.getHeader('Server-Timing') });
        });
        app.handle(req, res);
      });

      assert.equal(result.status, 200);
      assert.ok(result.header, 'Server-Timing header should be present');
      assert.match(result.header, /auth;dur=/);
      assert.match(result.header, /db;dur=.*;desc="q=\d+"/);
      assert.match(result.header, /total;dur=/);
      assert.doesNotMatch(result.header, /SELECT|FROM|@|password|token/i);
    } finally {
      if (prevFlag === undefined) delete process.env.ENABLE_SERVER_TIMING;
      else process.env.ENABLE_SERVER_TIMING = prevFlag;
    }
  });

  test('5. Consolidated JSONB avatarMedia.fileSizeBytes (>32-bit) and ORM BigInt resolve cleanly and serialize via JSON.stringify', async () => {
    const userId = crypto.randomUUID();
    const mediaId = crypto.randomUUID();
    const isoNow = new Date().toISOString();

    const jsonbAvatar = {
      id: mediaId,
      vendorId: null,
      uploadedByUserId: userId,
      s3Bucket: 'wynkie-media',
      s3Key: 'avatars/test-avatar.webp',
      originalFileName: 'avatar.webp',
      mimeType: 'image/webp',
      fileSizeBytes: 9876543210, // > 32-bit number decoded from PostgreSQL JSONB
      contentSha256: null,
      perceptualHash: null,
      width: 512,
      height: 512,
      moderationStatus: 'APPROVED',
      moderationNotes: null,
      createdAt: isoNow,
      updatedAt: isoNow,
    };

    const ormAvatar = {
      ...jsonbAvatar,
      fileSizeBytes: BigInt(9876543210),
      createdAt: new Date(isoNow),
      updatedAt: new Date(isoNow),
    };

    const rawPrisma = {
      $connect: async () => {},
      $queryRaw: async () => [
        {
          id: userId,
          email: 'avatar@wynkie.in',
          displayName: 'Avatar User',
          avatarMediaId: mediaId,
          isActive: true,
          isSuspended: false,
          userProfile: { isPrivate: false, metadata: {} },
          avatarMedia: jsonbAvatar,
          platform_roles_json: [],
          vendor_memberships_json: [],
        },
      ],
    };

    // Partial mock with both $queryRaw and user.findUnique (without $connect) preserves ORM fallback
    let ormFindUniqueCalls = 0;
    const partialDoublePrisma = {
      $queryRaw: async () => {
        throw new Error('Must NOT execute raw CTE on partial mock double without $connect');
      },
      user: {
        findUnique: async () => {
          ormFindUniqueCalls += 1;
          return {
            id: userId,
            email: 'avatar@wynkie.in',
            displayName: 'Avatar User',
            avatarMediaId: mediaId,
            isActive: true,
            isSuspended: false,
            userProfile: { isPrivate: false, metadata: {} },
            avatarMedia: ormAvatar,
            platformRoles: [],
            vendorMemberships: [],
          };
        },
      },
    };

    const rawRepo = new UserRepository(rawPrisma);
    const ormRepo = new UserRepository(partialDoublePrisma);

    const rawCtx = await rawRepo.findUserWithRolesAndPermissions(userId);
    const ormCtx = await ormRepo.findUserWithRolesAndPermissions(userId);

    assert.equal(ormFindUniqueCalls, 1);
    assert.equal(rawCtx.user.avatarUrl, ormCtx.user.avatarUrl);
    assert.ok(rawCtx.user.avatarUrl.includes('avatars/test-avatar.webp'));
    assert.equal(typeof rawCtx.user.avatarMedia.fileSizeBytes, 'number');

    const authService = new AuthService({ userRepository: rawRepo });
    const apiProfileFromRaw = authService.formatUserProfileFromContext(rawCtx, 'sess-1');
    const apiProfileFromOrm = authService.formatUserProfileFromContext(ormCtx, 'sess-2');

    // API JSON serialization must succeed for both paths without BigInt TypeError
    assert.doesNotThrow(() => JSON.stringify(apiProfileFromRaw));
    assert.doesNotThrow(() => JSON.stringify(apiProfileFromOrm));
    assert.equal(apiProfileFromRaw.avatarMediaId, mediaId);
    assert.equal(apiProfileFromRaw.avatarUrl, apiProfileFromOrm.avatarUrl);
    assert.equal(apiProfileFromOrm.avatarMedia, undefined);
  });
});
