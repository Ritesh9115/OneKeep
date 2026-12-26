// =========================================================================
// WYNKIE Admin Phase 2 — Vendor Management, Hierarchical KYC, Users, Orders & Disputes
// =========================================================================

const crypto = require('crypto');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { isDemoSlug } = require('../shared/utils/demoGuard');
const { EMPLOYEE_ROLES } = require('../modules/admin-workforce/workforce.constants');

class AdminOperationsRepository {
  constructor(prisma) {
    this.prisma = prisma;
  }

  _formatAppRef(vendorId) {
    if (!vendorId) return null;
    return `APP-${String(vendorId).replace(/-/g, '').slice(0, 8).toUpperCase()}`;
  }

  /**
   * Resolve canonical region & district from a vendor's branches (never from free-form city/GPS).
   */
  _resolveVendorGeography(vendor) {
    const branches = Array.isArray(vendor?.branches) ? vendor.branches : [];
    const primary = branches.find((b) => b.isPrimary && b.district) || branches.find((b) => b.district) || null;
    const district = primary?.district || null;
    const region = district?.region || null;
    const districtIds = Array.from(new Set(branches.map((b) => b.district?.id).filter(Boolean)));
    const regionIds = Array.from(new Set(branches.map((b) => b.district?.regionId).filter(Boolean)));
    return {
      districtId: district?.id || null,
      districtCode: district?.districtCode || null,
      districtName: district?.name || null,
      regionId: region?.id || district?.regionId || null,
      regionCode: region?.regionCode || null,
      regionName: region?.name || null,
      districtIds,
      regionIds,
      isGeographicallyUnassigned: districtIds.length === 0,
    };
  }

  /**
   * Enforce that actorContext has geographic authority over a Vendor.
   */
  _assertActorVendorGeoScope(actorContext, vendor) {
    if (!actorContext) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }
    if (actorContext.activeRole === EMPLOYEE_ROLES.CORE_ADMIN) {
      return;
    }
    if (![EMPLOYEE_ROLES.REGIONAL_ADMIN, EMPLOYEE_ROLES.DISTRICT_ADMIN].includes(actorContext.activeRole)) {
      throw new AppError('Role does not have Vendor/KYC management authority.', 403, ErrorCodes.FORBIDDEN);
    }

