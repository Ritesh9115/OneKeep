// =========================================================================
// WYNKIE Admin Phase 1 — Workforce & Geography Service
// =========================================================================

const AdminWorkforceRepository = require('../../repositories/AdminWorkforceRepository');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');
const {
  ADMIN_WORKSPACE_ROLES,
  EMPLOYEE_STATUSES,
  EMPLOYEE_ROLES,
} = require('./workforce.constants');

const dynamicPrisma = new Proxy(
  {},
  {
    get(target, prop) {
      const client = getPrismaClient();
      const val = client[prop];
      if (typeof val === 'function') return val.bind(client);
      return val;
    },
  }
);

class AdminWorkforceService {
  constructor(repo = null) {
    this.repo = repo || new AdminWorkforceRepository(dynamicPrisma);
  }

  /**
   * Resolve and enforce active Employee workspace context from authenticated userId & platform roles.
   */
  async resolveActorContext(auth) {
    if (!auth?.userId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }
    const empCtx = await this.repo.getEmployeeWorkspaceContext(auth.userId);
    if (empCtx) {
      if (empCtx.status !== EMPLOYEE_STATUSES.ACTIVE) {
        throw new AppError(
          `Employee workspace unavailable: status is ${empCtx.status}.`,
          403,
          ErrorCodes.FORBIDDEN
        );
      }
      if (!ADMIN_WORKSPACE_ROLES.includes(empCtx.activeRole)) {
        throw new AppError('Access restricted to authorized WYNKIE Admin & Customer Care employees.', 403, ErrorCodes.FORBIDDEN);
      }
      return empCtx;
    }

    // Fallback only if user holds an explicit CORE_ADMIN platform role (e.g., pre-bootstrap tests)
    if (auth.isCoreAdmin) {
      return {
        id: null,
        employeeId: null,
        userId: auth.userId,
        primaryRole: EMPLOYEE_ROLES.CORE_ADMIN,
        activeRole: EMPLOYEE_ROLES.CORE_ADMIN,
        status: EMPLOYEE_STATUSES.ACTIVE,
        scopeLevel: 'GLOBAL',
        regionId: null,
        districtId: null,
        workspaceRoute: '/core/dashboard',
        assignments: [],
      };
    }

    throw new AppError('Unauthorized: Active WYNKIE Admin employee record required.', 403, ErrorCodes.FORBIDDEN);
  }

  async getMyWorkspace(auth) {
    return this.resolveActorContext(auth);
  }

  async listRegions(auth, options = {}) {
    const actorContext = await this.resolveActorContext(auth);
    return this.repo.listRegions({ ...options, actorContext });
  }

