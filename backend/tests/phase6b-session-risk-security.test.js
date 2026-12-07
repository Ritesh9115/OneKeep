const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const AuthService = require('../src/modules/auth/auth.service');
const SessionService = require('../src/modules/auth/session.service');
const RbacService = require('../src/modules/rbac/rbac.service');
const { RiskStepUpService } = require('../src/modules/auth/riskStepUp.service');
const { requireMfa, requireStepUp } = require('../src/middleware/auth/authorize');

function createInMemoryPhase6bPrisma() {
  const sessions = [];
  const audits = [];
  const stepUps = [];
  const recoveries = [];

  return {
    sessions,
    audits,
    stepUps,
    recoveries,
    user: {
      findUnique: async ({ where }) => ({
        id: where.id,
        email: 'admin-target@wynkie.in',
        emailVerifiedAt: new Date(),
      }),
    },
    authSession: {
      create: async ({ data }) => {
        const row = {
          id: crypto.randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
          lastRotatedAt: null,
          previousRefreshTokenHash: null,
          ...data,
        };
        sessions.push(row);
        return row;
      },
      findUnique: async ({ where }) => {
        const found = sessions.find((s) => s.id === where.id);
        return found ? { ...found } : null;
      },
      findFirst: async ({ where }) =>
        sessions.find((s) => {
          if (where.supabaseSessionId && s.supabaseSessionId !== where.supabaseSessionId) return false;
          if (where.userId && s.userId !== where.userId) return false;
          return true;
        }) || null,
      findMany: async ({ where }) =>
        sessions
          .filter((s) => {
            if (where.userId && s.userId !== where.userId) return false;
            if (where.isRevoked !== undefined && s.isRevoked !== where.isRevoked) return false;
            if (where.expiresAt?.gt && !(s.expiresAt > where.expiresAt.gt)) return false;
            return true;
          })
          .sort((a, b) => new Date(b.lastActivityAt) - new Date(a.lastActivityAt)),
      count: async ({ where }) =>
        sessions.filter((s) => s.userId === where.userId && !s.isRevoked && s.expiresAt > new Date()).length,
      update: async ({ where, data }) => {
        const row = sessions.find((s) => s.id === where.id);
        if (!row) throw new Error('Not found');
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const s of sessions) {
          if (where.id && typeof where.id === 'string' && s.id !== where.id) continue;
          if (where.id?.not && s.id === where.id.not) continue;
          if (Array.isArray(where.NOT)) {
            const excluded = where.NOT.some((n) => (n.id && s.id === n.id) || (n.supabaseSessionId && s.supabaseSessionId === n.supabaseSessionId));
            if (excluded) continue;
          }
          if (where.userId && s.userId !== where.userId) continue;
          if (where.isRevoked !== undefined && s.isRevoked !== where.isRevoked) continue;
          if (where.tokenGeneration !== undefined && s.tokenGeneration !== where.tokenGeneration) continue;
          if (where.refreshLockId !== undefined && s.refreshLockId !== where.refreshLockId) continue;
          if (Array.isArray(where.OR)) {
            const ok = where.OR.some((c) => {
              if (c.refreshLockExpiresAt === null) return !s.refreshLockExpiresAt;
              if (c.refreshLockExpiresAt?.lt) return s.refreshLockExpiresAt && s.refreshLockExpiresAt < c.refreshLockExpiresAt.lt;
              return false;
            });
            if (!ok) continue;
          }
          if (data.tokenGeneration?.increment) {
            s.tokenGeneration = (s.tokenGeneration || 1) + data.tokenGeneration.increment;
          }
          const patch = { ...data };
          delete patch.tokenGeneration;
          Object.assign(s, patch);
          count += 1;
        }
        return { count };
      },
    },
    authAuditEvent: {
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        audits.push(row);
        return row;
      },
      count: async ({ where }) =>
        audits.filter((a) => {
          if (where.userId && a.userId !== where.userId) return false;
          if (where.eventType?.in && !where.eventType.in.includes(a.eventType)) return false;
          if (where.eventType && typeof where.eventType === 'string' && a.eventType !== where.eventType) return false;
          if (where.createdAt?.gte && a.createdAt < where.createdAt.gte) return false;
          return true;
        }).length,
      findMany: async ({ where = {}, orderBy, take } = {}) => {
        let rows = audits
          .map((a, idx) => ({ a, idx }))
          .filter(({ a }) => {
            if (where.userId && a.userId !== where.userId) return false;
            if (where.eventType?.in && !where.eventType.in.includes(a.eventType)) return false;
            if (where.eventType && typeof where.eventType === 'string' && a.eventType !== where.eventType) return false;
            return true;
          });
        if (orderBy?.createdAt === 'desc') {
          rows.sort((x, y) => (y.a.createdAt - x.a.createdAt) || (y.idx - x.idx));
        }
        let result = rows.map((r) => r.a);
        if (typeof take === 'number') result = result.slice(0, take);
        return result;
      },
    },
    authStepUpChallenge: {
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), verifiedAt: null, consumedAt: null, proofTokenHash: null, createdAt: new Date(), ...data };
        stepUps.push(row);
        return row;
      },
      findUnique: async ({ where }) => stepUps.find((c) => c.id === where.id) || null,
      findFirst: async ({ where }) =>
        stepUps.find((c) => {
          if (where.userId && c.userId !== where.userId) return false;
          if (where.proofTokenHash && c.proofTokenHash !== where.proofTokenHash) return false;
          if (where.action && c.action !== where.action) return false;
          if (where.consumedAt === null && c.consumedAt !== null) return false;
          if (where.verifiedAt?.not === null && c.verifiedAt === null) return false;
          if (where.expiresAt?.gt && !(c.expiresAt > where.expiresAt.gt)) return false;
          return true;
        }) || null,
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const c of stepUps) {
          if (where.id && c.id !== where.id) continue;
          if (where.userId && c.userId !== where.userId) continue;
          if (where.proofTokenHash && c.proofTokenHash !== where.proofTokenHash) continue;
          if (where.action && c.action !== where.action) continue;
          if (where.verifiedAt === null && c.verifiedAt !== null) continue;
          if (where.consumedAt === null && c.consumedAt !== null) continue;
          if (where.expiresAt?.gt && !(c.expiresAt > where.expiresAt.gt)) continue;
          if (where.attemptCount?.lt && !(c.attemptCount < where.attemptCount.lt)) continue;
          if (data.attemptCount?.increment) {
            c.attemptCount += data.attemptCount.increment;
          }
          const patch = { ...data };
          delete patch.attemptCount;
          Object.assign(c, patch);
          count += 1;
        }
        return { count };
      },
    },
    adminRecoveryRequest: {
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), createdAt: new Date(), approvedAt: null, completedAt: null, recoveryTokenHash: null, ...data };
        recoveries.push(row);
        return row;
      },
      findUnique: async ({ where }) => recoveries.find((r) => r.id === where.id) || null,
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const r of recoveries) {
          if (where.id && r.id !== where.id) continue;
          if (where.targetUserId && r.targetUserId !== where.targetUserId) continue;
          if (where.status && r.status !== where.status) continue;
          if (where.expiresAt?.gt && !(r.expiresAt > where.expiresAt.gt)) continue;
          Object.assign(r, data);
          count += 1;
        }
        return { count };
      },
    },
  };
}

