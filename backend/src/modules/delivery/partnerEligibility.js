// =========================================================================
// WYNKIE — Fail-Closed Delivery Partner Eligibility & KYC Gate
// Enforces that neither Employee.status=ACTIVE nor DeliveryPartnerApplication.status=APPROVED
// bypasses full identity KYC, vehicle KYC, valid documents, background verification,
// training completion, agreement acceptance, and authorized Admin approval.
// Fails closed whenever Phase 2 KYC verification cannot be conclusively established.
// =========================================================================

const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');
const { getDocReviewStatus, isDocExpired } = require('./partnerOnboardingPolicy');

const ELIGIBLE_DELIVERY_ROLES = ['DELIVERY_PARTNER', 'DELIVERY_AGENT', 'RIDER'];

function createEligibilityError(message, statusCode = 403, code = 'DELIVERY_PARTNER_KYC_INCOMPLETE') {
  const errCode = statusCode === 404 ? ErrorCodes.NOT_FOUND : statusCode === 401 ? ErrorCodes.UNAUTHORIZED : ErrorCodes.FORBIDDEN;
  const err = new AppError(message, statusCode, errCode);
  err.code = code;
  return err;
}

async function resolveUserDeliveryRoles({ client, dbUser, riderId, user }) {
  const roleSet = new Set();
  if (dbUser?.role) roleSet.add(dbUser.role);
  if (user?.role) roleSet.add(user.role);
  if (Array.isArray(user?.roles)) {
    for (const r of user.roles) {
      if (r) roleSet.add(r);
    }
  }
  if (Array.isArray(dbUser?.platformRoles)) {
    for (const ur of dbUser.platformRoles) {
      if (ur?.isActive !== false && ur?.role?.roleCode) {
        roleSet.add(ur.role.roleCode);
      }
    }
  }
  if (client?.userPlatformRole && typeof client.userPlatformRole.findMany === 'function') {
    try {
      const assigned = await client.userPlatformRole.findMany({
        where: { userId: riderId },
        include: { role: true },
      });
      for (const ur of assigned || []) {
        if (ur?.role?.roleCode) {
          roleSet.add(ur.role.roleCode);
        }
      }
    } catch (_) {}
  }
  return Array.from(roleSet);
}

/**
 * Evaluate strict fail-closed eligibility for a delivery partner across
 * availability updates, manual task assignment, and automatic/dispatch assignment.
 */
