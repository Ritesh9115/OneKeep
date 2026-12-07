// =========================================================================
// WYNKIE — Phase 6B Risk-Based Step-Up & Dual-Control Admin Recovery Service
// Deterministic action-risk policy matrix, single-use step-up challenges,
// and audited dual-control administrator MFA recovery.
// =========================================================================

const crypto = require('crypto');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const ACTION_RISK_POLICY = Object.freeze({
  NORMAL_READ: {
    baseLevel: 'NORMAL',
    maxAuthAgeMinutes: null,
    elevateOnRiskSignals: false,
    description: 'Standard authenticated read operation',
  },
  PASSWORD_CHANGE: {
    baseLevel: 'RECENT_AUTH',
    maxAuthAgeMinutes: 15,
    elevateOnRiskSignals: true,
    description: 'Authenticated account password change',
  },
  EMAIL_OR_PHONE_CHANGE: {
    baseLevel: 'STEP_UP',
    maxAuthAgeMinutes: 10,
    elevateOnRiskSignals: true,
    description: 'Primary verified email or phone change',
  },
  PAYOUT_ACCOUNT_UPDATE: {
    baseLevel: 'STEP_UP',
    maxAuthAgeMinutes: 10,
    elevateOnRiskSignals: true,
    description: 'Vendor payout bank/UPI destination modification',
  },
  VENDOR_STAFF_PRIVILEGE_CHANGE: {
    baseLevel: 'STEP_UP',
    maxAuthAgeMinutes: 15,
    elevateOnRiskSignals: true,
    description: 'Vendor staff role or branch scope modification',
  },
  VENDOR_OWNERSHIP_TRANSFER: {
    baseLevel: 'AAL2',
    maxAuthAgeMinutes: 10,
    elevateOnRiskSignals: true,
    description: 'Bilateral vendor ownership transfer',
  },
  ADMIN_ROLE_CHANGE: {
    baseLevel: 'AAL2',
    maxAuthAgeMinutes: 10,
    elevateOnRiskSignals: true,
    description: 'Platform admin or privileged role assignment/revocation',
  },
  COMPLIANCE_KYC_DECISION: {
    baseLevel: 'AAL2',
    maxAuthAgeMinutes: 15,
    elevateOnRiskSignals: true,
    description: 'Vendor KYC or compliance approval/rejection',
  },
  ADMIN_MFA_RECOVERY: {
    baseLevel: 'DUAL_ADMIN_APPROVAL',
    maxAuthAgeMinutes: 10,
    elevateOnRiskSignals: true,
    description: 'Lost TOTP MFA recovery for CORE_ADMIN (dual control)',
  },
});

const ASSURANCE_RANK = {
  NORMAL: 0,
  RECENT_AUTH: 1,
  STEP_UP: 2,
  AAL2: 3,
  DUAL_ADMIN_APPROVAL: 4,
};

function hashSecret(val) {
  const pepper = process.env.OTP_HMAC_SECRET || process.env.JWT_SECRET || 'wynkie_step_up_pepper';
  return crypto.createHmac('sha256', pepper).update(String(val)).digest('hex');
}

class RiskStepUpService {
  constructor({ prisma, emailService = null, supabaseAnon = null, supabaseAdmin = null, sessionService = null } = {}) {
    this.prisma = prisma;
    this.emailService = emailService;
    this.supabaseAnon = supabaseAnon;
    this.supabaseAdmin = supabaseAdmin;
    this.sessionService = sessionService;
  }

  getPolicyMatrix() {
    return ACTION_RISK_POLICY;
  }

  async _recordAudit({ userId = null, eventType, portal = 'SHOP', status = 'SUCCESS', metadata = {} }) {
    if (this.prisma?.authAuditEvent && typeof this.prisma.authAuditEvent.create === 'function') {
      await this.prisma.authAuditEvent.create({
        data: {
          userId,
          eventType,
          portal,
          status,
          metadata,
        },
      }).catch(() => {});
    }
  }

