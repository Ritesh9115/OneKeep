// =========================================================================
// ONE KEEP — AuthSession PostgreSQL Concurrency Integration Test
// Executes concurrent session creations / bootstrap calls with the same
// provider session ID against the real PostgreSQL database pool, confirming
// all resolve to the same canonical database record without throwing.
// =========================================================================

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
require('dotenv').config();

const { getPrismaClient } = require('../src/infrastructure/prisma/client');
const SessionService = require('../src/modules/auth/session.service');

const isLiveDb = Boolean(process.env.RUN_LIVE_CONCURRENCY_TEST === 'true' || process.env.RUN_LIVE_DB_TESTS === 'true');

describe('PostgreSQL Concurrency Integration: AuthSession Concurrent Bootstrap', { skip: !isLiveDb }, () => {
  let prisma;
  let sessionService;
  let testUserId;
  const testEmail = `concurrency-test-${Date.now()}@test.wynkie.in`;

  before(async () => {
    prisma = getPrismaClient();
    sessionService = new SessionService(prisma);

    // Create a dedicated test user in the database
    const user = await prisma.user.create({
      data: {
        email: testEmail,
        displayName: 'Concurrency QA User',
        emailVerifiedAt: new Date(),
        isActive: true,
      },
    });
    testUserId = user.id;
  });

  after(async () => {
    try {
      if (testUserId && prisma) {
        // Cascade delete will clean up auth_sessions as well
        await prisma.user.delete({
          where: { id: testUserId },
        }).catch(() => {});
      }
      if (prisma) {
        await prisma.$disconnect().catch(() => {});
      }
    } catch {
      // ignore teardown errors
    }
  });

  it('executes 10 concurrent createSession calls with the same provider session ID against PostgreSQL', async () => {
    const supabaseSessionId = `test-concurrent-sess-${crypto.randomUUID()}`;
    const concurrencyFactor = 10;

    // Launch 10 simultaneous session creations racing against PostgreSQL
    const promises = Array.from({ length: concurrencyFactor }, (_, idx) =>
      sessionService.createSession({
        userId: testUserId,
        supabaseSessionId,
        userAgent: `ConcurrencyTestAgent/${idx}`,
        ipAddress: `192.168.1.${idx}`,
        deviceType: 'WEB',
        deviceLabel: `Device ${idx}`,
      })
    );

    const results = await Promise.all(promises);

    // Verify all 10 calls resolved successfully
    assert.equal(results.length, concurrencyFactor, 'All 10 promises should resolve');

    const canonicalSessionId = results[0].sessionId;
    assert.ok(canonicalSessionId, 'Session ID must be defined');

    // Confirm every single concurrent request resolved to the exact same canonical session ID
    for (let i = 0; i < results.length; i += 1) {
      assert.equal(
        results[i].sessionId,
        canonicalSessionId,
        `Result [${i}] session ID (${results[i].sessionId}) must match canonical session ID (${canonicalSessionId})`
      );
      assert.equal(
        results[i].sessionToken,
        supabaseSessionId,
        `Result [${i}] session token must match the provider session ID`
      );
    }

    // Verify in PostgreSQL that exactly ONE row exists with this supabaseSessionId
    const countInDb = await prisma.authSession.count({
      where: { supabaseSessionId },
    });
    assert.equal(countInDb, 1, 'Exactly one row must exist in auth_sessions for this supabaseSessionId');

    // Verify record in PostgreSQL has valid properties
    const sessionInDb = await prisma.authSession.findUnique({
      where: { supabaseSessionId },
    });
    assert.ok(sessionInDb, 'Session record must exist in PostgreSQL');
    assert.equal(sessionInDb.userId, testUserId);
    assert.equal(sessionInDb.isRevoked, false);
    assert.ok(sessionInDb.expiresAt > new Date(), 'Session expiresAt must be in the future');
  });

  it('handles concurrent bootstrap calls when session already exists idempotently', async () => {
    const supabaseSessionId = `test-existing-sess-${crypto.randomUUID()}`;

    // Seed the first session
    const firstSession = await sessionService.createSession({
      userId: testUserId,
      supabaseSessionId,
      deviceType: 'WEB',
    });

    // Fire 5 concurrent requests against the existing session
    const promises = Array.from({ length: 5 }, () =>
      sessionService.createSession({
        userId: testUserId,
        supabaseSessionId,
        deviceType: 'WEB',
      })
    );

    const results = await Promise.all(promises);
    for (const res of results) {
      assert.equal(res.sessionId, firstSession.sessionId);
    }
  });
});

