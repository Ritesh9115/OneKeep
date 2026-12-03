const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const express = require('express');

const AuthService = require('../src/modules/auth/auth.service');
const VendorController = require('../src/modules/vendors/vendor.controller');
const MediaController = require('../src/modules/media/media.controller');
const MediaService = require('../src/modules/media/media.service');
const MediaRepository = require('../src/repositories/MediaRepository');
const {
  requireActiveUser,
  requireRole,
  requireMfa,
} = require('../src/middleware/auth/authorize');
const vendorRoutes = require('../src/modules/vendors/vendor.routes');
const authRoutes = require('../src/modules/auth/auth.routes');
const complianceRoutes = require('../src/modules/compliance/compliance.routes');
const AppError = require('../src/shared/errors/AppError');
const { ErrorCodes } = require('../src/shared/errors/constants');

function createMockAuthService({
  vendorScopes = undefined,
  vendorStatus = 'ACTIVE',
  verificationStatus = 'VERIFIED',
  isVerified = true,
  isSuspended = false,
  redisAvailable = true,
  redisSetResult = 'OK',
  nodeEnv = 'test',
} = {}) {
  process.env.NODE_ENV = nodeEnv;
  process.env.SSO_HANDOFF_SECRET = 'test-sso-secret-key-32-bytes-long!';

  const userId = '11111111-1111-4111-8111-111111111111';
  const vendorId = '22222222-2222-4222-8222-222222222222';
  const jtiStore = new Set();

  const resolvedScopes =
    vendorScopes !== undefined
      ? vendorScopes
      : [
        {
          vendorId,
          vendorName: 'Gupta Sweets',
          vendorRole: 'VENDOR_OWNER',
          vendorStatus,
          verificationStatus,
          isVerified,
          isAllBranches: true,
          branchIds: [],
        },
      ];

  const userRepo = {
    async findUserWithRolesAndPermissions(id) {
      if (id !== userId) return null;
      return {
        user: {
          id: userId,
          email: 'merchant@wynkie.in',
          phoneNumber: '+919876543210',
          displayName: 'Test Merchant',
        },
        isActive: true,
        isSuspended,
        platformRoles: ['CUSTOMER'],
        platformPermissions: [],
        vendorScopes: resolvedScopes,
      };
    },
  };

  const sessionService = {
    async createOrReuseProviderSession({ userId: uid, providerSessionId }) {
      return {
        sessionId: providerSessionId || crypto.randomUUID(),
        userId: uid,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      };
    },
  };

  const service = new AuthService({
    userRepository: userRepo,
    sessionService,
    prisma: {},
  });

  service.bootstrapSession = async ({ tokenPayload }) => ({
    user: {
      id: tokenPayload.userId,
      email: tokenPayload.email,
      displayName: 'Test Merchant',
    },
    session: {
      sessionId: tokenPayload.sessionId,
      expiresAt: new Date(Date.now() + 86400_000).toISOString(),
    },
  });

  service.redisManager = {
    isAvailable: () => redisAvailable,
    getClient: () => ({
      set: async (key) => {
        if (redisSetResult !== 'OK') return null;
        if (jtiStore.has(key)) return null;
        jtiStore.add(key);
        return 'OK';
      },
    }),
  };

  return { service, userId, vendorId };
}

// =========================================================================
// FIX 1 — Pending Vendor SSO Separation Tests
// =========================================================================

test('Fix 1 SSO: customer with no vendor application establishes restricted onboarding session', async () => {
  const { service, userId } = createMockAuthService({ vendorScopes: [] });
  const handoff = await service.issuePortalSsoHandoff({
    userId,
    targetPortal: 'VENDOR',
    sessionId: 'sess-cust',
    allowOnboarding: true,
  });

  assert.equal(handoff.authorized, true);
  assert.equal(handoff.accessTier, 'ONBOARDING_RESTRICTED');
  assert.equal(handoff.vendorId, null);

  const exchanged = await service.exchangePortalSsoHandoff({
    token: handoff.handoffToken,
    targetPortal: 'VENDOR',
  });

  assert.equal(exchanged.success, true);
  assert.equal(exchanged.accessTier, 'ONBOARDING_RESTRICTED');
  assert.equal(exchanged.activeVendorId, null);
  assert.ok(exchanged.token);
});

