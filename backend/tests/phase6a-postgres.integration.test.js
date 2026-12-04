const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { getPrismaClient } = require('../src/infrastructure/prisma/client');
const UserRepository = require('../src/repositories/UserRepository');
const AccountReconciliationService = require('../src/services/AccountReconciliationService');

const RUN_PG = process.env.RUN_POSTGRES_INTEGRATION === 'true' && Boolean(process.env.TEST_DATABASE_URL);

test('Phase 6A Live PostgreSQL Integration: Concurrent OTP Claim/Attempts & Transactional Account Merge', { skip: !RUN_PG }, async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  const prisma = getPrismaClient();
  const userRepo = new UserRepository(prisma);
  const recon = new AccountReconciliationService({ prisma });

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
    await prisma.authIdentity.create({
      data: { userId: dupId, provider: 'google', providerSubject: `g_${suffix}`, providerEmail: emailDual },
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
      authId: `g_${suffix}`,
      email: emailDual,
      provider: 'google',
      isEmailVerified: true,
    });
    assert.equal(resolved.id, canonId);

    // 4. Dry-run classification runs cleanly against real PostgreSQL
    const report = await recon.generateDryRunReport();
    assert.ok(report.totalUsersScanned >= 2);
  } finally {
    await prisma.authIdentity.deleteMany({ where: { userId: { in: [canonId, dupId] } } }).catch(() => {});
    await prisma.otpChallenge.deleteMany({ where: { phoneNumber: { in: [`e_${suffix}`, `bf_${suffix}`] } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [canonId, dupId] } } }).catch(() => {});
  }
});
