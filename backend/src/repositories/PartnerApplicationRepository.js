// =========================================================================
// ONE KEEP — Partner Application & Advertising Inquiry Repository
// Encapsulates DB operations for delivery_partner_applications,
// advertising_inquiries, and user-owned partner application tracking.
// =========================================================================

const crypto = require('crypto');
const { Prisma } = require('@prisma/client');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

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

  async listDeliveryApplications(userId) {
    if (!userId) return [];
    return this.prisma.deliveryPartnerApplication.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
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

    return this.prisma.deliveryPartnerApplication.create({
      data: {
        userId,
        applicationNumber,
        fullName: String(data.fullName).trim().slice(0, 120),
        phoneNumber: String(data.phoneNumber).trim().slice(0, 20),
        email: data.email ? String(data.email).trim().toLowerCase().slice(0, 255) : null,
        city: String(data.city).trim().slice(0, 100),
        vehicleType: data.vehicleType,
        drivingLicenseNumber: data.drivingLicenseNumber
          ? String(data.drivingLicenseNumber).trim().slice(0, 60)
          : null,
        serviceArea: data.serviceArea ? String(data.serviceArea).trim().slice(0, 150) : null,
        availabilityType: data.availabilityType || 'FULL_TIME',
        status: 'SUBMITTED',
      },
    });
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

    const [memberships, deliveryApplications, advertisingInquiries, riderRole] = await Promise.all([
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
      riderRole || deliveryApplications.some((app) => app.status === 'APPROVED')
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
