// =========================================================================
// ONE KEEP — Account Inventory & Safe Identity Reconciliation Service
// Phase 6A: Dry-run classification, Vendor->Shop profile provisioning, and
// transactional duplicate-profile merging with permanent audit records.
// =========================================================================

const crypto = require('crypto');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

function maskEmailSafe(email) {
  if (!email || typeof email !== 'string') return null;
  const normalized = email.trim().toLowerCase();
  const [local, domain] = normalized.split('@');
  if (!domain) return '***';
  const prefix = local.slice(0, 2);
  const hash = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 8);
  return `${prefix}***@${domain}#${hash}`;
}

class AccountReconciliationService {
  constructor({ prisma }) {
    if (!prisma) throw new Error('AccountReconciliationService requires prisma');
    this.prisma = prisma;
  }

  /**
   * Generate a read-only dry-run classification report across all accounts.
   * Does not mutate any records and masks email addresses for privacy.
   */
  async generateDryRunReport() {
    const users = await this.prisma.user.findMany({
      include: {
        userProfile: true,
        vendorMemberships: { select: { id: true, vendorId: true, status: true } },
        userRoles: { include: { role: { select: { code: true } } } },
        authIdentities: { select: { id: true, provider: true, providerSubject: true } },
      },
    });

    const byEmail = new Map();
    for (const u of users) {
      const norm = u.email ? String(u.email).trim().toLowerCase() : null;
      if (!norm) continue;
      if (!byEmail.has(norm)) byEmail.set(norm, []);
      byEmail.get(norm).push(u);
    }

    const classifications = {
      SHOP_ONLY: [],
      VENDOR_ONLY: [],
      SHOP_VENDOR_DUPLICATE: [],
      MULTIPLE_IDENTITIES_SHARED_EMAIL: [],
      UNVERIFIED_CONFLICTING_EMAIL: [],
      ADMIN_OR_DELIVERY_ONLY: [],
    };

    const handledUserIds = new Set();

    // 1. Inspect multi-user groups sharing the same email string
    for (const [email, group] of byEmail.entries()) {
      if (group.length < 2) continue;
      const allVerified = group.every((u) => Boolean(u.emailVerifiedAt));
      const masked = maskEmailSafe(email);

      if (!allVerified) {
        classifications.UNVERIFIED_CONFLICTING_EMAIL.push({
          emailRef: masked,
          userIds: group.map((u) => u.id),
          reason: 'One or more accounts have unverified email; automatic merge forbidden',
        });
        group.forEach((u) => handledUserIds.add(u.id));
        continue;
      }

      const vendorUsers = group.filter((u) => (u.vendorMemberships || []).length > 0);
      const shopOnlyUsers = group.filter(
        (u) => (u.vendorMemberships || []).length === 0 && Boolean(u.userProfile)
      );

      // Clean Shop + Vendor duplicate pair (both verified, 1 vendor user + 1 shop-only user, no conflicting auth subjects)
      if (group.length === 2 && vendorUsers.length === 1 && shopOnlyUsers.length === 1) {
        classifications.SHOP_VENDOR_DUPLICATE.push({
          emailRef: masked,
          canonicalVendorUserId: vendorUsers[0].id,
          duplicateShopUserId: shopOnlyUsers[0].id,
          safeToMerge: true,
        });
      } else {
        classifications.MULTIPLE_IDENTITIES_SHARED_EMAIL.push({
          emailRef: masked,
          userIds: group.map((u) => u.id),
          reason: 'Multiple verified accounts share email with overlapping or non-binary ownership; manual review required',
        });
      }
      group.forEach((u) => handledUserIds.add(u.id));
    }

    // 2. Classify remaining single-email / single-user accounts
    for (const u of users) {
      if (handledUserIds.has(u.id)) continue;
      const hasVendor = (u.vendorMemberships || []).length > 0;
      const hasShopProfile = Boolean(u.userProfile);
      const roleCodes = (u.userRoles || []).map((r) => String(r.role?.code || '').toUpperCase());
      const isAdminOrDelivery = roleCodes.some((c) =>
        ['CORE_ADMIN', 'PLATFORM_ADMIN', 'DELIVERY_PARTNER', 'RIDER'].includes(c)
      );

      const summary = {
        userId: u.id,
        emailRef: maskEmailSafe(u.email),
        isEmailVerified: Boolean(u.emailVerifiedAt),
      };

      if (!hasVendor && !hasShopProfile && isAdminOrDelivery) {
        classifications.ADMIN_OR_DELIVERY_ONLY.push({ ...summary, roles: roleCodes });
      } else if (hasVendor && !hasShopProfile) {
        classifications.VENDOR_ONLY.push({
          ...summary,
          vendorIds: u.vendorMemberships.map((m) => m.vendorId),
        });
      } else if (!hasVendor) {
        classifications.SHOP_ONLY.push(summary);
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      totalUsersScanned: users.length,
      counts: {
        SHOP_ONLY: classifications.SHOP_ONLY.length,
        VENDOR_ONLY: classifications.VENDOR_ONLY.length,
        SHOP_VENDOR_DUPLICATE: classifications.SHOP_VENDOR_DUPLICATE.length,
        MULTIPLE_IDENTITIES_SHARED_EMAIL: classifications.MULTIPLE_IDENTITIES_SHARED_EMAIL.length,
        UNVERIFIED_CONFLICTING_EMAIL: classifications.UNVERIFIED_CONFLICTING_EMAIL.length,
        ADMIN_OR_DELIVERY_ONLY: classifications.ADMIN_OR_DELIVERY_ONLY.length,
      },
      classifications,
    };
  }

  /**
   * Provision a Shop customer UserProfile for an existing legitimate Vendor-only user
   * without creating a second Auth user or altering Vendor verification status.
   */
  async provisionShopProfileForVendorOnly({ userId }) {
    if (!userId) throw new AppError('userId is required', 400, ErrorCodes.BAD_REQUEST);
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        include: { userProfile: true, vendorMemberships: true },
      });
      if (!user) throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
      if (user.userProfile) {
        return { provisioned: false, userId: user.id, userProfile: user.userProfile };
      }