async function assertStrictPartnerKycEligibility({ prisma, riderId, user = null, tx = null } = {}) {
  if (!riderId) {
    throw createEligibilityError('Delivery partner identity is required', 401, 'DELIVERY_PARTNER_UNAUTHENTICATED');
  }

  const client = tx || prisma;

  if (user) {
    const callerRoles = [user.role, ...(Array.isArray(user.roles) ? user.roles : [])].filter(Boolean);
    if (!callerRoles.some((r) => ELIGIBLE_DELIVERY_ROLES.includes(r))) {
      throw createEligibilityError(
        `User ${riderId} does not have rider role (current role: ${callerRoles.join(',') || 'NONE'})`,
        403,
        'DELIVERY_PARTNER_ROLE_INVALID'
      );
    }
    if (user.isActive === false || user.isSuspended === true) {
      throw createEligibilityError('Delivery partner account is inactive or suspended', 403, 'DELIVERY_PARTNER_SUSPENDED');
    }
  }

  let dbUser = null;
  if (client?.user && typeof client.user.findUnique === 'function') {
    dbUser = await client.user.findUnique({ where: { id: riderId } });
    if (!dbUser) {
      throw createEligibilityError(`Rider user ${riderId} not found`, 404, 'DELIVERY_PARTNER_NOT_FOUND');
    }
    const resolvedRoles = await resolveUserDeliveryRoles({ client, dbUser, riderId, user });
    if (!resolvedRoles.some((r) => ELIGIBLE_DELIVERY_ROLES.includes(r))) {
      throw createEligibilityError(
        `User ${riderId} does not have rider role (current role: ${resolvedRoles.join(',') || dbUser.role || 'NONE'})`,
        403,
        'DELIVERY_PARTNER_ROLE_INVALID'
      );
    }
    if (dbUser.isActive === false || dbUser.isSuspended === true) {
      throw createEligibilityError(`Rider user ${riderId} is inactive or suspended`, 403, 'DELIVERY_PARTNER_SUSPENDED');
    }
  }

  // Check workforce Employee record if present — ACTIVE employee status alone NEVER proves KYC
  if (client?.employee && typeof client.employee.findFirst === 'function') {
    const employee = await client.employee.findFirst({
      where: { userId: riderId },
      select: { id: true, status: true },
    });
    if (employee && employee.status !== 'ACTIVE') {
      throw createEligibilityError(
        `Delivery partner workforce status is ${employee.status}`,
        403,
        'DELIVERY_PARTNER_INACTIVE'
      );
    }
  }

  // Check DeliveryPartnerApplication if present — APPROVED status alone NEVER proves KYC
  let approvedApplication = null;
  if (client?.deliveryPartnerApplication && typeof client.deliveryPartnerApplication.findFirst === 'function') {
    approvedApplication = await client.deliveryPartnerApplication.findFirst({
      where: { userId: riderId, status: 'APPROVED' },
      select: { id: true, status: true },
    });
    if (!approvedApplication) {
      throw createEligibilityError(
        'Delivery partner application is not approved',
        403,
        'DELIVERY_PARTNER_UNAPPROVED'
      );
    }
  }

  // Fail-closed Phase 2 Partner Profile & full KYC verification gate
  const profileRepo = client?.deliveryPartnerProfile;
  if (
    !profileRepo ||
    (typeof profileRepo.findUnique !== 'function' && typeof profileRepo.findFirst !== 'function')
  ) {
    throw createEligibilityError(
      'Delivery partner KYC verification cannot be established: Phase 2 partner profile model is not yet provisioned',
      403,
      'DELIVERY_PARTNER_KYC_INCOMPLETE'
    );
  }

  const profile =
    typeof profileRepo.findUnique === 'function'
      ? await profileRepo.findUnique({ where: { userId: riderId } })
      : await profileRepo.findFirst({ where: { userId: riderId } });

  if (!profile) {
    throw createEligibilityError(
      'Delivery partner profile missing: KYC, training, agreement, and Admin activation are required',
      403,
      'DELIVERY_PARTNER_PROFILE_MISSING'
    );
  }

  if (profile.activationStatus !== 'ACTIVE') {
    throw createEligibilityError(
      `Delivery partner activation status is ${profile.activationStatus || 'UNVERIFIED'}`,
      403,
      profile.activationStatus === 'SUSPENDED' ? 'DELIVERY_PARTNER_SUSPENDED' : 'DELIVERY_PARTNER_NOT_ACTIVE'
    );
  }

  if (profile.identityKycVerified !== true) {
    throw createEligibilityError(
      'Delivery partner identity KYC verification is incomplete',
      403,
      'DELIVERY_PARTNER_IDENTITY_KYC_MISSING'
    );
  }

  if (profile.vehicleKycVerified !== true) {
    throw createEligibilityError(
      'Delivery partner vehicle KYC verification is incomplete',
      403,
      'DELIVERY_PARTNER_VEHICLE_KYC_MISSING'
    );
  }

  if (profile.bankKycVerified !== true) {
    throw createEligibilityError(
      'Delivery partner bank KYC verification is incomplete',
      403,
      'DELIVERY_PARTNER_BANK_KYC_MISSING'
    );
  }

  if (profile.documentsVerified !== true) {
    throw createEligibilityError(
      'Delivery partner KYC document verification is incomplete',
      403,
      'DELIVERY_PARTNER_DOCUMENTS_UNVERIFIED'
    );
  }

  if (profile.backgroundVerified !== true) {
    throw createEligibilityError(
      'Delivery partner background verification is incomplete',
      403,
      'DELIVERY_PARTNER_BACKGROUND_UNVERIFIED'
    );
  }

  if (profile.trainingCompleted !== true) {
    throw createEligibilityError(
      'Delivery partner safety training & assessment is incomplete',
      403,
      'DELIVERY_PARTNER_TRAINING_INCOMPLETE'
    );
  }

  if (profile.agreementSigned !== true) {
    throw createEligibilityError(
      'Delivery partner agreement acceptance is required',
      403,
      'DELIVERY_PARTNER_AGREEMENT_MISSING'
    );
  }

  if (!profile.activatedByUserId && !profile.approvedByUserId) {
    throw createEligibilityError(
      'Authorized Admin activation approval is missing for delivery partner',
      403,
      'DELIVERY_PARTNER_ADMIN_APPROVAL_MISSING'
    );
  }

  // Verify stored KYC documents when document repository is available
  if (client?.deliveryPartnerDocument && typeof client.deliveryPartnerDocument.findMany === 'function') {
    const docs = await client.deliveryPartnerDocument.findMany({
      where: { partnerProfileId: profile.id },
    });
    if (!Array.isArray(docs) || docs.length === 0) {
      throw createEligibilityError(
        'No verified delivery partner KYC documents found',
        403,
        'DELIVERY_PARTNER_DOCUMENTS_MISSING'
      );
    }
    const now = new Date();
    const invalidDoc = docs.find(
      (doc) => getDocReviewStatus(doc) !== 'VERIFIED' || isDocExpired(doc, now)
    );
    if (invalidDoc) {
      throw createEligibilityError(
        `Delivery partner has invalid or expired KYC document (${invalidDoc.documentType || getDocReviewStatus(invalidDoc)})`,
        403,
        'DELIVERY_PARTNER_DOCUMENT_INVALID'
      );
    }
  }

  return { rider: dbUser || user, profile, approvedApplication };
}

module.exports = {
  ELIGIBLE_DELIVERY_ROLES,
  assertStrictPartnerKycEligibility,
};