  /**
   * Deterministic, explainable risk-signal evaluation.
   * Signals can ONLY elevate assurance requirements; never weaken or grant access.
   */
  async evaluateRiskSignals({ userId, session = null, aal = 'aal1', roles = [], action = 'NORMAL_READ' }) {
    const policy = ACTION_RISK_POLICY[action] || ACTION_RISK_POLICY.NORMAL_READ;
    const signals = [];
    const now = Date.now();

    if (session?.createdAt) {
      const ageMs = now - new Date(session.createdAt).getTime();
      if (ageMs < 15 * 60 * 1000 && typeof this.prisma?.authSession?.count === 'function') {
        const activeCount = await this.prisma.authSession.count({
          where: { userId, isRevoked: false, expiresAt: { gt: new Date() } },
        }).catch(() => 1);
        if (activeCount > 1) {
          signals.push('NEW_DEVICE_SESSION');
        }
      }
    }

    if (typeof this.prisma?.authAuditEvent?.count === 'function') {
      const fifteenMinsAgo = new Date(now - 15 * 60 * 1000);
      const dayAgo = new Date(now - 24 * 60 * 60 * 1000);
      const [failedAuths, replayCount] = await Promise.all([
        this.prisma.authAuditEvent.count({
          where: {
            userId,
            eventType: { in: ['AUTH_LOGIN_FAILED', 'STEP_UP_FAILED', 'MFA_CHALLENGE_FAILED'] },
            createdAt: { gte: fifteenMinsAgo },
          },
        }).catch(() => 0),
        this.prisma.authAuditEvent.count({
          where: {
            userId,
            eventType: 'REFRESH_TOKEN_REPLAY_DETECTED',
            createdAt: { gte: dayAgo },
          },
        }).catch(() => 0),
      ]);

      if (failedAuths >= 3) signals.push('REPEATED_FAILED_AUTH');
      if (replayCount >= 1) signals.push('SUSPICIOUS_REFRESH_REPLAY');
    }

    if (Array.isArray(roles) && (roles.includes('CORE_ADMIN') || roles.includes('VENDOR_OWNER'))) {
      signals.push('PRIVILEGED_ROLE');
    }

    let requiredLevel = policy.baseLevel;
    const hasHighRiskSignal =
      signals.includes('REPEATED_FAILED_AUTH') ||
      signals.includes('SUSPICIOUS_REFRESH_REPLAY') ||
      signals.includes('NEW_DEVICE_SESSION');

    if (policy.elevateOnRiskSignals && hasHighRiskSignal && ASSURANCE_RANK[requiredLevel] < ASSURANCE_RANK.STEP_UP) {
      requiredLevel = 'STEP_UP';
    }

    return {
      action,
      baseLevel: policy.baseLevel,
      requiredLevel,
      currentAal: aal || 'aal1',
      signals,
      elevated: requiredLevel !== policy.baseLevel,
    };
  }

  /**
   * Issue a single-use, expiring step-up challenge bound to (userId, sessionId, action, targetId).
   */
  async issueChallenge({
    userId,
    sessionId = null,
    action,
    targetId = null,
    verificationMethod = 'PASSWORD',
    email = null,
    portal = 'SHOP',
    roles = [],
    session = null,
    aal = 'aal1',
  }) {
    if (!userId || !action || !ACTION_RISK_POLICY[action]) {
      throw new AppError('Valid action is required for step-up challenge', 400, ErrorCodes.BAD_REQUEST);
    }

    const evaluation = await this.evaluateRiskSignals({ userId, session, aal, roles, action });
    const method = String(verificationMethod || 'PASSWORD').trim().toUpperCase();
    if (!['PASSWORD', 'EMAIL_OTP', 'AAL2'].includes(method)) {
      throw new AppError('Unsupported step-up verification method', 400, ErrorCodes.BAD_REQUEST);
    }

    let otpPlaintext = null;
    let challengeHash = null;
    if (method === 'EMAIL_OTP') {
      otpPlaintext = crypto.randomInt(100000, 999999).toString();
      challengeHash = hashSecret(otpPlaintext);
      if (email && typeof this.emailService?.sendAuthenticationEmail === 'function') {
        await this.emailService.sendAuthenticationEmail({
          to: email,
          actionType: 'reauthentication',
          token: otpPlaintext,
        }).catch(() => {});
      }
    }

    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    const created = await this.prisma.authStepUpChallenge.create({
      data: {
        userId,
        sessionId,
        action,
        targetId: targetId ? String(targetId).slice(0, 128) : null,
        verificationMethod: method,
        requiredLevel: evaluation.requiredLevel,
        challengeHash,
        attemptCount: 0,
        maxAttempts: 5,
        expiresAt,
      },
    });

    await this._recordAudit({
      userId,
      eventType: 'STEP_UP_CHALLENGE_ISSUED',
      portal,
      status: 'SUCCESS',
      metadata: {
        challengeId: created.id,
        action,
        verificationMethod: method,
        requiredLevel: evaluation.requiredLevel,
        signals: evaluation.signals,
      },
    });

    return {
      challengeId: created.id,
      action,
      requiredLevel: evaluation.requiredLevel,
      verificationMethod: method,
      signals: evaluation.signals,
      expiresAt,
    };
  }

