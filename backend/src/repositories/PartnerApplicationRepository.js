// =========================================================================
// ONE KEEP — Partner Application & Advertising Inquiry Repository
// Encapsulates DB operations for delivery_partner_applications,
// delivery_partner_profiles, delivery_partner_documents, advertising_inquiries,
// and user-owned partner application tracking (Phase 2).
// =========================================================================

const crypto = require('crypto');
const { Prisma } = require('@prisma/client');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const {
  AGREEMENT_VERSION,
  ALLOWED_DOCUMENT_MIME_TYPES,
  MAX_KYC_DOCUMENT_BYTES,
  EDITABLE_APPLICATION_STATUSES,
  REVIEWABLE_APPLICATION_STATUSES,
  FINALIZED_APPLICATION_STATUSES,
  getPublicTrainingQuestions,
  gradeTrainingAssessment,
  getVehicleRequirementMatrix,
  extractLast4,
  buildChecklist,
  evaluateActivationReadiness,
  sanitizeApplicationDto,
  sanitizeDocumentDto,
} = require('../modules/delivery/partnerOnboardingPolicy');

class PartnerApplicationRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  _generateReference(prefix) {
    const stamp = Date.now().toString(36).toUpperCase();
    const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `${prefix}-${stamp}-${rand}`;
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

  async listDeliveryApplications(userId) {
    if (!userId) return [];
    const apps = await this.prisma.deliveryPartnerApplication.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return apps.map((app) => sanitizeApplicationDto(app));
  }

