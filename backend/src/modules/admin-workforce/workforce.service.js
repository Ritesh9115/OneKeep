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
}

module.exports = AdminWorkforceService;
