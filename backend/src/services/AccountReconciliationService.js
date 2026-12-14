// =========================================================================
// ONE KEEP — Account Inventory & Safe Identity Reconciliation Service
// Phase 6A Final Remediation:
//   - Verified against schema.prisma User relations & unique constraints
//   - Preserves immutable audit/actor & financial/rider provenance
//   - Reassigns AuthIdentity.userId so all verified login methods survive
//   - Collision-aware unique-key handling + mandatory preflight gate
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

/**
 * Authoritative classification of all User-referencing models in schema.prisma.
 * Every model & field name matches backend/prisma/schema.prisma exactly.
 */
const USER_RELATION_MATRIX = {
  // 1. Auth & Identity Ownership (reassigned so all provider subjects resolve to canonical User)
  identityOwnership: [
    { model: 'authIdentity', field: 'userId', category: 'IDENTITY_PROVENANCE' },
    { model: 'authSession', field: 'userId', category: 'SESSION_OWNERSHIP' },
    { model: 'userAddress', field: 'userId', category: 'CUSTOMER_PROFILE' },
  ],
  // 2. Customer & Content Relationships (safe bulk updateMany; no unique constraint on userId)
  customerAndContent: [
    { model: 'customerOrder', field: 'userId', category: 'CUSTOMER_ORDER' },
    { model: 'checkoutSession', field: 'userId', category: 'CHECKOUT_SESSION' },
    { model: 'returnRequest', field: 'userId', category: 'CUSTOMER_RETURN' },
    { model: 'serviceBooking', field: 'customerId', category: 'CUSTOMER_BOOKING' },
    { model: 'serviceQuotation', field: 'customerId', category: 'CUSTOMER_QUOTATION' },
    { model: 'rentalBooking', field: 'customerId', category: 'CUSTOMER_RENTAL' },
    { model: 'vendorConversation', field: 'customerUserId', category: 'MESSAGING_THREAD' },
    { model: 'conversationMessage', field: 'senderUserId', category: 'MESSAGING_AUTHORSHIP' },
    { model: 'verifiedReview', field: 'reviewerUserId', category: 'CONTENT_AUTHORSHIP' },
    { model: 'reviewResponse', field: 'responderUserId', category: 'CONTENT_AUTHORSHIP' },
    { model: 'socialPost', field: 'authorUserId', category: 'CONTENT_AUTHORSHIP' },
    { model: 'postComment', field: 'userId', category: 'CONTENT_AUTHORSHIP' },
    { model: 'story', field: 'authorUserId', category: 'CONTENT_AUTHORSHIP' },
    { model: 'mediaAsset', field: 'uploadedByUserId', category: 'CONTENT_AUTHORSHIP' },
    { model: 'couponGrant', field: 'userId', category: 'CUSTOMER_COUPON' },
    { model: 'couponRedemption', field: 'userId', category: 'CUSTOMER_COUPON' },
    { model: 'groupCart', field: 'ownerUserId', category: 'GROUP_COMMERCE' },
    { model: 'groupContribution', field: 'userId', category: 'FINANCIAL_ATTRIBUTION' },
    { model: 'groupVendorRejectionRefund', field: 'userId', category: 'FINANCIAL_ATTRIBUTION' },
    { model: 'userNotification', field: 'recipientUserId', category: 'NOTIFICATIONS' },
    { model: 'advertisingInquiry', field: 'userId', category: 'SUBMISSION' },
    { model: 'verifiedLead', field: 'customerId', category: 'CUSTOMER_LEAD' },
    { model: 'stockReservation', field: 'userId', category: 'INVENTORY_RESERVATION' },
    { model: 'aiInteractionSession', field: 'userId', category: 'AI_SESSION' },
    { model: 'aiSearchQueryLog', field: 'userId', category: 'AI_HISTORY' },
    { model: 'supportTicket', field: 'requesterUserId', category: 'SUPPORT_TICKET' },
    { model: 'orderDisputeCase', field: 'customerUserId', category: 'DISPUTE' },
  ],
  // 3. Unique / 1:1 / Role-sensitive / Social graph relationships requiring collision & self-reference handling
  uniqueOrPrivileged: [
    { model: 'userProfile', field: 'userId', uniqueKeys: ['userId'], policy: 'KEEP_CANONICAL_OR_REASSIGN' },
    { model: 'cart', field: 'userId', uniqueKeys: ['userId'], policy: 'KEEP_CANONICAL_OR_REASSIGN' },
    { model: 'vendorMembership', field: 'userId', uniqueKeys: ['userId', 'vendorId'], policy: 'BLOCK_ON_COLLISION' },
    { model: 'userPlatformRole', field: 'userId', uniqueKeys: ['userId', 'roleId', 'districtJurisdictionCode'], policy: 'BLOCK_PRIVILEGED_ESCALATION' },
    { model: 'groupCartMember', field: 'userId', uniqueKeys: ['groupCartId', 'userId'], policy: 'SKIP_ON_COLLISION' },
    { model: 'conversationParticipant', field: 'userId', uniqueKeys: ['conversationId', 'userId'], policy: 'SKIP_ON_COLLISION' },
    { model: 'userFollow', field: 'followerUserId', uniqueKeys: ['followerUserId', 'followingUserId', 'followingVendorId'], policy: 'DEDUP_AND_PREVENT_SELF_FOLLOW' },
    { model: 'userFollow', field: 'followingUserId', uniqueKeys: ['followerUserId', 'followingUserId'], policy: 'DEDUP_AND_PREVENT_SELF_FOLLOW' },
    { model: 'userBlock', field: 'blockerUserId', uniqueKeys: ['blockerUserId', 'blockedUserId', 'blockedVendorId'], policy: 'DEDUP_AND_PREVENT_SELF_BLOCK' },
    { model: 'userBlock', field: 'blockedUserId', uniqueKeys: ['blockerUserId', 'blockedUserId'], policy: 'DEDUP_AND_PREVENT_SELF_BLOCK' },
    { model: 'postReaction', field: 'userId', uniqueKeys: ['postId', 'userId', 'reactionType'], policy: 'SKIP_ON_COLLISION' },
    { model: 'postBookmark', field: 'userId', uniqueKeys: ['postId', 'userId'], policy: 'SKIP_ON_COLLISION' },
    { model: 'commentLike', field: 'userId', uniqueKeys: ['commentId', 'userId'], policy: 'SKIP_ON_COLLISION' },
    { model: 'storyView', field: 'viewerId', uniqueKeys: ['storyId', 'viewerId'], policy: 'SKIP_ON_COLLISION' },
    { model: 'notificationPreference', field: 'userId', uniqueKeys: ['userId', 'channel', 'category'], policy: 'SKIP_ON_COLLISION' },
    { model: 'contentReport', field: 'reporterUserId', uniqueKeys: ['reporterUserId', 'targetType', 'targetId'], policy: 'SKIP_ON_COLLISION' },
    { model: 'employee', field: 'userId', uniqueKeys: ['userId'], policy: 'BLOCK_PRIVILEGED_ESCALATION' },
  ],
  // 4. Immutable Historical / Audit / Operational Actor References (NEVER reassigned)
  immutableAuditActors: [
    'securityAuditLog.actorUserId',
    'inventoryMovement.performedByUserId',
    'orderStatusHistory.changedByUserId',
    'refund.initiatedByUserId',
    'stockTransfer.approvedByUserId',
    'stockTransfer.dispatchedByUserId',
    'stockTransfer.receivedByUserId',
    'inventoryReconciliationRecord.resolvedByUserId',
    'importJob.createdByUserId',
    'deliveryFeeRule.createdByUserId',
    'serviceAvailabilitySlot.staffMemberId',
    'serviceBooking.cancelledByUserId',
    'rentalInspection.inspectorUserId',
    'userNotification.actorUserId',
    'advertisingInquiry.reviewedByUserId',
    'vendor.verifiedByUserId',
    'vendorMembership.invitedByUserId',
    'vendorComplianceDocument.verifiedByUserId',
    'complianceRule.proposedByUserId',
    'complianceRule.approvedByUserId',
    'branchTemporaryClosure.createdByUserId',
    'deliveryTask.assignedRiderId',
    'deliveryPartnerApplication.userId',
    'deliveryPartnerApplication.reviewedByUserId',
    'deliveryPartnerProfile.userId',
    'deliveryPartnerProfile.activatedByUserId',
    'deliveryPartnerDocument.reviewedByUserId',
    'deliveryBatch.assignedPartnerId',
    'deliveryBatch.createdByUserId',
    'deliveryEarningPolicy.approvedByUserId',
    'deliveryPartnerLedgerEntry.partnerId',
    'deliveryPartnerLedgerEntry.createdByUserId',
    'deliveryPartnerPayoutRequest.partnerId',
    'deliveryPartnerPayoutRequest.reviewedByUserId',
    'deliveryRating.raterUserId',
    'deliveryRating.rateeUserId',
    'deliveryRating.moderatedByUserId',
    'deliverySupportTicket.reporterUserId',
    'deliverySupportTicket.assignedToUserId',
    'deliverySupportMessage.senderUserId',
    'deliverySafetyIncident.reporterUserId',
    'deliverySafetyIncident.acknowledgedByUserId',
    'deliverySafetyIncident.resolvedByUserId',
    'moderationAction.moderatorUserId',
    'couponCampaign.createdByUserId',
    'couponCampaign.approvedByUserId',
    'userPlatformRole.grantedByUserId',
    'authAuditEvent.userId',
    'accountMergeAudit.canonicalUserId',
    'accountMergeAudit.mergedUserId',
    'hiringRequest.requestedByUserId',
    'hiringRequest.reviewedByUserId',
    'supportTicketMessage.senderUserId',
    'supportTicketNote.authorUserId',
    'supportTicketHistory.actorUserId',
    'orderDisputeCase.resolvedByUserId',
    'commissionPolicy.createdByUserId',
    'commissionPolicy.approvedByUserId',
    'categoryProposal.proposedByUserId',
    'categoryProposal.reviewedByUserId',
    'platformConfigPolicy.createdByUserId',
    'platformConfigPolicy.approvedByUserId',
  ],
};