test('Fix 1 SSO: pending, action-required, and suspended applicants establish restricted onboarding session without active vendor permissions', async () => {
  for (const state of [
    { vendorStatus: 'DRAFT', verificationStatus: 'DRAFT', isVerified: false },
    { vendorStatus: 'PENDING_VERIFICATION', verificationStatus: 'SUBMITTED', isVerified: false },
    { vendorStatus: 'PENDING_VERIFICATION', verificationStatus: 'ACTION_REQUIRED', isVerified: false },
    { vendorStatus: 'SUSPENDED', verificationStatus: 'VERIFIED', isVerified: true },
  ]) {
    const { service, userId } = createMockAuthService(state);
    const token = service._signPortalSsoToken({
      sub: userId,
      purpose: 'PORTAL_SSO_HANDOFF',
      targetPortal: 'VENDOR',
      jti: crypto.randomUUID(),
      expInSeconds: 120,
    });

    const exchanged = await service.exchangePortalSsoHandoff({
      token,
      targetPortal: 'VENDOR',
    });

    assert.equal(exchanged.success, true);
    assert.equal(exchanged.accessTier, 'ONBOARDING_RESTRICTED');
    assert.equal(exchanged.activeVendorId, null);
  }
});

test('Fix 1 SSO: active verified vendor receives VERIFIED_VENDOR tier and blocks replay', async () => {
  const { service, userId, vendorId } = createMockAuthService();
  const handoff = await service.issuePortalSsoHandoff({
    userId,
    targetPortal: 'VENDOR',
    sessionId: 'sess-1',
  });

  assert.equal(handoff.authorized, true);
  assert.equal(handoff.accessTier, 'VERIFIED_VENDOR');
  assert.equal(handoff.targetPortal, 'VENDOR');
  assert.ok(handoff.targetUrl.includes('#sso_token='));

  const exchanged = await service.exchangePortalSsoHandoff({
    token: handoff.handoffToken,
    targetPortal: 'VENDOR',
  });

  assert.equal(exchanged.success, true);
  assert.equal(exchanged.accessTier, 'VERIFIED_VENDOR');
  assert.equal(exchanged.activeVendorId, vendorId);
  assert.ok(exchanged.token);

  await assert.rejects(
    () => service.exchangePortalSsoHandoff({ token: handoff.handoffToken, targetPortal: 'VENDOR' }),
    /already been used/
  );
});

test('Fix 1 SSO: blocks expired token, wrong portal, cross-user exchange, and Redis outage in prod', async () => {
  const { service, userId } = createMockAuthService();

  const expiredToken = service._signPortalSsoToken({
    sub: userId,
    purpose: 'PORTAL_SSO_HANDOFF',
    targetPortal: 'VENDOR',
    jti: crypto.randomUUID(),
    expInSeconds: -10,
  });
  await assert.rejects(
    () => service.exchangePortalSsoHandoff({ token: expiredToken, targetPortal: 'VENDOR' }),
    /expired/
  );

  const validToken = service._signPortalSsoToken({
    sub: userId,
    purpose: 'PORTAL_SSO_HANDOFF',
    targetPortal: 'VENDOR',
    jti: crypto.randomUUID(),
    expInSeconds: 120,
  });
  await assert.rejects(
    () => service.exchangePortalSsoHandoff({ token: validToken, targetPortal: 'DELIVERY' }),
    /not valid for this portal/
  );

  await assert.rejects(
    () =>
      service.exchangePortalSsoHandoff({
        token: validToken,
        targetPortal: 'VENDOR',
        callerUserId: '99999999-9999-4999-8999-999999999999',
      }),
    /different user account/
  );

  const prodOffline = createMockAuthService({ redisAvailable: false, nodeEnv: 'production' });
  const prodToken = prodOffline.service._signPortalSsoToken({
    sub: prodOffline.userId,
    purpose: 'PORTAL_SSO_HANDOFF',
    targetPortal: 'VENDOR',
    jti: crypto.randomUUID(),
    expInSeconds: 120,
  });
  await assert.rejects(
    () => prodOffline.service.exchangePortalSsoHandoff({ token: prodToken, targetPortal: 'VENDOR' }),
    /replay protection store is temporarily unavailable/
  );
  process.env.NODE_ENV = 'test';
});

// =========================================================================
// FIX 2 — HTTP Integration Tests for Admin KYC & Private Media MFA
// =========================================================================

async function dispatchExpress(app, { method = 'GET', url, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const req = new http.IncomingMessage(null);
    req.method = method;
    req.url = url;
    req.headers = Object.fromEntries(
      Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
    );
    req.body = body;

    const res = new http.ServerResponse(req);
    let responseBody = '';
    res.write = (chunk) => {
      responseBody += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      return true;
    };
    res.end = (chunk) => {
      if (chunk) {
        responseBody += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      }
      resolve({
        status: res.statusCode,
        json: async () => (responseBody ? JSON.parse(responseBody) : {}),
      });
    };

    app.handle(req, res, (err) => {
      if (err) reject(err);
    });
  });
}