test('Phase 6B Part 1 & 5: Multi-Device Session Management, Sanitised Metadata, Ownership & Cross-Instance Revocation', async () => {
  const prisma = createInMemoryPhase6bPrisma();
  const sessionSvcA = new SessionService(prisma);
  const sessionSvcB = new SessionService(prisma);
  const authA = new AuthService({ prisma, sessionService: sessionSvcA });

  const u1 = crypto.randomUUID();
  const u2 = crypto.randomUUID();

  const sShop = await sessionSvcA.createSession({
    userId: u1,
    portal: 'SHOP',
    deviceType: 'WEB',
    userAgent: 'Mozilla/5.0 Chrome/120.0 Macintosh',
    ipAddress: '192.168.10.44',
  });
  const sVendor = await sessionSvcA.createSession({
    userId: u1,
    portal: 'VENDOR',
    deviceType: 'WEB',
    userAgent: 'Mozilla/5.0 Firefox/121.0 Windows',
    ipAddress: '10.0.4.99',
  });
  await sessionSvcA.createSession({ userId: u2, portal: 'SHOP', deviceType: 'MOBILE', ipAddress: '172.16.0.5' });

  const list = await authA.getSessions(u1, sShop.sessionId);
  assert.equal(list.length, 2);
  assert.equal(list.every((s) => s.userId === u1), true);
  assert.equal(list.find((s) => s.id === sShop.sessionId).isCurrent, true);
  assert.equal(list.find((s) => s.id === sVendor.sessionId).portal, 'VENDOR');
  // Never expose raw supabaseSessionId, refreshTokenHash, or full IP
  for (const s of list) {
    assert.equal(s.supabaseSessionId, undefined);
    assert.equal(s.refreshTokenHash, undefined);
    assert.ok(s.maskedIp.endsWith('.***'));
  }

  // Ownership check: u2 cannot revoke u1's session
  await assert.rejects(
    () => authA.revokeSession(u2, sVendor.sessionId),
    (e) => e.statusCode === 403
  );

  // Cross-instance revocation + idempotency
  await authA.revokeSession(u1, sVendor.sessionId, { portal: 'SHOP' });
  await assert.rejects(
    () => sessionSvcB.validateSession(sVendor.sessionId),
    (e) => e.statusCode === 401 && e.errorCode === 'SESSION_REVOKED'
  );
  const idem = await sessionSvcB.revokeSession(u1, sVendor.sessionId);
  assert.equal(idem.success, true);

  // Logout-other-devices preserves current session
  const sExtra = await sessionSvcA.createSession({ userId: u1, portal: 'DELIVERY' });
  await authA.revokeOtherSessions(u1, sShop.sessionId);
  const afterOthers = await authA.getSessions(u1, sShop.sessionId);
  assert.equal(afterOthers.length, 1);
  assert.equal(afterOthers[0].id, sShop.sessionId);
  await assert.rejects(() => sessionSvcB.validateSession(sExtra.sessionId), (e) => e.statusCode === 401);

  // RbacService.revokeRole immediately revokes active user sessions
  const rbac = new RbacService({
    userRepository: {
      prisma,
      revokePlatformRole: async () => ({ revoked: true }),
    },
  });
  await rbac.revokeRole({ userId: u1, roleCode: 'CORE_ADMIN', revokedByUserId: u2 });
  await assert.rejects(() => sessionSvcA.validateSession(sShop.sessionId), (e) => e.statusCode === 401);
});