  async getDeliveryOnboardingState(userId) {
    if (!userId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }

    const [latestApp, profile, districts] = await Promise.all([
      this.prisma.deliveryPartnerApplication.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        include: {
          district: { select: { id: true, name: true, districtCode: true, state: true } },
          documents: { orderBy: { createdAt: 'asc' } },
        },
      }),
      this.prisma.deliveryPartnerProfile?.findUnique
        ? this.prisma.deliveryPartnerProfile.findUnique({
            where: { userId },
            include: {
              primaryDistrict: { select: { id: true, name: true, districtCode: true, state: true } },
            },
          })
        : Promise.resolve(null),
      this.prisma.platformDistrict?.findMany
        ? this.prisma.platformDistrict.findMany({
            where: { isActive: true },
            select: { id: true, name: true, districtCode: true, state: true },
            orderBy: { name: 'asc' },
            take: 200,
          })
        : Promise.resolve([]),
    ]);

    const docs = latestApp?.documents || [];
    const checklist = latestApp ? buildChecklist(latestApp, docs) : null;
    const activationReadiness = latestApp
      ? evaluateActivationReadiness({ application: latestApp, profile, documents: docs })
      : null;

    return {
      application: latestApp ? sanitizeApplicationDto(latestApp) : null,
      profile: profile || null,
      documents: docs.map(sanitizeDocumentDto),
      checklist,
      activationReadiness,
      trainingQuestions: getPublicTrainingQuestions(),
      vehicleRequirementMatrix: getVehicleRequirementMatrix(),
      agreementVersion: AGREEMENT_VERSION,
      districts: districts || [],
    };
  }

  async _getOrCreateEditableDraft(tx, userId, initialData = {}) {
    const existing = await tx.deliveryPartnerApplication.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    if (existing) {
      if (FINALIZED_APPLICATION_STATUSES.has(existing.status) && existing.status === 'APPROVED') {
        throw new AppError(
          `Your delivery partner application (${existing.applicationNumber}) is already APPROVED and cannot be modified.`,
          409,
          ErrorCodes.CONFLICT
        );
      }
      if (REVIEWABLE_APPLICATION_STATUSES.has(existing.status)) {
        throw new AppError(
          `Your delivery partner application (${existing.applicationNumber}) is currently ${existing.status} and locked for review.`,
          409,
          ErrorCodes.CONFLICT
        );
      }
      if (EDITABLE_APPLICATION_STATUSES.has(existing.status)) {
        return existing;
      }
      // If REJECTED, allow starting a fresh DRAFT application record to preserve history
    }

    const user = tx.user?.findUnique
      ? await tx.user.findUnique({ where: { id: userId }, select: { displayName: true, email: true, phoneNumber: true } })
      : null;

    const vehicleCategory = initialData.vehicleCategory || initialData.vehicleType || 'SCOOTER';
    return tx.deliveryPartnerApplication.create({
      data: {
        userId,
        applicationNumber: this._generateReference('DPA'),
        fullName: String(initialData.fullName || user?.displayName || 'Delivery Applicant').trim().slice(0, 120),
        phoneNumber: String(initialData.phoneNumber || user?.phoneNumber || '0000000000').trim().slice(0, 20),
        email: initialData.email ? String(initialData.email).trim().toLowerCase().slice(0, 255) : user?.email || null,
        city: String(initialData.city || 'Pending').trim().slice(0, 100),
        vehicleType: vehicleCategory,
        vehicleCategory,
        availabilityType: initialData.availabilityType || 'FULL_TIME',
        status: 'DRAFT',
      },
    });
  }

  async upsertDeliveryDraft(userId, data = {}) {
    if (!userId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }

    if (data.districtId && this.prisma.platformDistrict?.findUnique) {
      const dist = await this.prisma.platformDistrict.findUnique({
        where: { id: data.districtId },
        select: { id: true, isActive: true },
      });
      if (!dist || dist.isActive === false) {
        throw new AppError('Selected district is invalid or inactive', 422, ErrorCodes.VALIDATION_ERROR);
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const app = await this._getOrCreateEditableDraft(tx, userId, data);

      const updateData = {};
      if (data.fullName !== undefined) updateData.fullName = String(data.fullName).trim().slice(0, 120);
      if (data.phoneNumber !== undefined) updateData.phoneNumber = String(data.phoneNumber).trim().slice(0, 20);
      if (data.email !== undefined) updateData.email = data.email ? String(data.email).trim().toLowerCase().slice(0, 255) : null;
      if (data.dateOfBirth !== undefined) updateData.dateOfBirth = data.dateOfBirth ? new Date(data.dateOfBirth) : null;
      if (data.addressLine1 !== undefined) updateData.addressLine1 = data.addressLine1 ? String(data.addressLine1).trim().slice(0, 255) : null;
      if (data.city !== undefined) updateData.city = String(data.city).trim().slice(0, 100);
      if (data.postalCode !== undefined) updateData.postalCode = data.postalCode ? String(data.postalCode).trim().slice(0, 20) : null;
      if (data.districtId !== undefined) updateData.districtId = data.districtId || null;

      const resolvedVehicle = data.vehicleCategory || data.vehicleType;
      if (resolvedVehicle !== undefined) {
        updateData.vehicleCategory = resolvedVehicle;
        updateData.vehicleType = resolvedVehicle;
      }
      if (data.vehicleRegistrationNumber !== undefined) {
        updateData.vehicleRegistrationNumber = data.vehicleRegistrationNumber
          ? String(data.vehicleRegistrationNumber).trim().toUpperCase().slice(0, 40)
          : null;
      }
      if (data.drivingLicenseNumber !== undefined) {
        updateData.drivingLicenseNumber = data.drivingLicenseNumber
          ? String(data.drivingLicenseNumber).trim().toUpperCase().slice(0, 60)
          : null;
      }
      if (data.emergencyContactName !== undefined) {
        updateData.emergencyContactName = data.emergencyContactName ? String(data.emergencyContactName).trim().slice(0, 120) : null;
      }
      if (data.emergencyContactPhone !== undefined) {
        updateData.emergencyContactPhone = data.emergencyContactPhone ? String(data.emergencyContactPhone).trim().slice(0, 20) : null;
      }

      // Strictly persist ONLY masked last-4 PAN / bank account identifiers (NEVER raw full values)
      if (data.panNumber !== undefined || data.panLast4 !== undefined) {
        updateData.panLast4 = extractLast4(data.panNumber || data.panLast4);
      }
      if (data.bankAccountNumber !== undefined || data.bankAccountLast4 !== undefined) {
        updateData.bankAccountLast4 = extractLast4(data.bankAccountNumber || data.bankAccountLast4);
      }
      if (data.ifscCode !== undefined) {
        updateData.ifscCode = data.ifscCode ? String(data.ifscCode).trim().toUpperCase().slice(0, 20) : null;
      }
      if (data.accountHolderName !== undefined) {
        updateData.accountHolderName = data.accountHolderName ? String(data.accountHolderName).trim().slice(0, 150) : null;
      }
      if (data.serviceArea !== undefined) {
        updateData.serviceArea = data.serviceArea ? String(data.serviceArea).trim().slice(0, 150) : null;
      }
      if (data.availabilityType !== undefined) {
        updateData.availabilityType = data.availabilityType;
      }
      if (data.acceptAgreement === true) {
        updateData.agreementAcceptedAt = new Date();
        updateData.agreementVersion = AGREEMENT_VERSION;
      }

      const updated = await tx.deliveryPartnerApplication.update({
        where: { id: app.id },
        data: updateData,
        include: {
          district: { select: { id: true, name: true, districtCode: true, state: true } },
          documents: { orderBy: { createdAt: 'asc' } },
        },
      });

      return {
        application: sanitizeApplicationDto(updated),
        checklist: buildChecklist(updated, updated.documents || []),
      };
    });
  }

  async attachDeliveryDocument(userId, { documentType, mediaAssetId, expiresAt = null } = {}) {
    if (!userId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }

    return this.prisma.$transaction(async (tx) => {
      const app = await tx.deliveryPartnerApplication.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      });

      if (!app || !EDITABLE_APPLICATION_STATUSES.has(app.status)) {
        throw new AppError(
          'An editable DRAFT or CHANGES_REQUESTED delivery partner application is required to upload KYC documents.',
          409,
          ErrorCodes.CONFLICT
        );
      }

      // Verify MediaAsset exists, is owned by authenticated applicant, and meets private KYC file rules
      const asset = await tx.mediaAsset.findUnique({
        where: { id: mediaAssetId },
        select: { id: true, uploadedByUserId: true, mimeType: true, fileSizeBytes: true, s3Key: true },
      });
      if (!asset) {
        throw new AppError('Uploaded media asset not found', 404, ErrorCodes.NOT_FOUND);
      }
      if (!asset.uploadedByUserId || asset.uploadedByUserId !== userId) {
        throw new AppError('Forbidden: You may only attach KYC documents uploaded by your account', 403, ErrorCodes.FORBIDDEN);
      }
      if (!ALLOWED_DOCUMENT_MIME_TYPES.has(String(asset.mimeType || '').toLowerCase())) {
        throw new AppError(
          'Unsupported document MIME type. Allowed: JPEG, PNG, WebP, or PDF.',
          422,
          ErrorCodes.VALIDATION_ERROR
        );
      }
      if (Number(asset.fileSizeBytes || 0) > MAX_KYC_DOCUMENT_BYTES) {
        throw new AppError('KYC document exceeds maximum allowed size of 10 MB', 422, ErrorCodes.VALIDATION_ERROR);
      }

      const parsedExpiry = expiresAt ? new Date(expiresAt) : null;
      if (parsedExpiry && parsedExpiry <= new Date()) {
        throw new AppError('Uploaded KYC document expiry date must be in the future', 422, ErrorCodes.VALIDATION_ERROR);
      }

      const existingProfile = tx.deliveryPartnerProfile?.findUnique
        ? await tx.deliveryPartnerProfile.findUnique({ where: { userId }, select: { id: true } })
        : null;

      const doc = await tx.deliveryPartnerDocument.upsert({
        where: {
          applicationId_documentType: {
            applicationId: app.id,
            documentType,
          },
        },
        update: {
          mediaAssetId: asset.id,
          partnerProfileId: existingProfile?.id || null,
          reviewStatus: 'PENDING',
          expiresAt: parsedExpiry,
          reviewedByUserId: null,
          reviewedAt: null,
          reviewNotes: null,
          updatedAt: new Date(),
        },
        create: {
          applicationId: app.id,
          partnerProfileId: existingProfile?.id || null,
          mediaAssetId: asset.id,
          documentType,
          reviewStatus: 'PENDING',
          expiresAt: parsedExpiry,
        },
      });

      return sanitizeDocumentDto(doc);
    });
  }

  async completeDeliveryTraining(userId, answers = {}) {
    if (!userId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }

    const result = gradeTrainingAssessment(answers);

    return this.prisma.$transaction(async (tx) => {
      const app = await tx.deliveryPartnerApplication.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      });

      if (!app || !EDITABLE_APPLICATION_STATUSES.has(app.status)) {
        throw new AppError(
          'An editable DRAFT or CHANGES_REQUESTED delivery partner application is required to complete training.',
          409,
          ErrorCodes.CONFLICT
        );
      }

      const updated = await tx.deliveryPartnerApplication.update({
        where: { id: app.id },
        data: {
          assessmentScore: result.score,
          assessmentPassed: result.passed,
          trainingCompletedAt: result.passed ? new Date() : null,
        },
      });

      return {
        ...result,
        trainingCompletedAt: updated.trainingCompletedAt,
      };
    });
  }

  async submitDeliveryApplication(userId, { acceptAgreement = false } = {}) {
    if (!userId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }

    return this.prisma.$transaction(async (tx) => {
      const app = await tx.deliveryPartnerApplication.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        include: { documents: true },
      });

      if (!app) {
        throw new AppError('No delivery partner application draft found', 404, ErrorCodes.NOT_FOUND);
      }

      if (REVIEWABLE_APPLICATION_STATUSES.has(app.status)) {
        throw new AppError(
          `Your application (${app.applicationNumber}) is already ${app.status}.`,
          409,
          ErrorCodes.CONFLICT
        );
      }
      if (FINALIZED_APPLICATION_STATUSES.has(app.status)) {
        throw new AppError(
          `Your application (${app.applicationNumber}) is finalized (${app.status}) and cannot be resubmitted.`,
          409,
          ErrorCodes.CONFLICT
        );
      }

      let effectiveApp = app;
      if (acceptAgreement === true && !app.agreementAcceptedAt) {
        effectiveApp = {
          ...app,
          agreementAcceptedAt: new Date(),
          agreementVersion: AGREEMENT_VERSION,
        };
      }

      const checklist = buildChecklist(effectiveApp, app.documents || []);
      if (!checklist.allSubmissionRequirementsMet) {
        throw new AppError(
          'Application is incomplete. Complete all required fields, vehicle-specific KYC documents, safety training, and agreement before submitting.',
          422,
          ErrorCodes.VALIDATION_ERROR,
          { checklist }
        );
      }

      const submittedAt = new Date();
      const claim = await tx.deliveryPartnerApplication.updateMany({
        where: {
          id: app.id,
          userId,
          status: { in: ['DRAFT', 'CHANGES_REQUESTED'] },
        },
        data: {
          status: 'SUBMITTED',
          submittedAt,
          agreementAcceptedAt: effectiveApp.agreementAcceptedAt,
          agreementVersion: effectiveApp.agreementVersion,
          updatedAt: submittedAt,
        },
      });
      if (!claim || claim.count === 0) {
        throw new AppError('Application was already submitted or modified concurrently', 409, ErrorCodes.CONFLICT);
      }

      const updated = await tx.deliveryPartnerApplication.findUnique({
        where: { id: app.id },
        include: {
          district: { select: { id: true, name: true, districtCode: true, state: true } },
          documents: { orderBy: { createdAt: 'asc' } },
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: userId,
          actorRole: 'APPLICANT',
          action: 'DELIVERY_PARTNER_APP_SUBMITTED',
          targetEntityType: 'DELIVERY_PARTNER_APPLICATION',
          targetEntityId: updated.id,
          changes: { fromStatus: app.status, toStatus: 'SUBMITTED', districtId: updated.districtId || null },
        },
      });

      await this._enqueueOutbox(tx, {
        aggregateType: 'DELIVERY_PARTNER_APPLICATION',
        aggregateId: updated.id,
        eventType: 'DELIVERY_PARTNER_APPLICATION_SUBMITTED',
        idempotencyKey: `DELIVERY_PARTNER_APPLICATION_SUBMITTED:${updated.id}:${submittedAt.getTime()}`,
        payload: {
          userId,
          applicationId: updated.id,
          applicationNumber: updated.applicationNumber,
          title: 'Delivery Partner Application Submitted',
          body: `Your WYNKIE Delivery Partner application (${updated.applicationNumber}) has been submitted for verification.`,
        },
      });

      return {
        application: sanitizeApplicationDto(updated),
        checklist,
      };
    });
  }

  async createDeliveryApplication(userId, data = {}) {
    if (!userId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }

    const activeExisting = await this.prisma.deliveryPartnerApplication.findFirst({
      where: {
        userId,
        status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] },
      },
    });
    if (activeExisting) {
      throw new AppError(
        `You already have a delivery partner application (${activeExisting.applicationNumber}) with status ${activeExisting.status}.`,
        409,
        ErrorCodes.CONFLICT
      );
    }

    const applicationNumber = this._generateReference('DPA');

    const created = await this.prisma.deliveryPartnerApplication.create({
      data: {
        userId,
        applicationNumber,
        fullName: String(data.fullName).trim().slice(0, 120),
        phoneNumber: String(data.phoneNumber).trim().slice(0, 20),
        email: data.email ? String(data.email).trim().toLowerCase().slice(0, 255) : null,
        city: String(data.city).trim().slice(0, 100),
        vehicleType: data.vehicleType,
        vehicleCategory: data.vehicleType,
        drivingLicenseNumber: data.drivingLicenseNumber
          ? String(data.drivingLicenseNumber).trim().slice(0, 60)
          : null,
        serviceArea: data.serviceArea ? String(data.serviceArea).trim().slice(0, 150) : null,
        availabilityType: data.availabilityType || 'FULL_TIME',
        status: 'DRAFT',
      },
    });

    return sanitizeApplicationDto(created);
  }

  async listAdvertisingInquiries(userId) {
    if (!userId) return [];
    return this.prisma.advertisingInquiry.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        vendor: {
          select: { id: true, tradeName: true, slug: true },
        },
      },
    });
  }

  async createAdvertisingInquiry(userId, data = {}) {
    if (!userId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }

    let resolvedVendorId = null;
    if (data.vendorId) {
      const membership = await this.prisma.vendorMembership.findFirst({
        where: {
          userId,
          vendorId: data.vendorId,
          status: 'ACTIVE',
        },
        select: { vendorId: true },
      });
      if (!membership) {
        throw new AppError(
          'You are not authorized to submit an advertising inquiry on behalf of this vendor.',
          403,
          ErrorCodes.FORBIDDEN
        );
      }
      resolvedVendorId = membership.vendorId;
    }

    const inquiryNumber = this._generateReference('ADV');
    const budget =
      data.monthlyBudgetInr !== undefined && data.monthlyBudgetInr !== null && data.monthlyBudgetInr !== ''
        ? new Prisma.Decimal(Number(data.monthlyBudgetInr).toFixed(2))
        : null;

    return this.prisma.advertisingInquiry.create({
      data: {
        userId,
        vendorId: resolvedVendorId,
        inquiryNumber,
        businessName: String(data.businessName).trim().slice(0, 200),
        contactName: String(data.contactName).trim().slice(0, 120),
        contactEmail: String(data.contactEmail).trim().toLowerCase().slice(0, 255),
        contactPhone: String(data.contactPhone).trim().slice(0, 20),
        city: String(data.city).trim().slice(0, 100),
        category: data.category ? String(data.category).trim().slice(0, 80) : null,
        monthlyBudgetInr: budget,
        campaignGoal: String(data.campaignGoal).trim().slice(0, 80),
        message: data.message ? String(data.message).trim().slice(0, 2000) : null,
        status: 'SUBMITTED',
      },
    });
  }

  async getUserPartnerSummary(userId) {
    if (!userId) {
      return {
        vendorApplications: [],
        deliveryApplications: [],
        advertisingInquiries: [],
        vendorPortalAuthorized: false,
        deliveryPortalAuthorized: false,
      };
    }

    const [memberships, deliveryApplications, advertisingInquiries, riderRole, partnerProfile] = await Promise.all([
      this.prisma.vendorMembership.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        include: {
          vendorRole: { select: { roleCode: true, name: true } },
          vendor: {
            select: {
              id: true,
              legalName: true,
              tradeName: true,
              slug: true,
              businessType: true,
              status: true,
              verificationStatus: true,
              isVerified: true,
              suspensionReason: true,
              createdAt: true,
              updatedAt: true,
            },
          },
        },
      }),
      this.listDeliveryApplications(userId),
      this.listAdvertisingInquiries(userId),
      this.prisma.userPlatformRole.findFirst({
        where: {
          userId,
          role: { roleCode: { in: ['RIDER', 'DELIVERY_PARTNER'] }, isActive: true },
        },
        select: { id: true },
      }).catch(() => null),
      this.prisma.deliveryPartnerProfile?.findUnique
        ? this.prisma.deliveryPartnerProfile.findUnique({ where: { userId }, select: { activationStatus: true } }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const vendorApplications = (memberships || [])
      .filter((m) => m.vendor)
      .map((m) => {
        const v = m.vendor;
        const isApproved =
          v.status === 'ACTIVE' &&
          (v.isVerified || v.verificationStatus === 'VERIFIED' || v.verificationStatus === 'APPROVED');
        return {
          id: v.id,
          membershipId: m.id,
          roleCode: m.vendorRole?.roleCode || 'VENDOR_OWNER',
          legalName: v.legalName,
          tradeName: v.tradeName,
          slug: v.slug,
          businessType: v.businessType,
          status: v.status,
          verificationStatus: v.verificationStatus,
          isVerified: Boolean(v.isVerified),
          isApproved,
          rejectionReason: v.suspensionReason || null,
          createdAt: v.createdAt,
          updatedAt: v.updatedAt,
        };
      });

    const vendorPortalAuthorized = vendorApplications.some((v) => v.isApproved);
    const deliveryPortalAuthorized = Boolean(
      partnerProfile?.activationStatus === 'ACTIVE' || riderRole || deliveryApplications.some((app) => app.status === 'APPROVED')
    );

    return {
      vendorApplications,
      deliveryApplications,
      advertisingInquiries,
      vendorPortalAuthorized,
      deliveryPortalAuthorized,
    };
  }
}

module.exports = PartnerApplicationRepository;