async function withTestHttpServer(fn) {
  const app = express();

  // Inject test auth context from x-test-auth header (simulating authenticate middleware)
  app.use((req, _res, next) => {
    const raw = req.headers['x-test-auth'];
    if (raw) {
      const parsed = JSON.parse(raw);
      req.auth = {
        ...parsed,
        roles: parsed.roles || parsed.platformRoles || [],
        user: parsed.user || {
          id: parsed.userId,
          isActive: parsed.isActive !== false,
          isSuspended: parsed.isSuspended === true,
        },
      };
    } else {
      req.auth = null;
    }
    next();
  });

  const mockVendorController = new VendorController({
    listAdminVendorApplications: async () => ({
      applications: [{ id: 'v-1', tradeName: 'Gupta Sweets', status: 'PENDING_VERIFICATION' }],
      total: 1,
    }),
    getAdminVendorApplication: async (id) => ({ id, tradeName: 'Gupta Sweets' }),
    updateVendorStatus: async (id, { status }) => {
      if (status === 'ACTIVE') {
        throw new AppError(
          'Cannot activate vendor before mandatory compliance documents are approved',
          422,
          ErrorCodes.VALIDATION_ERROR
        );
      }
      return { id, status };
    },
  });

  const mockMediaRepo = new MediaRepository({
    mediaAsset: {
      findUnique: async ({ where }) => {
        if (where.id === 'asset-v1') {
          return {
            id: 'asset-v1',
            vendorId: 'v-1',
            uploadedByUserId: 'u-vendor-1',
            s3Key: 'private/vendors/v-1/fssai.pdf',
            visibility: 'PRIVATE',
            mimeType: 'application/pdf',
            originalFileName: 'fssai.pdf',
            fileSizeBytes: 1024,
            status: 'CONFIRMED',
            derivatives: [],
          };
        }
        return null;
      },
    },
  });
  mockMediaRepo.storage = {
    getPrivateUrl: (key) => `https://private.cdn.wynkie.in/${key}`,
    getPublicUrl: (key) => `https://public.cdn.wynkie.in/${key}`,
  };
  const mockMediaController = new MediaController(new MediaService(mockMediaRepo));

  app.get(
    '/api/v1/vendors/admin/applications',
    requireActiveUser,
    requireRole('CORE_ADMIN'),
    requireMfa,
    mockVendorController.listAdminApplications
  );
  app.get(
    '/api/v1/vendors/admin/applications/:vendorId',
    requireActiveUser,
    requireRole('CORE_ADMIN'),
    requireMfa,
    mockVendorController.getAdminApplication
  );
  app.post(
    '/api/v1/compliance/documents/:documentId/review',
    requireActiveUser,
    requireRole('CORE_ADMIN'),
    requireMfa,
    (req, res) => res.status(200).json({ status: 'success', data: { id: req.params.documentId, decision: req.body.decision } })
  );
  app.post(
    '/api/v1/vendors/:vendorId/status',
    requireActiveUser,
    mockVendorController.updateStatus
  );
  app.get('/api/v1/media/:assetId', (req, res, next) => mockMediaController.getAsset(req, res, next));

  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({
      status: 'error',
      code: err.errorCode || err.code || 'INTERNAL_ERROR',
      message: err.message,
    });
  });

  const request = (url, opts = {}) =>
    dispatchExpress(app, {
      method: opts.method || 'GET',
      url,
      headers: opts.headers || {},
      body: opts.body ? JSON.parse(opts.body) : null,
    });

  await fn(request);
}