test('Phase 6B Part 2: Concurrency-Safe Refresh-Token Rotation, Grace Window, Replay Detection & Multi-Instance Safety', async () => {
  const prisma = createInMemoryPhase6bPrisma();
  const sessionSvcA = new SessionService(prisma);
  const sessionSvcB = new SessionService(prisma);

  const userId = crypto.randomUUID();
  const mockUserRepo = {
    findUserWithRolesAndPermissions: async () => ({
      user: { id: userId, email: 'rot@wynkie.in', displayName: 'Rotator' },
      platformRoles: ['CUSTOMER'],
      permissions: [],
      vendorScopes: [],
      isActive: true,
      isSuspended: false,
    }),
  };

  let supaRefreshCount = 0;
  const makeSupabaseAnon = () => ({
    auth: {
      refreshSession: async ({ refresh_token }) => {
        supaRefreshCount += 1;
        await new Promise((r) => setTimeout(r, 25));
        return {
          data: {
            session: {
              access_token: `acc_${supaRefreshCount}`,
              refresh_token: `rt_gen_${supaRefreshCount + 1}_${refresh_token.slice(0, 4)}`,
            },
          },
          error: null,
        };
      },
    },
  });

  const authA = new AuthService({ prisma, sessionService: sessionSvcA, userRepository: mockUserRepo, supabaseAnon: makeSupabaseAnon() });
  const authB = new AuthService({ prisma, sessionService: sessionSvcB, userRepository: mockUserRepo, supabaseAnon: makeSupabaseAnon() });
  authA._isSupabaseAnonConfigured = () => true;
  authB._isSupabaseAnonConfigured = () => true;

  const initialRt = 'rt_initial_secret_1';
  const created = await sessionSvcA.createSession({
    userId,
    portal: 'SHOP',
    refreshTokenHash: authA._hashRefreshToken(initialRt),
  });

  // 1. Concurrent refresh across two backend instances with the same token:
  // Only ONE wins the PostgreSQL tokenGeneration CAS; no divergent states!
  const [resA, resB] = await Promise.allSettled([
    authA.refreshSession({ sessionId: created.sessionId, userId, refreshToken: initialRt }),
    authB.refreshSession({ sessionId: created.sessionId, userId, refreshToken: initialRt }),
  ]);
  const wins = [resA, resB].filter((r) => r.status === 'fulfilled');
  const conflicts = [resA, resB].filter((r) => r.status === 'rejected');
  assert.equal(wins.length, 1);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].reason.statusCode, 409);

  const rotatedRt = wins[0].value._refreshToken;
  const dbSess = await prisma.authSession.findUnique({ where: { id: created.sessionId } });
  assert.equal(dbSess.tokenGeneration, 2);

  // 2. Refresh after process restart (fresh AuthService instance, empty local cache) succeeds with new token
  const authRestarted = new AuthService({ prisma, sessionService: sessionSvcA, userRepository: mockUserRepo, supabaseAnon: makeSupabaseAnon() });
  authRestarted._isSupabaseAnonConfigured = () => true;
  const resRestarted = await authRestarted.refreshSession({ sessionId: created.sessionId, userId, refreshToken: rotatedRt });
  assert.equal(resRestarted.success, true);
  const dbSessAfterRestart = await prisma.authSession.findUnique({ where: { id: created.sessionId } });
  assert.equal(dbSessAfterRestart.tokenGeneration, 3);

  // 3. Replaying old consumed token (initialRt) outside grace window / older generation -> REPLAY DETECTED -> session revoked!
  await assert.rejects(
    () => authB.refreshSession({ sessionId: created.sessionId, userId, refreshToken: initialRt }),
    (e) => e.statusCode === 401 && e.errorCode === 'SESSION_REVOKED'
  );
  const dbSessRevoked = await prisma.authSession.findUnique({ where: { id: created.sessionId } });
  assert.equal(dbSessRevoked.isRevoked, true);
  assert.equal(dbSessRevoked.revocationReason, 'REFRESH_TOKEN_REPLAY_DETECTED');
  assert.ok(prisma.audits.some((a) => a.eventType === 'REFRESH_TOKEN_REPLAY_DETECTED'));
});