    const geo = this._resolveVendorGeography(vendor);
    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      if (!actorContext.regionId || !geo.regionIds.includes(actorContext.regionId)) {
        throw new AppError('Unauthorized: Vendor is outside your assigned region.', 403, ErrorCodes.FORBIDDEN);
      }
      return;
    }

    if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      if (!actorContext.districtId || !geo.districtIds.includes(actorContext.districtId)) {
        throw new AppError('Unauthorized: Vendor is outside your assigned district.', 403, ErrorCodes.FORBIDDEN);
      }
    }
  }

  _buildVendorGeoWhere(actorContext, { regionId = null, districtId = null } = {}) {
    const branchSome = {};
    let hasBranchFilter = false;

    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      if (!actorContext.regionId) {
        return { id: '00000000-0000-0000-0000-000000000000' }; // No assigned region -> empty
      }
      branchSome.district = { regionId: actorContext.regionId };
      hasBranchFilter = true;
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      if (!actorContext.districtId) {
        return { id: '00000000-0000-0000-0000-000000000000' };
      }
      branchSome.district = { id: actorContext.districtId };
      hasBranchFilter = true;
    }

    if (districtId && actorContext.activeRole !== EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      branchSome.district = { ...(branchSome.district || {}), id: districtId };
      hasBranchFilter = true;
    } else if (regionId && actorContext.activeRole === EMPLOYEE_ROLES.CORE_ADMIN) {
      branchSome.district = { ...(branchSome.district || {}), regionId };
      hasBranchFilter = true;
    }

    return hasBranchFilter ? { branches: { some: branchSome } } : {};
  }

  // =========================================================================
  // 1. HIERARCHICAL KYC DRILL-DOWN & SERVER-BACKED BADGES
  // =========================================================================

  async getKycHierarchy({ actorContext }) {
    if (![EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN, EMPLOYEE_ROLES.DISTRICT_ADMIN].includes(actorContext.activeRole)) {
      throw new AppError('Unauthorized: Role has no KYC review authority.', 403, ErrorCodes.FORBIDDEN);
    }

    const regionWhere = { isActive: true };
    if (actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN && actorContext.regionId) {
      regionWhere.id = actorContext.regionId;
    }

    const regions = await this.prisma.platformRegion.findMany({
      where: regionWhere,
      orderBy: { name: 'asc' },
      include: {
        districts: {
          where: {
            isActive: true,
            ...(actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN && actorContext.districtId
              ? { id: actorContext.districtId }
              : {}),
          },
          orderBy: { name: 'asc' },
          select: { id: true, districtCode: true, name: true, state: true, regionId: true },
        },
      },
    });

    const pendingVendors = await this.prisma.vendor.findMany({
      where: {
        status: 'PENDING_VERIFICATION',
        NOT: {
          OR: [
            { verificationStatus: 'DEMO_ONLY' },
            { slug: { startsWith: 'wynkie-demo-' } },
          ],
        },
      },
      select: {
        id: true,
        branches: {
          where: { isActive: true },
          orderBy: { createdAt: 'asc' },
          select: {
            district: { select: { id: true, regionId: true } },
          },
        },
      },
    });

    const districtCounts = new Map();
    const regionVendorSets = new Map();
    let unassignedCount = 0;

    for (const v of pendingVendors || []) {
      const geo = this._resolveVendorGeography(v);
      if (geo.isGeographicallyUnassigned) {
        unassignedCount += 1;
        continue;
      }
      if (geo.districtId) {
        districtCounts.set(geo.districtId, (districtCounts.get(geo.districtId) || 0) + 1);
      }
      if (geo.regionId) {
        if (!regionVendorSets.has(geo.regionId)) regionVendorSets.set(geo.regionId, new Set());
        regionVendorSets.get(geo.regionId).add(v.id);
      }
    }

    const hierarchy = (regions || []).map((r) => {
      const districts = (r.districts || []).map((d) => ({
        ...d,
        pendingCount: districtCounts.get(d.id) || 0,
      }));
      const pendingCount = regionVendorSets.get(r.id)?.size || districts.reduce((sum, d) => sum + d.pendingCount, 0);
      return {
        id: r.id,
        regionCode: r.regionCode,
        name: r.name,
        countryCode: r.countryCode,
        pendingCount,
        districts,
      };
    });

    const totalPending = hierarchy.reduce((sum, r) => sum + r.pendingCount, 0) +
      (actorContext.activeRole === EMPLOYEE_ROLES.CORE_ADMIN ? unassignedCount : 0);

    return {
      role: actorContext.activeRole,
      totalPending,
      unassignedCount: actorContext.activeRole === EMPLOYEE_ROLES.CORE_ADMIN ? unassignedCount : 0,
      regions: hierarchy,
    };
  }

  async getNotificationBadges({ actorContext }) {
    const badges = {
      kycPending: 0,
      hiringPending: 0,
      disputesOpen: 0,
      supportEscalated: 0,
    };

    const loadKyc = async () => {
      if ([EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN, EMPLOYEE_ROLES.DISTRICT_ADMIN].includes(actorContext.activeRole)) {
        const kycHierarchy = await this.getKycHierarchy({ actorContext });
        badges.kycPending = kycHierarchy.totalPending;
      }
    };
    const loadHiring = async () => {
      if (this.prisma.hiringRequest?.count) {
        const hrWhere = { status: 'PENDING_APPROVAL' };
        if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN && actorContext.regionId) {
          hrWhere.regionId = actorContext.regionId;
        } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN || actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR) {
          hrWhere.requestedByUserId = actorContext.userId;
        }
        badges.hiringPending = await this.prisma.hiringRequest.count({ where: hrWhere }).catch(() => 0);
      }
    };
    const loadDisputes = async () => {
      if (this.prisma.orderDisputeCase?.count) {
        if (actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT) {
          badges.disputesOpen = await this.prisma.orderDisputeCase.count({
            where: { status: { in: ['OPEN', 'ASSIGNED', 'INVESTIGATING', 'ESCALATED'] }, assignedToEmployeeId: actorContext.id },
          }).catch(() => 0);
        } else {
          const dspWhere = { status: { in: ['OPEN', 'ASSIGNED', 'INVESTIGATING', 'ESCALATED'] } };
          if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
            dspWhere.regionId = actorContext.regionId || '00000000-0000-0000-0000-000000000000';
          } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
            dspWhere.districtId = actorContext.districtId || '00000000-0000-0000-0000-000000000000';
          }
          badges.disputesOpen = await this.prisma.orderDisputeCase.count({ where: dspWhere }).catch(() => 0);
        }
      }
    };
    const loadEscalations = async () => {
      if (this.prisma.supportTicket?.count) {
        const tktWhere = { status: 'ESCALATED' };
        if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
          tktWhere.regionId = actorContext.regionId || '00000000-0000-0000-0000-000000000000';
        } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
          tktWhere.districtId = actorContext.districtId || '00000000-0000-0000-0000-000000000000';
        } else if (actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT) {
          tktWhere.assignedAgentId = actorContext.id;
        }
        badges.supportEscalated = await this.prisma.supportTicket.count({ where: tktWhere }).catch(() => 0);
      }
    };

    await Promise.all([loadKyc(), loadHiring(), loadDisputes(), loadEscalations()]);

    return badges;
  }

  // =========================================================================
  // 2. VENDOR MANAGEMENT (SCOPED LIST, DETAIL, SUSPEND / RESTORE)
  // =========================================================================

  async listVendors({
    actorContext,
    search = '',
    businessType = null,
    status = null,
    verificationStatus = null,
    regionId = null,
    districtId = null,
    unassignedGeoOnly = false,
    limit = 25,
    offset = 0,
  }) {
    if (![EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN, EMPLOYEE_ROLES.DISTRICT_ADMIN].includes(actorContext.activeRole)) {
      throw new AppError('Unauthorized to access Vendor Management.', 403, ErrorCodes.FORBIDDEN);
    }

    const geoWhere = this._buildVendorGeoWhere(actorContext, { regionId, districtId });
    const where = {
      ...geoWhere,
      NOT: {
        OR: [
          { verificationStatus: 'DEMO_ONLY' },
          { slug: { startsWith: 'wynkie-demo-' } },
        ],
      },
    };

    if (businessType) where.businessType = String(businessType).toUpperCase();
    if (status) where.status = String(status).toUpperCase();
    if (verificationStatus) where.verificationStatus = String(verificationStatus).toUpperCase();
    if (unassignedGeoOnly && actorContext.activeRole === EMPLOYEE_ROLES.CORE_ADMIN) {
      where.branches = { none: { districtJurisdictionCode: { not: null } } };
    }

    if (search && String(search).trim()) {
      const q = String(search).trim();
      where.OR = [
        { tradeName: { contains: q, mode: 'insensitive' } },
        { legalName: { contains: q, mode: 'insensitive' } },
        { slug: { contains: q, mode: 'insensitive' } },
        { primaryContactEmail: { contains: q, mode: 'insensitive' } },
      ];
    }

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
    const safeOffset = Math.max(0, Number(offset) || 0);

    const [vendors, total] = await Promise.all([
      this.prisma.vendor.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        take: safeLimit,
        skip: safeOffset,
        include: {
          branches: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              name: true,
              city: true,
              state: true,
              isActive: true,
              district: {
                select: {
                  id: true,
                  districtCode: true,
                  name: true,
                  regionId: true,
                  region: { select: { id: true, regionCode: true, name: true } },
                },
              },
            },
          },
          memberships: {
            where: { vendorRole: { roleCode: 'VENDOR_OWNER' } },
            take: 1,
            include: {
              user: { select: { id: true, displayName: true } },
            },
          },
          _count: {
            select: { branches: true, listings: true, complianceDocuments: true },
          },
        },
      }),
      this.prisma.vendor.count({ where }),
    ]);

    return {
      vendors: (vendors || []).map((v) => ({
        id: v.id,
        applicationReference: this._formatAppRef(v.id),
        legalName: v.legalName,
        tradeName: v.tradeName,
        slug: v.slug,
        businessType: v.businessType,
        status: v.status,
        verificationStatus: v.verificationStatus,
        isVerified: Boolean(v.isVerified),
        ownerName: v.memberships?.[0]?.user?.displayName || v.primaryContactName,
        geography: this._resolveVendorGeography(v),
        branchCount: v._count?.branches ?? v.branches?.length ?? 0,
        listingCount: v._count?.listings ?? 0,
        documentsCount: v._count?.complianceDocuments ?? 0,
        createdAt: v.createdAt,
        updatedAt: v.updatedAt,
      })),
      total,
    };
  }

  async getVendorDetail(vendorId, { actorContext }) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { id: vendorId },
      include: {
        branches: {
          orderBy: { createdAt: 'asc' },
          include: {
            district: {
              include: { region: { select: { id: true, regionCode: true, name: true } } },
            },
          },
        },
        memberships: {
          include: {
            user: { select: { id: true, displayName: true, email: true, phoneNumber: true } },
            vendorRole: { select: { roleCode: true, name: true } },
          },
        },
        complianceDocuments: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            documentType: true,
            mediaAssetId: true,
            status: true,
            verifiedAt: true,
            rejectionReason: true,
            correctionNotes: true,
            createdAt: true,
          },
        },
        _count: { select: { listings: true, vendorOrders: true } },
      },
    });
    if (!vendor) throw new AppError('Vendor not found', 404, ErrorCodes.NOT_FOUND);
    if (isDemoSlug(vendor.slug) || vendor.verificationStatus === 'DEMO_ONLY') {
      throw new AppError('Demo vendors are isolated from real Admin Vendor Management.', 403, 'DEMO_CHECKOUT_FORBIDDEN');
    }

    this._assertActorVendorGeoScope(actorContext, vendor);

    const docIds = (vendor.complianceDocuments || []).map((d) => d.id);
    const auditLogs = this.prisma.securityAuditLog?.findMany
      ? await this.prisma.securityAuditLog.findMany({
          where: {
            OR: [
              { targetEntityType: 'VENDOR', targetEntityId: vendorId },
              ...(docIds.length > 0
                ? [{ targetEntityType: 'VENDOR_COMPLIANCE_DOCUMENT', targetEntityId: { in: docIds } }]
                : []),
            ],
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: { actorUser: { select: { id: true, displayName: true } } },
        })
      : [];

    return {
      ...vendor,
      applicationReference: this._formatAppRef(vendor.id),
      geography: this._resolveVendorGeography(vendor),
      auditHistory: auditLogs || [],
    };
  }

  async suspendOrRestoreVendor(vendorId, { actorContext, action, reason }) {
    const cleanAction = String(action || '').toUpperCase();
    const cleanReason = String(reason || '').trim();
    if (!['SUSPEND', 'RESTORE'].includes(cleanAction)) {
      throw new AppError('Action must be SUSPEND or RESTORE.', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (!cleanReason) {
      throw new AppError('A reason is required for vendor suspension or restoration.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const vendor = await tx.vendor.findUnique({
        where: { id: vendorId },
        include: {
          branches: {
            include: { district: { include: { region: true } } },
          },
        },
      });
      if (!vendor) throw new AppError('Vendor not found', 404, ErrorCodes.NOT_FOUND);
      if (isDemoSlug(vendor.slug) || vendor.verificationStatus === 'DEMO_ONLY') {
        throw new AppError('Demo vendors cannot be modified here.', 403, 'DEMO_CHECKOUT_FORBIDDEN');
      }

      this._assertActorVendorGeoScope(actorContext, vendor);

      if (cleanAction === 'RESTORE' && !vendor.isVerified) {
        throw new AppError('Unverified vendors cannot be restored to ACTIVE without KYC approval.', 403, ErrorCodes.FORBIDDEN);
      }

      const nextStatus = cleanAction === 'SUSPEND' ? 'SUSPENDED' : 'ACTIVE';
      const updated = await tx.vendor.update({
        where: { id: vendorId },
        data: {
          status: nextStatus,
          ...(cleanAction === 'SUSPEND' ? { suspensionReason: cleanReason } : { suspensionReason: null }),
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: cleanAction === 'SUSPEND' ? 'VENDOR_SUSPENDED_BY_ADMIN' : 'VENDOR_RESTORED_BY_ADMIN',
          targetEntityType: 'VENDOR',
          targetEntityId: vendorId,
          changes: {
            fromStatus: vendor.status,
            toStatus: nextStatus,
            reason: cleanReason,
          },
        },
      });

      return updated;
    });
  }

  // =========================================================================
  // 3. USER & CUSTOMER MANAGEMENT (SCOPED)
  // =========================================================================

  async listUsers({ actorContext, search = '', status = null, verified = null, limit = 25, offset = 0 }) {
    if (actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT) {
      throw new AppError('Customer Care Agents may only view customer context within assigned tickets.', 403, ErrorCodes.FORBIDDEN);
    }

    const where = {};
    if (status === 'SUSPENDED') where.isSuspended = true;
    else if (status === 'ACTIVE') {
      where.isActive = true;
      where.isSuspended = false;
    }
    if (verified === 'true') where.emailVerifiedAt = { not: null };
    if (verified === 'false') where.emailVerifiedAt = null;

    const andClauses = [];
    if (search && String(search).trim()) {
      const q = String(search).trim();
      andClauses.push({
        OR: [
          { displayName: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } },
          { phoneNumber: { contains: q, mode: 'insensitive' } },
        ],
      });
    }

    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      if (!actorContext.regionId) {
        return { users: [], total: 0 };
      }
      andClauses.push({
        OR: [
          {
            vendorMemberships: {
              some: { vendor: { branches: { some: { district: { regionId: actorContext.regionId } } } } },
            },
          },
          {
            customerOrders: {
              some: { vendorOrders: { some: { branch: { district: { regionId: actorContext.regionId } } } } },
            },
          },
        ],
      });
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      if (!actorContext.districtId) {
        return { users: [], total: 0 };
      }
      andClauses.push({
        OR: [
          {
            vendorMemberships: {
              some: { vendor: { branches: { some: { district: { id: actorContext.districtId } } } } },
            },
          },
          {
            customerOrders: {
              some: { vendorOrders: { some: { branch: { district: { id: actorContext.districtId } } } } },
            },
          },
        ],
      });
    }
    if (andClauses.length > 0) {
      where.AND = andClauses;
    }

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
    const safeOffset = Math.max(0, Number(offset) || 0);

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: safeLimit,
        skip: safeOffset,
        select: {
          id: true,
          displayName: true,
          email: true,
          phoneNumber: true,
          emailVerifiedAt: true,
          isActive: true,
          isSuspended: true,
          lastLoginAt: true,
          createdAt: true,
          _count: { select: { customerOrders: true, vendorMemberships: true } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    return { users: users || [], total };
  }

  async getUserDetail(targetUserId, { actorContext }) {
    if (actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT) {
      throw new AppError('Customer Care Agents may only view customer context within assigned tickets.', 403, ErrorCodes.FORBIDDEN);
    }

    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN || actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      const scopedMatch = await this.prisma.user.findFirst({
        where: {
          id: targetUserId,
          OR: [
            {
              vendorMemberships: {
                some: {
                  vendor: {
                    branches: {
                      some: {
                        district: actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN
                          ? { regionId: actorContext.regionId || '00000000-0000-0000-0000-000000000000' }
                          : { id: actorContext.districtId || '00000000-0000-0000-0000-000000000000' },
                      },
                    },
                  },
                },
              },
            },
            {
              customerOrders: {
                some: {
                  vendorOrders: {
                    some: {
                      branch: {
                        district: actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN
                          ? { regionId: actorContext.regionId || '00000000-0000-0000-0000-000000000000' }
                          : { id: actorContext.districtId || '00000000-0000-0000-0000-000000000000' },
                      },
                    },
                  },
                },
              },
            },
          ],
        },
        select: { id: true },
      });
      if (!scopedMatch) {
        throw new AppError('User is outside your assigned geographic scope.', 403, ErrorCodes.FORBIDDEN);
      }
    }

    const user = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        displayName: true,
        email: true,
        phoneNumber: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
        isActive: true,
        isSuspended: true,
        suspensionReason: true,
        lastLoginAt: true,
        createdAt: true,
        vendorMemberships: {
          include: {
            vendor: { select: { id: true, tradeName: true, status: true, verificationStatus: true } },
            vendorRole: { select: { roleCode: true } },
          },
        },
        customerOrders: {
          orderBy: { createdAt: 'desc' },
          take: 15,
          select: { id: true, orderNumber: true, orderStatus: true, totalAmount: true, paymentStatus: true, createdAt: true },
        },
        supportTicketsRequested: {
          orderBy: { createdAt: 'desc' },
          take: 15,
          select: { id: true, ticketNumber: true, subject: true, status: true, priority: true, createdAt: true },
        },
        authSessions: {
          where: { revokedAt: null },
          select: { id: true, deviceType: true, createdAt: true, expiresAt: true },
        },
      },
    });
    if (!user) throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    return {
      ...user,
      customerOrders: (user.customerOrders || []).map((o) => ({
        ...o,
        status: o.orderStatus || o.status,
        grandTotal: o.totalAmount ?? o.grandTotal ?? 0,
      })),
    };
  }

  async updateUserAccountStatus(targetUserId, { actorContext, action, reason }) {
    if (actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN) {
      throw new AppError('Only CORE_ADMIN may suspend or reinstate user accounts.', 403, ErrorCodes.FORBIDDEN);
    }
    const cleanAction = String(action || '').toUpperCase();
    const cleanReason = String(reason || '').trim();
    if (!['SUSPEND', 'REINSTATE'].includes(cleanAction) || !cleanReason) {
      throw new AppError('Valid action (SUSPEND/REINSTATE) and reason are required.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: targetUserId },
        data: {
          isSuspended: cleanAction === 'SUSPEND',
          suspensionReason: cleanAction === 'SUSPEND' ? cleanReason : null,
        },
        select: { id: true, displayName: true, isActive: true, isSuspended: true, suspensionReason: true },
      });

      if (cleanAction === 'SUSPEND' && tx.authSession?.updateMany) {
        await tx.authSession.updateMany({
          where: { userId: targetUserId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: cleanAction === 'SUSPEND' ? 'USER_ACCOUNT_SUSPENDED' : 'USER_ACCOUNT_REINSTATED',
          targetEntityType: 'USER',
          targetEntityId: targetUserId,
          changes: { reason: cleanReason },
        },
      });

      return updated;
    });
  }

  // =========================================================================
  // 4. ORDERS & DISPUTES MANAGEMENT (GEOGRAPHICALLY SCOPED)
  // =========================================================================

  async listOrders({ actorContext, search = '', status = null, limit = 25, offset = 0 }) {
    const where = {};
    if (status) where.orderStatus = String(status).toUpperCase();
    if (search && String(search).trim()) {
      where.orderNumber = { contains: String(search).trim(), mode: 'insensitive' };
    }

    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      if (!actorContext.regionId) return { orders: [], total: 0 };
      where.vendorOrders = { some: { branch: { district: { regionId: actorContext.regionId } } } };
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      if (!actorContext.districtId) return { orders: [], total: 0 };
      where.vendorOrders = { some: { branch: { district: { id: actorContext.districtId } } } };
    }

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
    const safeOffset = Math.max(0, Number(offset) || 0);

    const [orders, total] = await Promise.all([
      this.prisma.customerOrder.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: safeLimit,
        skip: safeOffset,
        include: {
          user: { select: { id: true, displayName: true } },
          vendorOrders: {
            include: {
              vendor: { select: { id: true, tradeName: true } },
              branch: {
                select: {
                  id: true,
                  name: true,
                  district: { select: { id: true, name: true, regionId: true } },
                },
              },
            },
          },
        },
      }),
      this.prisma.customerOrder.count({ where }),
    ]);

    return {
      orders: (orders || []).map((o) => ({
        ...o,
        customer: o.customer || o.user || null,
        customerId: o.customerId || o.userId || null,
        status: o.orderStatus || o.status,
        grandTotal: o.totalAmount ?? o.grandTotal ?? 0,
      })),
      total,
    };
  }

  async getOrderDetail(orderId, { actorContext }) {
    const order = await this.prisma.customerOrder.findUnique({
      where: { id: orderId },
      include: {
        user: { select: { id: true, displayName: true, email: true, phoneNumber: true } },
        vendorOrders: {
          include: {
            vendor: { select: { id: true, tradeName: true } },
            branch: { include: { district: { include: { region: true } } } },
            items: true,
          },
        },
      },
    });
    if (!order) throw new AppError('Order not found', 404, ErrorCodes.NOT_FOUND);

    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      const inRegion = (order.vendorOrders || []).some((vo) => vo.branch?.district?.regionId === actorContext.regionId);
      if (!inRegion) throw new AppError('Order is outside your assigned region.', 403, ErrorCodes.FORBIDDEN);
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      const inDistrict = (order.vendorOrders || []).some((vo) => vo.branch?.district?.id === actorContext.districtId);
      if (!inDistrict) throw new AppError('Order is outside your assigned district.', 403, ErrorCodes.FORBIDDEN);
    }

    const disputes = this.prisma.orderDisputeCase?.findMany
      ? await this.prisma.orderDisputeCase.findMany({ where: { customerOrderId: orderId }, orderBy: { createdAt: 'desc' } })
      : [];
    const tickets = this.prisma.supportTicket?.findMany
      ? await this.prisma.supportTicket.findMany({ where: { customerOrderId: orderId }, orderBy: { createdAt: 'desc' } })
      : [];

    return {
      ...order,
      customer: order.customer || order.user || null,
      customerId: order.customerId || order.userId || null,
      status: order.orderStatus || order.status,
      grandTotal: order.totalAmount ?? order.grandTotal ?? 0,
      disputes,
      relatedTickets: tickets,
    };
  }

  async listDisputes({ actorContext, status = null, priority = null, limit = 25, offset = 0 }) {
    const where = {};
    if (status) where.status = String(status).toUpperCase();
    if (priority) where.priority = String(priority).toUpperCase();

    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      if (!actorContext.regionId) return { disputes: [], total: 0 };
      where.regionId = actorContext.regionId;
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      if (!actorContext.districtId) return { disputes: [], total: 0 };
      where.districtId = actorContext.districtId;
    }

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
    const safeOffset = Math.max(0, Number(offset) || 0);

    const [disputes, total] = await Promise.all([
      this.prisma.orderDisputeCase.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        take: safeLimit,
        skip: safeOffset,
        include: {
          vendor: { select: { id: true, tradeName: true } },
          customerUser: { select: { id: true, displayName: true } },
          assignedEmployee: { select: { id: true, employeeId: true, fullName: true } },
          region: { select: { id: true, name: true } },
          district: { select: { id: true, name: true } },
        },
      }),
      this.prisma.orderDisputeCase.count({ where }),
    ]);

    return { disputes: disputes || [], total };
  }

  async createDispute({
    actorContext,
    customerOrderId = null,
    vendorOrderId = null,
    vendorId = null,
    customerUserId = null,
    ticketId = null,
    category,
    priority = 'MEDIUM',
    summary,
    refundRequestedAmount = null,
  }) {
    if (!category || !summary) {
      throw new AppError('category and summary are required.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    let resolvedRegionId = actorContext.regionId || null;
    let resolvedDistrictId = actorContext.districtId || null;

    if ((!resolvedRegionId || !resolvedDistrictId) && customerOrderId && this.prisma.customerOrder?.findUnique) {
      const order = await this.prisma.customerOrder.findUnique({
        where: { id: customerOrderId },
        select: {
          vendorOrders: {
            take: 1,
            select: {
              branch: { select: { district: { select: { id: true, regionId: true } } } },
            },
          },
        },
      });
      const d = order?.vendorOrders?.[0]?.branch?.district;
      if (d) {
        resolvedDistrictId = resolvedDistrictId || d.id;
        resolvedRegionId = resolvedRegionId || d.regionId;
      }
    }

    const disputeNumber = `DSP-${new Date().toISOString().slice(0, 7).replace('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const created = await this.prisma.orderDisputeCase.create({
      data: {
        disputeNumber,
        customerOrderId,
        vendorOrderId,
        vendorId,
        customerUserId,
        ticketId,
        regionId: resolvedRegionId,
        districtId: resolvedDistrictId,
        category: String(category).toUpperCase(),
        priority: String(priority).toUpperCase(),
        status: 'OPEN',
        summary: String(summary).trim(),
        refundRequestedAmount: refundRequestedAmount != null ? Number(refundRequestedAmount) : null,
        refundRequestStatus: refundRequestedAmount != null ? 'REQUESTED' : null,
      },
    });

    await this.prisma.securityAuditLog.create({
      data: {
        actorUserId: actorContext.userId,
        actorRole: actorContext.activeRole,
        action: 'DISPUTE_CASE_CREATED',
        targetEntityType: 'ORDER_DISPUTE_CASE',
        targetEntityId: created.id,
        changes: { disputeNumber, category: created.category, refundRequestedAmount },
      },
    });

    return created;
  }

  async updateDispute({ actorContext, disputeId, status = null, internalNotes = null, resolution = null, refundRequestStatus = null }) {
    const dispute = await this.prisma.orderDisputeCase.findUnique({ where: { id: disputeId } });
    if (!dispute) throw new AppError('Dispute case not found', 404, ErrorCodes.NOT_FOUND);

    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN && dispute.regionId !== actorContext.regionId) {
      throw new AppError('Dispute is outside your assigned region.', 403, ErrorCodes.FORBIDDEN);
    }
    if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN && dispute.districtId !== actorContext.districtId) {
      throw new AppError('Dispute is outside your assigned district.', 403, ErrorCodes.FORBIDDEN);
    }

    const data = {};
    if (status) {
      const next = String(status).toUpperCase();
      data.status = next;
      if (['RESOLVED', 'CLOSED'].includes(next)) {
        data.resolvedAt = new Date();
        data.resolvedByUserId = actorContext.userId;
      }
    }
    if (internalNotes !== null) data.internalNotes = internalNotes;
    if (resolution !== null) data.resolution = resolution;
    if (refundRequestStatus) data.refundRequestStatus = String(refundRequestStatus).toUpperCase();

    const updated = await this.prisma.orderDisputeCase.update({
      where: { id: disputeId },
      data,
    });

    await this.prisma.securityAuditLog.create({
      data: {
        actorUserId: actorContext.userId,
        actorRole: actorContext.activeRole,
        action: 'DISPUTE_CASE_UPDATED',
        targetEntityType: 'ORDER_DISPUTE_CASE',
        targetEntityId: disputeId,
        changes: data,
      },
    });

    return updated;
  }
}

module.exports = AdminOperationsRepository;
