// =========================================================================
// WYNKIE Admin Phase 3 — Delivery Operations, Workforce Performance &
// Platform Control Center Repository
// =========================================================================

const crypto = require('crypto');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { EMPLOYEE_ROLES } = require('../modules/admin-workforce/workforce.constants');

class AdminDeliveryControlRepository {
  constructor(prisma) {
    this.prisma = prisma;
  }

  _assertAdminHierarchy(actorContext) {
    if (![EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN, EMPLOYEE_ROLES.DISTRICT_ADMIN].includes(actorContext.activeRole)) {
      throw new AppError('Unauthorized: Admin hierarchy role required.', 403, ErrorCodes.FORBIDDEN);
    }
  }

  // =========================================================================
  // 1. DELIVERY APPLICATIONS, PARTNERS & OPERATIONS
  // =========================================================================

  async listDeliveryApplications({ actorContext, status = null, limit = 25, offset = 0 }) {
    this._assertAdminHierarchy(actorContext);
    const where = {};
    if (status) where.status = String(status).toUpperCase();

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
    const safeOffset = Math.max(0, Number(offset) || 0);

    const [applications, total] = await Promise.all([
      this.prisma.deliveryPartnerApplication.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: safeLimit,
        skip: safeOffset,
        select: {
          id: true,
          userId: true,
          applicationNumber: true,
          fullName: true,
          phoneNumber: true,
          city: true,
          vehicleType: true,
          serviceArea: true,
          availabilityType: true,
          status: true,
          reviewNotes: true,
          reviewedAt: true,
          createdAt: true,
        },
      }),
      this.prisma.deliveryPartnerApplication.count({ where }),
    ]);

    return { applications: applications || [], total };
  }

  async reviewDeliveryApplication(applicationId, { actorContext, action, districtId = null, notes = null }) {
    this._assertAdminHierarchy(actorContext);
    const cleanAction = String(action || '').toUpperCase();
    if (!['APPROVE', 'REJECT'].includes(cleanAction)) {
      throw new AppError('Action must be APPROVE or REJECT.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const effectiveDistrictId =
      actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN ? actorContext.districtId : districtId;

    if (cleanAction === 'APPROVE' && !effectiveDistrictId) {
      throw new AppError('A canonical districtId assignment is required to approve a Delivery Partner.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const app = await tx.deliveryPartnerApplication.findUnique({ where: { id: applicationId } });
      if (!app) throw new AppError('Delivery partner application not found', 404, ErrorCodes.NOT_FOUND);
      if (['APPROVED', 'REJECTED'].includes(app.status)) {
        throw new AppError(
          `Delivery partner application has already been ${String(app.status).toLowerCase()}`,
          409,
          ErrorCodes.CONFLICT
        );
      }

      const nextStatus = cleanAction === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      const reviewData = {
        status: nextStatus,
        reviewNotes: notes ? String(notes).trim() : null,
        reviewedByUserId: actorContext.userId,
        reviewedAt: new Date(),
      };
      let updated;
      if (typeof tx.deliveryPartnerApplication.updateMany === 'function') {
        const claimed = await tx.deliveryPartnerApplication.updateMany({
          where: {
            id: applicationId,
            status: { in: ['PENDING', 'SUBMITTED', 'UNDER_REVIEW'] },
          },
          data: reviewData,
        });
        if (!claimed || claimed.count === 0) {
          throw new AppError(
            `Delivery partner application has already been reviewed`,
            409,
            ErrorCodes.CONFLICT
          );
        }
        updated = await tx.deliveryPartnerApplication.findUnique({ where: { id: applicationId } });
      } else {
        updated = await tx.deliveryPartnerApplication.update({
          where: { id: applicationId },
          data: reviewData,
        });
      }

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: cleanAction === 'APPROVE' ? 'DELIVERY_PARTNER_APP_APPROVED' : 'DELIVERY_PARTNER_APP_REJECTED',
          targetEntityType: 'DELIVERY_PARTNER_APPLICATION',
          targetEntityId: applicationId,
          changes: { fromStatus: app.status, toStatus: nextStatus, districtId: effectiveDistrictId || null },
        },
      });

      return updated;
    });
  }

  async getDeliveryOperationsDashboard({ actorContext }) {
    this._assertAdminHierarchy(actorContext);

    const branchGeoWhere =
      actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN
        ? { branch: { district: { id: actorContext.districtId || '00000000-0000-0000-0000-000000000000' } } }
        : actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN
          ? { branch: { district: { regionId: actorContext.regionId || '00000000-0000-0000-0000-000000000000' } } }
          : {};

    const [unassigned, assigned, pickedUp, inTransit, failed, delivered, activePartners] = await Promise.all([
      this.prisma.deliveryTask.count({ where: { ...branchGeoWhere, taskStatus: 'PENDING_ASSIGNMENT' } }).catch(() => 0),
      this.prisma.deliveryTask.count({ where: { ...branchGeoWhere, taskStatus: 'ASSIGNED' } }).catch(() => 0),
      this.prisma.deliveryTask.count({ where: { ...branchGeoWhere, taskStatus: 'PICKED_UP' } }).catch(() => 0),
      this.prisma.deliveryTask.count({ where: { ...branchGeoWhere, taskStatus: 'IN_TRANSIT' } }).catch(() => 0),
      this.prisma.deliveryTask.count({ where: { ...branchGeoWhere, taskStatus: 'FAILED' } }).catch(() => 0),
      this.prisma.deliveryTask.count({ where: { ...branchGeoWhere, taskStatus: 'DELIVERED' } }).catch(() => 0),
      this.prisma.employee.count({
        where: {
          primaryRole: EMPLOYEE_ROLES.DELIVERY_PARTNER,
          status: 'ACTIVE',
          ...(actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN
            ? { assignments: { some: { districtId: actorContext.districtId || '00000000-0000-0000-0000-000000000000', isActive: true } } }
            : actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN
              ? { assignments: { some: { regionId: actorContext.regionId || '00000000-0000-0000-0000-000000000000', isActive: true } } }
              : {}),
        },
      }).catch(() => 0),
    ]);

    const recentTasks = await this.prisma.deliveryTask.findMany({
      where: branchGeoWhere,
      orderBy: { createdAt: 'desc' },
      take: 25,
      include: {
        branch: { select: { id: true, name: true, city: true } },
        assignedRider: { select: { id: true, displayName: true } },
      },
    }).catch(() => []);

    return {
      summary: { unassigned, assigned, pickedUp, inTransit, failed, delivered, activePartners },
      recentTasks: (recentTasks || []).map((t) => ({ ...t, status: t.taskStatus || t.status })),
    };
  }

  // =========================================================================
  // 2. EMPLOYEE PERFORMANCE & WORKFORCE ANALYTICS
  // =========================================================================

  async listEmployeePerformance({ actorContext, role = null, limit = 25, offset = 0 }) {
    if (![EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN, EMPLOYEE_ROLES.DISTRICT_ADMIN, EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR].includes(actorContext.activeRole)) {
      throw new AppError('Unauthorized to access workforce performance.', 403, ErrorCodes.FORBIDDEN);
    }

    const where = {};
    if (role) where.primaryRole = String(role).toUpperCase();
    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      where.assignments = { some: { regionId: actorContext.regionId || '00000000-0000-0000-0000-000000000000', isActive: true } };
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      where.assignments = { some: { districtId: actorContext.districtId || '00000000-0000-0000-0000-000000000000', isActive: true } };
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR) {
      where.primaryRole = EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT;
    }

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
    const safeOffset = Math.max(0, Number(offset) || 0);

    const [employees, total] = await Promise.all([
      this.prisma.employee.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: safeLimit,
        skip: safeOffset,
        include: {
          assignments: { where: { isActive: true }, take: 1, include: { region: true, district: true } },
          performanceReviews: { orderBy: { periodEnd: 'desc' }, take: 3 },
          _count: { select: { assignedTickets: true, assignedDisputeCases: true } },
        },
      }),
      this.prisma.employee.count({ where }),
    ]);

    return {
      employees: (employees || []).map((emp) => ({
        id: emp.id,
        employeeId: emp.employeeId,
        fullName: emp.fullName,
        primaryRole: emp.primaryRole,
        department: emp.department,
        status: emp.status,
        joinedAt: emp.joinedAt,
        currentAssignment: emp.assignments?.[0] || null,
        ticketsHandledCount: emp._count?.assignedTickets ?? 0,
        disputesHandledCount: emp._count?.assignedDisputeCases ?? 0,
        latestManagerReview: emp.performanceReviews?.[0] || null,
        attendanceStatus: 'UNAVAILABLE_NO_TIME_INTEGRATION',
      })),
      total,
    };
  }

  async createPerformanceReview({
    actorContext,
    employeeId,
    periodStart,
    periodEnd,
    managerScore = null,
    metricsSnapshotJson = {},
    scoringFormulaNote = null,
    managerComments = null,
  }) {
    if (![EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN, EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR].includes(actorContext.activeRole)) {
      throw new AppError('Unauthorized to submit manager performance reviews.', 403, ErrorCodes.FORBIDDEN);
    }

    const subject = await this.prisma.employee.findUnique({ where: { id: employeeId } });
    if (!subject) throw new AppError('Employee not found', 404, ErrorCodes.NOT_FOUND);

    if (actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR && subject.primaryRole !== EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT) {
      throw new AppError('Supervisors may only review Customer Care Agents.', 403, ErrorCodes.FORBIDDEN);
    }

    const created = await this.prisma.employeePerformanceReview.create({
      data: {
        employeeId,
        reviewerEmployeeId: actorContext.id || null,
        roleAtReview: subject.primaryRole,
        periodStart: new Date(periodStart),
        periodEnd: new Date(periodEnd),
        managerScore: managerScore != null ? Number(managerScore) : null,
        metricsSnapshotJson,
        scoringFormulaNote: scoringFormulaNote ? String(scoringFormulaNote).trim() : null,
        managerComments: managerComments ? String(managerComments).trim() : null,
      },
    });

    await this.prisma.securityAuditLog.create({
      data: {
        actorUserId: actorContext.userId,
        actorRole: actorContext.activeRole,
        action: 'EMPLOYEE_PERFORMANCE_REVIEW_CREATED',
        targetEntityType: 'EMPLOYEE_PERFORMANCE_REVIEW',
        targetEntityId: created.id,
        changes: { employeeId, roleAtReview: subject.primaryRole, managerScore },
      },
    });

    return created;
  }

  // =========================================================================
  // 3. PLATFORM CONTROL CENTER (CATEGORIES, PROPOSALS, BRANDS, COUPONS, CONFIG)
  // =========================================================================

  async listCategoryProposals({ actorContext, status = null }) {
    this._assertAdminHierarchy(actorContext);
    const where = {};
    if (status) where.status = String(status).toUpperCase();
    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN && actorContext.regionId) {
      where.regionId = actorContext.regionId;
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN && actorContext.districtId) {
      where.districtId = actorContext.districtId;
    }

    return this.prisma.categoryProposal.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        parentCategory: { select: { id: true, name: true } },
        region: { select: { id: true, name: true } },
        district: { select: { id: true, name: true } },
      },
    });
  }

  async createCategoryProposal({ actorContext, name, slug, parentCategoryId = null, verticalType = 'PRODUCT', rationale = null }) {
    this._assertAdminHierarchy(actorContext);
    if (!name || !slug) throw new AppError('Category name and slug are required.', 400, ErrorCodes.VALIDATION_ERROR);

    const cleanSlug = String(slug).trim().toLowerCase();
    // CORE_ADMIN creates global categories directly
    if (actorContext.activeRole === EMPLOYEE_ROLES.CORE_ADMIN) {
      const cat = await this.prisma.category.create({
        data: {
          name: String(name).trim(),
          slug: cleanSlug,
          parentId: parentCategoryId || null,
          verticalType: String(verticalType).toUpperCase(),
          isEnabled: true,
        },
      });
      await this.prisma.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'GLOBAL_CATEGORY_CREATED',
          targetEntityType: 'CATEGORY',
          targetEntityId: cat.id,
          changes: { name: cat.name, slug: cat.slug, verticalType: cat.verticalType },
        },
      });
      return { directCategory: cat };
    }

    const isDistrict = actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN;
    const requiredApprover = isDistrict ? EMPLOYEE_ROLES.REGIONAL_ADMIN : EMPLOYEE_ROLES.CORE_ADMIN;
    const proposalNumber = `CAT-${new Date().toISOString().slice(0, 7).replace('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const proposal = await this.prisma.categoryProposal.create({
      data: {
        proposalNumber,
        name: String(name).trim(),
        slug: cleanSlug,
        parentCategoryId: parentCategoryId || null,
        verticalType: String(verticalType).toUpperCase(),
        scopeLevel: isDistrict ? 'DISTRICT' : 'REGION',
        regionId: actorContext.regionId || null,
        districtId: isDistrict ? actorContext.districtId || null : null,
        requiredApprover,
        status: 'PENDING_APPROVAL',
        rationale: rationale ? String(rationale).trim() : null,
        proposedByUserId: actorContext.userId,
      },
    });

    return { proposal };
  }

  async reviewCategoryProposal(proposalId, { actorContext, action, rejectionReason = null }) {
    this._assertAdminHierarchy(actorContext);
    const cleanAction = String(action || '').toUpperCase();
    if (!['APPROVE', 'REJECT'].includes(cleanAction)) {
      throw new AppError('Action must be APPROVE or REJECT.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const proposal = await tx.categoryProposal.findUnique({ where: { id: proposalId } });
      if (!proposal) throw new AppError('Category proposal not found', 404, ErrorCodes.NOT_FOUND);
      if (proposal.status !== 'PENDING_APPROVAL') {
        throw new AppError(`Proposal is already ${proposal.status}`, 409, ErrorCodes.CONFLICT);
      }

      if (proposal.requiredApprover === EMPLOYEE_ROLES.CORE_ADMIN && actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN) {
        throw new AppError('Regional category proposals require CORE_ADMIN approval.', 403, ErrorCodes.FORBIDDEN);
      }
      if (
        proposal.requiredApprover === EMPLOYEE_ROLES.REGIONAL_ADMIN &&
        ![EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN].includes(actorContext.activeRole)
      ) {
        throw new AppError('District category proposals require REGIONAL_ADMIN or CORE_ADMIN approval.', 403, ErrorCodes.FORBIDDEN);
      }
      if (
        actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN &&
        proposal.regionId &&
        actorContext.regionId !== proposal.regionId
      ) {
        throw new AppError('Category proposal is outside your assigned region.', 403, ErrorCodes.FORBIDDEN);
      }

      let createdCategoryId = null;
      if (cleanAction === 'APPROVE') {
        const cat = await tx.category.create({
          data: {
            name: proposal.name,
            slug: proposal.slug,
            parentId: proposal.parentCategoryId || null,
            verticalType: proposal.verticalType,
            isEnabled: true,
          },
        });
        createdCategoryId = cat.id;
      }

      const updated = await tx.categoryProposal.update({
        where: { id: proposalId },
        data: {
          status: cleanAction === 'APPROVE' ? 'APPROVED' : 'REJECTED',
          rejectionReason: cleanAction === 'REJECT' ? String(rejectionReason || 'Rejected').trim() : null,
          createdCategoryId,
          reviewedByUserId: actorContext.userId,
          reviewedAt: new Date(),
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: cleanAction === 'APPROVE' ? 'CATEGORY_PROPOSAL_APPROVED' : 'CATEGORY_PROPOSAL_REJECTED',
          targetEntityType: 'CATEGORY_PROPOSAL',
          targetEntityId: proposalId,
          changes: { createdCategoryId, rejectionReason },
        },
      });

      return updated;
    });
  }

  async listPlatformConfigs({ actorContext, configKey = null }) {
    this._assertAdminHierarchy(actorContext);
    const where = {
      ...(configKey ? { configKey: String(configKey).toUpperCase() } : {}),
    };
    return this.prisma.platformConfigPolicy.findMany({
      where,
      orderBy: [{ configKey: 'asc' }, { version: 'desc' }],
    });
  }

  async upsertPlatformConfig({ actorContext, configKey, scopeType = 'GLOBAL', regionId = null, districtId = null, valueJson = {}, notes = null }) {
    if (actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN) {
      throw new AppError('Only CORE_ADMIN may update platform-wide configuration policies.', 403, ErrorCodes.FORBIDDEN);
    }
    if (!configKey) throw new AppError('configKey is required.', 400, ErrorCodes.VALIDATION_ERROR);
    const cleanKey = String(configKey).trim().toUpperCase();
    const cleanScope = String(scopeType || 'GLOBAL').toUpperCase();

    return this.prisma.$transaction(async (tx) => {
      const latest = await tx.platformConfigPolicy.findFirst({
        where: { configKey: cleanKey, scopeType: cleanScope },
        orderBy: { version: 'desc' },
      });
      const nextVersion = (latest?.version || 0) + 1;

      await tx.platformConfigPolicy.updateMany({
        where: { configKey: cleanKey, scopeType: cleanScope, status: 'ACTIVE' },
        data: { status: 'SUPERSEDED' },
      });

      const created = await tx.platformConfigPolicy.create({
        data: {
          configKey: cleanKey,
          version: nextVersion,
          scopeType: cleanScope,
          regionId: regionId || null,
          districtId: districtId || null,
          valueJson,
          status: 'ACTIVE',
          notes: notes ? String(notes).trim() : null,
          createdByUserId: actorContext.userId,
          approvedByUserId: actorContext.userId,
          approvedAt: new Date(),
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'PLATFORM_CONFIG_UPDATED',
          targetEntityType: 'PLATFORM_CONFIG_POLICY',
          targetEntityId: created.id,
          changes: { configKey: cleanKey, scopeType: cleanScope, version: nextVersion },
        },
      });

      return created;
    });
  }

  async listCouponsAndCampaigns({ actorContext }) {
    this._assertAdminHierarchy(actorContext);
    const [coupons, campaigns, categories, brands] = await Promise.all([
      this.prisma.couponCampaign.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }).catch(() => []),
      this.prisma.adCampaign.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }).catch(() => []),
      this.prisma.category.findMany({ orderBy: [{ depth: 'asc' }, { displayOrder: 'asc' }], take: 100 }).catch(() => []),
      this.prisma.brand.findMany({ orderBy: { name: 'asc' }, take: 100 }).catch(() => []),
    ]);
    return { coupons, campaigns, categories, brands };
  }
}

module.exports = AdminDeliveryControlRepository;