test('Phase 6B Part 3 & 4: Risk-Based Step-Up Policy, Single-Use Proofs, AAL2 Enforcement & Dual-Control Admin Recovery', async () => {
  const prisma = createInMemoryPhase6bPrisma();
  const sessionSvc = new SessionService(prisma);
  const deletedFactors = [];
  let deliveredRecoveryToken = null;
  let failFactorDeleteOnce = false;
  const riskSvc = new RiskStepUpService({
    prisma,
    sessionService: sessionSvc,
    emailService: {
      sendAuthenticationEmail: async ({ token }) => {
        deliveredRecoveryToken = token;
      },
    },
    supabaseAnon: {
      auth: {
        signInWithPassword: async ({ password }) =>
          password === 'CorrectPass@2026'
            ? { data: { session: { access_token: 'reauth-ok' } }, error: null }
            : { data: null, error: { message: 'Invalid login' } },
      },
    },
    supabaseAdmin: {
      auth: {
        admin: {
          mfa: {
            listFactors: async () => ({ data: { factors: [{ id: 'totp-factor-1', status: 'verified' }] } }),
            deleteFactor: async ({ id }) => {
              if (failFactorDeleteOnce) {
                failFactorDeleteOnce = false;
                return { error: { message: 'TEMP_PROVIDER_ERROR' } };
              }
              deletedFactors.push(id);
              return { error: null };
            },
          },
        },
      },
    },
  });

  const userId = crypto.randomUUID();
  const otherUserId = crypto.randomUUID();
  const sess = await sessionSvc.createSession({ userId, portal: 'VENDOR' });

  // 1. Risk signals elevate PASSWORD_CHANGE from RECENT_AUTH -> STEP_UP on repeated failures
  for (let i = 0; i < 3; i++) {
    await prisma.authAuditEvent.create({ data: { userId, eventType: 'STEP_UP_FAILED', portal: 'VENDOR', status: 'FAILED' } });
  }
  const evalRes = await riskSvc.evaluateRiskSignals({ userId, session: sess, roles: ['VENDOR_OWNER'], action: 'PASSWORD_CHANGE' });
  assert.equal(evalRes.baseLevel, 'RECENT_AUTH');
  assert.equal(evalRes.requiredLevel, 'STEP_UP');
  assert.equal(evalRes.elevated, true);
  assert.ok(evalRes.signals.includes('REPEATED_FAILED_AUTH'));

  // 2. Step-up challenge issue, wrong password fail, valid password verify, single-use proof consumption
  const issued = await riskSvc.issueChallenge({
    userId,
    sessionId: sess.sessionId,
    action: 'PAYOUT_ACCOUNT_UPDATE',
    targetId: 'payout-1',
    verificationMethod: 'PASSWORD',
    email: 'owner@wynkie.in',
  });
  await assert.rejects(
    () => riskSvc.verifyChallenge({ userId, sessionId: sess.sessionId, challengeId: issued.challengeId, password: 'Wrong', email: 'owner@wynkie.in' }),
    (e) => e.statusCode === 403
  );
  const verified = await riskSvc.verifyChallenge({
    userId,
    sessionId: sess.sessionId,
    challengeId: issued.challengeId,
    password: 'CorrectPass@2026',
    email: 'owner@wynkie.in',
  });
  assert.equal(verified.verified, true);
  assert.ok(verified.stepUpProof);

  // Wrong user / wrong action / wrong target rejected
  await assert.rejects(
    () => riskSvc.consumeProof({ userId: otherUserId, sessionId: sess.sessionId, action: 'PAYOUT_ACCOUNT_UPDATE', targetId: 'payout-1', proofToken: verified.stepUpProof }),
    (e) => e.statusCode === 403
  );
  await assert.rejects(
    () => riskSvc.consumeProof({ userId, sessionId: sess.sessionId, action: 'ADMIN_ROLE_CHANGE', targetId: 'payout-1', proofToken: verified.stepUpProof }),
    (e) => e.statusCode === 403
  );
  await assert.rejects(
    () => riskSvc.consumeProof({ userId, sessionId: sess.sessionId, action: 'PAYOUT_ACCOUNT_UPDATE', targetId: 'payout-OTHER', proofToken: verified.stepUpProof }),
    (e) => e.statusCode === 403
  );

  // Valid single-use consumption succeeds once, replay fails
  const okConsume = await riskSvc.consumeProof({
    userId,
    sessionId: sess.sessionId,
    action: 'PAYOUT_ACCOUNT_UPDATE',
    targetId: 'payout-1',
    proofToken: verified.stepUpProof,
  });
  assert.equal(okConsume.consumed, true);
  await assert.rejects(
    () => riskSvc.consumeProof({ userId, sessionId: sess.sessionId, action: 'PAYOUT_ACCOUNT_UPDATE', targetId: 'payout-1', proofToken: verified.stepUpProof }),
    (e) => e.statusCode === 403
  );

  // 3. Privileged AAL2 middleware check
  let mfaErr = null;
  requireMfa({ auth: { userId, aal: 'aal1' } }, {}, (e) => { mfaErr = e; });
  assert.equal(mfaErr?.statusCode, 403);
  let mfaOk = false;
  requireMfa({ auth: { userId, aal: 'aal2' } }, {}, (e) => { if (!e) mfaOk = true; });
  assert.equal(mfaOk, true);

  // 4. Dual-control Administrator Lost-MFA Recovery
  const adminTarget = crypto.randomUUID();
  const adminApprover = crypto.randomUUID();
  const adminSess = await sessionSvc.createSession({ userId: adminTarget, portal: 'ADMIN' });
  const recReq = await riskSvc.requestAdminRecovery({
    userId: adminTarget,
    sessionId: adminSess.sessionId,
    reason: 'Lost authenticator device after phone replacement',
    roles: ['CORE_ADMIN'],
  });
  // Self-approval blocked
  await assert.rejects(
    () => riskSvc.approveAdminRecovery({ requestId: recReq.recoveryRequestId, approverUserId: adminTarget, approverAal: 'aal2', approverRoles: ['CORE_ADMIN'] }),
    (e) => e.statusCode === 403
  );
  // Non-AAL2 approver blocked
  await assert.rejects(
    () => riskSvc.approveAdminRecovery({ requestId: recReq.recoveryRequestId, approverUserId: adminApprover, approverAal: 'aal1', approverRoles: ['CORE_ADMIN'] }),
    (e) => e.statusCode === 403
  );
  // Valid second AAL2 CORE_ADMIN approves -> recoveryToken delivered ONLY to target email, NOT in approver response!
  const approved = await riskSvc.approveAdminRecovery({
    requestId: recReq.recoveryRequestId,
    approverUserId: adminApprover,
    approverAal: 'aal2',
    approverRoles: ['CORE_ADMIN'],
  });
  assert.equal(approved.status, 'APPROVED');
  assert.equal(approved.recoveryToken, undefined);
  assert.equal(approved.deliveryChannel, 'TARGET_VERIFIED_EMAIL');
  assert.ok(deliveredRecoveryToken);

  // Crash / transient failure during factor deletion leaves status COMPLETING (not COMPLETED) and retryable
  failFactorDeleteOnce = true;
  await assert.rejects(
    () => riskSvc.completeAdminRecovery({ requestId: recReq.recoveryRequestId, userId: adminTarget, recoveryToken: deliveredRecoveryToken }),
    (e) => e.statusCode === 503
  );
  const midRec = await prisma.adminRecoveryRequest.findUnique({ where: { id: recReq.recoveryRequestId } });
  assert.equal(midRec.status, 'COMPLETING');

  // Retry completion succeeds: revokes all sessions, removes old TOTP factors, and marks COMPLETED
  const completed = await riskSvc.completeAdminRecovery({
    requestId: recReq.recoveryRequestId,
    userId: adminTarget,
    recoveryToken: deliveredRecoveryToken,
  });
  assert.equal(completed.completed, true);
  assert.equal(completed.requiresMfaReenrollment, true);
  assert.deepEqual(deletedFactors, ['totp-factor-1']);
  const finalRec = await prisma.adminRecoveryRequest.findUnique({ where: { id: recReq.recoveryRequestId } });
  assert.equal(finalRec.status, 'COMPLETED');
  await assert.rejects(() => sessionSvc.validateSession(adminSess.sessionId), (e) => e.statusCode === 401);

  // requireStepUp middleware denies request without proof
  let stepUpErr = null;
  await requireStepUp('PASSWORD_CHANGE')({ auth: { userId, sessionId: sess.sessionId }, headers: {}, body: {} }, {}, (e) => { stepUpErr = e; });
  assert.equal(stepUpErr?.statusCode, 403);
});

