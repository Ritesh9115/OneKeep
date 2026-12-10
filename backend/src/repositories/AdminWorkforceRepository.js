// =========================================================================
// WYNKIE Admin Phase 1 — Employee Identity, Geography & Hiring Repository
// =========================================================================

const crypto = require('crypto');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const {
  EMPLOYEE_ROLES,
  ALL_EMPLOYEE_ROLES,
  EMPLOYEE_STATUSES,
  DEFAULT_DEPARTMENT_BY_ROLE,
  getIdRangeForRole,
  formatEmployeeIdNumber,
  normalizeEmployeeIdInput,
  canDirectHire,
  getRequiredApproverRole,
  resolveWorkspaceRoute,
} = require('../modules/admin-workforce/workforce.constants');

const WORKFORCE_AUDIT_ACTIONS = [
  'CORE_ADMIN_ROOT_BOOTSTRAPPED',
  'EMPLOYEE_CREATED',
  'EMPLOYEE_INVITED',
  'EMPLOYEE_UID_ALLOCATED',
  'EMPLOYEE_STATUS_UPDATED',
  'EMPLOYEE_TRANSFERRED',
  'EMPLOYEE_ROLE_CHANGED',
  'EMPLOYEE_SESSIONS_REVOKED',
  'EMPLOYEE_LOGIN_SUCCESS',
  'EMPLOYEE_LOGIN_FAILED',
  'GEO_REGION_CREATED',
  'GEO_REGION_UPDATED',
  'GEO_DISTRICT_CREATED',
  'GEO_DISTRICT_TRANSFERRED',
  'HIRING_REQUEST_CREATED',
  'HIRING_REQUEST_APPROVED',
  'HIRING_REQUEST_REJECTED',
];

