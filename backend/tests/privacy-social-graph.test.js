// =========================================================================
// WYNKIE — Privacy & Social Graph Integration Tests
// Verifies public vs private profiles, follow-request lifecycle,
// privacy-gated followers/following lists, and vendor public storefront
// =========================================================================

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { PassThrough } = require('stream');
const crypto = require('crypto');

const { createApp } = require('../src/app');
const { getPrismaClient } = require('../src/infrastructure/prisma/client');
const { createTestToken } = require('../src/infrastructure/auth/supabaseAuth');

/**
 * Pure in-process HTTP dispatcher for testing Express endpoints
 */
function dispatch(app, options = {}) {
  return new Promise((resolve) => {
    const { method = 'GET', url = '/', headers = {}, body = null } = options;

    const reqSocket = new PassThrough();
    const req = new http.IncomingMessage(reqSocket);
    req.method = method;
    req.url = url;

    const formattedHeaders = {
      host: 'localhost',
      'x-forwarded-for': '127.0.0.1',
    };
    if (headers) {
      for (const [k, v] of Object.entries(headers)) {
        formattedHeaders[k.toLowerCase()] = v;
      }
    }
    let bodyBuffer = null;
    if (body) {
      bodyBuffer = typeof body === 'string' ? Buffer.from(body) : Buffer.from(JSON.stringify(body));
      formattedHeaders['content-type'] = formattedHeaders['content-type'] || 'application/json';
      formattedHeaders['content-length'] = bodyBuffer.length;
    }
    req.headers = formattedHeaders;

    const resSocket = new PassThrough();
    const res = new http.ServerResponse(req);
    res.assignSocket(resSocket);

    let rawOutput = '';
    resSocket.on('data', (chunk) => {
      rawOutput += chunk.toString();
    });

    res.on('finish', () => {
      const headerEndIndex = rawOutput.indexOf('\r\n\r\n');
      const bodyStr = headerEndIndex !== -1 ? rawOutput.slice(headerEndIndex + 4) : rawOutput;
      let json = null;
      try {
        json = JSON.parse(bodyStr);
      } catch {
        json = bodyStr;
      }
      resolve({
        statusCode: res.statusCode,
        headers: res.getHeaders(),
        body: json,
      });
    });

    if (bodyBuffer) {
      req.push(bodyBuffer);
    }
    req.push(null);

    app(req, res);
  });
}

