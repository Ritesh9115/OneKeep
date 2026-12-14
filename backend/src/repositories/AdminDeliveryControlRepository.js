// =========================================================================
// WYNKIE Admin Phase 3 — Delivery Operations, Workforce Performance &
// Platform Control Center Repository
// =========================================================================

const crypto = require('crypto');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { EMPLOYEE_ROLES } = require('../modules/admin-workforce/workforce.constants');
const {
  evaluateActivationReadiness,
  normalizeVehicleCategory,
  sanitizeApplicationDto,
  sanitizeDocumentDto,
} = require('../modules/delivery/partnerOnboardingPolicy');

class AdminDeliveryControlRepository {
  constructor(prisma) {
    this.prisma = prisma;
  }

  _assertAdminHierarchy(actorContext) {
    if (![EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN, EMPLOYEE_ROLES.DISTRICT_ADMIN].includes(actorContext.activeRole)) {
      throw new AppError('Unauthorized: Admin hierarchy role required.', 403, ErrorCodes.FORBIDDEN);
    }
  }

  async _assertApplicationGeoScope(client, actorContext, application) {
    this._assertAdminHierarchy(actorContext);
    if (actorContext.activeRole === EMPLOYEE_ROLES.CORE_ADMIN) {
      return;
    }
    const appDistrictId = application?.districtId || null;
    if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      if (!actorContext.districtId || !appDistrictId || appDistrictId !== actorContext.districtId) {
        throw new AppError(
          'Forbidden: District Admin may only review Delivery Partner applications within their assigned district.',
          403,
          ErrorCodes.FORBIDDEN
        );
      }
      return;
    }
    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      if (!actorContext.regionId || !appDistrictId) {
        throw new AppError(
          'Forbidden: Regional Admin may only review Delivery Partner applications assigned to a district in their region.',
          403,
          ErrorCodes.FORBIDDEN
        );
      }
      const dist = application.district?.regionId
        ? application.district
        : client?.platformDistrict?.findUnique
          ? await client.platformDistrict.findUnique({ where: { id: appDistrictId }, select: { id: true, regionId: true } })
          : null;
      if (!dist || dist.regionId !== actorContext.regionId) {
        throw new AppError(
          'Forbidden: Regional Admin may only review Delivery Partner applications within their assigned region.',
          403,
          ErrorCodes.FORBIDDEN
        );
      }
    }
  }

  async _enqueueOutbox(tx, { aggregateType, aggregateId, eventType, idempotencyKey, payload }) {
    if (!tx?.transactionalOutboxEvent || typeof tx.transactionalOutboxEvent.create !== 'function') {
      return null;
    }
    try {
      return await tx.transactionalOutboxEvent.create({
        data: {
          aggregateType,
          aggregateId,
          eventType,
          idempotencyKey,
          payload,
          status: 'PENDING',
          attemptCount: 0,
          maxAttempts: 5,
          nextRetryAt: new Date(),
        },
      });
    } catch (err) {
      if (err?.code === 'P2002') return null;
      throw err;
    }
  }

  // =========================================================================
  // 1. DELIVERY APPLICATIONS, PARTNERS & OPERATIONS
  // =========================================================================

  async listDeliveryApplications({ actorContext, status = null, limit = 25, offset = 0 }) {
    this._assertAdminHierarchy(actorContext);
    const where = {};
    if (status) where.status = String(status).toUpperCase();

    if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      where.districtId = actorContext.districtId || '00000000-0000-0000-0000-000000000000';
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      where.district = { regionId: actorContext.regionId || '00000000-0000-0000-0000-000000000000' };
    }

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
    const safeOffset = Math.max(0, Number(offset) || 0);

    const [applications, total] = await Promise.all([
      this.prisma.deliveryPartnerApplication.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: safeLimit,
        skip: safeOffset,
        include: {
          district: { select: { id: true, name: true, districtCode: true, state: true, regionId: true } },
          documents: { select: { id: true, documentType: true, reviewStatus: true, expiresAt: true } },
          partnerProfile: { select: { id: true, activationStatus: true, isAvailable: true } },
        },
      }),
      this.prisma.deliveryPartnerApplication.count({ where }),
    ]);

    return {
      applications: (applications || []).map((app) => ({
        ...sanitizeApplicationDto(app, { includeContact: false }),
        documents: app.documents || [],
        partnerProfile: app.partnerProfile || null,
      })),
      total,
    };
  }

  async getDeliveryApplicationDetail(applicationId, { actorContext }) {
    this._assertAdminHierarchy(actorContext);
    const app = await this.prisma.deliveryPartnerApplication.findUnique({
      where: { id: applicationId },
      include: {
        district: { select: { id: true, name: true, districtCode: true, state: true, regionId: true } },
        documents: { orderBy: { createdAt: 'asc' } },
        partnerProfile: {
          include: {
            primaryDistrict: { select: { id: true, name: true, districtCode: true, state: true } },
            employee: { select: { id: true, employeeId: true, status: true, primaryRole: true } },
          },
        },
      },
    });
    if (!app) {
      throw new AppError('Delivery partner application not found', 404, ErrorCodes.NOT_FOUND);
    }

    await this._assertApplicationGeoScope(this.prisma, actorContext, app);

    const auditHistory = this.prisma.securityAuditLog?.findMany
      ? await this.prisma.securityAuditLog.findMany({
          where: { targetEntityType: 'DELIVERY_PARTNER_APPLICATION', targetEntityId: applicationId },
          orderBy: { createdAt: 'desc' },
          take: 50,
        })
      : [];

    const readiness = evaluateActivationReadiness({
      application: app,
      profile: app.partnerProfile || null,
      documents: app.documents || [],
    });

    return {
      application: sanitizeApplicationDto(app, { includeContact: false }),
      documents: (app.documents || []).map(sanitizeDocumentDto),
      partnerProfile: app.partnerProfile || null,
      activationReadiness: readiness,
      auditHistory: auditHistory || [],
    };
  }

  async reviewDeliveryDocument(applicationId, documentId, { actorContext, reviewStatus, notes = null, expiresAt = null }) {
    this._assertAdminHierarchy(actorContext);
    const cleanStatus = String(reviewStatus || '').toUpperCase();
    if (!['VERIFIED', 'REJECTED', 'CHANGES_REQUESTED'].includes(cleanStatus)) {
      throw new AppError('reviewStatus must be VERIFIED, REJECTED, or CHANGES_REQUESTED.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const app = await tx.deliveryPartnerApplication.findUnique({
        where: { id: applicationId },
        include: { district: { select: { id: true, regionId: true } } },
      });
      if (!app) throw new AppError('Delivery partner application not found', 404, ErrorCodes.NOT_FOUND);
      await this._assertApplicationGeoScope(tx, actorContext, app);

      const doc = await tx.deliveryPartnerDocument.findUnique({ where: { id: documentId } });
      if (!doc || doc.applicationId !== applicationId) {
        throw new AppError('Delivery partner document not found for this application', 404, ErrorCodes.NOT_FOUND);
      }

      const parsedExpiry = expiresAt ? new Date(expiresAt) : doc.expiresAt;
      if (cleanStatus === 'VERIFIED' && parsedExpiry && parsedExpiry <= new Date()) {
        throw new AppError('Cannot mark an expired KYC document as VERIFIED', 422, ErrorCodes.VALIDATION_ERROR);
      }

      const updatedDoc = await tx.deliveryPartnerDocument.update({
        where: { id: documentId },
        data: {
          reviewStatus: cleanStatus,
          expiresAt: parsedExpiry || null,
          reviewedByUserId: actorContext.userId,
          reviewedAt: new Date(),
          reviewNotes: notes ? String(notes).trim() : null,
        },
      });

      // Keep bank verification status consistent when BANK_PROOF is rejected or needs changes
      if (doc.documentType === 'BANK_PROOF' && cleanStatus !== 'VERIFIED' && app.bankVerificationStatus === 'VERIFIED') {
        await tx.deliveryPartnerApplication.update({
          where: { id: applicationId },
          data: { bankVerificationStatus: cleanStatus },
        });
      }

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: `DELIVERY_PARTNER_DOC_${cleanStatus}`,
          targetEntityType: 'DELIVERY_PARTNER_APPLICATION',
          targetEntityId: applicationId,
          changes: { documentId, documentType: doc.documentType, fromStatus: doc.reviewStatus, toStatus: cleanStatus },
        },
      });

      await this._enqueueOutbox(tx, {
        aggregateType: 'DELIVERY_PARTNER_APPLICATION',
        aggregateId: applicationId,
        eventType: 'DELIVERY_PARTNER_DOCUMENT_REVIEWED',
        idempotencyKey: `DELIVERY_PARTNER_DOCUMENT_REVIEWED:${documentId}:${cleanStatus}:${Date.now()}`,
        payload: {
          userId: app.userId,
          applicationId,
          documentType: doc.documentType,
          reviewStatus: cleanStatus,
          title: `KYC Document ${cleanStatus}: ${doc.documentType}`,
          body: `Your ${doc.documentType} document was marked ${cleanStatus}.${notes ? ` Note: ${String(notes).trim()}` : ''}`,
        },
      });

      return sanitizeDocumentDto(updatedDoc);
    });
  }

  async updateDeliveryVerification(
    applicationId,
    { actorContext, bankVerificationStatus = null, backgroundCheckStatus = null, backgroundCheckRef = null }
  ) {
    this._assertAdminHierarchy(actorContext);

    return this.prisma.$transaction(async (tx) => {
      const app = await tx.deliveryPartnerApplication.findUnique({
        where: { id: applicationId },
        include: {
          district: { select: { id: true, regionId: true } },
          documents: true,
        },
      });
      if (!app) throw new AppError('Delivery partner application not found', 404, ErrorCodes.NOT_FOUND);
      await this._assertApplicationGeoScope(tx, actorContext, app);

      const updateData = {};
      if (bankVerificationStatus !== null && bankVerificationStatus !== undefined) {
        const cleanBank = String(bankVerificationStatus).toUpperCase();
        if (!['PENDING', 'VERIFIED', 'REJECTED', 'CHANGES_REQUESTED'].includes(cleanBank)) {
          throw new AppError('Invalid bankVerificationStatus', 400, ErrorCodes.VALIDATION_ERROR);
        }
        if (cleanBank === 'VERIFIED') {
          const bankDoc = (app.documents || []).find((d) => d.documentType === 'BANK_PROOF');
          if (!bankDoc || bankDoc.reviewStatus !== 'VERIFIED') {
            throw new AppError(
              'BANK_PROOF document must be VERIFIED before bankVerificationStatus can be set to VERIFIED.',
              422,
              ErrorCodes.VALIDATION_ERROR
            );
          }
        }
        updateData.bankVerificationStatus = cleanBank;
      }

      if (backgroundCheckStatus !== null && backgroundCheckStatus !== undefined) {
        const cleanBg = String(backgroundCheckStatus).toUpperCase();
        if (!['PENDING', 'IN_PROGRESS', 'PASSED', 'VERIFIED', 'FAILED', 'REJECTED'].includes(cleanBg)) {
          throw new AppError('Invalid backgroundCheckStatus', 400, ErrorCodes.VALIDATION_ERROR);
        }
        updateData.backgroundCheckStatus = cleanBg;
      }
      if (backgroundCheckRef !== null && backgroundCheckRef !== undefined) {
        updateData.backgroundCheckRef = String(backgroundCheckRef).trim().slice(0, 100);
      }

      const updated = await tx.deliveryPartnerApplication.update({
        where: { id: applicationId },
        data: updateData,
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'DELIVERY_PARTNER_VERIFICATION_UPDATED',
          targetEntityType: 'DELIVERY_PARTNER_APPLICATION',
          targetEntityId: applicationId,
          changes: updateData,
        },
      });

      return sanitizeApplicationDto(updated, { includeContact: false });
    });
  }

  async reviewDeliveryApplication(applicationId, { actorContext, action, districtId = null, notes = null }) {
    this._assertAdminHierarchy(actorContext);
    const cleanAction = String(action || '').toUpperCase();
    if (!['APPROVE', 'REJECT', 'REQUEST_CHANGES'].includes(cleanAction)) {
      throw new AppError('Action must be APPROVE, REJECT, or REQUEST_CHANGES.', 400, ErrorCodes.VALIDATION_ERROR);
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

      if (app.districtId || actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
        if (actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN && app.districtId) {
          await this._assertApplicationGeoScope(tx, actorContext, app);
        }
      }

      const nextStatus =
        cleanAction === 'APPROVE'
          ? 'APPROVED'
          : cleanAction === 'REQUEST_CHANGES'
            ? 'CHANGES_REQUESTED'
            : 'REJECTED';

      const reviewData = {
        status: nextStatus,
        reviewNotes: notes ? String(notes).trim() : null,
        reviewedByUserId: actorContext.userId,
        reviewedAt: new Date(),
        ...(cleanAction === 'APPROVE' && effectiveDistrictId ? { districtId: effectiveDistrictId } : {}),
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

      const auditAction =
        cleanAction === 'APPROVE'
          ? 'DELIVERY_PARTNER_APP_APPROVED'
          : cleanAction === 'REQUEST_CHANGES'
            ? 'DELIVERY_PARTNER_APP_CHANGES_REQUESTED'
            : 'DELIVERY_PARTNER_APP_REJECTED';

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: auditAction,
          targetEntityType: 'DELIVERY_PARTNER_APPLICATION',
          targetEntityId: applicationId,
          changes: { fromStatus: app.status, toStatus: nextStatus, districtId: effectiveDistrictId || null },
        },
      });

      const outboxEventType =
        cleanAction === 'APPROVE'
          ? 'DELIVERY_PARTNER_APPLICATION_APPROVED'
          : cleanAction === 'REQUEST_CHANGES'
            ? 'DELIVERY_PARTNER_CHANGES_REQUESTED'
            : 'DELIVERY_PARTNER_APPLICATION_REJECTED';

      await this._enqueueOutbox(tx, {
        aggregateType: 'DELIVERY_PARTNER_APPLICATION',
        aggregateId: applicationId,
        eventType: outboxEventType,
        idempotencyKey: `${outboxEventType}:${applicationId}:${nextStatus}`,
        payload: {
          userId: app.userId,
          applicationId,
          applicationNumber: app.applicationNumber,
          status: nextStatus,
          title:
            cleanAction === 'APPROVE'
              ? 'Delivery Partner Application Approved'
              : cleanAction === 'REQUEST_CHANGES'
                ? 'Changes Requested on Delivery Partner Application'
                : 'Delivery Partner Application Rejected',
          body:
            cleanAction === 'APPROVE'
              ? `Your application (${app.applicationNumber}) is approved. Activation occurs once all KYC, background, training, and agreement checks are verified.`
              : `Your application (${app.applicationNumber}) status is now ${nextStatus}.${notes ? ` Note: ${String(notes).trim()}` : ''}`,
        },
      });

      return updated;
    });
  }

  async _allocateDeliveryEmployeeId(tx) {
    if (tx.employeeIdSequence && typeof tx.employeeIdSequence.upsert === 'function') {
      const seq = await tx.employeeIdSequence.upsert({
        where: { sequenceKey: 'DELIVERY_FLEET' },
        update: { nextValue: { increment: 1 } },
        create: { sequenceKey: 'DELIVERY_FLEET', nextValue: 2 },
      });
      const num = Math.max(1, Number(seq.nextValue) - 1);
      return `9${String(num).padStart(4, '0')}`;
    }
    return `9${String(crypto.randomInt(1000, 9999))}`;
  }

  async activateDeliveryPartner(applicationId, { actorContext }) {
    this._assertAdminHierarchy(actorContext);

    return this.prisma.$transaction(async (tx) => {
      const app = await tx.deliveryPartnerApplication.findUnique({
        where: { id: applicationId },
        include: {
          district: { select: { id: true, regionId: true } },
          documents: true,
        },
      });
      if (!app) {
        throw new AppError('Delivery partner application not found', 404, ErrorCodes.NOT_FOUND);
      }

      await this._assertApplicationGeoScope(tx, actorContext, app);

      const existingProfile = await tx.deliveryPartnerProfile.findUnique({
        where: { userId: app.userId },
      });

      const readiness = evaluateActivationReadiness({
        application: app,
        profile: existingProfile,
        documents: app.documents || [],
      });

      if (!readiness.ready) {
        throw new AppError(
          `Cannot activate Delivery Partner: incomplete activation gates (${readiness.failedGates.join(', ')})`,
          422,
          ErrorCodes.VALIDATION_ERROR,
          { failedGates: readiness.failedGates, documentCheck: readiness.documentCheck }
        );
      }

      const primaryDistrictId = app.districtId || existingProfile?.primaryDistrictId;
      const vehicleCategory = normalizeVehicleCategory(app.vehicleCategory || app.vehicleType);

      // 1. Reuse existing Employee for canonical userId or create a new DELIVERY_FLEET Employee (no duplicates)
      let employee = await tx.employee.findFirst({ where: { userId: app.userId } });
      if (!employee) {
        const user = await tx.user.findUnique({
          where: { id: app.userId },
          select: { id: true, email: true, displayName: true },
        });
        const allocatedId = await this._allocateDeliveryEmployeeId(tx);
        employee = await tx.employee.create({
          data: {
            employeeId: allocatedId,
            idRange: 'DELIVERY_FLEET',
            userId: app.userId,
            fullName: app.fullName || user?.displayName || 'Delivery Partner',
            privateEmail: app.email || user?.email || `partner-${allocatedId}@wynkie.internal`,
            primaryRole: EMPLOYEE_ROLES.DELIVERY_PARTNER,
            department: 'DELIVERY_FLEET',
            status: 'ACTIVE',
            invitationStatus: 'ACCEPTED',
            mfaRequired: false,
            hiredByUserId: actorContext.userId,
            activatedAt: new Date(),
          },
        });
      } else if (['SUSPENDED', 'TERMINATED'].includes(employee.status)) {
        throw new AppError(
          `Cannot activate Delivery Partner while workforce Employee status is ${employee.status}.`,
          409,
          ErrorCodes.CONFLICT
        );
      }

      // 2. Ensure active EmployeeAssignment for primaryDistrictId
      if (tx.employeeAssignment && primaryDistrictId) {
        const existingAssign = await tx.employeeAssignment.findFirst({
          where: { employeeId: employee.id, districtId: primaryDistrictId, isActive: true },
        });
        if (!existingAssign) {
          await tx.employeeAssignment.create({
            data: {
              employeeId: employee.id,
              roleCode: EMPLOYEE_ROLES.DELIVERY_PARTNER,
              scopeLevel: 'DISTRICT',
              districtId: primaryDistrictId,
              regionId: app.district?.regionId || null,
              isActive: true,
              assignedByUserId: actorContext.userId,
            },
          });
        }
      }

      // 3. Grant canonical DELIVERY_PARTNER platform role via UserPlatformRole
      const partnerRole = await tx.platformRole.upsert({
        where: { roleCode: 'DELIVERY_PARTNER' },
        update: { isActive: true },
        create: { roleCode: 'DELIVERY_PARTNER', name: 'Delivery Partner' },
      });
      const existingUserRole = await tx.userPlatformRole.findFirst({
        where: { userId: app.userId, roleId: partnerRole.id },
      });
      if (!existingUserRole) {
        await tx.userPlatformRole.create({
          data: {
            userId: app.userId,
            roleId: partnerRole.id,
            grantedByUserId: actorContext.userId,
          },
        });
      }

      // 4. Upsert authoritative DeliveryPartnerProfile
      const now = new Date();
      const profile = await tx.deliveryPartnerProfile.upsert({
        where: { userId: app.userId },
        update: {
          applicationId: app.id,
          employeeId: employee.id,
          primaryDistrictId,
          vehicleCategory,
          identityKycVerified: true,
          vehicleKycVerified: true,
          bankKycVerified: true,
          documentsVerified: true,
          backgroundVerified: true,
          trainingCompleted: true,
          agreementSigned: true,
          activationStatus: 'ACTIVE',
          isAvailable: false,
          activatedByUserId: actorContext.userId,
          activatedAt: now,
          suspendedReason: null,
        },
        create: {
          userId: app.userId,
          applicationId: app.id,
          employeeId: employee.id,
          primaryDistrictId,
          vehicleCategory,
          identityKycVerified: true,
          vehicleKycVerified: true,
          bankKycVerified: true,
          documentsVerified: true,
          backgroundVerified: true,
          trainingCompleted: true,
          agreementSigned: true,
          activationStatus: 'ACTIVE',
          isAvailable: false,
          activatedByUserId: actorContext.userId,
          activatedAt: now,
        },
      });

      // 5. Link documents to profile
      if (tx.deliveryPartnerDocument?.updateMany) {
        await tx.deliveryPartnerDocument.updateMany({
          where: { applicationId: app.id },
          data: { partnerProfileId: profile.id },
        });
      }

      // 6. Audit & outbox notification
      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'DELIVERY_PARTNER_ACTIVATED',
          targetEntityType: 'DELIVERY_PARTNER_APPLICATION',
          targetEntityId: app.id,
          changes: { profileId: profile.id, employeeId: employee.id, districtId: primaryDistrictId, vehicleCategory },
        },
      });

      await this._enqueueOutbox(tx, {
        aggregateType: 'DELIVERY_PARTNER_PROFILE',
        aggregateId: profile.id,
        eventType: 'DELIVERY_PARTNER_ACTIVATED',
        idempotencyKey: `DELIVERY_PARTNER_ACTIVATED:${profile.id}`,
        payload: {
          userId: app.userId,
          profileId: profile.id,
          applicationNumber: app.applicationNumber,
          title: 'Your WYNKIE Delivery Partner Account is Active',
          body: 'All KYC, verification, and onboarding checks passed. You may now sign in to partner.wynkie.in and go online.',
        },
      });

      return { profile, employee };
    });
  }

  async updatePartnerActivationStatus(userId, { actorContext, activationStatus, reason = null }) {
    this._assertAdminHierarchy(actorContext);
    const cleanStatus = String(activationStatus || '').toUpperCase();
    if (!['ACTIVE', 'PAUSED', 'SUSPENDED', 'TERMINATED'].includes(cleanStatus)) {
      throw new AppError('activationStatus must be ACTIVE, PAUSED, SUSPENDED, or TERMINATED.', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (['PAUSED', 'SUSPENDED', 'TERMINATED'].includes(cleanStatus) && !String(reason || '').trim()) {
      throw new AppError(`A reason is required when setting partner status to ${cleanStatus}.`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const profile = await tx.deliveryPartnerProfile.findUnique({
        where: { userId },
        include: {
          application: { include: { documents: true, district: { select: { id: true, regionId: true } } } },
          primaryDistrict: { select: { id: true, regionId: true } },
        },
      });
      if (!profile) {
        throw new AppError('Delivery partner profile not found', 404, ErrorCodes.NOT_FOUND);
      }

      await this._assertApplicationGeoScope(tx, actorContext, {
        districtId: profile.primaryDistrictId || profile.application?.districtId,
        district: profile.primaryDistrict || profile.application?.district,
      });

      if (cleanStatus === 'ACTIVE') {
        const readiness = evaluateActivationReadiness({
          application: profile.application,
          profile,
          documents: profile.application?.documents || [],
        });
        if (!readiness.ready) {
          throw new AppError(
            `Cannot reactivate partner: incomplete gates (${readiness.failedGates.join(', ')})`,
            422,
            ErrorCodes.VALIDATION_ERROR,
            { failedGates: readiness.failedGates }
          );
        }
      }

      const updated = await tx.deliveryPartnerProfile.update({
        where: { id: profile.id },
        data: {
          activationStatus: cleanStatus,
          isAvailable: cleanStatus === 'ACTIVE' ? profile.isAvailable : false,
          suspendedReason: cleanStatus === 'ACTIVE' ? null : String(reason).trim(),
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: `DELIVERY_PARTNER_${cleanStatus}`,
          targetEntityType: 'DELIVERY_PARTNER_PROFILE',
          targetEntityId: profile.id,
          changes: { fromStatus: profile.activationStatus, toStatus: cleanStatus, reason: reason || null },
        },
      });

      const eventType =
        cleanStatus === 'PAUSED'
          ? 'DELIVERY_PARTNER_PAUSED'
          : cleanStatus === 'SUSPENDED' || cleanStatus === 'TERMINATED'
            ? 'DELIVERY_PARTNER_SUSPENDED'
            : 'DELIVERY_PARTNER_ACTIVATED';

      await this._enqueueOutbox(tx, {
        aggregateType: 'DELIVERY_PARTNER_PROFILE',
        aggregateId: profile.id,
        eventType,
        idempotencyKey: `${eventType}:${profile.id}:${cleanStatus}:${Date.now()}`,
        payload: {
          userId,
          profileId: profile.id,
          activationStatus: cleanStatus,
          title: `Delivery Partner Status: ${cleanStatus}`,
          body: `Your WYNKIE Delivery Partner status is now ${cleanStatus}.${reason ? ` Reason: ${String(reason).trim()}` : ''}`,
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

  async listCouponsAndCampaigns({
    actorContext,
    includeDisabled = false,
    search = '',
    verticalType = '',
  } = {}) {
    this._assertAdminHierarchy(actorContext);

    const categoryWhere = {};
    if (!includeDisabled) {
      categoryWhere.isEnabled = true;
    }
    const cleanVertical = typeof verticalType === 'string' ? verticalType.trim().toUpperCase() : '';
    if (cleanVertical && cleanVertical !== 'ALL') {
      categoryWhere.verticalType = cleanVertical;
    }
    const cleanSearch = typeof search === 'string' ? search.trim() : '';
    if (cleanSearch) {
      categoryWhere.OR = [
        { name: { contains: cleanSearch, mode: 'insensitive' } },
        { slug: { contains: cleanSearch, mode: 'insensitive' } },
      ];
    }

    const [coupons, campaigns, rawCategories, brands] = await Promise.all([
      this.prisma.couponCampaign.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }).catch(() => []),
      this.prisma.adCampaign.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }).catch(() => []),
      this.prisma.category
        .findMany({
          where: categoryWhere,
          orderBy: [{ isEnabled: 'desc' }, { depth: 'asc' }, { displayOrder: 'asc' }, { name: 'asc' }],
          take: 500,
        })
        .catch(() => []),
      this.prisma.brand.findMany({ orderBy: { name: 'asc' }, take: 100 }).catch(() => []),
    ]);

    const isTestPlaceholder = (cat) =>
      /^cat-\d{10,}$/i.test(String(cat?.slug || '').trim()) ||
      /^Cat-\d{10,}$/i.test(String(cat?.name || '').trim());

    const categories = [...(Array.isArray(rawCategories) ? rawCategories : [])].sort((a, b) => {
      const aTest = isTestPlaceholder(a) ? 1 : 0;
      const bTest = isTestPlaceholder(b) ? 1 : 0;
      if (aTest !== bTest) return aTest - bTest;
      if (Boolean(b?.isEnabled) !== Boolean(a?.isEnabled)) {
        return b?.isEnabled ? 1 : -1;
      }
      const depthDiff = Number(a?.depth || 0) - Number(b?.depth || 0);
      if (depthDiff !== 0) return depthDiff;
      return String(a?.name || '').localeCompare(String(b?.name || ''));
    });

    return { coupons, campaigns, categories, brands };
  }

  /**
   * Geo-scoped live fleet telemetry for authorized platform admins.
   * Respects CORE_ADMIN (global), REGIONAL_ADMIN (region), and DISTRICT_ADMIN (district).
   */
  async getDeliveryFleetTelemetry({ actorContext, redis = null } = {}) {
    this._assertAdminHierarchy(actorContext);
    const { redisManager } = require('../infrastructure/cache/redis.client');
    const { getSmartDispatchConfig, ACTIVE_BATCH_STATUSES, TERMINAL_TASK_STATUSES } = require('../modules/delivery/smartDispatchConfig');
    const cache = redis || redisManager;
    const cfg = getSmartDispatchConfig();

    const where = { activationStatus: 'ACTIVE' };
    if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      where.primaryDistrictId = actorContext.districtId || '00000000-0000-0000-0000-000000000000';
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      where.primaryDistrict = { regionId: actorContext.regionId || '00000000-0000-0000-0000-000000000000' };
    }

    const profiles = await this.prisma.deliveryPartnerProfile.findMany({
      where,
      include: {
        user: { select: { id: true, displayName: true } },
        employee: { select: { id: true, employeeId: true, status: true } },
        primaryDistrict: { select: { id: true, name: true, districtCode: true, regionId: true } },
      },
      orderBy: { activatedAt: 'desc' },
      take: 100,
    });

    const userIds = profiles.map((p) => p.userId);
    const [activeTasks, activeBatches] = userIds.length > 0
      ? await Promise.all([
          this.prisma.deliveryTask.findMany({
            where: { assignedRiderId: { in: userIds }, taskStatus: { notIn: [...TERMINAL_TASK_STATUSES] } },
            select: { id: true, taskNumber: true, taskStatus: true, assignedRiderId: true },
          }),
          this.prisma.deliveryBatch.findMany({
            where: { assignedPartnerId: { in: userIds }, status: { in: [...ACTIVE_BATCH_STATUSES] } },
            select: { id: true, batchNumber: true, status: true, assignedPartnerId: true },
          }),
        ])
      : [[], []];

    const tasksByPartner = new Map();
    for (const t of activeTasks) {
      if (!tasksByPartner.has(t.assignedRiderId)) tasksByPartner.set(t.assignedRiderId, []);
      tasksByPartner.get(t.assignedRiderId).push(t);
    }
    const batchByPartner = new Map();
    for (const b of activeBatches) {
      if (!batchByPartner.has(b.assignedPartnerId)) batchByPartner.set(b.assignedPartnerId, b);
    }

    const partners = [];
    for (const p of profiles) {
      let presence = null;
      let location = null;
      try {
        if (cache && typeof cache.isAvailable === 'function' && cache.isAvailable()) {
          const [rawPres, rawLoc] = await Promise.all([
            cache.get(`rider:presence:${p.userId}`),
            cache.get(`rider:location:${p.userId}`),
          ]);
          if (rawPres) presence = JSON.parse(rawPres);
          if (rawLoc) location = JSON.parse(rawLoc);
        }
      } catch (_) {}

      const nowMs = Date.now();
      const presenceAgeSec = presence?.heartbeatAt ? Math.max(0, Math.round((nowMs - new Date(presence.heartbeatAt).getTime()) / 1000)) : null;
      const isOnline = Boolean(presence?.isOnline === true && presenceAgeSec !== null && presenceAgeSec <= cfg.presenceTtlSeconds);
      const gpsAgeSec = location?.capturedAt ? Math.max(0, Math.round((nowMs - new Date(location.capturedAt).getTime()) / 1000)) : null;
      const gpsStatus = !isOnline
        ? 'OFFLINE'
        : gpsAgeSec === null
          ? 'MISSING'
          : gpsAgeSec <= cfg.gpsFreshnessSeconds
            ? 'LIVE'
            : 'STALE';

      const partnerTasks = tasksByPartner.get(p.userId) || [];
      const activeBatch = batchByPartner.get(p.userId) || null;

      partners.push({
        userId: p.userId,
        displayName: p.user?.displayName || 'Delivery Partner',
        employeeCode: p.employee?.employeeId || null,
        vehicleCategory: p.vehicleCategory,
        district: p.primaryDistrict,
        isOnline,
        presenceAgeSeconds: presenceAgeSec,
        gpsStatus,
        gpsAgeSeconds: gpsAgeSec,
        location: gpsStatus === 'LIVE' ? { latitude: location.latitude, longitude: location.longitude, accuracyMeters: location.accuracyMeters ?? null, capturedAt: location.capturedAt } : null,
        activeTaskCount: partnerTasks.length,
        activeTasks: partnerTasks,
        activeBatch,
      });
    }

    return {
      scope: actorContext.activeRole,
      summary: {
        totalActivePartners: partners.length,
        onlineCount: partners.filter((p) => p.isOnline).length,
        liveGpsCount: partners.filter((p) => p.gpsStatus === 'LIVE').length,
        activeTaskCount: activeTasks.length,
        activeBatchCount: activeBatches.length,
      },
      partners,
    };
  }
}

module.exports = AdminDeliveryControlRepository;
