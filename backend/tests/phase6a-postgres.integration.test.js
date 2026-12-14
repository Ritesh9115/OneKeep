const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { getPrismaClient, disconnectPrisma } = require('../src/infrastructure/prisma/client');
const UserRepository = require('../src/repositories/UserRepository');
const AccountReconciliationService = require('../src/services/AccountReconciliationService');
const SessionService = require('../src/modules/auth/session.service');
const AuthService = require('../src/modules/auth/auth.service');

const RUN_PG = process.env.RUN_POSTGRES_INTEGRATION === 'true' && Boolean(process.env.TEST_DATABASE_URL);

test('Phase 6A Live PostgreSQL Integration: Concurrent OTP Claim/Attempts & Transactional Account Merge', { skip: !RUN_PG }, async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  const prisma = getPrismaClient();
  const userRepo = new UserRepository(prisma);
  const recon = new AccountReconciliationService({ prisma });
  const sessionA = new SessionService(prisma);
  const sessionB = new SessionService(prisma);

  // Ensure partial unique index from Phase 6A migration exists even under `prisma db push` in CI
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "otp_challenges_active_user_op_uidx"
      ON "otp_challenges" ("user_id")
      WHERE "user_id" IS NOT NULL
        AND "reset_status" IN (
          'PROVIDER_UPDATE_IN_PROGRESS',
          'UNKNOWN_PROVIDER_OUTCOME',
          'PROVIDER_SUCCEEDED_FINALIZATION_FAILED'
        );
  `);

  const suffix = crypto.randomUUID().slice(0, 8);
  const emailDual = `dual_${suffix}@wynkie.test`;
  const canonId = crypto.randomUUID();
  const dupId = crypto.randomUUID();

  try {
    console.log('[Phase6A-PG] 1/4 Seeding canonical users & testing OTP concurrency/fencing...');
    // 1. Seed canonical Vendor user + duplicate Shop user in real PostgreSQL
    await prisma.user.create({
      data: {
        id: canonId,
        email: emailDual,
        emailVerifiedAt: new Date(),
        displayName: 'Canonical Vendor',
        isActive: true,
      },
    });
    await prisma.user.create({
      data: {
        id: dupId,
        email: `${emailDual}.pending`,
        emailVerifiedAt: new Date(),
        displayName: 'Duplicate Shop',
        isActive: true,
      },
    });
    const googleSubId = crypto.randomUUID();
    await prisma.authIdentity.create({
      data: { userId: dupId, provider: 'google', providerSubject: googleSubId, providerEmail: emailDual },
    });

    // 2. Concurrent OTP claim under real PostgreSQL row-level locking
    const otpKey = `e_${suffix}`;
    await userRepo.createOtpChallenge({ phoneNumber: otpKey, plaintextOtp: '135790', purpose: 'PASSWORD_RESET', ttlMinutes: 15 });
    const [c1, c2] = await Promise.all([
      userRepo.claimOtpChallenge({ phoneNumber: otpKey, plaintextOtp: '135790', purpose: 'PASSWORD_RESET' }),
      userRepo.claimOtpChallenge({ phoneNumber: otpKey, plaintextOtp: '135790', purpose: 'PASSWORD_RESET' }),
    ]);
    assert.equal([c1, c2].filter((r) => r.claimed).length, 1);

    // Concurrent wrong attempts respect maxAttempts = 5
    const bfKey = `bf_${suffix}`;
    await userRepo.createOtpChallenge({ phoneNumber: bfKey, plaintextOtp: '999999', purpose: 'PASSWORD_RESET', ttlMinutes: 15 });
    await Promise.all(
      Array.from({ length: 8 }, () =>
        userRepo.claimOtpChallenge({ phoneNumber: bfKey, plaintextOtp: '000000', purpose: 'PASSWORD_RESET' })
      )
    );
    const bfRow = await prisma.otpChallenge.findFirst({ where: { phoneNumber: bfKey } });
    assert.equal(bfRow.attemptCount, 5);

    // 3. Reassign AuthIdentity & verify disabled-user bootstrap fallback
    await prisma.authIdentity.updateMany({ where: { userId: dupId }, data: { userId: canonId } });
    await prisma.user.update({ where: { id: dupId }, data: { isActive: false, suspensionReason: `Merged into ${canonId}` } });
    const resolved = await userRepo.bootstrapUserFromAuth({
      authId: googleSubId,
      email: emailDual,
      provider: 'google',
      isEmailVerified: true,
    });
    assert.equal(resolved.id, canonId);

    // 4. Dry-run classification runs cleanly against real PostgreSQL
    const report = await recon.generateDryRunReport();
    assert.ok(report.totalUsersScanned >= 2);

    // 5. PROVIDER_UPDATE_IN_PROGRESS is non-reclaimable even after 30s lease expiry & locks account
    const crashKey = `cr_${suffix}`;
    const created = await userRepo.createOtpChallenge({
      phoneNumber: crashKey,
      plaintextOtp: '246810',
      purpose: 'PASSWORD_RESET',
      ttlMinutes: 15,
      userId: canonId,
    });
    const claimed = await userRepo.claimOtpChallenge({ phoneNumber: crashKey, plaintextOtp: '246810', purpose: 'PASSWORD_RESET' });
    assert.equal(claimed.claimed, true);
    const begun = await userRepo.beginProviderPasswordUpdate(claimed.challengeId, claimed.claimToken, {
      userId: canonId,
      providerOperationId: crypto.randomUUID(),
    });
    assert.equal(begun.started, true);
    await prisma.otpChallenge.update({
      where: { id: created.id },
      data: { claimedAt: new Date(Date.now() - 120_000) },
    });
    const reclaimed = await userRepo.claimOtpChallenge({ phoneNumber: crashKey, plaintextOtp: '246810', purpose: 'PASSWORD_RESET' });
    assert.equal(reclaimed.claimed, false);
    const unresolved = await userRepo.hasUnresolvedPasswordReset(canonId);
    assert.equal(unresolved?.id, created.id);
    assert.equal(unresolved?.resetStatus, 'PROVIDER_UPDATE_IN_PROGRESS');

    // 6. Atomic per-user lock via partial unique index otp_challenges_active_user_op_uidx
    // Second distinct challenge for canonId MUST fail with conflict: true
    const secondKey = `cr2_${suffix}`;
    await userRepo.createOtpChallenge({
      phoneNumber: secondKey,
      plaintextOtp: '112233',
      purpose: 'PASSWORD_RESET_LINK',
      ttlMinutes: 15,
      userId: canonId,
    });
    const secondClaim = await userRepo.claimOtpChallenge({ phoneNumber: secondKey, plaintextOtp: '112233', purpose: 'PASSWORD_RESET_LINK' });
    assert.equal(secondClaim.claimed, true);
    const secondBegin = await userRepo.beginProviderPasswordUpdate(secondClaim.challengeId, secondClaim.claimToken, {
      userId: canonId,
      providerOperationId: crypto.randomUUID(),
    });
    assert.equal(secondBegin.started, false);
    assert.equal(secondBegin.conflict, true);

    // 7. Finalization failure + recovery invalidates sibling & clears lock
    await userRepo.markOtpFinalizationFailed(claimed.challengeId, claimed.claimToken);
    const rec = await userRepo.completeFinalizationRecovery(claimed.challengeId, {
      userId: canonId,
      claimToken: claimed.claimToken,
    });
    assert.equal(rec.completed, true);
    const cleared = await userRepo.hasUnresolvedPasswordReset(canonId);
    assert.equal(cleared, null);
    const siblingRow = await prisma.otpChallenge.findFirst({ where: { phoneNumber: secondKey } });
    assert.ok(siblingRow.consumedAt);
    assert.equal(siblingRow.resetStatus, 'COMPLETED');

    console.log('[Phase6A-PG] 2/4 Testing session revocation & concurrent confirmPasswordReset...');
    // 8. Cross-instance SessionService revocation against real PostgreSQL
    const sess = await sessionA.findOrCreateByProviderSession({
      userId: canonId,
      providerSessionId: crypto.randomUUID(),
    });
    const validatedA = await sessionA.validateSession(sess.id);
    assert.equal(validatedA.id, sess.id);
    await sessionB.revokeAllUserSessions(canonId, 'PASSWORD_RESET');
    await assert.rejects(
      () => sessionA.validateSession(sess.id),
      (e) => e.statusCode === 401 && e.errorCode === 'SESSION_REVOKED'
    );

    // 9. Two-distinct-OTP simultaneous confirmPasswordReset race against real PostgreSQL
    const emailDigest = crypto.createHash('sha256').update(emailDual).digest('hex').slice(0, 18);
    let pgProviderCalls = 0;
    const authWithRealPg = new AuthService({
      prisma,
      userRepository: userRepo,
      sessionService: sessionA,
      emailService: { sendAuthenticationEmail: async () => {}, sendAccountSecurityNotification: async () => {} },
      supabaseAdmin: {
        auth: {
          admin: {
            updateUserById: async () => {
              pgProviderCalls += 1;
              await new Promise((r) => setTimeout(r, 40));
              return { data: { user: { id: googleSubId } }, error: null };
            },
          },
        },
      },
    });
    authWithRealPg._isSupabaseAdminConfigured = () => true;

    await userRepo.createOtpChallenge({
      phoneNumber: `e_${emailDigest}`,
      plaintextOtp: '654321',
      purpose: 'PASSWORD_RESET',
      ttlMinutes: 15,
      userId: canonId,
    });
    await userRepo.createOtpChallenge({
      phoneNumber: `l_${emailDigest}`,
      plaintextOtp: 'pg-link-tok-1',
      purpose: 'PASSWORD_RESET_LINK',
      ttlMinutes: 15,
      userId: canonId,
    });

    const [race1, race2] = await Promise.allSettled([
      authWithRealPg.confirmPasswordReset({ email: emailDual, otp: '654321', newPassword: 'RacePasswordOne@2026' }),
      authWithRealPg.confirmPasswordReset({ email: emailDual, token: 'pg-link-tok-1', newPassword: 'RacePasswordTwo@2026' }),
    ]);
    const pgFulfilled = [race1, race2].filter((r) => r.status === 'fulfilled');
    const pgRejected = [race1, race2].filter((r) => r.status === 'rejected');
    assert.equal(pgFulfilled.length, 1);
    assert.equal(pgRejected.length, 1);
    assert.equal(pgRejected[0].reason.statusCode, 409);
    assert.equal(pgProviderCalls, 1);
    const remainingUnconsumed = await prisma.otpChallenge.count({
      where: { userId: canonId, consumedAt: null },
    });
    assert.equal(remainingUnconsumed, 0);

    console.log('[Phase6A-PG] 3/4 Testing Phase 6B refresh rotation CAS, step-up & dual-control recovery...');
    // 10. Phase 6B Live PostgreSQL: Atomic refresh-token generation CAS & Step-Up single-use proof
    const rotSess = await sessionA.createSession({
      userId: canonId,
      portal: 'SHOP',
      refreshTokenHash: 'hash_gen_1',
    });
    const [rot1, rot2] = await Promise.all([
      sessionA.rotateSessionRefreshToken(rotSess.sessionId, { expectedGeneration: 1, incomingHash: 'hash_gen_1', newHash: 'hash_gen_2' }),
      sessionB.rotateSessionRefreshToken(rotSess.sessionId, { expectedGeneration: 1, incomingHash: 'hash_gen_1', newHash: 'hash_gen_2b' }),
    ]);
    assert.equal([rot1, rot2].filter((r) => r.rotated).length, 1);

    const { RiskStepUpService } = require('../src/modules/auth/riskStepUp.service');
    const pgRisk = new RiskStepUpService({ prisma, sessionService: sessionA });
    const stepChal = await pgRisk.issueChallenge({
      userId: canonId,
      sessionId: rotSess.sessionId,
      action: 'PAYOUT_ACCOUNT_UPDATE',
      targetId: 'pg-payout-1',
      verificationMethod: 'AAL2',
      aal: 'aal2',
    });
    const stepVer = await pgRisk.verifyChallenge({
      userId: canonId,
      sessionId: rotSess.sessionId,
      challengeId: stepChal.challengeId,
      aal: 'aal2',
    });
    const [cA, cB] = await Promise.allSettled([
      pgRisk.consumeProof({ userId: canonId, sessionId: rotSess.sessionId, action: 'PAYOUT_ACCOUNT_UPDATE', targetId: 'pg-payout-1', proofToken: stepVer.stepUpProof }),
      pgRisk.consumeProof({ userId: canonId, sessionId: rotSess.sessionId, action: 'PAYOUT_ACCOUNT_UPDATE', targetId: 'pg-payout-1', proofToken: stepVer.stepUpProof }),
    ]);
    assert.equal([cA, cB].filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal([cA, cB].filter((r) => r.status === 'rejected').length, 1);

    // 11. Phase 6B Live PostgreSQL: Dual-control AdminRecoveryRequest concurrency & single-use
    let deliveredAdminTok = null;
    const approverA = crypto.randomUUID();
    const approverB = crypto.randomUUID();
    const pgAdminRecSvc = new RiskStepUpService({
      prisma,
      sessionService: sessionA,
      emailService: { sendAuthenticationEmail: async ({ token }) => { deliveredAdminTok = token; } },
    });
    const recReq = await pgAdminRecSvc.requestAdminRecovery({
      userId: canonId,
      sessionId: rotSess.sessionId,
      reason: 'PG integration dual-control recovery concurrency check',
      roles: ['CORE_ADMIN'],
    });
    const [appA, appB] = await Promise.allSettled([
      pgAdminRecSvc.approveAdminRecovery({ requestId: recReq.recoveryRequestId, approverUserId: approverA, approverAal: 'aal2', approverRoles: ['CORE_ADMIN'] }),
      pgAdminRecSvc.approveAdminRecovery({ requestId: recReq.recoveryRequestId, approverUserId: approverB, approverAal: 'aal2', approverRoles: ['CORE_ADMIN'] }),
    ]);
    assert.equal([appA, appB].filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal([appA, appB].filter((r) => r.status === 'rejected').length, 1);
    assert.ok(deliveredAdminTok);
    const compOk = await pgAdminRecSvc.completeAdminRecovery({
      requestId: recReq.recoveryRequestId,
      userId: canonId,
      recoveryToken: deliveredAdminTok,
    });
    assert.equal(compOk.completed, true);
    await assert.rejects(
      () => pgAdminRecSvc.completeAdminRecovery({ requestId: recReq.recoveryRequestId, userId: canonId, recoveryToken: deliveredAdminTok }),
      (e) => e.statusCode === 403
    );

    // 12. Phase 6B Live PostgreSQL: Durable refresh-operation reservation concurrency & lease renewal
    const resvSess = await sessionA.createSession({
      userId: canonId,
      portal: 'SHOP',
      refreshTokenHash: 'hash_resv_1',
    });
    const [resv1, resv2] = await Promise.all([
      sessionA.acquireRefreshReservation(resvSess.sessionId, { expectedGeneration: 1, leaseMs: 15000 }),
      sessionB.acquireRefreshReservation(resvSess.sessionId, { expectedGeneration: 1, leaseMs: 15000 }),
    ]);
    assert.equal([resv1, resv2].filter((r) => r.acquired).length, 1);
    const winnerLock = resv1.acquired ? resv1.lockId : resv2.lockId;
    const renewed = await sessionA.renewRefreshReservation(resvSess.sessionId, winnerLock, { leaseMs: 15000 });
    assert.equal(renewed.renewed, true);
    const relRes = await sessionA.releaseRefreshReservation(resvSess.sessionId, winnerLock);
    assert.equal(relRes.released, true);

    console.log('[Phase6A-PG] 4/4 Testing Redis NX lock + Lua CAS release...');
    // 13. Phase 6B Live Redis (when REDIS_URL is configured in CI): NX lock + Lua CAS delete + expiry
    const { redisManager } = require('../src/infrastructure/cache/redis.client');
    if (process.env.REDIS_URL) {
      await redisManager.connect();
      if (redisManager.isAvailable()) {
        const rClient = redisManager.getClient();
        const lockKey = `onekeep:test:lock:${suffix}`;
        const ok1 = await rClient.set(lockKey, 'owner-1', 'PX', 5000, 'NX');
        const ok2 = await rClient.set(lockKey, 'owner-2', 'PX', 5000, 'NX');
        assert.equal(ok1, 'OK');
        assert.equal(ok2, null);
        // Stale owner cannot delete via Lua CAS
        const staleDel = await rClient.eval('if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end', 1, lockKey, 'owner-stale');
        assert.equal(staleDel, 0);
        const validDel = await rClient.eval('if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end', 1, lockKey, 'owner-1');
        assert.equal(validDel, 1);
        // Short TTL expiry allows new owner to acquire
        const shortKey = `onekeep:test:lock:ttl:${suffix}`;
        assert.equal(await rClient.set(shortKey, 'owner-ttl-1', 'PX', 80, 'NX'), 'OK');
        await new Promise((r) => setTimeout(r, 130));
        assert.equal(await rClient.set(shortKey, 'owner-ttl-2', 'PX', 5000, 'NX'), 'OK');
        await rClient.del(shortKey);
      }
    }
  } finally {
    console.log('[Phase6A-PG] Cleaning up & disconnecting Redis/Prisma...');
    await prisma.adminRecoveryRequest.deleteMany({ where: { targetUserId: { in: [canonId, dupId] } } }).catch(() => {});
    await prisma.authStepUpChallenge.deleteMany({ where: { userId: { in: [canonId, dupId] } } }).catch(() => {});
    await prisma.authAuditEvent.deleteMany({ where: { userId: { in: [canonId, dupId] } } }).catch(() => {});
    await prisma.authSession.deleteMany({ where: { userId: { in: [canonId, dupId] } } }).catch(() => {});
    await prisma.authIdentity.deleteMany({ where: { userId: { in: [canonId, dupId] } } }).catch(() => {});
    await prisma.otpChallenge.deleteMany({ where: { userId: { in: [canonId, dupId] } } }).catch(() => {});
    await prisma.otpChallenge.deleteMany({ where: { phoneNumber: { in: [`e_${suffix}`, `bf_${suffix}`, `cr_${suffix}`, `cr2_${suffix}`] } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [canonId, dupId] } } }).catch(() => {});
    try {
      const { redisManager } = require('../src/infrastructure/cache/redis.client');
      await redisManager.disconnect().catch(() => {});
    } catch {}
    await disconnectPrisma().catch(() => {});
  }
});