  async getRegion(auth, regionId) {
    const actorContext = await this.resolveActorContext(auth);
    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN && actorContext.regionId !== regionId) {
      throw new AppError('Unauthorized: Region is outside your assignment.', 403, ErrorCodes.FORBIDDEN);
    }
    return this.repo.getRegionById(regionId);
  }

  async createRegion(auth, data) {
    const actorContext = await this.resolveActorContext(auth);
    if (actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN) {
      throw new AppError('Only CORE_ADMIN may create regions.', 403, ErrorCodes.FORBIDDEN);
    }
    return this.repo.createRegion({ ...data, actorUserId: actorContext.userId });
  }

  async updateRegion(auth, regionId, data) {
    const actorContext = await this.resolveActorContext(auth);
    if (actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN) {
      throw new AppError('Only CORE_ADMIN may update regions.', 403, ErrorCodes.FORBIDDEN);
    }
    return this.repo.updateRegion(regionId, { ...data, actorUserId: actorContext.userId });
  }

  async listDistricts(auth, options = {}) {
    const actorContext = await this.resolveActorContext(auth);
    return this.repo.listDistricts({ ...options, actorContext });
  }

  async getDistrict(auth, districtId) {
    const actorContext = await this.resolveActorContext(auth);
    const district = await this.repo.getDistrictById(districtId);
    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN && district.regionId !== actorContext.regionId) {
      throw new AppError('Unauthorized: District is outside your region.', 403, ErrorCodes.FORBIDDEN);
    }
    if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN && district.id !== actorContext.districtId) {
      throw new AppError('Unauthorized: District is outside your assignment.', 403, ErrorCodes.FORBIDDEN);
    }
    return district;
  }

  async createDistrict(auth, data) {
    const actorContext = await this.resolveActorContext(auth);
    if (actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN) {
      throw new AppError('Only CORE_ADMIN may create districts.', 403, ErrorCodes.FORBIDDEN);
    }
    return this.repo.createDistrict({ ...data, actorUserId: actorContext.userId });
  }

  async transferDistrict(auth, districtId, data) {
    const actorContext = await this.resolveActorContext(auth);
    if (actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN) {
      throw new AppError('Only CORE_ADMIN may transfer districts between regions.', 403, ErrorCodes.FORBIDDEN);
    }
    return this.repo.transferDistrictToRegion({
      actorUserId: actorContext.userId,
      districtId,
      targetRegionId: data.targetRegionId,
      reason: data.reason,
    });
  }

  async listEmployees(auth, query = {}) {
    const actorContext = await this.resolveActorContext(auth);
    return this.repo.listEmployees({ actorContext, ...query });
  }

  async getEmployee(auth, targetId) {
    const actorContext = await this.resolveActorContext(auth);
    return this.repo.getEmployeeDetail(targetId, { actorContext });
  }

  async createEmployeeDirect(auth, data) {
    const actorContext = await this.resolveActorContext(auth);
    return this.repo.createEmployeeDirect({ actorContext, ...data });
  }

  async updateEmployeeStatus(auth, targetId, data) {
    const actorContext = await this.resolveActorContext(auth);
    if (![EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN].includes(actorContext.activeRole)) {
      throw new AppError('Unauthorized to change employee status.', 403, ErrorCodes.FORBIDDEN);
    }
    return this.repo.updateEmployeeStatus({ actorContext, targetId, ...data });
  }

  async transferEmployee(auth, targetId, data) {
    const actorContext = await this.resolveActorContext(auth);
    if (![EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN].includes(actorContext.activeRole)) {
      throw new AppError('Unauthorized to transfer or reassign employees.', 403, ErrorCodes.FORBIDDEN);
    }
    return this.repo.transferEmployee({ actorContext, targetId, ...data });
  }

  async createHiringRequest(auth, data) {
    const actorContext = await this.resolveActorContext(auth);
    return this.repo.createHiringRequest({ actorContext, ...data });
  }

  async listHiringRequests(auth, query = {}) {
    const actorContext = await this.resolveActorContext(auth);
    return this.repo.listHiringRequests({ actorContext, ...query });
  }

  async approveHiringRequest(auth, requestId, data = {}) {
    const actorContext = await this.resolveActorContext(auth);
    return this.repo.approveHiringRequest({ actorContext, requestId, ...data });
  }

  async rejectHiringRequest(auth, requestId, data = {}) {
    const actorContext = await this.resolveActorContext(auth);
    return this.repo.rejectHiringRequest({ actorContext, requestId, ...data });
  }

  async listAuditLogs(auth, query = {}) {
    const actorContext = await this.resolveActorContext(auth);
    if (![EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN, EMPLOYEE_ROLES.DISTRICT_ADMIN].includes(actorContext.activeRole)) {
      throw new AppError('Unauthorized to view workforce audit logs.', 403, ErrorCodes.FORBIDDEN);
    }
    return this.repo.listWorkforceAuditLogs(query);
  }

  async getMfaStatus(auth) {
    const actorContext = await this.resolveActorContext(auth);
    const emp = actorContext.id
      ? await dynamicPrisma.employee.findUnique({ where: { id: actorContext.id }, select: { id: true, employeeId: true, mfaRequired: true, mfaEnrolled: true, metadata: true } })
      : null;
    return {
      mfaRequired: Boolean(emp?.mfaRequired ?? true),
      mfaEnrolled: Boolean(emp?.mfaEnrolled),
      hasPendingEnrollment: Boolean(emp?.metadata?.totpPendingEncrypted),
      currentAal: auth?.aal || 'aal1',
    };
  }

  async enrollTotpMfa(auth) {
    const { generateTotpSecret, encryptTotpSecret } = require('./totp.helper');
    const actorContext = await this.resolveActorContext(auth);
    if (!actorContext.id) {
      throw new AppError('Active employee record required for MFA enrollment.', 403, ErrorCodes.FORBIDDEN);
    }
    const emp = await dynamicPrisma.employee.findUnique({
      where: { id: actorContext.id },
      select: { id: true, employeeId: true, privateEmail: true, metadata: true, mfaEnrolled: true },
    });
    if (!emp) throw new AppError('Employee record not found', 404, ErrorCodes.NOT_FOUND);
    if (emp.mfaEnrolled && emp.metadata?.totpSecretEncrypted) {
      throw new AppError('Authenticator MFA is already enrolled. Enter a code from your authenticator app to verify.', 409, ErrorCodes.CONFLICT);
    }

    const secretBase32 = generateTotpSecret();
    const encryptedPending = encryptTotpSecret(secretBase32, emp.id);
    const nextMeta = {
      ...(emp.metadata && typeof emp.metadata === 'object' ? emp.metadata : {}),
      totpPendingEncrypted: encryptedPending,
    };

    await dynamicPrisma.employee.update({
      where: { id: emp.id },
      data: { metadata: nextMeta },
    });

    const label = encodeURIComponent(`WYNKIE Admin (ID ${emp.employeeId})`);
    const issuer = encodeURIComponent('WYNKIE Admin');
    const otpauthUrl = `otpauth://totp/${label}?secret=${secretBase32}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;

    return {
      secretBase32,
      otpauthUrl,
      employeeId: emp.employeeId,
    };
  }

  async verifyTotpMfa(auth, { code } = {}) {
    const crypto = require('crypto');
    const { decryptTotpSecret, verifyTotpCode } = require('./totp.helper');
    const { signFirstPartyToken } = require('../../infrastructure/auth/supabaseAuth');

    const actorContext = await this.resolveActorContext(auth);
    if (!actorContext.id) {
      throw new AppError('Active employee record required for MFA verification.', 403, ErrorCodes.FORBIDDEN);
    }

    const emp = await dynamicPrisma.employee.findUnique({
      where: { id: actorContext.id },
      select: { id: true, employeeId: true, userId: true, fullName: true, privateEmail: true, primaryRole: true, metadata: true, mfaEnrolled: true },
    });
    if (!emp) throw new AppError('Employee record not found', 404, ErrorCodes.NOT_FOUND);

    const meta = emp.metadata && typeof emp.metadata === 'object' ? emp.metadata : {};
    const usingPending = Boolean(!emp.mfaEnrolled && meta.totpPendingEncrypted);
    const encryptedSecret = usingPending ? meta.totpPendingEncrypted : meta.totpSecretEncrypted;
    if (!encryptedSecret) {
      throw new AppError('Authenticator MFA is not set up yet. Click Setup Authenticator first.', 400, ErrorCodes.BAD_REQUEST);
    }

    const secretBase32 = decryptTotpSecret(encryptedSecret, emp.id);
    if (!secretBase32) {
      throw new AppError('Unable to decrypt MFA secret. Please re-enroll authenticator.', 500, ErrorCodes.INTERNAL_ERROR);
    }

    const check = verifyTotpCode(secretBase32, code, {
      windowSteps: 1,
      lastUsedStep: meta.totpLastUsedStep ?? null,
    });
    if (!check.valid) {
      throw new AppError('Invalid or already used 6-digit authenticator code.', 401, ErrorCodes.UNAUTHORIZED);
    }

    const existingSession =
      auth?.sessionId && dynamicPrisma.authSession?.findUnique
        ? await dynamicPrisma.authSession.findUnique({ where: { id: auth.sessionId } }).catch(() => null)
        : null;

    const newEmployeeRt = `wynkie_emp_rt:${crypto.randomBytes(32).toString('hex')}`;
    const newRtHash = crypto.createHash('sha256').update(newEmployeeRt).digest('hex');

    if (existingSession && dynamicPrisma.authSession?.update) {
      await dynamicPrisma.authSession.update({
        where: { id: existingSession.id },
        data: { refreshTokenHash: newRtHash },
      }).catch(() => {});
    }

    const nextMeta = {
      ...meta,
      totpSecretEncrypted: usingPending ? meta.totpPendingEncrypted : meta.totpSecretEncrypted,
      totpPendingEncrypted: null,
      totpLastUsedStep: check.step,
      aal2SessionId: existingSession?.id || auth?.sessionId || null,
      aal2VerifiedAt: new Date().toISOString(),
    };

    await dynamicPrisma.employee.update({
      where: { id: emp.id },
      data: { mfaEnrolled: true, metadata: nextMeta },
    });

    if (dynamicPrisma.securityAuditLog?.create) {
      await dynamicPrisma.securityAuditLog.create({
        data: {
          actorUserId: emp.userId,
          actorRole: emp.primaryRole,
          action: 'ADMIN_MFA_AAL2_VERIFIED',
          targetEntityType: 'EMPLOYEE',
          targetEntityId: emp.id,
          changes: {
            employeeId: emp.employeeId,
            sessionId: existingSession?.id || auth?.sessionId || null,
            newlyEnrolled: usingPending,
          },
        },
      }).catch(() => {});
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const token = signFirstPartyToken({
      sub: emp.userId,
      email: emp.privateEmail,
      sessionId: existingSession?.providerSessionId || auth?.sessionId || crypto.randomUUID(),
      aal: 'aal2',
      amr: [
        { method: 'otp', timestamp: nowSec },
        { method: 'totp', timestamp: nowSec },
      ],
      userMetadata: { display_name: emp.fullName },
    });

    return {
      token,
      aal: 'aal2',
      mfaEnrolled: true,
      userId: emp.userId,
      sessionId: existingSession?.id || auth?.sessionId || null,
      expiresAt: existingSession?.expiresAt || null,
      refreshToken: existingSession ? newEmployeeRt : null,
    };
  }
}

module.exports = AdminWorkforceService;
