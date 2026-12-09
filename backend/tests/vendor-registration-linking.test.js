const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const crypto = require('crypto');

const AuthController = require('../src/modules/auth/auth.controller');
const AuthService = require('../src/modules/auth/auth.service');
const { EmailService } = require('../src/infrastructure/email/email.service');
const UserRepository = require('../src/repositories/UserRepository');
const VendorRepository = require('../src/repositories/VendorRepository');
const VendorService = require('../src/modules/vendors/vendor.service');
const VendorController = require('../src/modules/vendors/vendor.controller');
const { errorHandler } = require('../src/middleware/error-handler/errorHandler');

async function withServer(app, fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function createInMemoryVendorPrisma() {
  const users = new Map();
  const vendors = new Map();
  const vendorRoles = new Map([
    [
      'role-owner',
      { id: 'role-owner', roleCode: 'VENDOR_OWNER', name: 'Vendor Business Owner', isOwnerRole: true, isActive: true, vendorId: null },
    ],
  ]);
  const memberships = [];
  const auditLogs = [];
  let lockChain = Promise.resolve();

  const tx = {
    $executeRaw: async () => 1,
    vendor: {
      findUnique: async ({ where }) => {
        for (const v of vendors.values()) {
          if (where.slug && v.slug === where.slug) return v;
          if (where.id && v.id === where.id) return v;
        }
        return null;
      },
      create: async ({ data }) => {
        const record = { id: crypto.randomUUID(), ...data, branches: [], createdAt: new Date(), updatedAt: new Date() };
        vendors.set(record.id, record);
        return record;
      },
    },
    vendorRole: {
      findFirst: async ({ where }) => {
        for (const r of vendorRoles.values()) {
          if (r.roleCode === where.roleCode && r.vendorId === (where.vendorId ?? null)) return r;
        }
        return null;
      },
      create: async ({ data }) => {
        const r = { id: crypto.randomUUID(), ...data };
        vendorRoles.set(r.id, r);
        return r;
      },
    },
    vendorMembership: {
      findMany: async ({ where }) => {
        return memberships
          .filter((m) => m.userId === where.userId)
          .map((m) => ({
            ...m,
            vendor: vendors.get(m.vendorId) || null,
            vendorRole: vendorRoles.get(m.vendorRoleId) || null,
          }));
      },
      create: async ({ data }) => {
        // Yield a microtask so concurrent calls without serialization would race
        await Promise.resolve();
        const m = { id: crypto.randomUUID(), ...data, createdAt: new Date(), updatedAt: new Date() };
        memberships.push(m);
        return m;
      },
    },
    securityAuditLog: {
      create: async ({ data }) => {
        const log = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
        auditLogs.push(log);
        return log;
      },
    },
  };

  return {
    users,
    vendors,
    memberships,
    auditLogs,
    $transaction: async (fn) => {
      // Simulate PostgreSQL advisory-lock serialization on concurrent transactions
      const run = lockChain.then(() => fn(tx));
      lockChain = run.catch(() => {});
      return run;
    },
    vendorMembership: tx.vendorMembership,
  };
}

describe('Vendor Registration, Shop Account Linking & OAuth Callback Security', () => {
  it('resolves Vendor signup redirectTo to vendor.wynkie.in/auth/callback (never shop.wynkie.in)', async () => {
    const captured = [];
    const mockAuthService = {
      signupWithPassword: async (payload) => {
        captured.push(payload);
        return {
          success: true,
          requiresEmailVerification: true,
          email: payload.email,
          message: 'Verification email sent.',
        };
      },
    };
    const controller = new AuthController(mockAuthService);
    const app = express();
    app.use(express.json());
    app.post('/api/v1/auth/signup', controller.signupWithPassword);
    app.use(errorHandler);

    await withServer(app, async (baseUrl) => {
      // 1. With Vendor Origin header
      const res1 = await fetch(`${baseUrl}/api/v1/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://vendor.wynkie.in' },
        body: JSON.stringify({
          email: 'merchant@wynkie.in',
          password: 'Password123!',
          displayName: 'Ramesh Gupta',
          portal: 'VENDOR',
        }),
      });
      assert.equal(res1.status, 201);
      assert.equal(captured[0].redirectTo, 'https://vendor.wynkie.in/auth/callback');
      assert.equal(captured[0].portal, 'VENDOR');

      // 2. Without Origin header, portal=VENDOR still resolves to vendor.wynkie.in
      const res2 = await fetch(`${baseUrl}/api/v1/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'merchant2@wynkie.in',
          password: 'Password123!',
          displayName: 'Suresh',
          portal: 'VENDOR',
        }),
      });
      assert.equal(res2.status, 201);
      assert.equal(captured[1].redirectTo, 'https://vendor.wynkie.in/auth/callback');

      // 3. Arbitrary Origin/Referer is NEVER trusted as a redirect destination
      const res3 = await fetch(`${baseUrl}/api/v1/auth/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.attacker.test',
          Referer: 'https://evil.attacker.test/phish',
        },
        body: JSON.stringify({
          email: 'merchant3@wynkie.in',
          password: 'Password123!',
          displayName: 'Mallory',
          portal: 'VENDOR',
        }),
      });
      assert.equal(res3.status, 201);
      assert.equal(captured[2].redirectTo, 'https://vendor.wynkie.in/auth/callback');

      // 4. SHOP portal resolves strictly to shop.wynkie.in
      const res4 = await fetch(`${baseUrl}/api/v1/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://evil.attacker.test' },
        body: JSON.stringify({
          email: 'shopper@wynkie.in',
          password: 'Password123!',
          displayName: 'Shopper',
          portal: 'SHOP',
        }),
      });
      assert.equal(res4.status, 201);
      assert.equal(captured[3].redirectTo, 'https://shop.wynkie.in/auth/callback');

      // 5. Unrecognized portal is rejected with 400 BAD_REQUEST
      const res5 = await fetch(`${baseUrl}/api/v1/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'bad@wynkie.in',
          password: 'Password123!',
          portal: 'EVIL_PORTAL',
        }),
      });
      assert.equal(res5.status, 400);
    });
  });

  it('prevents account enumeration on public signup by returning identical neutral responses for existing and new emails', async () => {
    const mockAnon = {
      auth: {
        signUp: async ({ email }) => {
          if (email === 'existing.shop@wynkie.in') {
            return {
              data: { user: { id: 'existing-id', identities: [] }, session: null },
              error: null,
            };
          }
          if (email === 'existing.err@wynkie.in') {
            return {
              data: { user: null, session: null },
              error: { code: 'user_already_exists', message: 'User already registered' },
            };
          }
          return {
            data: { user: { id: 'new-id', email, identities: [{ id: '1' }] }, session: null },
            error: null,
          };
        },
      },
    };

    const svc = new AuthService({
      userRepository: {},
      sessionService: {},
      supabaseAnon: mockAnon,
    });

    const newRes = await svc.signupWithPassword({ email: 'brand.new@wynkie.in', password: 'Password123!' });
    const existingIdentitiesRes = await svc.signupWithPassword({ email: 'existing.shop@wynkie.in', password: 'Password123!' });
    const existingErrRes = await svc.signupWithPassword({ email: 'existing.err@wynkie.in', password: 'Password123!' });

    assert.equal(newRes.success, true);
    assert.equal(newRes.requiresEmailVerification, true);
    assert.doesNotMatch(newRes.message, /email was sent|verification link has been sent/i);
    assert.equal(existingIdentitiesRes.success, newRes.success);
    assert.equal(existingIdentitiesRes.requiresEmailVerification, newRes.requiresEmailVerification);
    assert.equal(existingIdentitiesRes.message, newRes.message);
    assert.equal(existingErrRes.success, newRes.success);
    assert.equal(existingErrRes.requiresEmailVerification, newRes.requiresEmailVerification);
    assert.equal(existingErrRes.message, newRes.message);
  });

  it('allows an existing Shop-only user to attach a Vendor profile using the same canonical userId', async () => {
    const mockPrisma = createInMemoryVendorPrisma();
    const shopUserId = '11111111-1111-4111-8111-111111111111';
    mockPrisma.users.set(shopUserId, { id: shopUserId, email: 'shopper@wynkie.in', role: 'CUSTOMER' });

    const repo = new VendorRepository(mockPrisma);
    const service = new VendorService(repo);
    const controller = new VendorController(service);

    const app = express();
    app.use(express.json());
    app.post(
      '/api/v1/vendors/onboard',
      (req, res, next) => {
        req.auth = { userId: shopUserId };
        next();
      },
      controller.onboard
    );
    app.get(
      '/api/v1/vendors/my-applications',
      (req, res, next) => {
        req.auth = { userId: shopUserId };
        next();
      },
      controller.listMyApplications
    );
    app.use(errorHandler);

    await withServer(app, async (baseUrl) => {
      const onboardRes = await fetch(`${baseUrl}/api/v1/vendors/onboard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          legalName: 'Shopper Retail Pvt Ltd',
          tradeName: 'Shopper Mart',
          slug: 'shopper-mart',
          businessType: 'RETAIL',
          primaryContactName: 'Shopper One',
          primaryContactEmail: 'shopper@wynkie.in',
          primaryContactPhone: '+919876543210',
        }),
      });
      const onboardBody = await onboardRes.json();

      assert.equal(onboardRes.status, 201);
      assert.equal(onboardBody.data.status, 'DRAFT');
      assert.equal(mockPrisma.memberships.length, 1);
      assert.equal(mockPrisma.memberships[0].userId, shopUserId);

      const appsRes = await fetch(`${baseUrl}/api/v1/vendors/my-applications`);
      const appsBody = await appsRes.json();
      assert.equal(appsRes.status, 200);
      assert.equal(appsBody.data.length, 1);
      assert.equal(appsBody.data[0].tradeName, 'Shopper Mart');
    });
  });

  it('rejects duplicate Vendor registration for the same canonical User with 409 VENDOR_ALREADY_EXISTS', async () => {
    const mockPrisma = createInMemoryVendorPrisma();
    const userId = '22222222-2222-4222-8222-222222222222';
    const repo = new VendorRepository(mockPrisma);

    const first = await repo.createVendorDraft({
      legalName: 'First Store Pvt Ltd',
      tradeName: 'First Store',
      slug: 'first-store',
      primaryContactName: 'Owner',
      primaryContactEmail: 'owner@wynkie.in',
      primaryContactPhone: '+919876543211',
      ownerUserId: userId,
    });
    assert.ok(first.id);

    await assert.rejects(
      () =>
        repo.createVendorDraft({
          legalName: 'Second Store Pvt Ltd',
          tradeName: 'Second Store',
          slug: 'second-store',
          primaryContactName: 'Owner',
          primaryContactEmail: 'owner@wynkie.in',
          primaryContactPhone: '+919876543211',
          ownerUserId: userId,
        }),
      (err) => {
        assert.equal(err.statusCode, 409);
        assert.equal(err.errorCode, 'VENDOR_ALREADY_EXISTS');
        assert.equal(err.details.vendorId, first.id);
        assert.equal(err.details.isIncompleteOnboarding, true);
        return true;
      }
    );
    assert.equal(mockPrisma.vendors.size, 1);
  });

  it('serializes two concurrent Vendor registration requests for the same identity (only 1 created)', async () => {
    const mockPrisma = createInMemoryVendorPrisma();
    const userId = '33333333-3333-4333-8333-333333333333';
    const repo = new VendorRepository(mockPrisma);

    const results = await Promise.allSettled([
      repo.createVendorDraft({
        legalName: 'Concurrent Store A',
        tradeName: 'Concurrent A',
        slug: 'concurrent-a',
        primaryContactName: 'Owner',
        primaryContactEmail: 'concurrent@wynkie.in',
        primaryContactPhone: '+919876543212',
        ownerUserId: userId,
      }),
      repo.createVendorDraft({
        legalName: 'Concurrent Store B',
        tradeName: 'Concurrent B',
        slug: 'concurrent-b',
        primaryContactName: 'Owner',
        primaryContactEmail: 'concurrent@wynkie.in',
        primaryContactPhone: '+919876543212',
        ownerUserId: userId,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.errorCode, 'VENDOR_ALREADY_EXISTS');
    assert.equal(mockPrisma.vendors.size, 1);
  });

  it('ignores client-supplied ownerUserId and binds strictly to authenticated req.auth.userId', async () => {
    const mockPrisma = createInMemoryVendorPrisma();
    const callerUserId = '44444444-4444-4444-8444-444444444444';
    const victimUserId = '55555555-5555-4555-8555-555555555555';
    const repo = new VendorRepository(mockPrisma);
    const service = new VendorService(repo);
    const controller = new VendorController(service);

    const app = express();
    app.use(express.json());
    app.post(
      '/api/v1/vendors/onboard',
      (req, res, next) => {
        if (!req.headers.authorization) {
          return res.status(401).json({ success: false, error: { code: 'AUTH_REQUIRED' } });
        }
        req.auth = { userId: callerUserId };
        return next();
      },
      controller.onboard
    );
    app.use(errorHandler);

    await withServer(app, async (baseUrl) => {
      // Unauthenticated rejected
      const unauthRes = await fetch(`${baseUrl}/api/v1/vendors/onboard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerUserId: victimUserId,
          legalName: 'Victim Store',
          tradeName: 'Victim',
          slug: 'victim-store',
          primaryContactName: 'Attacker',
          primaryContactEmail: 'attacker@wynkie.in',
          primaryContactPhone: '+919876543213',
        }),
      });
      assert.equal(unauthRes.status, 401);

      // Authenticated with spoofed ownerUserId in body -> bound to callerUserId only
      const authRes = await fetch(`${baseUrl}/api/v1/vendors/onboard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid-jwt' },
        body: JSON.stringify({
          ownerUserId: victimUserId,
          legalName: 'Caller Store',
          tradeName: 'Caller',
          slug: 'caller-store',
          primaryContactName: 'Caller',
          primaryContactEmail: 'caller@wynkie.in',
          primaryContactPhone: '+919876543214',
        }),
      });
      assert.equal(authRes.status, 201);
      assert.equal(mockPrisma.memberships[0].userId, callerUserId);
      assert.notEqual(mockPrisma.memberships[0].userId, victimUserId);
    });
  });

  it('builds Vendor signup confirmation email button from redirectTo (vendor.wynkie.in) rather than Shop siteUrl', async () => {
    const sentPayloads = [];
    const emailSvc = new EmailService({ apiKey: 're_test_123' });
    emailSvc._send = async (payload) => {
      sentPayloads.push(payload);
      return { id: 'msg-1' };
    };

    await emailSvc.sendAuthenticationEmail({
      to: 'new.vendor@wynkie.in',
      actionType: 'signup',
      token: '654321',
      tokenHash: 'hash_vendor_signup_123',
      redirectTo: 'https://vendor.wynkie.in/auth/callback',
      siteUrl: 'https://shop.wynkie.in',
    });

    assert.equal(sentPayloads.length, 1);
    assert.match(sentPayloads[0].html, /https:\/\/vendor\.wynkie\.in\/auth\/callback\?token_hash=hash_vendor_signup_123&type=signup/);
    assert.doesNotMatch(sentPayloads[0].html, /https:\/\/shop\.wynkie\.in/);
  });

  it('links verified-email Shop account signing in via Google on Vendor to the exact same Supabase Auth UUID and canonical User', async () => {
    const supaAuthUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const canonicalUserId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const usersById = new Map();
    const authIdentities = new Map();
    const sessions = [];

    const mockPrisma = {
      $transaction: async (fn) => fn(mockPrisma),
      authIdentity: {
        findUnique: async ({ where }) => {
          const key = `${where.provider_providerSubject.provider}:${where.provider_providerSubject.providerSubject}`;
          const id = authIdentities.get(key);
          if (!id) return null;
          return { ...id, user: usersById.get(id.userId) };
        },
        findFirst: async ({ where }) => {
          for (const id of authIdentities.values()) {
            if (where.providerSubject && id.providerSubject === where.providerSubject) {
              return { ...id, user: usersById.get(id.userId) };
            }
          }
          return null;
        },
        create: async ({ data }) => {
          const key = `${data.provider}:${data.providerSubject}`;
          const rec = { id: crypto.randomUUID(), ...data };
          authIdentities.set(key, rec);
          return rec;
        },
        update: async ({ where, data }) => {
          for (const [k, v] of authIdentities.entries()) {
            if (v.id === where.id) {
              const updated = { ...v, ...data };
              authIdentities.set(k, updated);
              return updated;
            }
          }
          return { id: where.id, ...data };
        },
        upsert: async ({ where, create }) => {
          const key = `${where.provider_providerSubject.provider}:${where.provider_providerSubject.providerSubject}`;
          if (!authIdentities.has(key)) {
            authIdentities.set(key, { id: crypto.randomUUID(), ...create });
          }
          return authIdentities.get(key);
        },
      },
      user: {
        findUnique: async ({ where }) => {
          if (where.id) return usersById.get(where.id) || null;
          if (where.email) {
            for (const u of usersById.values()) {
              if (u.email === where.email) return u;
            }
          }
          return null;
        },
        create: async ({ data }) => {
          const u = { id: data.id || supaAuthUuid, ...data, isActive: true, isSuspended: false };
          usersById.set(u.id, u);
          return u;
        },
        update: async ({ where, data }) => {
          const existing = usersById.get(where.id);
          const updated = { ...existing, ...data };
          usersById.set(where.id, updated);
          return updated;
        },
      },
      userPlatformRole: {
        findMany: async () => [{ role: { roleCode: 'CUSTOMER' } }],
        upsert: async () => ({}),
      },
      platformRole: {
        findUnique: async () => ({ id: 'role-cust', roleCode: 'CUSTOMER' }),
      },
      vendorMembership: {
        findMany: async () => [],
      },
    };

    const userRepo = new UserRepository(mockPrisma);
    // 1. Existing verified Shop email/password user bootstraps on SHOP
    const shopUser = await userRepo.bootstrapUserFromAuth({
      authId: supaAuthUuid,
      email: 'verified.shopper@wynkie.in',
      emailVerified: true,
      displayName: 'Verified Shopper',
      provider: 'email',
    });
    assert.equal(shopUser.id, supaAuthUuid);
    assert.equal(usersById.size, 1);

    // 2. Same user signs in with Google on VENDOR (same Supabase Auth UUID after verified-email linking)
    const mockAuthService = new AuthService({
      userRepository: userRepo,
      sessionService: {
        createSession: async (payload) => {
          sessions.push(payload);
          return { sessionId: payload.sessionId, expiresAt: new Date(Date.now() + 86400000).toISOString() };
        },
      },
      supabaseAnon: {
        auth: {
          getUser: async () => ({
            data: {
              user: {
                id: supaAuthUuid,
                email: 'verified.shopper@wynkie.in',
                email_confirmed_at: '2026-01-01T00:00:00Z',
                identities: [
                  { provider: 'email', identity_data: { email: 'verified.shopper@wynkie.in', email_verified: true } },
                  { provider: 'google', identity_data: { email: 'verified.shopper@wynkie.in', email_verified: true } },
                ],
              },
            },
            error: null,
          }),
        },
      },
    });
    mockAuthService.getCurrentUserProfile = async (id) => usersById.get(id);

    const vendorBootstrap = await mockAuthService.bootstrapSession({
      tokenPayload: {
        userId: supaAuthUuid,
        email: 'verified.shopper@wynkie.in',
        sessionId: 'supa-sess-google-vendor',
        appMetadata: { provider: 'google' },
        userMetadata: { full_name: 'Verified Shopper' },
      },
      accessToken: 'valid-google-jwt',
      portal: 'VENDOR',
      deviceType: 'WEB',
    });

    assert.equal(vendorBootstrap.user.id, shopUser.id);
    assert.equal(usersById.size, 1);
    assert.equal(sessions[0].userId, shopUser.id);
    assert.equal(sessions[0].portal, 'VENDOR');
  });
});
