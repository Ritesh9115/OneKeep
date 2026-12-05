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
  } finally {
    await prisma.authAuditEvent.deleteMany({ where: { userId: { in: [canonId, dupId] } } }).catch(() => {});
    await prisma.authSession.deleteMany({ where: { userId: { in: [canonId, dupId] } } }).catch(() => {});
    await prisma.authIdentity.deleteMany({ where: { userId: { in: [canonId, dupId] } } }).catch(() => {});
    await prisma.otpChallenge.deleteMany({ where: { userId: { in: [canonId, dupId] } } }).catch(() => {});
    await prisma.otpChallenge.deleteMany({ where: { phoneNumber: { in: [`e_${suffix}`, `bf_${suffix}`, `cr_${suffix}`, `cr2_${suffix}`] } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [canonId, dupId] } } }).catch(() => {});
    await disconnectPrisma().catch(() => {});
  }
});