function maskEmail(email) {
  if (!email || typeof email !== 'string' || !email.includes('@')) return null;
  const [local, domain] = email.split('@');
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

class AdminWorkforceRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Atomically allocate the next unique numeric Employee ID for the role's range.
   * Preserves leading zeroes and never reuses terminated IDs.
   */
  async allocateNextEmployeeId(tx, roleCode) {
    const idRange = getIdRangeForRole(roleCode);
    const sequenceKey = idRange === 'CORE' ? 'CORE_ADMIN' : 'WORKFORCE';

    if (typeof tx.$queryRaw === 'function') {
      try {
        const rows = await tx.$queryRaw`
          INSERT INTO "employee_id_sequences" ("sequence_key", "next_value", "updated_at")
          VALUES (${sequenceKey}, 2, NOW())
          ON CONFLICT ("sequence_key")
          DO UPDATE SET "next_value" = "employee_id_sequences"."next_value" + 1, "updated_at" = NOW()
          RETURNING ("next_value" - 1) AS allocated_value
        `;
        const allocated = Number(rows?.[0]?.allocated_value || 1);
        return {
          employeeId: formatEmployeeIdNumber(allocated, idRange),
          idRange,
          sequenceNumber: allocated,
        };
      } catch {
        // Fallback to Prisma model operations if running against a test mock without $queryRaw SQL support
      }
    }

    const seq = await tx.employeeIdSequence.upsert({
      where: { sequenceKey },
      create: { sequenceKey, nextValue: 2 },
      update: { nextValue: { increment: 1 } },
    });
    const allocated = (seq.nextValue || 2) - 1;
    return {
      employeeId: formatEmployeeIdNumber(allocated, idRange),
      idRange,
      sequenceNumber: allocated,
    };
  }

  /**
   * Resolve full employee workspace context for an authenticated canonical userId.
   */
  async getEmployeeWorkspaceContext(userId) {
    if (!userId || !this.prisma?.employee?.findUnique) return null;
    const emp = await this.prisma.employee.findUnique({
      where: { userId },
      include: {
        assignments: {
          where: { isActive: true },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
          include: {
            region: { select: { id: true, regionCode: true, name: true, countryCode: true } },
            district: { select: { id: true, districtCode: true, name: true, state: true, regionId: true } },
          },
        },
        reportingManager: {
          select: { id: true, employeeId: true, fullName: true, primaryRole: true },
        },
      },
    });
    if (!emp) return null;

    const activeAssignments = emp.assignments || [];
    const primaryAssignment = activeAssignments.find((a) => a.isPrimary) || activeAssignments[0] || null;
    const activeRole = primaryAssignment?.roleCode || emp.primaryRole;

    return {
      id: emp.id,
      employeeId: emp.employeeId,
      idRange: emp.idRange,
      userId: emp.userId,
      fullName: emp.fullName,
      primaryRole: emp.primaryRole,
      activeRole,
      department: emp.department,
      status: emp.status,
      mfaRequired: Boolean(emp.mfaRequired),
      mfaEnrolled: Boolean(emp.mfaEnrolled),
      workspaceRoute: resolveWorkspaceRoute(activeRole),
      scopeLevel: primaryAssignment?.scopeLevel || (activeRole === EMPLOYEE_ROLES.CORE_ADMIN ? 'GLOBAL' : 'DISTRICT'),
      regionId: primaryAssignment?.regionId || null,
      region: primaryAssignment?.region || null,
      districtId: primaryAssignment?.districtId || null,
      district: primaryAssignment?.district || null,
      assignments: activeAssignments,
      reportingManager: emp.reportingManager || null,
      lastLoginAt: emp.lastLoginAt,
    };
  }

  /**
   * Backend-internal lookup by numeric Employee ID (never expose privateEmail publicly).
   */
  async findEmployeeForAuthByEmployeeId(rawEmployeeId) {
    const normalized = normalizeEmployeeIdInput(rawEmployeeId);
    if (!normalized) return null;

    return this.prisma.employee.findUnique({
      where: { employeeId: normalized },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            isActive: true,
            isSuspended: true,
            displayName: true,
          },
        },
        assignments: {
          where: { isActive: true },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
        },
      },
    });
  }

  /**
   * One-time secure root CORE_ADMIN bootstrap for admin@wynkie.in -> Employee ID "01".
   * Rejects any attempt to hijack root ID "01" with a different Auth UUID.
   */
  async bootstrapRootCoreAdmin({ authUserId, email, fullName = 'WYNKIE Root Administrator' }) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!authUserId || normalizedEmail !== 'admin@wynkie.in') {
      throw new AppError(
        'Root Core Admin bootstrap is restricted strictly to the verified admin@wynkie.in identity.',
        403,
        ErrorCodes.FORBIDDEN
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const existingRoot = await tx.employee.findUnique({
        where: { employeeId: '01' },
      });

      if (existingRoot) {
        if (existingRoot.userId !== authUserId) {
          throw new AppError(
            'Root Core Admin Employee ID "01" is already bound to a different Auth UUID. Repeated bootstrap is blocked.',
            409,
            ErrorCodes.CONFLICT
          );
        }
        return {
          alreadyBootstrapped: true,
          employee: this._formatEmployeeSummary(existingRoot, { includePrivateEmail: false }),
        };
      }

      // Ensure canonical User exists for this exact Supabase Auth UUID
      let user = await tx.user.findUnique({ where: { id: authUserId } });
      if (!user) {
        user = await tx.user.create({
          data: {
            id: authUserId,
            email: normalizedEmail,
            emailVerifiedAt: new Date(),
            displayName: fullName,
            isActive: true,
            isSuspended: false,
          },
        });
      }

      // Advance CORE_ADMIN sequence past '01'
      await tx.employeeIdSequence.upsert({
        where: { sequenceKey: 'CORE_ADMIN' },
        create: { sequenceKey: 'CORE_ADMIN', nextValue: 2 },
        update: { nextValue: 2 },
      });

      const now = new Date();
      const employee = await tx.employee.create({
        data: {
          employeeId: '01',
          idRange: 'CORE',
          userId: authUserId,
          fullName,
          privateEmail: normalizedEmail,
          primaryRole: EMPLOYEE_ROLES.CORE_ADMIN,
          department: DEFAULT_DEPARTMENT_BY_ROLE.CORE_ADMIN,
          status: EMPLOYEE_STATUSES.ACTIVE,
          invitationStatus: 'ACCEPTED',
          mfaRequired: true,
          joinedAt: now,
          activatedAt: now,
        },
      });

      await tx.employeeAssignment.create({
        data: {
          employeeId: employee.id,
          roleCode: EMPLOYEE_ROLES.CORE_ADMIN,
          scopeLevel: 'GLOBAL',
          isPrimary: true,
          isActive: true,
          assignedByUserId: authUserId,
          effectiveFrom: now,
        },
      });

      await this._syncUserPlatformRole(tx, {
        userId: authUserId,
        roleCode: EMPLOYEE_ROLES.CORE_ADMIN,
        districtCode: null,
        grantedByUserId: authUserId,
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: authUserId,
          actorRole: EMPLOYEE_ROLES.CORE_ADMIN,
          action: 'CORE_ADMIN_ROOT_BOOTSTRAPPED',
          targetEntityType: 'EMPLOYEE',
          targetEntityId: employee.id,
          changes: {
            employeeId: '01',
            primaryRole: EMPLOYEE_ROLES.CORE_ADMIN,
            scopeLevel: 'GLOBAL',
          },
        },
      });

      return {
        alreadyBootstrapped: false,
        employee: this._formatEmployeeSummary(employee, { includePrivateEmail: false }),
      };
    });
  }

  async _syncUserPlatformRole(tx, { userId, roleCode, districtCode = null, grantedByUserId = null }) {
    if (!tx.platformRole?.findUnique || !tx.userPlatformRole?.findFirst) return;
    let role = await tx.platformRole.findUnique({ where: { roleCode } });
    if (!role && tx.platformRole.create) {
      role = await tx.platformRole.create({
        data: {
          roleCode,
          name: roleCode.replace(/_/g, ' '),
          isSystemRole: true,
        },
      });
    }
    if (!role) return;

    const existing = await tx.userPlatformRole.findFirst({
      where: {
        userId,
        roleId: role.id,
        districtJurisdictionCode: districtCode,
      },
    });
    if (!existing) {
      await tx.userPlatformRole.create({
        data: {
          userId,
          roleId: role.id,
          districtJurisdictionCode: districtCode,
          grantedByUserId,
        },
      });
    }
  }

  _formatEmployeeSummary(emp, { includePrivateEmail = false } = {}) {
    if (!emp) return null;
    const assignments = Array.isArray(emp.assignments) ? emp.assignments : [];
    const primaryAssignment = assignments.find((a) => a.isActive && a.isPrimary) || assignments.find((a) => a.isActive) || null;
    return {
      id: emp.id,
      employeeId: emp.employeeId,
      idRange: emp.idRange,
      userId: emp.userId,
      fullName: emp.fullName,
      maskedEmail: maskEmail(emp.privateEmail),
      ...(includePrivateEmail ? { privateEmail: emp.privateEmail } : {}),
      primaryRole: emp.primaryRole,
      department: emp.department,
      status: emp.status,
      invitationStatus: emp.invitationStatus,
      mfaRequired: Boolean(emp.mfaRequired),
      mfaEnrolled: Boolean(emp.mfaEnrolled),
      reportingManager: emp.reportingManager || null,
      primaryAssignment: primaryAssignment
        ? {
            id: primaryAssignment.id,
            roleCode: primaryAssignment.roleCode,
            scopeLevel: primaryAssignment.scopeLevel,
            regionId: primaryAssignment.regionId,
            region: primaryAssignment.region || null,
            districtId: primaryAssignment.districtId,
            district: primaryAssignment.district || null,
          }
        : null,
      assignments,
      joinedAt: emp.joinedAt,
      activatedAt: emp.activatedAt,
      lastLoginAt: emp.lastLoginAt,
      createdAt: emp.createdAt,
      updatedAt: emp.updatedAt,
    };
  }

  // =========================================================================
  // GEOGRAPHY: Country -> Region -> District
  // =========================================================================

  async listRegions({ includeInactive = false, actorContext = null } = {}) {
    const where = {};
    if (!includeInactive) where.isActive = true;
    if (actorContext?.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN && actorContext.regionId) {
      where.id = actorContext.regionId;
    } else if (actorContext?.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN && actorContext.regionId) {
      where.id = actorContext.regionId;
    }

    return this.prisma.platformRegion.findMany({
      where,
      orderBy: [{ name: 'asc' }],
      include: {
        districts: {
          where: includeInactive ? {} : { isActive: true },
          orderBy: { name: 'asc' },
          select: { id: true, districtCode: true, name: true, state: true, countryCode: true, isActive: true },
        },
        _count: {
          select: { districts: true, employeeAssignments: true },
        },
      },
    });
  }

  async getRegionById(regionId) {
    const region = await this.prisma.platformRegion.findUnique({
      where: { id: regionId },
      include: {
        districts: {
          orderBy: { name: 'asc' },
        },
        employeeAssignments: {
          where: { isActive: true },
          include: {
            employee: {
              select: { id: true, employeeId: true, fullName: true, primaryRole: true, status: true },
            },
          },
        },
      },
    });
    if (!region) throw new AppError('Region not found', 404, ErrorCodes.NOT_FOUND);
    return region;
  }

  async createRegion({ actorUserId, regionCode, name, countryCode = 'IN', description = null }) {
    const code = String(regionCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
    const cleanName = String(name || '').trim();
    if (!code || !cleanName) {
      throw new AppError('regionCode and name are required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.platformRegion.findUnique({ where: { regionCode: code } });
      if (existing) {
        throw new AppError(`Region code "${code}" already exists.`, 409, ErrorCodes.CONFLICT);
      }

      const region = await tx.platformRegion.create({
        data: {
          regionCode: code,
          name: cleanName,
          countryCode: String(countryCode || 'IN').trim().toUpperCase().slice(0, 2),
          description: description ? String(description).trim() : null,
          isActive: true,
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId,
          actorRole: EMPLOYEE_ROLES.CORE_ADMIN,
          action: 'GEO_REGION_CREATED',
          targetEntityType: 'PLATFORM_REGION',
          targetEntityId: region.id,
          changes: { regionCode: code, name: cleanName, countryCode: region.countryCode },
        },
      });

      return region;
    });
  }

  async updateRegion(regionId, { actorUserId, name, description, isActive }) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.platformRegion.findUnique({ where: { id: regionId } });
      if (!existing) throw new AppError('Region not found', 404, ErrorCodes.NOT_FOUND);

      const data = {};
      if (name !== undefined) data.name = String(name).trim();
      if (description !== undefined) data.description = description ? String(description).trim() : null;
      if (isActive !== undefined) data.isActive = Boolean(isActive);

      const updated = await tx.platformRegion.update({
        where: { id: regionId },
        data,
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId,
          actorRole: EMPLOYEE_ROLES.CORE_ADMIN,
          action: 'GEO_REGION_UPDATED',
          targetEntityType: 'PLATFORM_REGION',
          targetEntityId: regionId,
          changes: data,
        },
      });

      return updated;
    });
  }

  async listDistricts({ regionId = null, includeInactive = false, actorContext = null } = {}) {
    const where = {};
    if (!includeInactive) where.isActive = true;
    if (regionId) where.regionId = regionId;

    if (actorContext?.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN && actorContext.regionId) {
      where.regionId = actorContext.regionId;
    } else if (actorContext?.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN && actorContext.districtId) {
      where.id = actorContext.districtId;
    }

    return this.prisma.platformDistrict.findMany({
      where,
      orderBy: [{ name: 'asc' }],
      include: {
        region: { select: { id: true, regionCode: true, name: true, countryCode: true } },
      },
    });
  }

  async getDistrictById(districtId) {
    const district = await this.prisma.platformDistrict.findUnique({
      where: { id: districtId },
      include: {
        region: { select: { id: true, regionCode: true, name: true, countryCode: true } },
        employeeAssignments: {
          where: { isActive: true },
          include: {
            employee: {
              select: { id: true, employeeId: true, fullName: true, primaryRole: true, status: true },
            },
          },
        },
      },
    });
    if (!district) throw new AppError('District not found', 404, ErrorCodes.NOT_FOUND);
    return district;
  }

  async createDistrict({ actorUserId, districtCode, name, state, countryCode = 'IN', regionId }) {
    const code = String(districtCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
    const cleanName = String(name || '').trim();
    const cleanState = String(state || '').trim();
    if (!code || !cleanName || !cleanState || !regionId) {
      throw new AppError('districtCode, name, state, and regionId are required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const region = await tx.platformRegion.findUnique({ where: { id: regionId } });
      if (!region) throw new AppError('Target region not found', 404, ErrorCodes.NOT_FOUND);

      const existing = await tx.platformDistrict.findUnique({ where: { districtCode: code } });
      if (existing) throw new AppError(`District code "${code}" already exists.`, 409, ErrorCodes.CONFLICT);

      const district = await tx.platformDistrict.create({
        data: {
          districtCode: code,
          name: cleanName,
          state: cleanState,
          countryCode: String(countryCode || 'IN').trim().toUpperCase().slice(0, 2),
          regionId,
          isActive: true,
        },
        include: {
          region: { select: { id: true, regionCode: true, name: true } },
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId,
          actorRole: EMPLOYEE_ROLES.CORE_ADMIN,
          action: 'GEO_DISTRICT_CREATED',
          targetEntityType: 'PLATFORM_DISTRICT',
          targetEntityId: district.id,
          changes: { districtCode: code, name: cleanName, state: cleanState, regionId },
        },
      });

      return district;
    });
  }

  async transferDistrictToRegion({ actorUserId, districtId, targetRegionId, reason }) {
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) {
      throw new AppError('Transfer reason is required for district reassignment.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const district = await tx.platformDistrict.findUnique({ where: { id: districtId } });
      if (!district) throw new AppError('District not found', 404, ErrorCodes.NOT_FOUND);

      const targetRegion = await tx.platformRegion.findUnique({ where: { id: targetRegionId } });
      if (!targetRegion) throw new AppError('Target region not found', 404, ErrorCodes.NOT_FOUND);

      const updated = await tx.platformDistrict.update({
        where: { id: districtId },
        data: { regionId: targetRegionId },
        include: { region: { select: { id: true, regionCode: true, name: true } } },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId,
          actorRole: EMPLOYEE_ROLES.CORE_ADMIN,
          action: 'GEO_DISTRICT_TRANSFERRED',
          targetEntityType: 'PLATFORM_DISTRICT',
          targetEntityId: districtId,
          changes: {
            fromRegionId: district.regionId,
            toRegionId: targetRegionId,
            reason: cleanReason,
          },
        },
      });

      return updated;
    });
  }

  // =========================================================================
  // SCOPE VALIDATION HELPERS
  // =========================================================================

  async _validateGeoScopeForAction(tx, { actorContext, targetRole, scopeLevel, regionId, districtId }) {
    const normalizedRole = String(targetRole || '').toUpperCase();
    if (!ALL_EMPLOYEE_ROLES.includes(normalizedRole)) {
      throw new AppError(`Unsupported employee role: ${targetRole}`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    let resolvedScopeLevel = String(scopeLevel || '').toUpperCase();
    if (!resolvedScopeLevel) {
      if (normalizedRole === EMPLOYEE_ROLES.CORE_ADMIN) resolvedScopeLevel = 'GLOBAL';
      else if (normalizedRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) resolvedScopeLevel = 'REGION';
      else resolvedScopeLevel = 'DISTRICT';
    }

    let resolvedRegionId = regionId || null;
    const resolvedDistrictId = districtId || null;
    let resolvedDistrictCode = null;

    if (resolvedDistrictId) {
      const district = await tx.platformDistrict.findUnique({ where: { id: resolvedDistrictId } });
      if (!district) throw new AppError('Assigned district not found', 404, ErrorCodes.NOT_FOUND);
      if (resolvedRegionId && district.regionId && district.regionId !== resolvedRegionId) {
        throw new AppError('District does not belong to the specified region.', 400, ErrorCodes.BAD_REQUEST);
      }
      resolvedRegionId = district.regionId || resolvedRegionId;
      resolvedDistrictCode = district.districtCode;
    }

    if (resolvedScopeLevel === 'REGION' && !resolvedRegionId) {
      throw new AppError('A region assignment is required for this role.', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (resolvedScopeLevel === 'DISTRICT' && !resolvedDistrictId) {
      throw new AppError('A district assignment is required for this role.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Enforce actor geographic boundary
    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      if (!actorContext.regionId || resolvedRegionId !== actorContext.regionId) {
        throw new AppError(
          'Regional Admins can only assign staff within their own authorized region.',
          403,
          ErrorCodes.FORBIDDEN
        );
      }
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      if (!actorContext.districtId || resolvedDistrictId !== actorContext.districtId) {
        throw new AppError(
          'District Admins can only assign staff within their own authorized district.',
          403,
          ErrorCodes.FORBIDDEN
        );
      }
    }

    return {
      roleCode: normalizedRole,
      scopeLevel: resolvedScopeLevel,
      regionId: resolvedRegionId,
      districtId: resolvedDistrictId,
      districtCode: resolvedDistrictCode,
    };
  }

  // =========================================================================
  // EMPLOYEE REGISTRY & LIFECYCLE
  // =========================================================================

  async listEmployees({
    actorContext,
    search = null,
    role = null,
    status = null,
    regionId = null,
    districtId = null,
    limit = 25,
    offset = 0,
  }) {
    const where = {};
    if (role) where.primaryRole = String(role).toUpperCase();
    if (status) where.status = String(status).toUpperCase();

    if (search && String(search).trim()) {
      const q = String(search).trim();
      where.OR = [
        { employeeId: { contains: q, mode: 'insensitive' } },
        { fullName: { contains: q, mode: 'insensitive' } },
      ];
    }

    // Geographic scope enforcement
    const assignmentFilter = { isActive: true };
    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN && actorContext.regionId) {
      assignmentFilter.regionId = actorContext.regionId;
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN && actorContext.districtId) {
      assignmentFilter.districtId = actorContext.districtId;
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR) {
      if (actorContext.regionId) assignmentFilter.regionId = actorContext.regionId;
      where.primaryRole = { in: [EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR, EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT] };
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT) {
      where.id = actorContext.id;
    }

    if (regionId && actorContext.activeRole === EMPLOYEE_ROLES.CORE_ADMIN) {
      assignmentFilter.regionId = regionId;
    }
    if (districtId) {
      assignmentFilter.districtId = districtId;
    }

    if (
      actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN ||
      regionId ||
      districtId
    ) {
      where.assignments = { some: assignmentFilter };
    }

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
    const safeOffset = Math.max(0, Number(offset) || 0);

    const [employees, total] = await Promise.all([
      this.prisma.employee.findMany({
        where,
        orderBy: [{ employeeId: 'asc' }],
        take: safeLimit,
        skip: safeOffset,
        include: {
          reportingManager: { select: { id: true, employeeId: true, fullName: true, primaryRole: true } },
          assignments: {
            where: { isActive: true },
            include: {
              region: { select: { id: true, regionCode: true, name: true } },
              district: { select: { id: true, districtCode: true, name: true, state: true } },
            },
          },
        },
      }),
      this.prisma.employee.count({ where }),
    ]);

    const allowPrivateEmail = false; // Never expose full emails in ordinary hiring/registry lists
    return {
      employees: (employees || []).map((e) => this._formatEmployeeSummary(e, { includePrivateEmail: allowPrivateEmail })),
      total,
    };
  }

  async getEmployeeDetail(targetId, { actorContext }) {
    const emp = await this.prisma.employee.findUnique({
      where: { id: targetId },
      include: {
        reportingManager: { select: { id: true, employeeId: true, fullName: true, primaryRole: true } },
        directReports: { select: { id: true, employeeId: true, fullName: true, primaryRole: true, status: true } },
        assignments: {
          orderBy: [{ isActive: 'desc' }, { effectiveFrom: 'desc' }],
          include: {
            region: { select: { id: true, regionCode: true, name: true } },
            district: { select: { id: true, districtCode: true, name: true, state: true } },
          },
        },
        user: {
          select: { id: true, isActive: true, isSuspended: true, lastLoginAt: true },
        },
      },
    });
    if (!emp) throw new AppError('Employee not found', 404, ErrorCodes.NOT_FOUND);

    // Scope check
    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      const inRegion = (emp.assignments || []).some((a) => a.isActive && a.regionId === actorContext.regionId);
      if (!inRegion && emp.id !== actorContext.id) {
        throw new AppError('Unauthorized: Employee is outside your assigned region.', 403, ErrorCodes.FORBIDDEN);
      }
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      const inDistrict = (emp.assignments || []).some((a) => a.isActive && a.districtId === actorContext.districtId);
      if (!inDistrict && emp.id !== actorContext.id) {
        throw new AppError('Unauthorized: Employee is outside your assigned district.', 403, ErrorCodes.FORBIDDEN);
      }
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT && emp.id !== actorContext.id) {
      throw new AppError('Unauthorized to view another employee profile.', 403, ErrorCodes.FORBIDDEN);
    }

    const canViewPrivateContact =
      emp.id === actorContext.id ||
      actorContext.activeRole === EMPLOYEE_ROLES.CORE_ADMIN ||
      actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN;

    return {
      ...this._formatEmployeeSummary(emp, { includePrivateEmail: canViewPrivateContact }),
      directReports: emp.directReports || [],
      accountSecurity: {
        isActive: emp.user?.isActive ?? true,
        isSuspended: emp.user?.isSuspended ?? false,
        lastLoginAt: emp.lastLoginAt || emp.user?.lastLoginAt || null,
      },
    };
  }

  /**
   * Direct authorized hire (enforces Hiring Authority Matrix & atomic UID generation).
   */
  async createEmployeeDirect({
    actorContext,
    fullName,
    privateEmail,
    targetRole,
    department = null,
    scopeLevel = null,
    regionId = null,
    districtId = null,
    reportingManagerId = null,
    existingAuthUserId = null,
  }) {
    const cleanName = String(fullName || '').trim();
    const cleanEmail = String(privateEmail || '').trim().toLowerCase();
    const normalizedRole = String(targetRole || '').toUpperCase();

    if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
      throw new AppError('Valid fullName and privateEmail are required.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    if (!canDirectHire(actorContext.activeRole, normalizedRole)) {
      throw new AppError(
        `Role "${actorContext.activeRole}" is not authorized to directly hire "${normalizedRole}". Submit a hiring request instead.`,
        403,
        ErrorCodes.FORBIDDEN
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const scope = await this._validateGeoScopeForAction(tx, {
        actorContext,
        targetRole: normalizedRole,
        scopeLevel,
        regionId,
        districtId,
      });

      const existingByEmail = await tx.employee.findUnique({ where: { privateEmail: cleanEmail } });
      if (existingByEmail) {
        throw new AppError('An employee record already exists for this email address.', 409, ErrorCodes.CONFLICT);
      }

      // Resolve or create canonical User (never create a ghost Supabase Auth user here)
      let user = await tx.user.findUnique({ where: { email: cleanEmail } });
      if (!user) {
        user = await tx.user.create({
          data: {
            ...(existingAuthUserId ? { id: existingAuthUserId } : {}),
            email: cleanEmail,
            displayName: cleanName,
            isActive: true,
            isSuspended: false,
          },
        });
      }

      const existingByUser = await tx.employee.findUnique({ where: { userId: user.id } });
      if (existingByUser) {
        throw new AppError('This user already holds an Employee record.', 409, ErrorCodes.CONFLICT);
      }

      const allocated = await this.allocateNextEmployeeId(tx, normalizedRole);
      const now = new Date();

      const employee = await tx.employee.create({
        data: {
          employeeId: allocated.employeeId,
          idRange: allocated.idRange,
          userId: user.id,
          fullName: cleanName,
          privateEmail: cleanEmail,
          primaryRole: normalizedRole,
          department: department || DEFAULT_DEPARTMENT_BY_ROLE[normalizedRole] || 'OPERATIONS',
          reportingManagerId: reportingManagerId || actorContext.id || null,
          status: EMPLOYEE_STATUSES.INVITED,
          invitationStatus: 'PENDING',
          mfaRequired: normalizedRole !== EMPLOYEE_ROLES.DELIVERY_PARTNER,
          hiredByUserId: actorContext.userId,
          joinedAt: now,
        },
        include: {
          assignments: true,
        },
      });

      const assignment = await tx.employeeAssignment.create({
        data: {
          employeeId: employee.id,
          roleCode: normalizedRole,
          scopeLevel: scope.scopeLevel,
          regionId: scope.regionId,
          districtId: scope.districtId,
          isPrimary: true,
          isActive: true,
          assignedByUserId: actorContext.userId,
          effectiveFrom: now,
        },
        include: {
          region: { select: { id: true, regionCode: true, name: true } },
          district: { select: { id: true, districtCode: true, name: true } },
        },
      });

      await this._syncUserPlatformRole(tx, {
        userId: user.id,
        roleCode: normalizedRole,
        districtCode: scope.districtCode,
        grantedByUserId: actorContext.userId,
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'EMPLOYEE_CREATED',
          targetEntityType: 'EMPLOYEE',
          targetEntityId: employee.id,
          changes: {
            employeeId: allocated.employeeId,
            idRange: allocated.idRange,
            targetRole: normalizedRole,
            scopeLevel: scope.scopeLevel,
            regionId: scope.regionId,
            districtId: scope.districtId,
          },
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'EMPLOYEE_UID_ALLOCATED',
          targetEntityType: 'EMPLOYEE',
          targetEntityId: employee.id,
          changes: { employeeId: allocated.employeeId, idRange: allocated.idRange },
        },
      });

      return {
        ...this._formatEmployeeSummary({ ...employee, assignments: [assignment] }, { includePrivateEmail: false }),
        generatedEmployeeId: allocated.employeeId,
      };
    });
  }

  async updateEmployeeStatus({ actorContext, targetId, status, reason = null }) {
    const nextStatus = String(status || '').toUpperCase();
    const valid = Object.values(EMPLOYEE_STATUSES);
    if (!valid.includes(nextStatus)) {
      throw new AppError(`Invalid employee status: ${status}`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const emp = await tx.employee.findUnique({
        where: { id: targetId },
        include: { assignments: { where: { isActive: true } } },
      });
      if (!emp) throw new AppError('Employee not found', 404, ErrorCodes.NOT_FOUND);
      if (emp.employeeId === '01' && nextStatus !== EMPLOYEE_STATUSES.ACTIVE) {
        throw new AppError('Root Core Admin Employee ID "01" cannot be suspended or terminated.', 403, ErrorCodes.FORBIDDEN);
      }
      if (emp.primaryRole === EMPLOYEE_ROLES.CORE_ADMIN && actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN) {
        throw new AppError('Only CORE_ADMIN may modify a Core Admin employee.', 403, ErrorCodes.FORBIDDEN);
      }
      if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
        const inRegion = (emp.assignments || []).some((a) => a.regionId === actorContext.regionId);
        if (!inRegion) throw new AppError('Employee is outside your assigned region.', 403, ErrorCodes.FORBIDDEN);
      }

      const now = new Date();
      const data = { status: nextStatus, statusReason: reason || null };
      if (nextStatus === EMPLOYEE_STATUSES.ACTIVE && !emp.activatedAt) data.activatedAt = now;
      if (nextStatus === EMPLOYEE_STATUSES.SUSPENDED) data.suspendedAt = now;
      if (nextStatus === EMPLOYEE_STATUSES.TERMINATED) data.terminatedAt = now;

      const updated = await tx.employee.update({
        where: { id: targetId },
        data,
      });

      // Revoke active WYNKIE sessions immediately on suspension or termination
      if ([EMPLOYEE_STATUSES.SUSPENDED, EMPLOYEE_STATUSES.TERMINATED].includes(nextStatus) && tx.authSession?.updateMany) {
        await tx.authSession.updateMany({
          where: { userId: emp.userId, revokedAt: null },
          data: { revokedAt: now },
        });
      }

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'EMPLOYEE_STATUS_UPDATED',
          targetEntityType: 'EMPLOYEE',
          targetEntityId: targetId,
          changes: {
            employeeId: emp.employeeId,
            fromStatus: emp.status,
            toStatus: nextStatus,
            reason: reason || null,
          },
        },
      });

      return this._formatEmployeeSummary(updated, { includePrivateEmail: false });
    });
  }

  async transferEmployee({
    actorContext,
    targetId,
    targetRole = null,
    scopeLevel = null,
    regionId = null,
    districtId = null,
    reason,
  }) {
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) {
      throw new AppError('A transfer reason is required.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const emp = await tx.employee.findUnique({
        where: { id: targetId },
        include: { assignments: { where: { isActive: true } } },
      });
      if (!emp) throw new AppError('Employee not found', 404, ErrorCodes.NOT_FOUND);
      if (emp.status === EMPLOYEE_STATUSES.TERMINATED) {
        throw new AppError('Terminated employees cannot be transferred.', 409, ErrorCodes.CONFLICT);
      }

      const nextRole = targetRole ? String(targetRole).toUpperCase() : emp.primaryRole;
      if (nextRole !== emp.primaryRole && !canDirectHire(actorContext.activeRole, nextRole)) {
        throw new AppError(
          `Role "${actorContext.activeRole}" cannot assign role "${nextRole}".`,
          403,
          ErrorCodes.FORBIDDEN
        );
      }

      const scope = await this._validateGeoScopeForAction(tx, {
        actorContext,
        targetRole: nextRole,
        scopeLevel,
        regionId,
        districtId,
      });

      const now = new Date();
      await tx.employeeAssignment.updateMany({
        where: { employeeId: emp.id, isActive: true },
        data: { isActive: false, effectiveTo: now, transferReason: cleanReason },
      });

      const newAssignment = await tx.employeeAssignment.create({
        data: {
          employeeId: emp.id,
          roleCode: nextRole,
          scopeLevel: scope.scopeLevel,
          regionId: scope.regionId,
          districtId: scope.districtId,
          isPrimary: true,
          isActive: true,
          assignedByUserId: actorContext.userId,
          effectiveFrom: now,
          transferReason: cleanReason,
        },
        include: {
          region: { select: { id: true, regionCode: true, name: true } },
          district: { select: { id: true, districtCode: true, name: true } },
        },
      });

      const roleChanged = nextRole !== emp.primaryRole;
      if (roleChanged) {
        await tx.employee.update({
          where: { id: emp.id },
          data: { primaryRole: nextRole },
        });
        await this._syncUserPlatformRole(tx, {
          userId: emp.userId,
          roleCode: nextRole,
          districtCode: scope.districtCode,
          grantedByUserId: actorContext.userId,
        });
        if (tx.authSession?.updateMany) {
          await tx.authSession.updateMany({
            where: { userId: emp.userId, revokedAt: null },
            data: { revokedAt: now },
          });
        }
      }

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: roleChanged ? 'EMPLOYEE_ROLE_CHANGED' : 'EMPLOYEE_TRANSFERRED',
          targetEntityType: 'EMPLOYEE',
          targetEntityId: emp.id,
          changes: {
            employeeId: emp.employeeId,
            fromRole: emp.primaryRole,
            toRole: nextRole,
            scopeLevel: scope.scopeLevel,
            regionId: scope.regionId,
            districtId: scope.districtId,
            reason: cleanReason,
          },
        },
      });

      return this._formatEmployeeSummary(
        { ...emp, primaryRole: nextRole, assignments: [newAssignment] },
        { includePrivateEmail: false }
      );
    });
  }

  // =========================================================================
  // HIRING REQUESTS & APPROVAL WORKFLOW
  // =========================================================================

  async createHiringRequest({
    actorContext,
    candidateName,
    candidateEmail,
    targetRole,
    department = null,
    scopeLevel = null,
    regionId = null,
    districtId = null,
    reportingManagerId = null,
    justification = null,
  }) {
    const cleanName = String(candidateName || '').trim();
    const cleanEmail = String(candidateEmail || '').trim().toLowerCase();
    const normalizedRole = String(targetRole || '').toUpperCase();

    if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
      throw new AppError('Valid candidateName and candidateEmail are required.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const requiredApproverRole = getRequiredApproverRole(actorContext.activeRole, normalizedRole);
    if (!requiredApproverRole) {
      throw new AppError(
        `Role "${actorContext.activeRole}" cannot raise a hiring request for "${normalizedRole}".`,
        403,
        ErrorCodes.FORBIDDEN
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const scope = await this._validateGeoScopeForAction(tx, {
        actorContext,
        targetRole: normalizedRole,
        scopeLevel,
        regionId,
        districtId,
      });

      const requestNumber = `HR-${new Date().toISOString().slice(0, 7).replace('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      const reqRecord = await tx.hiringRequest.create({
        data: {
          requestNumber,
          requestedByEmployeeId: actorContext.id || null,
          requestedByUserId: actorContext.userId,
          targetRole: normalizedRole,
          department: department || DEFAULT_DEPARTMENT_BY_ROLE[normalizedRole] || 'OPERATIONS',
          candidateName: cleanName,
          candidateEmail: cleanEmail,
          scopeLevel: scope.scopeLevel,
          regionId: scope.regionId,
          districtId: scope.districtId,
          reportingManagerId: reportingManagerId || actorContext.id || null,
          justification: justification ? String(justification).trim() : null,
          status: 'PENDING_APPROVAL',
          requiredApproverRole,
        },
        include: {
          region: { select: { id: true, regionCode: true, name: true } },
          district: { select: { id: true, districtCode: true, name: true } },
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'HIRING_REQUEST_CREATED',
          targetEntityType: 'HIRING_REQUEST',
          targetEntityId: reqRecord.id,
          changes: {
            requestNumber,
            targetRole: normalizedRole,
            requiredApproverRole,
            regionId: scope.regionId,
            districtId: scope.districtId,
          },
        },
      });

      return {
        ...reqRecord,
        candidateEmail: undefined,
        maskedCandidateEmail: maskEmail(reqRecord.candidateEmail),
      };
    });
  }

  async listHiringRequests({ actorContext, status = null, limit = 25, offset = 0 }) {
    const where = {};
    if (status) where.status = String(status).toUpperCase();

    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN && actorContext.regionId) {
      where.regionId = actorContext.regionId;
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      where.requestedByUserId = actorContext.userId;
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR) {
      where.requestedByUserId = actorContext.userId;
    } else if (actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN) {
      where.requestedByUserId = actorContext.userId;
    }

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
    const safeOffset = Math.max(0, Number(offset) || 0);

    const [requests, total] = await Promise.all([
      this.prisma.hiringRequest.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        take: safeLimit,
        skip: safeOffset,
        include: {
          requestedByEmployee: { select: { id: true, employeeId: true, fullName: true, primaryRole: true } },
          region: { select: { id: true, regionCode: true, name: true } },
          district: { select: { id: true, districtCode: true, name: true } },
        },
      }),
      this.prisma.hiringRequest.count({ where }),
    ]);

    return {
      requests: (requests || []).map((r) => ({
        ...r,
        candidateEmail: undefined,
        maskedCandidateEmail: maskEmail(r.candidateEmail),
      })),
      total,
    };
  }

  async approveHiringRequest({ actorContext, requestId, notes = null }) {
    return this.prisma.$transaction(async (tx) => {
      const hr = await tx.hiringRequest.findUnique({ where: { id: requestId } });
      if (!hr) throw new AppError('Hiring request not found', 404, ErrorCodes.NOT_FOUND);
      if (hr.status !== 'PENDING_APPROVAL') {
        throw new AppError(`Hiring request is already ${hr.status}.`, 409, ErrorCodes.CONFLICT);
      }

      if (actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN && actorContext.activeRole !== hr.requiredApproverRole) {
        throw new AppError(
          `Only ${hr.requiredApproverRole} or CORE_ADMIN may approve this hiring request.`,
          403,
          ErrorCodes.FORBIDDEN
        );
      }
      if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN && hr.regionId !== actorContext.regionId) {
        throw new AppError('Hiring request is outside your assigned region.', 403, ErrorCodes.FORBIDDEN);
      }

      // Create canonical User + Employee + UID + Assignment atomically
      const created = await this._createEmployeeInTx(tx, {
        actorContext,
        fullName: hr.candidateName,
        privateEmail: hr.candidateEmail,
        targetRole: hr.targetRole,
        department: hr.department,
        scopeLevel: hr.scopeLevel,
        regionId: hr.regionId,
        districtId: hr.districtId,
        reportingManagerId: hr.reportingManagerId,
      });

      const updatedReq = await tx.hiringRequest.update({
        where: { id: requestId },
        data: {
          status: 'APPROVED',
          reviewedByUserId: actorContext.userId,
          reviewedAt: new Date(),
          reviewNotes: notes || 'Approved',
          createdEmployeeId: created.id,
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'HIRING_REQUEST_APPROVED',
          targetEntityType: 'HIRING_REQUEST',
          targetEntityId: requestId,
          changes: {
            requestNumber: hr.requestNumber,
            createdEmployeeId: created.id,
            generatedEmployeeId: created.generatedEmployeeId,
          },
        },
      });

      return {
        request: {
          ...updatedReq,
          candidateEmail: undefined,
          maskedCandidateEmail: maskEmail(updatedReq.candidateEmail),
        },
        employee: created,
      };
    });
  }

  async _createEmployeeInTx(
    tx,
    { actorContext, fullName, privateEmail, targetRole, department, scopeLevel, regionId, districtId, reportingManagerId }
  ) {
    const cleanEmail = String(privateEmail || '').trim().toLowerCase();
    const existingByEmail = await tx.employee.findUnique({ where: { privateEmail: cleanEmail } });
    if (existingByEmail) {
      throw new AppError('An employee record already exists for this candidate email.', 409, ErrorCodes.CONFLICT);
    }

    let user = await tx.user.findUnique({ where: { email: cleanEmail } });
    if (!user) {
      user = await tx.user.create({
        data: { email: cleanEmail, displayName: fullName, isActive: true, isSuspended: false },
      });
    }

    const allocated = await this.allocateNextEmployeeId(tx, targetRole);
    const now = new Date();
    const employee = await tx.employee.create({
      data: {
        employeeId: allocated.employeeId,
        idRange: allocated.idRange,
        userId: user.id,
        fullName,
        privateEmail: cleanEmail,
        primaryRole: targetRole,
        department: department || DEFAULT_DEPARTMENT_BY_ROLE[targetRole] || 'OPERATIONS',
        reportingManagerId: reportingManagerId || actorContext.id || null,
        status: EMPLOYEE_STATUSES.INVITED,
        invitationStatus: 'PENDING',
        mfaRequired: targetRole !== EMPLOYEE_ROLES.DELIVERY_PARTNER,
        hiredByUserId: actorContext.userId,
        joinedAt: now,
      },
    });

    await tx.employeeAssignment.create({
      data: {
        employeeId: employee.id,
        roleCode: targetRole,
        scopeLevel,
        regionId,
        districtId,
        isPrimary: true,
        isActive: true,
        assignedByUserId: actorContext.userId,
        effectiveFrom: now,
      },
    });

    let districtCode = null;
    if (districtId) {
      const dist = await tx.platformDistrict.findUnique({ where: { id: districtId }, select: { districtCode: true } });
      districtCode = dist?.districtCode || null;
    }

    await this._syncUserPlatformRole(tx, {
      userId: user.id,
      roleCode: targetRole,
      districtCode,
      grantedByUserId: actorContext.userId,
    });

    return {
      ...this._formatEmployeeSummary(employee, { includePrivateEmail: false }),
      generatedEmployeeId: allocated.employeeId,
    };
  }

  async rejectHiringRequest({ actorContext, requestId, reason }) {
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) {
      throw new AppError('A rejection reason is required.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const hr = await tx.hiringRequest.findUnique({ where: { id: requestId } });
      if (!hr) throw new AppError('Hiring request not found', 404, ErrorCodes.NOT_FOUND);
      if (hr.status !== 'PENDING_APPROVAL') {
        throw new AppError(`Hiring request is already ${hr.status}.`, 409, ErrorCodes.CONFLICT);
      }

      if (actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN && actorContext.activeRole !== hr.requiredApproverRole) {
        throw new AppError('Unauthorized to reject this hiring request.', 403, ErrorCodes.FORBIDDEN);
      }
      if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN && hr.regionId !== actorContext.regionId) {
        throw new AppError('Hiring request is outside your assigned region.', 403, ErrorCodes.FORBIDDEN);
      }

      const updated = await tx.hiringRequest.update({
        where: { id: requestId },
        data: {
          status: 'REJECTED',
          reviewedByUserId: actorContext.userId,
          reviewedAt: new Date(),
          reviewNotes: cleanReason,
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'HIRING_REQUEST_REJECTED',
          targetEntityType: 'HIRING_REQUEST',
          targetEntityId: requestId,
          changes: { requestNumber: hr.requestNumber, reason: cleanReason },
        },
      });

      return {
        ...updated,
        candidateEmail: undefined,
        maskedCandidateEmail: maskEmail(updated.candidateEmail),
      };
    });
  }

  async listWorkforceAuditLogs({ action = null, limit = 50, offset = 0 }) {
    const where = {
      action: action ? String(action).toUpperCase() : { in: WORKFORCE_AUDIT_ACTIONS },
    };
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
    const safeOffset = Math.max(0, Number(offset) || 0);

    const [logs, total] = await Promise.all([
      this.prisma.securityAuditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        take: safeLimit,
        skip: safeOffset,
        include: {
          actorUser: { select: { id: true, displayName: true } },
        },
      }),
      this.prisma.securityAuditLog.count({ where }),
    ]);

    return { logs, total };
  }
}

module.exports = AdminWorkforceRepository;