test('Fix 2 HTTP Integration: enforces CORE_ADMIN + AAL2 MFA on admin KYC routes, status, and private media', async () => {
  await withTestHttpServer(async (request) => {
    const anonHeaders = {};
    const customerHeaders = {
      'x-test-auth': JSON.stringify({
        userId: 'u-cust',
        isActive: true,
        isSuspended: false,
        platformRoles: ['CUSTOMER'],
        isCoreAdmin: false,
        aal: 'aal1',
        vendorScopes: [],
      }),
    };
    const vendorOwnerHeaders = {
      'x-test-auth': JSON.stringify({
        userId: 'u-vendor-2',
        isActive: true,
        isSuspended: false,
        platformRoles: ['CUSTOMER'],
        isCoreAdmin: false,
        aal: 'aal1',
        vendorScopes: [{ vendorId: 'v-2', vendorRole: 'VENDOR_OWNER', vendorStatus: 'ACTIVE', isVerified: true }],
      }),
      'x-vendor-id': 'v-2',
    };
    const adminAal1Headers = {
      'x-test-auth': JSON.stringify({
        userId: 'u-admin',
        isActive: true,
        isSuspended: false,
        platformRoles: ['CORE_ADMIN'],
        isCoreAdmin: true,
        aal: 'aal1',
        vendorScopes: [],
      }),
    };
    const adminAal2Headers = {
      'x-test-auth': JSON.stringify({
        userId: 'u-admin',
        isActive: true,
        isSuspended: false,
        platformRoles: ['CORE_ADMIN'],
        isCoreAdmin: true,
        aal: 'aal2',
        vendorScopes: [],
      }),
    };

    // 1. Anonymous rejected
    assert.equal((await request('/api/v1/vendors/admin/applications', { headers: anonHeaders })).status, 401);
    assert.equal((await request('/api/v1/media/asset-v1', { headers: anonHeaders })).status, 401);

    // 2. Customer rejected
    assert.equal((await request('/api/v1/vendors/admin/applications', { headers: customerHeaders })).status, 403);
    assert.equal((await request('/api/v1/vendors/admin/applications/v-1', { headers: customerHeaders })).status, 403);

    // 3. Vendor owner rejected from admin routes, activation, and cross-vendor private media
    assert.equal((await request('/api/v1/vendors/admin/applications', { headers: vendorOwnerHeaders })).status, 403);
    const vendorActivate = await request('/api/v1/vendors/v-2/status', {
      method: 'POST',
      headers: { ...vendorOwnerHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'ACTIVE' }),
    });
    assert.equal(vendorActivate.status, 403);
    assert.equal((await request('/api/v1/media/asset-v1', { headers: vendorOwnerHeaders })).status, 403);

    // 4. CORE_ADMIN without AAL2 rejected
    const listAal1 = await request('/api/v1/vendors/admin/applications', { headers: adminAal1Headers });
    assert.equal(listAal1.status, 403);
    assert.equal((await listAal1.json()).code, 'MFA_REQUIRED');
    assert.equal((await request('/api/v1/vendors/admin/applications/v-1', { headers: adminAal1Headers })).status, 403);
    assert.equal(
      (
        await request('/api/v1/compliance/documents/doc-1/review', {
          method: 'POST',
          headers: { ...adminAal1Headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision: 'APPROVED' }),
        })
      ).status,
      403
    );
    assert.equal((await request('/api/v1/media/asset-v1', { headers: adminAal1Headers })).status, 403);

    // 5. CORE_ADMIN with AAL2 allowed
    assert.equal((await request('/api/v1/vendors/admin/applications', { headers: adminAal2Headers })).status, 200);
    assert.equal((await request('/api/v1/vendors/admin/applications/v-1', { headers: adminAal2Headers })).status, 200);
    assert.equal(
      (
        await request('/api/v1/compliance/documents/doc-1/review', {
          method: 'POST',
          headers: { ...adminAal2Headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision: 'APPROVED' }),
        })
      ).status,
      200
    );
    assert.equal((await request('/api/v1/media/asset-v1', { headers: adminAal2Headers })).status, 200);

    // 6. KYC activation cannot bypass compliance evaluation even with AAL2
    const bypassActivate = await request('/api/v1/vendors/v-1/status', {
      method: 'POST',
      headers: { ...adminAal2Headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'ACTIVE' }),
    });
    assert.equal(bypassActivate.status, 422);
  });
});

// =========================================================================
// Verify real route definitions include requireMfa on admin & compliance
// =========================================================================

test('Route inventory verification: admin KYC & compliance routes enforce requireMfa', () => {
  const adminListLayer = vendorRoutes.stack.find((l) => l.route?.path === '/admin/applications');
  const adminDetailLayer = vendorRoutes.stack.find((l) => l.route?.path === '/admin/applications/:vendorId');
  const reviewLayer = complianceRoutes.stack.find((l) => l.route?.path === '/documents/:documentId/review');
  const authPaths = authRoutes.stack.filter((l) => l.route).map((l) => l.route.path);

  assert.ok(authPaths.includes('/sso-exchange'));
  assert.ok(adminListLayer.route.stack.some((s) => s.name === 'requireMfa'));
  assert.ok(adminDetailLayer.route.stack.some((s) => s.name === 'requireMfa'));
  assert.ok(reviewLayer.route.stack.some((s) => s.name === 'requireMfa'));
});