describe('WYNKIE — Privacy & Social Graph Integration', () => {
  let app;
  let prisma;

  // Test users & tokens
  const userAId = crypto.randomUUID(); // Public user
  const userBId = crypto.randomUUID(); // Private user
  const userCId = crypto.randomUUID(); // Visitor / Follower

  let tokenA;
  let tokenB;
  let tokenC;

  before(async () => {
    app = createApp();
    prisma = getPrismaClient();

    tokenA = createTestToken({ sub: userAId, email: 'usera@example.com' });
    tokenB = createTestToken({ sub: userBId, email: 'userb@example.com' });
    tokenC = createTestToken({ sub: userCId, email: 'userc@example.com' });

    // Seed test users in DB
    await prisma.user.createMany({
      data: [
        { id: userAId, email: `usera_${Date.now()}@test.com`, displayName: 'User A (Public)' },
        { id: userBId, email: `userb_${Date.now()}@test.com`, displayName: 'User B (Private)' },
        { id: userCId, email: `userc_${Date.now()}@test.com`, displayName: 'User C (Visitor)' },
      ],
    });

    await prisma.userProfile.createMany({
      data: [
        { userId: userAId, isPrivate: false, metadata: { bio: 'Public explorer' } },
        { userId: userBId, isPrivate: true, metadata: { bio: 'Private VIP account' } },
        { userId: userCId, isPrivate: false, metadata: { bio: 'Just curious' } },
      ],
    });
  });

  after(async () => {
    // Cleanup
    try {
      await prisma.userFollow.deleteMany({
        where: {
          OR: [
            { followerUserId: { in: [userAId, userBId, userCId] } },
            { followingUserId: { in: [userAId, userBId, userCId] } },
          ],
        },
      });
      await prisma.userProfile.deleteMany({
        where: { userId: { in: [userAId, userBId, userCId] } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: [userAId, userBId, userCId] } },
      });
    } catch (_) {}
  });

  test('Public user profile is visible and unlocked to non-followers', async () => {
    const res = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/users/${userAId}/public`,
      headers: { Authorization: `Bearer ${tokenC}` },
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data.id, userAId);
    assert.equal(res.body.data.isPrivate, false);
    assert.equal(res.body.data.isLocked, false);
    assert.equal(res.body.data.followStatus, 'NOT_FOLLOWING');
  });

  test('Private user profile displays isPrivate: true and isLocked: true for non-followers', async () => {
    const res = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/users/${userBId}/public`,
      headers: { Authorization: `Bearer ${tokenC}` },
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data.id, userBId);
    assert.equal(res.body.data.isPrivate, true);
    assert.equal(res.body.data.isLocked, true);
    assert.equal(res.body.data.followStatus, 'NOT_FOLLOWING');
  });

  test('Following a private user creates a PENDING follow request', async () => {
    const res = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/community/follows/${userBId}`,
      headers: { Authorization: `Bearer ${tokenC}` },
      body: { entityType: 'USER' },
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data.following, false);
    assert.equal(res.body.data.requested, true);
    assert.equal(res.body.data.status, 'PENDING');

    // Visiting profile now shows followStatus: 'REQUESTED' and still locked
    const profRes = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/users/${userBId}/public`,
      headers: { Authorization: `Bearer ${tokenC}` },
    });
    assert.equal(profRes.body.data.followStatus, 'REQUESTED');
    assert.equal(profRes.body.data.isLocked, true);
  });

  test('Private user can view pending follow requests', async () => {
    const res = await dispatch(app, {
      method: 'GET',
      url: '/api/v1/community/follow-requests',
      headers: { Authorization: `Bearer ${tokenB}` },
    });

    assert.equal(res.statusCode, 200);
    assert.ok(Array.isArray(res.body.data));
    const req = res.body.data.find((r) => r.followerId === userCId);
    assert.ok(req);
    assert.equal(req.displayName, 'User C (Visitor)');
  });

  test('Unauthorized user is forbidden from viewing private user followers', async () => {
    const res = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/community/users/${userBId}/followers`,
      headers: { Authorization: `Bearer ${tokenA}` }, // User A is not an accepted follower
    });

    assert.ok(res.statusCode >= 400);
  });

  test('Private user accepts follow request; follower gains access', async () => {
    // 1. Get request ID
    const listRes = await dispatch(app, {
      method: 'GET',
      url: '/api/v1/community/follow-requests',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const reqItem = listRes.body.data.find((r) => r.followerId === userCId);
    assert.ok(reqItem);

    // 2. Accept request
    const acceptRes = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/community/follow-requests/${reqItem.id}/accept`,
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(acceptRes.statusCode, 200);

    // 3. User C now inspects User B profile: isLocked is now FALSE and followStatus is FOLLOWING
    const profRes = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/users/${userBId}/public`,
      headers: { Authorization: `Bearer ${tokenC}` },
    });
    assert.equal(profRes.body.data.followStatus, 'FOLLOWING');
    assert.equal(profRes.body.data.isLocked, false);

    // 4. User C can now view User B followers list
    const followersRes = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/community/users/${userBId}/followers`,
      headers: { Authorization: `Bearer ${tokenC}` },
    });
    assert.equal(followersRes.statusCode, 200);
    assert.ok(Array.isArray(followersRes.body.data.items));
  });

  test('Account owner can update account privacy setting', async () => {
    const res = await dispatch(app, {
      method: 'PATCH',
      url: '/api/v1/users/me/privacy',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { isPrivate: true },
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data.isPrivate, true);

    // Verify User A is now private
    const checkRes = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/users/${userAId}/public`,
      headers: { Authorization: `Bearer ${tokenC}` },
    });
    assert.equal(checkRes.body.data.isPrivate, true);
    assert.equal(checkRes.body.data.isLocked, true);
  });

  test('Public vendor storefront returns business details, branches and followers count', async () => {
    const vendorId = crypto.randomUUID();
    const vendorSlug = `test-store-${Date.now()}`;
    await prisma.vendor.create({
      data: {
        id: vendorId,
        legalName: 'Artisan Gourmet Ltd',
        tradeName: 'Artisan Gourmet',
        slug: vendorSlug,
        status: 'ACTIVE',
        isVerified: true,
        verificationStatus: 'APPROVED',
        businessType: 'RESTAURANT',
        primaryContactName: 'Chef Pierre',
        primaryContactEmail: `chef_${Date.now()}@test.com`,
        primaryContactPhone: '+919876543210',
      },
    });

    const res = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/vendors/${vendorId}/public`,
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data.tradeName, 'Artisan Gourmet');
    assert.equal(res.body.data.isVerified, true);
    assert.equal(typeof res.body.data.followersCount, 'number');

    // Clean up test vendor
    await prisma.vendor.delete({ where: { id: vendorId } });
  });
});