test('Phase 6B Remediation 1: Provider-Success/DB-Failure Recovery, Fenced Redis Lock & MFA Audit Integrity', async () => {
  const prisma = createInMemoryPhase6bPrisma();
  const sessionSvc = new SessionService(prisma);
  const userId = crypto.randomUUID();
  let failDbCasOnce = true;
  let supaCalls = 0;

  // Mock Redis with Lua eval CAS delete fencing
  const redisStore = new Map();
  const mockRedisClient = {
    get: async (k) => redisStore.get(k) || null,
    set: async (k, v, ...args) => {
      if (args.includes('NX') && redisStore.has(k)) return null;
      redisStore.set(k, v);
      return 'OK';
    },
    del: async (k) => (redisStore.delete(k) ? 1 : 0),
    eval: async (_script, _numKeys, key, expectedVal) => {
      if (redisStore.get(key) === expectedVal) {
        redisStore.delete(key);
        return 1;
      }
      return 0;
    },
  };

  let verifiedFactors = [];
  const auth = new AuthService({
    prisma,
    sessionService: {
      validateSession: (sid) => sessionSvc.validateSession(sid),
      rotateSessionRefreshToken: async (sid, args) => {
        if (failDbCasOnce) {
          failDbCasOnce = false;
          throw new Error('TRANSIENT_PG_TIMEOUT');
        }
        return sessionSvc.rotateSessionRefreshToken(sid, args);
      },
    },
    userRepository: {
      findUserWithRolesAndPermissions: async () => ({
        user: { id: userId, email: 'rec@wynkie.in', displayName: 'Rec User' },
        platformRoles: ['CUSTOMER'],
        permissions: [],
        vendorScopes: [],
        isActive: true,
        isSuspended: false,
      }),
    },
    supabaseAnon: {
      auth: {
        refreshSession: async () => {
          supaCalls += 1;
          return {
            data: { session: { access_token: 'acc-rec-1', refresh_token: 'rt-rec-new-2' } },
            error: null,
          };
        },
      },
    },
    supabaseAdmin: {
      auth: {
        admin: {
          mfa: {
            listFactors: async () => ({ data: { factors: verifiedFactors }, error: null }),
          },
        },
      },
    },
  });
  auth._isSupabaseAnonConfigured = () => true;
  auth._isSupabaseAdminConfigured = () => true;
  auth.redisManager = { isAvailable: () => true, getClient: () => mockRedisClient };

  const rt1 = 'rt-rec-old-1';
  const sess = await sessionSvc.createSession({
    userId,
    portal: 'SHOP',
    refreshTokenHash: auth._hashRefreshToken(rt1),
  });

  // 1. Provider succeeds, DB CAS fails transiently -> returns 503 with sealed recovery stored
  await assert.rejects(
    () => auth.refreshSession({ sessionId: sess.sessionId, userId, refreshToken: rt1 }),
    (e) => e.statusCode === 503
  );
  assert.equal(supaCalls, 1);

  // Client retries with rt1 -> recovers sealed rotated pair without calling Supabase again!
  const recovered = await auth.refreshSession({ sessionId: sess.sessionId, userId, refreshToken: rt1 });
  assert.equal(recovered.success, true);
  assert.equal(recovered._refreshToken, 'rt-rec-new-2');
  assert.equal(supaCalls, 1);

  // 2. Fenced Redis lock: stale lockValueA cannot delete Instance B's lockValueB
  redisStore.set('onekeep:auth:rt:lock:s-lock', 'lock-B');
  await auth._releaseRefreshLock('s-lock', 'lock-A-expired');
  assert.equal(redisStore.get('onekeep:auth:rt:lock:s-lock'), 'lock-B');
  await auth._releaseRefreshLock('s-lock', 'lock-B');
  assert.equal(redisStore.has('onekeep:auth:rt:lock:s-lock'), false);

  // 3. MFA audit-event integrity: cannot forge MFA_ENROLLED without verified factor on Supabase
  await assert.rejects(
    () => auth.auditMfaTransition({ userId, sessionId: sess.sessionId, aal: 'aal1', eventType: 'MFA_ENROLLED', factorId: 'f-1' }),
    (e) => e.statusCode === 403
  );
  // Client-reported failure stored as UNTRUSTED_TELEMETRY
  const tel = await auth.auditMfaTransition({ userId, sessionId: sess.sessionId, aal: 'aal1', eventType: 'MFA_CHALLENGE_FAILED' });
  assert.equal(tel.eventType, 'CLIENT_MFA_TELEMETRY');
  assert.equal(tel.authoritative, false);
  // When Supabase confirms verified factor, authoritative MFA_ENROLLED succeeds
  verifiedFactors = [{ id: 'f-1', status: 'verified' }];
  const enrolled = await auth.auditMfaTransition({ userId, sessionId: sess.sessionId, aal: 'aal2', eventType: 'MFA_ENROLLED', factorId: 'f-1' });
  assert.equal(enrolled.authoritative, true);
  // Duplicate MFA_ENROLLED for same factor is deduplicated
  const dupEnroll = await auth.auditMfaTransition({ userId, sessionId: sess.sessionId, aal: 'aal2', eventType: 'MFA_ENROLLED', factorId: 'f-1' });
  assert.equal(dupEnroll.duplicate, true);
  // Cannot claim MFA_REMOVED while factor is still verified
  await assert.rejects(
    () => auth.auditMfaTransition({ userId, sessionId: sess.sessionId, aal: 'aal2', eventType: 'MFA_REMOVED', factorId: 'f-1' }),
    (e) => e.statusCode === 409
  );
  // Once provider confirms factor is removed, authoritative MFA_REMOVED succeeds once, then replay is rejected
  verifiedFactors = [];
  const removed = await auth.auditMfaTransition({ userId, sessionId: sess.sessionId, aal: 'aal2', eventType: 'MFA_REMOVED', factorId: 'f-1' });
  assert.equal(removed.authoritative, true);
  await assert.rejects(
    () => auth.auditMfaTransition({ userId, sessionId: sess.sessionId, aal: 'aal2', eventType: 'MFA_REMOVED', factorId: 'f-1' }),
    (e) => e.statusCode === 409
  );
  // Cannot claim MFA_REMOVED for a factor that was never enrolled
  await assert.rejects(
    () => auth.auditMfaTransition({ userId, sessionId: sess.sessionId, aal: 'aal2', eventType: 'MFA_REMOVED', factorId: 'never-enrolled' }),
    (e) => e.statusCode === 409
  );
});