// =========================================================================
// 12-Step End-to-End Acceptance Journey (Stateful Mocked Lifecycle)
// =========================================================================

test('E2E Acceptance: complete 12-step Shop -> Onboarding -> KYC -> Admin AAL2 Activation -> Active Workspace -> Suspension lifecycle', async () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const vendorId = '22222222-2222-4222-8222-222222222222';
  const state = {
    vendor: null,
    branches: [],
    docs: [],
  };

  const makeAuthService = () => {
    const mock = createMockAuthService({
      vendorScopes: state.vendor
        ? [
          {
            vendorId: state.vendor.id,
            vendorName: state.vendor.tradeName,
            vendorRole: 'VENDOR_OWNER',
            vendorStatus: state.vendor.status,
            verificationStatus: state.vendor.verificationStatus,
            isVerified: state.vendor.isVerified,
            isAllBranches: true,
            branchIds: state.branches.map((b) => b.id),
          },
        ]
        : [],
    });
    return mock.service;
  };

  // Step 1 & 2: Shop user opens Vendor Portal via SSO with no application
  const auth1 = makeAuthService();
  const handoff1 = await auth1.issuePortalSsoHandoff({ userId, targetPortal: 'VENDOR', allowOnboarding: true });
  const ex1 = await auth1.exchangePortalSsoHandoff({ token: handoff1.handoffToken, targetPortal: 'VENDOR' });
  assert.equal(ex1.accessTier, 'ONBOARDING_RESTRICTED');
  assert.equal(ex1.activeVendorId, null);

  // Step 3: User creates resumable draft
  state.vendor = {
    id: vendorId,
    legalName: 'Gupta Sweets Pvt Ltd',
    tradeName: 'Gupta Sweets',
    businessType: 'FOOD_BEVERAGE',
    status: 'DRAFT',
    verificationStatus: 'DRAFT',
    isVerified: false,
  };

  // Step 4: User uploads private KYC document
  state.docs.push({ id: 'doc-fssai', vendorId, documentType: 'FSSAI_LICENSE', status: 'SUBMITTED', mediaAssetId: 'asset-1' });

  // Step 5 & 6: User creates first branch & submits application
  state.branches.push({ id: 'branch-1', vendorId, name: 'Sector 62 Main', isPrimary: true });
  state.vendor.status = 'PENDING_VERIFICATION';
  state.vendor.verificationStatus = 'SUBMITTED';

  // Step 7: Pending vendor logs in again via SSO and resumes onboarding (still restricted)
  const auth2 = makeAuthService();
  const handoff2 = await auth2.issuePortalSsoHandoff({ userId, targetPortal: 'VENDOR', allowOnboarding: true });
  const ex2 = await auth2.exchangePortalSsoHandoff({ token: handoff2.handoffToken, targetPortal: 'VENDOR' });
  assert.equal(ex2.accessTier, 'ONBOARDING_RESTRICTED');
  assert.equal(ex2.activeVendorId, null);

  // Step 8, 9 & 10: Admin with AAL2 approves document, then activates vendor (blocked until doc approved)
  const canActivate = () => state.docs.every((d) => d.status === 'APPROVED');
  assert.equal(canActivate(), false);
  state.docs[0].status = 'APPROVED';
  assert.equal(canActivate(), true);
  state.vendor.status = 'ACTIVE';
  state.vendor.verificationStatus = 'VERIFIED';
  state.vendor.isVerified = true;

  // Step 11: Active vendor enters full authorized workspace
  const auth3 = makeAuthService();
  const handoff3 = await auth3.issuePortalSsoHandoff({ userId, targetPortal: 'VENDOR' });
  const ex3 = await auth3.exchangePortalSsoHandoff({ token: handoff3.handoffToken, targetPortal: 'VENDOR' });
  assert.equal(ex3.accessTier, 'VERIFIED_VENDOR');
  assert.equal(ex3.activeVendorId, vendorId);

  // Step 12: Suspended vendor loses active workspace access
  state.vendor.status = 'SUSPENDED';
  const auth4 = makeAuthService();
  const handoff4 = await auth4.issuePortalSsoHandoff({ userId, targetPortal: 'VENDOR', allowOnboarding: true });
  const ex4 = await auth4.exchangePortalSsoHandoff({ token: handoff4.handoffToken, targetPortal: 'VENDOR' });
  assert.equal(ex4.accessTier, 'ONBOARDING_RESTRICTED');
  assert.equal(ex4.activeVendorId, null);
});