  /**
   * Verify a step-up challenge and mint a single-use proof token bound to the challenge.
   */
  async verifyChallenge({
    userId,
    sessionId = null,
    challengeId,
    password = null,
    otp = null,
    email = null,
    aal = 'aal1',
    portal = 'SHOP',
  }) {
    if (!userId || !challengeId) {
      throw new AppError('challengeId is required', 400, ErrorCodes.BAD_REQUEST);
    }

    const challenge = await this.prisma.authStepUpChallenge.findUnique({
      where: { id: challengeId },
    });

    if (!challenge || challenge.userId !== userId) {
      throw new AppError('Step-up challenge not found', 404, ErrorCodes.NOT_FOUND);
    }
    if (challenge.sessionId && sessionId && challenge.sessionId !== sessionId) {
      throw new AppError('Step-up challenge belongs to a different session', 403, ErrorCodes.FORBIDDEN);
    }
    if (challenge.consumedAt || challenge.verifiedAt) {
      throw new AppError('Step-up challenge has already been used', 409, ErrorCodes.CONFLICT);
    }
    if (new Date(challenge.expiresAt) <= new Date()) {
      throw new AppError('Step-up challenge has expired', 401, ErrorCodes.TOKEN_EXPIRED);
    }
    if (challenge.attemptCount >= challenge.maxAttempts) {
      throw new AppError('Maximum step-up verification attempts exceeded', 429, ErrorCodes.RATE_LIMIT_EXCEEDED);
    }

    let verified = false;
    if (challenge.verificationMethod === 'AAL2') {
      verified = aal === 'aal2';
    } else if (challenge.verificationMethod === 'EMAIL_OTP') {
      if (otp && challenge.challengeHash) {
        const calc = hashSecret(String(otp).trim());
        verified = crypto.timingSafeEqual(Buffer.from(calc, 'hex'), Buffer.from(challenge.challengeHash, 'hex'));
      }
    } else if (challenge.verificationMethod === 'PASSWORD') {
      if (password && email && typeof this.supabaseAnon?.auth?.signInWithPassword === 'function') {
        const res = await this.supabaseAnon.auth.signInWithPassword({
          email: String(email).trim().toLowerCase(),
          password: String(password),
        }).catch(() => null);
        verified = Boolean(!res?.error && res?.data?.session?.access_token);
      }
    }

    if (!verified) {
      await this.prisma.authStepUpChallenge.updateMany({
        where: { id: challenge.id, attemptCount: { lt: challenge.maxAttempts } },
        data: { attemptCount: { increment: 1 } },
      });
      await this._recordAudit({
        userId,
        eventType: 'STEP_UP_FAILED',
        portal,
        status: 'FAILED',
        metadata: { challengeId: challenge.id, action: challenge.action, method: challenge.verificationMethod },
      });
      throw new AppError('Step-up verification failed', 403, ErrorCodes.FORBIDDEN);
    }

    const proofToken = crypto.randomBytes(32).toString('hex');
    const proofTokenHash = hashSecret(proofToken);

    const upd = await this.prisma.authStepUpChallenge.updateMany({
      where: {
        id: challenge.id,
        userId,
        verifiedAt: null,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: {
        verifiedAt: new Date(),
        proofTokenHash,
      },
    });

    if (upd.count !== 1) {
      throw new AppError('Step-up challenge could not be verified', 409, ErrorCodes.CONFLICT);
    }

    await this._recordAudit({
      userId,
      eventType: 'STEP_UP_VERIFIED',
      portal,
      status: 'SUCCESS',
      metadata: { challengeId: challenge.id, action: challenge.action, method: challenge.verificationMethod },
    });

    return {
      verified: true,
      challengeId: challenge.id,
      action: challenge.action,
      stepUpProof: proofToken,
      expiresAt: challenge.expiresAt,
    };
  }

  /**
   * Atomically consume a verified single-use step-up proof bound to (userId, sessionId, action, targetId).
   */
  async consumeProof({ userId, sessionId = null, action, targetId = null, proofToken }) {
    if (!userId || !action || !proofToken) {
      throw new AppError('Step-up verification proof is required for this sensitive operation', 403, ErrorCodes.FORBIDDEN);
    }

    const proofTokenHash = hashSecret(String(proofToken).trim());
    const now = new Date();

    const candidate = await this.prisma.authStepUpChallenge.findFirst({
      where: {
        userId,
        proofTokenHash,
        action,
        consumedAt: null,
        verifiedAt: { not: null },
        expiresAt: { gt: now },
      },
    });

    if (!candidate) {
      throw new AppError('Invalid, expired, or already consumed step-up proof', 403, ErrorCodes.FORBIDDEN);
    }
    if (candidate.sessionId && sessionId && candidate.sessionId !== sessionId) {
      throw new AppError('Step-up proof is bound to a different session', 403, ErrorCodes.FORBIDDEN);
    }
    if (candidate.targetId && targetId && candidate.targetId !== String(targetId)) {
      throw new AppError('Step-up proof is bound to a different target resource', 403, ErrorCodes.FORBIDDEN);
    }

    const consumed = await this.prisma.authStepUpChallenge.updateMany({
      where: {
        id: candidate.id,
        userId,
        proofTokenHash,
        action,
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: { consumedAt: now },
    });

    if (consumed.count !== 1) {
      throw new AppError('Step-up proof was already consumed', 403, ErrorCodes.FORBIDDEN);
    }

    return { consumed: true, challengeId: candidate.id };
  }

  // =========================================================================
  // DUAL-CONTROL ADMINISTRATOR LOST-MFA RECOVERY
  // =========================================================================

  async requestAdminRecovery({ userId, sessionId = null, reason, roles = [], portal = 'ADMIN' }) {
    if (!Array.isArray(roles) || !roles.includes('CORE_ADMIN')) {
      throw new AppError('Administrator recovery is restricted to CORE_ADMIN accounts', 403, ErrorCodes.FORBIDDEN);
    }
    if (!reason || String(reason).trim().length < 10) {
      throw new AppError('A detailed recovery reason (min 10 characters) is required', 400, ErrorCodes.BAD_REQUEST);
    }

    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const reqRecord = await this.prisma.adminRecoveryRequest.create({
      data: {
        targetUserId: userId,
        requestedBySessionId: sessionId,
        reason: String(reason).trim().slice(0, 500),
        status: 'PENDING_APPROVAL',
        expiresAt,
      },
    });

    await this._recordAudit({
      userId,
      eventType: 'ADMIN_RECOVERY_REQUESTED',
      portal,
      status: 'PENDING_APPROVAL',
      metadata: { recoveryRequestId: reqRecord.id, sessionId },
    });

    return {
      recoveryRequestId: reqRecord.id,
      status: reqRecord.status,
      expiresAt: reqRecord.expiresAt,
    };
  }

  async approveAdminRecovery({ requestId, approverUserId, approverAal, approverRoles = [], portal = 'ADMIN' }) {
    if (!Array.isArray(approverRoles) || !approverRoles.includes('CORE_ADMIN') || approverAal !== 'aal2') {
      throw new AppError('AAL2-verified CORE_ADMIN authorization is required to approve recovery', 403, ErrorCodes.MFA_REQUIRED);
    }

    const record = await this.prisma.adminRecoveryRequest.findUnique({ where: { id: requestId } });
    if (!record) {
      throw new AppError('Admin recovery request not found', 404, ErrorCodes.NOT_FOUND);
    }
    if (record.targetUserId === approverUserId) {
      throw new AppError('Dual-control invariant: an administrator cannot approve their own MFA recovery', 403, ErrorCodes.FORBIDDEN);
    }
    if (record.status !== 'PENDING_APPROVAL' || new Date(record.expiresAt) <= new Date()) {
      throw new AppError('Recovery request is expired or no longer pending approval', 409, ErrorCodes.CONFLICT);
    }

    const recoveryToken = crypto.randomBytes(32).toString('hex');
    const recoveryTokenHash = hashSecret(recoveryToken);

    const updated = await this.prisma.adminRecoveryRequest.updateMany({
      where: { id: requestId, status: 'PENDING_APPROVAL', expiresAt: { gt: new Date() } },
      data: {
        status: 'APPROVED',
        approvedByAdminId: approverUserId,
        approvedAt: new Date(),
        recoveryTokenHash,
      },
    });
    if (updated.count !== 1) {
      throw new AppError('Recovery request was already adjudicated', 409, ErrorCodes.CONFLICT);
    }

    // Deliver single-use recovery token ONLY to the target admin's verified email (never to approver response)
    let targetEmail = null;
    if (typeof this.prisma?.user?.findUnique === 'function') {
      const targetUser = await this.prisma.user.findUnique({
        where: { id: record.targetUserId },
        select: { email: true, emailVerifiedAt: true },
      }).catch(() => null);
      if (targetUser?.email && targetUser?.emailVerifiedAt) {
        targetEmail = targetUser.email;
      }
    }
    if (targetEmail && typeof this.emailService?.sendAuthenticationEmail === 'function') {
      try {
        await this.emailService.sendAuthenticationEmail({
          to: targetEmail,
          actionType: 'reauthentication',
          token: recoveryToken,
        });
      } catch {
        // Roll back approval if email delivery fails so no un-delivered approval remains active
        await this.prisma.adminRecoveryRequest.updateMany({
          where: { id: requestId, status: 'APPROVED' },
          data: { status: 'PENDING_APPROVAL', approvedByAdminId: null, approvedAt: null, recoveryTokenHash: null },
        }).catch(() => {});
        throw new AppError('Unable to deliver recovery token to target admin verified email', 503, ErrorCodes.SERVICE_UNAVAILABLE);
      }
    }

    await this._recordAudit({
      userId: record.targetUserId,
      eventType: 'ADMIN_RECOVERY_APPROVED',
      portal,
      status: 'APPROVED',
      metadata: {
        recoveryRequestId: requestId,
        approvedByAdminId: approverUserId,
        deliveryChannel: targetEmail ? 'TARGET_VERIFIED_EMAIL' : 'OUT_OF_BAND_REQUIRED',
      },
    });

    return {
      recoveryRequestId: requestId,
      status: 'APPROVED',
      deliveryChannel: targetEmail ? 'TARGET_VERIFIED_EMAIL' : 'OUT_OF_BAND_REQUIRED',
      expiresAt: record.expiresAt,
    };
  }

  async completeAdminRecovery({ requestId, userId, recoveryToken, portal = 'ADMIN' }) {
    if (!requestId || !userId || !recoveryToken) {
      throw new AppError('requestId and recoveryToken are required', 400, ErrorCodes.BAD_REQUEST);
    }
    const record = await this.prisma.adminRecoveryRequest.findUnique({ where: { id: requestId } });
    if (!record || record.targetUserId !== userId) {
      throw new AppError('Admin recovery request not found', 404, ErrorCodes.NOT_FOUND);
    }
    if (
      !['APPROVED', 'COMPLETING'].includes(record.status) ||
      !record.recoveryTokenHash ||
      new Date(record.expiresAt) <= new Date()
    ) {
      throw new AppError('Recovery request is not approved or has expired', 403, ErrorCodes.FORBIDDEN);
    }

    const calc = hashSecret(String(recoveryToken).trim());
    const match = crypto.timingSafeEqual(Buffer.from(calc, 'hex'), Buffer.from(record.recoveryTokenHash, 'hex'));
    if (!match) {
      await this._recordAudit({
        userId,
        eventType: 'ADMIN_RECOVERY_FAILED',
        portal,
        status: 'FAILED',
        metadata: { recoveryRequestId: requestId, reason: 'INVALID_RECOVERY_TOKEN' },
      });
      throw new AppError('Invalid recovery token', 403, ErrorCodes.FORBIDDEN);
    }

    // Move APPROVED -> COMPLETING before side effects so crashes remain safely retryable
    if (record.status === 'APPROVED') {
      const lockRes = await this.prisma.adminRecoveryRequest.updateMany({
        where: { id: requestId, targetUserId: userId, status: 'APPROVED', expiresAt: { gt: new Date() } },
        data: { status: 'COMPLETING' },
      });
      if (lockRes.count !== 1) {
        throw new AppError('Recovery request is already being finalized or completed', 409, ErrorCodes.CONFLICT);
      }
    }

    // Resolve authoritative Supabase Auth UUID
    let supabaseAuthUserId = userId;
    if (this.prisma?.authIdentity && typeof this.prisma.authIdentity.findFirst === 'function') {
      const providerIdentity = await this.prisma.authIdentity.findFirst({
        where: { userId, provider: { in: ['email', 'google'] } },
        orderBy: { lastAuthenticatedAt: 'desc' },
        select: { providerSubject: true },
      }).catch(() => null);
      if (providerIdentity?.providerSubject) {
        supabaseAuthUserId = providerIdentity.providerSubject;
      }
    }

    // Unenroll existing Supabase MFA factors for target user only (fail closed if deletion fails)
    let factorsRemoved = 0;
    if (typeof this.supabaseAdmin?.auth?.admin?.mfa?.listFactors === 'function') {
      const listRes = await this.supabaseAdmin.auth.admin.mfa.listFactors({ userId: supabaseAuthUserId });
      if (listRes?.error) {
        throw new AppError('Unable to list MFA factors during recovery', 503, ErrorCodes.SERVICE_UNAVAILABLE);
      }
      for (const f of listRes?.data?.factors || []) {
        if (typeof this.supabaseAdmin.auth.admin.mfa.deleteFactor === 'function') {
          const delRes = await this.supabaseAdmin.auth.admin.mfa.deleteFactor({ userId: supabaseAuthUserId, id: f.id });
          if (delRes?.error && !/not found/i.test(String(delRes.error.message || ''))) {
            throw new AppError('Unable to remove old MFA factor during recovery', 503, ErrorCodes.SERVICE_UNAVAILABLE);
          }
          factorsRemoved += 1;
        }
      }
    }

    // Revoke all existing WYNKIE sessions (fail closed if revocation fails)
    if (typeof this.sessionService?.revokeAllUserSessions === 'function') {
      await this.sessionService.revokeAllUserSessions(userId, 'ADMIN_MFA_RECOVERY');
    }

    // Finalize COMPLETING -> COMPLETED only after both factor removal and session revocation succeed
    const finalized = await this.prisma.adminRecoveryRequest.updateMany({
      where: { id: requestId, targetUserId: userId, status: 'COMPLETING' },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
    if (finalized.count !== 1) {
      throw new AppError('Recovery request was already completed', 409, ErrorCodes.CONFLICT);
    }

    await this._recordAudit({
      userId,
      eventType: 'ADMIN_RECOVERY_COMPLETED',
      portal,
      status: 'SUCCESS',
      metadata: {
        recoveryRequestId: requestId,
        approvedByAdminId: record.approvedByAdminId,
        factorsRemoved,
      },
    });

    return {
      completed: true,
      recoveryRequestId: requestId,
      factorsRemoved,
      requiresMfaReenrollment: true,
    };
  }
}

module.exports = {
  RiskStepUpService,
  ACTION_RISK_POLICY,
  ASSURANCE_RANK,
};