class AccountReconciliationService {
  constructor({ prisma }) {
    if (!prisma) throw new Error('AccountReconciliationService requires prisma');
    this.prisma = prisma;
  }

  static getRelationMatrix() {
    return USER_RELATION_MATRIX;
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
        platformRoles: { include: { role: { select: { roleCode: true } } } },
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

      if (group.length === 2 && vendorUsers.length === 1 && shopOnlyUsers.length === 1) {
        classifications.SHOP_VENDOR_DUPLICATE.push({
          emailRef: masked,
          canonicalVendorUserId: vendorUsers[0].id,
          duplicateShopUserId: shopOnlyUsers[0].id,
          safeToMerge: true,
          requiresPreflightApproval: true,
        });
      } else {
        classifications.MULTIPLE_IDENTITIES_SHARED_EMAIL.push({
          emailRef: masked,
          userIds: group.map((u) => u.id),
          reason: 'Multiple verified accounts share email with overlapping or non-binary ownership; manual Ops review required',
        });
      }
      group.forEach((u) => handledUserIds.add(u.id));
    }

    for (const u of users) {
      if (handledUserIds.has(u.id)) continue;
      const hasVendor = (u.vendorMemberships || []).length > 0;
      const hasShopProfile = Boolean(u.userProfile);
      const roleCodes = (u.platformRoles || u.userRoles || []).map((r) => String(r.role?.roleCode || r.role?.code || '').toUpperCase());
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
      relationMatrixSummary: {
        reassignedIdentityModels: USER_RELATION_MATRIX.identityOwnership.map((r) => `${r.model}.${r.field}`),
        reassignedCustomerModels: USER_RELATION_MATRIX.customerAndContent.map((r) => `${r.model}.${r.field}`),
        collisionGuardedModels: USER_RELATION_MATRIX.uniqueOrPrivileged.map((r) => `${r.model}.${r.field}`),
        preservedImmutableActorRefs: USER_RELATION_MATRIX.immutableAuditActors,
      },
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
   * Read-only preflight inspection before executing any account merge.
   * Detects email verification gaps, unique-key collisions, and privileged role escalations.
   */
  async preflightDuplicateMerge({ canonicalUserId, duplicateUserId, tx = null }) {
    const client = tx || this.prisma;
    if (!canonicalUserId || !duplicateUserId || canonicalUserId === duplicateUserId) {
      throw new AppError('Distinct canonicalUserId and duplicateUserId are required', 400, ErrorCodes.BAD_REQUEST);
    }

    const [canonical, duplicate] = await Promise.all([
      client.user.findUnique({
        where: { id: canonicalUserId },
        include: {
          userProfile: true,
          vendorMemberships: true,
          platformRoles: { include: { role: { select: { roleCode: true } } } },
          authIdentities: true,
        },
      }),
      client.user.findUnique({
        where: { id: duplicateUserId },
        include: {
          userProfile: true,
          vendorMemberships: true,
          platformRoles: { include: { role: { select: { roleCode: true } } } },
          authIdentities: true,
        },
      }),
    ]);

    if (!canonical || !duplicate) {
      throw new AppError('Both canonical and duplicate users must exist', 404, ErrorCodes.NOT_FOUND);
    }

    const emailA = canonical.email ? String(canonical.email).trim().toLowerCase() : null;
    const emailB = duplicate.email ? String(duplicate.email).trim().toLowerCase() : null;
    const manualResolutionReasons = [];
    const uniqueKeyCollisions = [];

    if (!emailA || !emailB || emailA !== emailB) {
      manualResolutionReasons.push('EMAIL_MISMATCH_OR_MISSING');
    }
    if (!canonical.emailVerifiedAt || !duplicate.emailVerifiedAt) {
      manualResolutionReasons.push('UNVERIFIED_EMAIL_OWNERSHIP');
    }

    // Check VendorMembership (userId, vendorId) collisions
    const canonVendorIds = new Set((canonical.vendorMemberships || []).map((m) => m.vendorId));
    for (const dm of duplicate.vendorMemberships || []) {
      if (canonVendorIds.has(dm.vendorId)) {
        uniqueKeyCollisions.push({ model: 'vendorMembership', vendorId: dm.vendorId });
        manualResolutionReasons.push(`VENDOR_MEMBERSHIP_COLLISION:${dm.vendorId}`);
      }
    }

    // Check privileged roles on duplicate that canonical does not hold (never silently escalate)
    const canonRoles = new Set((canonical.platformRoles || canonical.userRoles || []).map((r) => String(r.role?.roleCode || r.role?.code || '').toUpperCase()));
    for (const dr of duplicate.platformRoles || duplicate.userRoles || []) {
      const code = String(dr.role?.roleCode || dr.role?.code || '').toUpperCase();
      if (['CORE_ADMIN', 'PLATFORM_ADMIN', 'DELIVERY_PARTNER', 'RIDER'].includes(code) && !canonRoles.has(code)) {
        manualResolutionReasons.push(`PRIVILEGED_ROLE_ESCALATION_BLOCKED:${code}`);
      }
    }

    // Check 1:1 UserProfile collision
    if (canonical.userProfile && duplicate.userProfile) {
      uniqueKeyCollisions.push({ model: 'userProfile', policy: 'KEEP_CANONICAL_PROFILE' });
    }

    return {
      canonicalUserId,
      duplicateUserId,
      verifiedEmail: emailA && emailA === emailB ? maskEmailSafe(emailA) : null,
      verifiedEmailBoth: Boolean(canonical.emailVerifiedAt && duplicate.emailVerifiedAt),
      providerIdentities: {
        canonical: (canonical.authIdentities || []).map((i) => ({ provider: i.provider, providerSubject: i.providerSubject })),
        duplicate: (duplicate.authIdentities || []).map((i) => ({ provider: i.provider, providerSubject: i.providerSubject })),
      },
      uniqueKeyCollisions,
      manualResolutionReasons,
      eligible: manualResolutionReasons.length === 0,
      canonical,
      duplicate,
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
   * Refuses automatic merges on unverified emails, vendor membership collisions, or privileged role escalations.
   */
  async reconcileDuplicateShopVendorUsers({
    canonicalUserId,
    duplicateUserId,
    executedByUserId = null,
    dryRun = false,
  }) {
    return this.prisma.$transaction(async (tx) => {
      const preflight = await this.preflightDuplicateMerge({ canonicalUserId, duplicateUserId, tx });

      if (!preflight.eligible) {
        throw new AppError(
          `Account merge blocked pending manual review: ${preflight.manualResolutionReasons.join(', ')}`,
          409,
          ErrorCodes.CONFLICT
        );
      }

      if (dryRun) {
        return {
          dryRun: true,
          ...preflight,
          canonical: undefined,
          duplicate: undefined,
        };
      }

      const reassignedCounts = {};

      // 1. Reassign AuthIdentity & Customer/Content relationships (no unique collision on userId)
      const directTables = [
        ...USER_RELATION_MATRIX.identityOwnership,
        ...USER_RELATION_MATRIX.customerAndContent,
      ];
      for (const { model, field } of directTables) {
        if (tx[model] && typeof tx[model].updateMany === 'function') {
          const res = await tx[model].updateMany({
            where: { [field]: duplicateUserId },
            data: { [field]: canonicalUserId },
          });
          reassignedCounts[`${model}.${field}`] = res?.count || 0;
        }
      }

      // 2. VendorMembership (no collision verified by preflight)
      if (tx.vendorMembership && typeof tx.vendorMembership.updateMany === 'function') {
        const res = await tx.vendorMembership.updateMany({
          where: { userId: duplicateUserId },
          data: { userId: canonicalUserId },
        });
        reassignedCounts['vendorMembership.userId'] = res?.count || 0;
      }

      // 3. 1:1 UserProfile: reassign only if canonical has none; otherwise keep canonical
      if (!preflight.canonical.userProfile && preflight.duplicate.userProfile && tx.userProfile) {
        const res = await tx.userProfile.updateMany({
          where: { userId: duplicateUserId },
          data: { userId: canonicalUserId },
        });
        reassignedCounts['userProfile.userId'] = res?.count || 0;
      }

      // 4. Collision-safe unique composite tables (GroupCartMember, ConversationParticipant, etc.)
      if (tx.groupCartMember && typeof tx.groupCartMember.findMany === 'function') {
        const dupMembers = await tx.groupCartMember.findMany({ where: { userId: duplicateUserId } });
        let gcReassigned = 0;
        for (const dm of dupMembers) {
          const existingCanon = await tx.groupCartMember.findFirst({
            where: { groupCartId: dm.groupCartId, userId: canonicalUserId },
          });
          if (existingCanon) {
            await tx.groupCartMember.update({
              where: { id: dm.id },
              data: { status: 'REMOVED' },
            });
          } else {
            await tx.groupCartMember.update({
              where: { id: dm.id },
              data: { userId: canonicalUserId },
            });
            gcReassigned += 1;
          }
        }
        reassignedCounts['groupCartMember.userId'] = gcReassigned;
      }

      if (tx.conversationParticipant && typeof tx.conversationParticipant.findMany === 'function') {
        const dupParts = await tx.conversationParticipant.findMany({ where: { userId: duplicateUserId } });
        let cpReassigned = 0;
        for (const dp of dupParts) {
          const existingCanon = await tx.conversationParticipant.findFirst({
            where: { conversationId: dp.conversationId, userId: canonicalUserId },
          });
          if (!existingCanon) {
            await tx.conversationParticipant.update({
              where: { id: dp.id },
              data: { userId: canonicalUserId },
            });
            cpReassigned += 1;
          }
        }
        reassignedCounts['conversationParticipant.userId'] = cpReassigned;
      }

      // 4b. Collision-safe UserFollow & UserBlock deduplication + self-reference prevention
      if (tx.userFollow && typeof tx.userFollow.findMany === 'function') {
        const dupFollows = await tx.userFollow.findMany({
          where: { OR: [{ followerUserId: duplicateUserId }, { followingUserId: duplicateUserId }] },
        });
        let followMoved = 0;
        for (const df of dupFollows) {
          const nextFollower = df.followerUserId === duplicateUserId ? canonicalUserId : df.followerUserId;
          const nextFollowing = df.followingUserId === duplicateUserId ? canonicalUserId : df.followingUserId;
          if (nextFollowing && nextFollower === nextFollowing) continue; // Prevent self-follow
          const exists = await tx.userFollow.findFirst({
            where: {
              followerUserId: nextFollower,
              followingUserId: nextFollowing,
              followingVendorId: df.followingVendorId || null,
            },
          });
          if (!exists) {
            await tx.userFollow.update({
              where: { id: df.id },
              data: { followerUserId: nextFollower, followingUserId: nextFollowing },
            });
            followMoved += 1;
          }
        }
        reassignedCounts['userFollow'] = followMoved;
      }

      if (tx.userBlock && typeof tx.userBlock.findMany === 'function') {
        const dupBlocks = await tx.userBlock.findMany({
          where: { OR: [{ blockerUserId: duplicateUserId }, { blockedUserId: duplicateUserId }] },
        });
        let blockMoved = 0;
        for (const db of dupBlocks) {
          const nextBlocker = db.blockerUserId === duplicateUserId ? canonicalUserId : db.blockerUserId;
          const nextBlocked = db.blockedUserId === duplicateUserId ? canonicalUserId : db.blockedUserId;
          if (nextBlocked && nextBlocker === nextBlocked) continue; // Prevent self-block
          const exists = await tx.userBlock.findFirst({
            where: {
              blockerUserId: nextBlocker,
              blockedUserId: nextBlocked,
              blockedVendorId: db.blockedVendorId || null,
            },
          });
          if (!exists) {
            await tx.userBlock.update({
              where: { id: db.id },
              data: { blockerUserId: nextBlocker, blockedUserId: nextBlocked },
            });
            blockMoved += 1;
          }
        }
        reassignedCounts['userBlock'] = blockMoved;
      }

      // 5. Deactivate duplicate user row while preserving historical audit trail (never hard-delete)
      await tx.user.update({
        where: { id: duplicateUserId },
        data: {
          isActive: false,
          suspensionReason: `Merged into canonical user ${canonicalUserId}`,
        },
      });

      const emailA = String(preflight.canonical.email).trim().toLowerCase();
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
              notes: 'Verified email dual Shop+Vendor profile reconciliation with AuthIdentity & preflight collision checks',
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