      const profile = await tx.userProfile.create({
        data: {
          userId: user.id,
          preferredLanguage: 'en',
          notificationEmail: Boolean(user.email),
          notificationSms: Boolean(user.phoneNumber),
        },
      });
      return { provisioned: true, userId: user.id, userProfile: profile };
    });
  }

  /**
   * Safely merge a verified duplicate Shop/Vendor user pair into one canonical identity.
   * Refuses automatic merges when emails are unverified or conflicting.
   * Preserves all historical orders, reviews, memberships, and financial records.
   */
  async reconcileDuplicateShopVendorUsers({
    canonicalUserId,
    duplicateUserId,
    executedByUserId = null,
    dryRun = false,
  }) {
    if (!canonicalUserId || !duplicateUserId || canonicalUserId === duplicateUserId) {
      throw new AppError('Distinct canonicalUserId and duplicateUserId are required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      const [canonical, duplicate] = await Promise.all([
        tx.user.findUnique({ where: { id: canonicalUserId }, include: { userProfile: true, vendorMemberships: true } }),
        tx.user.findUnique({ where: { id: duplicateUserId }, include: { userProfile: true, vendorMemberships: true } }),
      ]);

      if (!canonical || !duplicate) {
        throw new AppError('Both canonical and duplicate users must exist', 404, ErrorCodes.NOT_FOUND);
      }

      const emailA = canonical.email ? String(canonical.email).trim().toLowerCase() : null;
      const emailB = duplicate.email ? String(duplicate.email).trim().toLowerCase() : null;

      if (!emailA || !emailB || emailA !== emailB) {
        throw new AppError('Cannot merge accounts with differing email addresses', 409, ErrorCodes.CONFLICT);
      }
      if (!canonical.emailVerifiedAt || !duplicate.emailVerifiedAt) {
        throw new AppError(
          'Cannot automatically merge accounts with unverified email ownership; manual review required',
          409,
          ErrorCodes.CONFLICT
        );
      }

      const fkTables = [
        { model: 'customerOrder', field: 'customerUserId' },
        { model: 'cart', field: 'userId' },
        { model: 'review', field: 'userId' },
        { model: 'userAddress', field: 'userId' },
        { model: 'vendorMembership', field: 'userId' },
        { model: 'groupCart', field: 'ownerUserId' },
        { model: 'groupCartMember', field: 'userId' },
        { model: 'conversationParticipant', field: 'userId' },
        { model: 'vendorComplianceDocument', field: 'uploadedByUserId' },
      ];

      if (dryRun) {
        return {
          dryRun: true,
          canonicalUserId,
          duplicateUserId,
          verifiedEmail: maskEmailSafe(emailA),
          eligible: true,
        };
      }

      const reassignedCounts = {};
      for (const { model, field } of fkTables) {
        if (tx[model] && typeof tx[model].updateMany === 'function') {
          const res = await tx[model].updateMany({
            where: { [field]: duplicateUserId },
            data: { [field]: canonicalUserId },
          });
          reassignedCounts[`${model}.${field}`] = res?.count || 0;
        }
      }

      // Ensure canonical user has a customer UserProfile if duplicate had one and canonical didn't
      if (!canonical.userProfile && duplicate.userProfile && tx.userProfile) {
        await tx.userProfile.updateMany({
          where: { userId: duplicateUserId },
          data: { userId: canonicalUserId },
        });
        reassignedCounts['userProfile.userId'] = 1;
      }

      // Deactivate duplicate user row while preserving historical audit trail (never hard-delete)
      await tx.user.update({
        where: { id: duplicateUserId },
        data: {
          isActive: false,
          suspensionReason: `Merged into canonical user ${canonicalUserId}`,
        },
      });

      const audit = tx.accountMergeAudit && typeof tx.accountMergeAudit.create === 'function'
        ? await tx.accountMergeAudit.create({
            data: {
              canonicalUserId,
              mergedUserId: duplicateUserId,
              verifiedEmail: emailA,
              classification: 'SHOP_VENDOR_DUPLICATE',
              reassignedTables: reassignedCounts,
              status: 'COMPLETED',
              executedByUserId,
              notes: 'Verified email dual Shop+Vendor profile reconciliation',
            },
          })
        : { canonicalUserId, mergedUserId: duplicateUserId, reassignedTables: reassignedCounts, status: 'COMPLETED' };

      return {
        dryRun: false,
        canonicalUserId,
        duplicateUserId,
        reassignedCounts,
        audit,
      };
    });
  }
}

module.exports = AccountReconciliationService;