test('Phase 6B Remediation 2: Durable PG Refresh Reservation, AAD Encryption, Admin Email Rollback & Route Policy Completeness', async () => {
  const prisma = createInMemoryPhase6bPrisma();
  const sessionSvcA = new SessionService(prisma);
  const sessionSvcB = new SessionService(prisma);
  const { encryptRefreshPayload, decryptRefreshPayload } = require('../src/modules/auth/sessionCookie');

  // 1. AAD-bound AES-256-GCM encryption: wrong session/generation AAD fails closed
  const aad = 'sess-1:hash-1:1';
  const sealed = encryptRefreshPayload({ sessionId: 'sess-1', refreshToken: 'rt-secret', accessToken: 'at-secret', userId: 'u-1', aad });
  assert.ok(sealed);
  assert.equal(decryptRefreshPayload(sealed, { aad }).refreshToken, 'rt-secret');
  assert.equal(decryptRefreshPayload(sealed, { aad: 'sess-2:hash-1:1' }), null);
  assert.equal(decryptRefreshPayload(sealed, { aad: 'sess-1:hash-1:2' }), null);

  // 2. Durable PostgreSQL reservation prevents concurrent provider refresh even when Redis is completely offline
  const uId = crypto.randomUUID();
  const s = await sessionSvcA.createSession({ userId: uId, portal: 'SHOP', refreshTokenHash: 'h1' });
  const rA = await sessionSvcA.acquireRefreshReservation(s.sessionId, { expectedGeneration: 1, leaseMs: 15000 });
  const rB = await sessionSvcB.acquireRefreshReservation(s.sessionId, { expectedGeneration: 1, leaseMs: 15000 });
  assert.equal(rA.acquired, true);
  assert.equal(rB.acquired, false);

  // 3. Stale lock holder cannot overwrite newer generation after lease expiry
  const rowRef = prisma.sessions.find((x) => x.id === s.sessionId);
  rowRef.refreshLockExpiresAt = new Date(Date.now() - 5000);
  const rNew = await sessionSvcB.acquireRefreshReservation(s.sessionId, { expectedGeneration: 1, leaseMs: 15000 });
  assert.equal(rNew.acquired, true);
  assert.notEqual(rNew.lockId, rA.lockId);
  const staleRot = await sessionSvcA.rotateSessionRefreshToken(s.sessionId, {
    expectedGeneration: 1,
    expectedLockId: rA.lockId,
    incomingHash: 'h1',
    newHash: 'h2-stale',
  });
  assert.equal(staleRot.rotated, false);
  const validRot = await sessionSvcB.rotateSessionRefreshToken(s.sessionId, {
    expectedGeneration: 1,
    expectedLockId: rNew.lockId,
    incomingHash: 'h1',
    newHash: 'h2-winner',
  });
  assert.equal(validRot.rotated, true);

  // 4. Admin recovery email delivery failure rolls back APPROVED -> PENDING_APPROVAL
  const failRisk = new RiskStepUpService({
    prisma,
    sessionService: sessionSvcA,
    emailService: {
      sendAuthenticationEmail: async () => {
        throw new Error('SMTP_DOWN');
      },
    },
  });
  const reqRec = await failRisk.requestAdminRecovery({
    userId: uId,
    reason: 'Lost authenticator device rollback test',
    roles: ['CORE_ADMIN'],
  });
  await assert.rejects(
    () => failRisk.approveAdminRecovery({ requestId: reqRec.recoveryRequestId, approverUserId: crypto.randomUUID(), approverAal: 'aal2', approverRoles: ['CORE_ADMIN'] }),
    (e) => e.statusCode === 503
  );
  const rolledBack = await prisma.adminRecoveryRequest.findUnique({ where: { id: reqRec.recoveryRequestId } });
  assert.equal(rolledBack.status, 'PENDING_APPROVAL');
  assert.equal(rolledBack.recoveryTokenHash, null);

  // 5. Route-policy completeness scanner across registered Express routers
  const authRoutes = require('../src/modules/auth/auth.routes');
  const rbacRoutes = require('../src/modules/rbac/rbac.routes');
  const financeRoutes = require('../src/modules/finance/finance.routes');
  const vendorRoutes = require('../src/modules/vendors/vendor.routes');
  const complianceRoutes = require('../src/modules/compliance/compliance.routes');
  const userRoutes = require('../src/modules/users/user.routes');

  const getStackNames = (router, method, path) => {
    const layer = router.stack.find((l) => l.route && l.route.path === path && l.route.methods[method.toLowerCase()]);
    assert.ok(layer, `Expected route ${method.toUpperCase()} ${path} to be registered`);
    return layer.route.stack.map((s) => s.name || '<anonymous>');
  };

  const pwNames = getStackNames(authRoutes, 'POST', '/password/change');
  assert.ok(pwNames.includes('authenticate'));
  assert.ok(pwNames.some((n) => n !== 'authenticate' && n !== 'requireActiveUser'));

  const approveRecNames = getStackNames(authRoutes, 'POST', '/admin-recovery/:requestId/approve');
  assert.ok(approveRecNames.includes('authenticate'));
  assert.ok(approveRecNames.includes('requireMfa'));

  for (const p of ['/assign-role', '/revoke-role']) {
    const names = getStackNames(rbacRoutes, 'POST', p);
    assert.ok(names.includes('authenticate') && names.includes('requireMfa'));
  }
  for (const [m, p] of [['POST', '/payout-accounts'], ['PATCH', '/payout-accounts/:id/primary']]) {
    const names = getStackNames(financeRoutes, m, p);
    assert.ok(names.includes('authenticate') && names.includes('requireMfa'));
  }
  for (const p of ['/:vendorId/transfer-ownership/request', '/:vendorId/transfer-ownership/accept', '/:vendorId/transfer-ownership']) {
    const names = getStackNames(vendorRoutes, 'POST', p);
    assert.ok(names.includes('authenticate') && names.includes('requireMfa'));
  }
  for (const p of ['/documents/:documentId/review', '/rules/:ruleId/approve']) {
    const names = getStackNames(complianceRoutes, 'POST', p);
    assert.ok(names.includes('authenticate') && names.includes('requireMfa'));
  }
  for (const p of ['/:userId/suspend', '/:userId/reactivate']) {
    const names = getStackNames(userRoutes, 'POST', p);
    assert.ok(names.includes('authenticate') && names.includes('requireMfa'));
  }
});

test('Phase 6B Final Acceptance: Reservation Lease Heartbeat Beyond TTL & Parent-Token Replay Rules', async () => {
  const prisma = createInMemoryPhase6bPrisma();
  const sessSvcA = new SessionService(prisma);
  const sessSvcB = new SessionService(prisma);
  const userId = crypto.randomUUID();
  const userRepo = {
    prisma,
    findUserWithRolesAndPermissions: async () => ({
      user: { id: userId, email: 'lease@wynkie.in', name: 'Lease User', authProvider: 'email' },
      isActive: true,
      isSuspended: false,
      roles: ['SHOP_CUSTOMER'],
      permissions: [],
    }),
  };

  let supabaseCalls = 0;
  const slowSupabase = {
    auth: {
      refreshSession: async () => {
        supabaseCalls += 1;
        await new Promise((r) => setTimeout(r, 190));
        return {
          data: { session: { access_token: 'at-slow-2', refresh_token: 'rt-slow-2' } },
          error: null,
        };
      },
    },
  };

  const authA = new AuthService({ prisma, userRepository: userRepo, sessionService: sessSvcA, supabaseAnon: slowSupabase, refreshLeaseMs: 75 });
  const authB = new AuthService({ prisma, userRepository: userRepo, sessionService: sessSvcB, supabaseAnon: slowSupabase, refreshLeaseMs: 75 });
  authA.redisManager = { isAvailable: () => false };
  authB.redisManager = { isAvailable: () => false };
  authA.formatUserProfileFromContext = () => ({ id: userId, email: 'lease@wynkie.in' });
  authB.formatUserProfileFromContext = () => ({ id: userId, email: 'lease@wynkie.in' });

  const s1 = await sessSvcA.createSession({ userId, portal: 'SHOP', refreshTokenHash: authA._hashRefreshToken('rt-slow-1') });

  // 1. Instance A starts slow provider refresh (190ms > 75ms leaseMs); Instance B arrives at 110ms (past initial 75ms TTL)
  const pA = authA.refreshSession({ sessionId: s1.sessionId, userId, refreshToken: 'rt-slow-1' });
  await new Promise((r) => setTimeout(r, 110));
  await assert.rejects(
    () => authB.refreshSession({ sessionId: s1.sessionId, userId, refreshToken: 'rt-slow-1' }),
    (e) => e.statusCode === 409
  );
  const resA = await pA;
  assert.equal(resA._refreshToken, 'rt-slow-2');
  assert.equal(supabaseCalls, 1);

  // 2. Stale request cannot commit after newer generation exists
  const staleCommit = await sessSvcB.rotateSessionRefreshToken(s1.sessionId, {
    expectedGeneration: 1,
    expectedLockId: 'stale-lock',
    incomingHash: authA._hashRefreshToken('rt-slow-1'),
    newHash: authA._hashRefreshToken('rt-stale'),
  });
  assert.equal(staleCommit.rotated, false);

  // 3. Parent-token recovery & strict replay rules
  // Direct parent within 10s grace window succeeds via cache
  const withinGrace = await authA.refreshSession({ sessionId: s1.sessionId, userId, refreshToken: 'rt-slow-1' });
  assert.equal(withinGrace._refreshToken, 'rt-slow-2');

  // Rotate again so rt-slow-1 becomes grandparent (older ancestor) and rt-slow-2 becomes direct parent
  const fastSupabase = {
    auth: {
      refreshSession: async () => ({
        data: { session: { access_token: 'at-3', refresh_token: 'rt-slow-3' } },
        error: null,
      }),
    },
  };
  const authFast = new AuthService({ prisma, userRepository: userRepo, sessionService: sessSvcA, supabaseAnon: fastSupabase });
  authFast.redisManager = { isAvailable: () => false };
  authFast.formatUserProfileFromContext = () => ({ id: userId, email: 'lease@wynkie.in' });
  const r3 = await authFast.refreshSession({ sessionId: s1.sessionId, userId, refreshToken: 'rt-slow-2' });
  assert.equal(r3._refreshToken, 'rt-slow-3');

  // Token belonging to another session is rejected
  const otherSess = await sessSvcA.createSession({ userId: crypto.randomUUID(), portal: 'SHOP', refreshTokenHash: authFast._hashRefreshToken('rt-other') });
  await assert.rejects(
    () => authFast.refreshSession({ sessionId: otherSess.sessionId, userId, refreshToken: 'rt-other' }),
    (e) => e.statusCode === 401
  );

  // Older ancestor token (rt-slow-1) revokes session even within 1s
  await assert.rejects(
    () => authFast.refreshSession({ sessionId: s1.sessionId, userId, refreshToken: 'rt-slow-1' }),
    (e) => e.statusCode === 401
  );

  // Direct parent after 10s reuse interval revokes session
  const s2 = await sessSvcA.createSession({ userId, portal: 'SHOP', refreshTokenHash: authFast._hashRefreshToken('rt-p2') });
  await sessSvcA.rotateSessionRefreshToken(s2.sessionId, {
    expectedGeneration: 1,
    incomingHash: authFast._hashRefreshToken('rt-p2'),
    newHash: authFast._hashRefreshToken('rt-p2-next'),
  });
  await prisma.authSession.update({
    where: { id: s2.sessionId },
    data: { lastRotatedAt: new Date(Date.now() - 12_000) },
  });
  await assert.rejects(
    () => authFast.refreshSession({ sessionId: s2.sessionId, userId, refreshToken: 'rt-p2' }),
    (e) => e.statusCode === 401
  );

  // Replay after explicit revocation is rejected
  await assert.rejects(
    () => authFast.refreshSession({ sessionId: s2.sessionId, userId, refreshToken: 'rt-p2-next' }),
    (e) => e.statusCode === 401
  );
});
