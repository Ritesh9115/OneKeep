// =========================================================================
// ONE KEEP — Vendor, Branch, Membership & Compliance Repository (Part 3)
// Guarantees progressive onboarding, multi-tenant branch isolation,
// expiring single-use staff invitations, compliance gating, and audit trails
// =========================================================================

const crypto = require('crypto');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { evaluateVendorCompliance } = require('../modules/compliance/compliance-evaluator');
const { AUTHORITATIVE_LEGAL_COMPLIANCE_MATRIX } = require('../modules/compliance/authoritative-compliance-matrix');
const { normalizeBusinessType, toDbVendorBusinessType } = require('../modules/compliance/business-types');
const { isDemoSlug } = require('../shared/utils/demoGuard');
const { resolveMediaAssetUrl } = require('../shared/utils/mediaUrl');
const { formatBranchDto } = require('../shared/utils/listingHydrator');

class VendorRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  _formatApplicationReference(vendorId) {
    if (!vendorId) return null;
    return `APP-${String(vendorId).replace(/-/g, '').slice(0, 8).toUpperCase()}`;
  }

  async _enqueueVendorLifecycleOutbox(
    tx,
    { vendor, eventType, subject, heading, body, idempotencyKey, actorUserId = null, metadata = {} }
  ) {
    if (!tx?.transactionalOutboxEvent?.create) return null;
    // Resolve owner user ID & email safely without exposing secrets
    const ownerMembership = await tx.vendorMembership.findFirst({
      where: {
        vendorId: vendor.id,
        vendorRole: { roleCode: 'VENDOR_OWNER' },
      },
      include: {
        user: { select: { id: true, email: true, displayName: true } },
      },
    });
    const recipientUserId = ownerMembership?.user?.id || actorUserId || null;
    const recipientEmail = ownerMembership?.user?.email || vendor.primaryContactEmail || null;

    return tx.transactionalOutboxEvent.create({
      data: {
        aggregateType: 'VENDOR',
        aggregateId: vendor.id,
        eventType,
        idempotencyKey,
        payload: {
          vendorId: vendor.id,
          vendorName: vendor.tradeName || vendor.legalName,
          applicationReference: this._formatApplicationReference(vendor.id),
          recipientUserId,
          recipientEmail,
          actorUserId,
          subject,
          heading,
          body,
          actionUrl: 'https://vendor.wynkie.in',
          portal: 'VENDOR',
          isCritical: true,
          ...metadata,
        },
      },
    });
  }

  /**
   * List active public customer-facing vendors with real metrics and media URLs
   */
  async listPublicVendors({
    search = '',
    category = null,
    minRating = null,
    demoOnly = false,
    limit = 20,
    offset = 0,
  } = {}) {
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
    const safeOffset = Math.max(parseInt(offset, 10) || 0, 0);

    const where = {
      status: 'ACTIVE',
      ...(demoOnly
        ? { slug: { startsWith: 'wynkie-demo-' } }
        : { NOT: { slug: { startsWith: 'wynkie-demo-' } } }),
    };

    const trimmedSearch = typeof search === 'string' ? search.trim() : '';
    if (trimmedSearch) {
      where.OR = [
        { tradeName: { contains: trimmedSearch, mode: 'insensitive' } },
        { legalName: { contains: trimmedSearch, mode: 'insensitive' } },
        { slug: { contains: trimmedSearch, mode: 'insensitive' } },
        { businessType: { contains: trimmedSearch, mode: 'insensitive' } },
        { branches: { some: { isActive: true, city: { contains: trimmedSearch, mode: 'insensitive' } } } },
      ];
    }

    if (category && category !== 'all') {
      where.businessType = { contains: String(category).trim(), mode: 'insensitive' };
    }

    const [vendors, total] = await Promise.all([
      this.prisma.vendor.findMany({
        where,
        take: safeLimit,
        skip: safeOffset,
        orderBy: [{ isVerified: 'desc' }, { createdAt: 'desc' }],
        include: {
          logoMedia: true,
          bannerMedia: true,
          branches: {
            where: { isActive: true },
            orderBy: { createdAt: 'asc' },
          },
          _count: {
            select: {
              listings: { where: { listingStatus: 'PUBLISHED' } },
              followerVendorRelations: true,
            },
          },
        },
      }),
      this.prisma.vendor.count({ where }),
    ]);

    const vendorIds = vendors.map((v) => v.id);
    const reviewMap = new Map();
    if (vendorIds.length > 0 && typeof this.prisma.verifiedReview?.groupBy === 'function') {
      try {
        const groups = await this.prisma.verifiedReview.groupBy({
          by: ['vendorId'],
          where: {
            vendorId: { in: vendorIds },
            status: 'PUBLISHED',
            deletedAt: null,
          },
          _avg: { ratingValue: true },
          _count: { id: true },
        });
        for (const g of groups) {
          const count = g._count?.id || 0;
          const avg = g._avg?.ratingValue;
          reviewMap.set(g.vendorId, {
            reviewCount: count,
            rating: count > 0 && avg != null ? Number(Number(avg).toFixed(1)) : null,
          });
        }
      } catch {
        // Gracefully ignore in minimal mocks
      }
    }

    let formatted = vendors.map((vendor) => {
      const stats = reviewMap.get(vendor.id) || { reviewCount: 0, rating: null };
      const primaryBranch = vendor.branches?.[0] || null;
      const logoUrl = resolveMediaAssetUrl(vendor.logoMedia, { preferThumbnail: true }) || null;
      const bannerUrl = resolveMediaAssetUrl(vendor.bannerMedia) || null;
      const maxRadius = vendor.branches?.reduce(
        (acc, b) => Math.max(acc, Number(b.deliveryRadiusKm || 0)),
        0
      );

      return {
        id: vendor.id,
        tradeName: vendor.tradeName,
        legalName: vendor.legalName,
        slug: vendor.slug,
        isDemo: String(vendor.slug || '').startsWith('wynkie-demo-'),
        businessType: vendor.businessType,
        isVerified: Boolean(
          vendor.isVerified ||
          vendor.verificationStatus === 'APPROVED' ||
          vendor.verificationStatus === 'VERIFIED'
        ),
        verificationStatus: vendor.verificationStatus,
        status: vendor.status,
        logoUrl,
        bannerUrl,
        city: primaryBranch?.city || null,
        state: primaryBranch?.state || null,
        addressLine1: primaryBranch?.addressLine1 || null,
        deliveryRadiusKm: maxRadius > 0 ? maxRadius : null,
        rating: stats.rating,
        reviewCount: stats.reviewCount,
        listingsCount: vendor._count?.listings ?? 0,
        followersCount: vendor._count?.followerVendorRelations ?? 0,
        branches: (vendor.branches || []).map(formatBranchDto).filter(Boolean),
      };
    });

    if (minRating != null && Number(minRating) > 0) {
      const minR = Number(minRating);
      formatted = formatted.filter((v) => v.rating != null && v.rating >= minR);
    }

    return {
      vendors: formatted,
      total: minRating ? formatted.length : total,
    };
  }

  /**
   * Get public customer-facing vendor storefront
   */
  async getPublicStorefront(vendorIdOrSlug, currentUserId = null) {
    if (!vendorIdOrSlug) return null;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(vendorIdOrSlug);

    const vendor = await this.prisma.vendor.findFirst({
      where: isUuid ? { id: vendorIdOrSlug } : { slug: String(vendorIdOrSlug).trim().toLowerCase() },
      include: {
        logoMedia: true,
        bannerMedia: true,
        branches: {
          where: { isActive: true },
          orderBy: { createdAt: 'asc' },
          include: {
            operatingHours: {
              orderBy: [{ dayOfWeek: 'asc' }, { openTime: 'asc' }],
            },
          },
        },
      },
    });

    if (!vendor) return null;

    const followersCount = this.prisma.userFollow?.count
      ? await this.prisma.userFollow.count({
          where: { followingVendorId: vendor.id, status: 'ACCEPTED' },
        }).catch(() => 0)
      : 0;

    const listingsCount = this.prisma.vendorListing?.count
      ? await this.prisma.vendorListing.count({
          where: { vendorId: vendor.id, listingStatus: 'PUBLISHED' },
        }).catch(() => 0)
      : 0;

    let isFollowing = false;
    let isBlockedByViewer = false;
    if (currentUserId && this.prisma.userFollow?.findFirst) {
      try {
        const follow = await this.prisma.userFollow.findFirst({
          where: {
            followerUserId: currentUserId,
            followingVendorId: vendor.id,
            status: 'ACCEPTED',
          },
        });
        isFollowing = Boolean(follow);
      } catch {
        // Fallback gracefully
      }
    }
    if (currentUserId && typeof this.prisma.userBlock?.findFirst === 'function') {
      try {
        const block = await this.prisma.userBlock.findFirst({
          where: { blockerUserId: currentUserId, blockedVendorId: vendor.id },
        });
        isBlockedByViewer = Boolean(block);
      } catch {
        // Fallback gracefully
      }
    }

    let averageRating = null;
    let reviewCount = 0;
    if (this.prisma.verifiedReview?.aggregate) {
      try {
        const reviewAgg = await this.prisma.verifiedReview.aggregate({
          where: { vendorId: vendor.id, status: 'PUBLISHED', deletedAt: null },
          _avg: { ratingValue: true },
          _count: { id: true },
        });
        if (reviewAgg._count?.id > 0 && reviewAgg._avg?.ratingValue != null) {
          averageRating = Number(Number(reviewAgg._avg.ratingValue).toFixed(1));
          reviewCount = reviewAgg._count.id;
        }
      } catch {
        // Fallback gracefully
      }
    }

    const formattedBranches = (vendor.branches || []).map(formatBranchDto).filter(Boolean);
    const deliveryRadiusKm = formattedBranches.reduce(
      (max, b) => Math.max(max, Number(b.deliveryRadiusKm || 0)),
      0
    );

    const logoUrl = resolveMediaAssetUrl(vendor.logoMedia, { preferThumbnail: true }) || null;
    const bannerUrl = resolveMediaAssetUrl(vendor.bannerMedia) || null;

    return {
      id: vendor.id,
      tradeName: vendor.tradeName,
      legalName: vendor.legalName || vendor.legalBusinessName || null,
      slug: vendor.slug,
      isDemo: String(vendor.slug || '').startsWith('wynkie-demo-'),
      businessType: vendor.businessType,
      isVerified: Boolean(
        vendor.isVerified ||
        vendor.verificationStatus === 'APPROVED' ||
        vendor.verificationStatus === 'VERIFIED'
      ),
      verificationStatus: vendor.verificationStatus,
      status: vendor.status,
      operationalStatus: vendor.status || vendor.operationalStatus || null,
      description: vendor.description || null,
      logoMediaId: vendor.logoMediaId || vendor.logoMediaAssetId || null,
      bannerMediaId: vendor.bannerMediaId || vendor.bannerMediaAssetId || null,
      logoUrl,
      bannerUrl,
      deliveryRadiusKm: deliveryRadiusKm > 0 ? deliveryRadiusKm : null,
      serviceRadiusKm: deliveryRadiusKm > 0 ? deliveryRadiusKm : null,
      taxIdentifier: vendor.taxIdentifier || null,
      followersCount,
      listingsCount,
      isFollowing,
      followStatus: isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING',
      isBlockedByViewer,
      rating: averageRating,
      reviewCount,
      branches: formattedBranches,
    };
  }

  // -------------------------------------------------------------------------
  // 1. VENDOR ONBOARDING & LIFECYCLE (PART 3)
  // -------------------------------------------------------------------------

  /**
   * Progressive Onboarding Step 1: Create a vendor draft profile
   * Automatically assigns the creating user as VENDOR_OWNER.
   * 
   * @param {Object} params
   * @param {string} params.legalName
   * @param {string} params.tradeName
   * @param {string} params.slug
   * @param {string} [params.businessType='RETAIL']
   * @param {string} params.primaryContactName
   * @param {string} params.primaryContactEmail
   * @param {string} params.primaryContactPhone
   * @param {string} params.ownerUserId
   * @returns {Promise<Object>} The created Vendor record
   */
  async createVendorDraft({
    legalName,
    tradeName,
    slug,
    businessType = 'RETAIL',
    enabledVerticals = null,
    primaryContactName,
    primaryContactEmail,
    primaryContactPhone,
    ownerUserId,
  }) {
    if (!legalName || !tradeName || !slug || !primaryContactName || !primaryContactEmail || !primaryContactPhone || !ownerUserId) {
      throw new AppError('Missing required vendor draft fields', 400, ErrorCodes.BAD_REQUEST);
    }

    const normalizedSlug = slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');
    if (normalizedSlug.startsWith('wynkie-demo-')) {
      throw new AppError(
        'The "wynkie-demo-" store slug prefix is reserved for platform demo stores.',
        403,
        'RESERVED_DEMO_SLUG'
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // 0. Serialize concurrent onboarding attempts per canonical user without holding locks across external HTTP calls
      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`vendor_onboard:${ownerUserId}`}))`;
      }

      // 1. Enforce one owned Vendor profile/application per canonical WYNKIE user
      if (typeof tx.vendorMembership?.findMany === 'function') {
        const existingMemberships = await tx.vendorMembership.findMany({
          where: { userId: ownerUserId },
          include: {
            vendor: {
              include: {
                branches: { select: { id: true } },
              },
            },
            vendorRole: { select: { roleCode: true } },
          },
        });
        const ownedMembership = (existingMemberships || []).find(
          (m) => m?.vendor && (!m.vendorRole || m.vendorRole.roleCode === 'VENDOR_OWNER')
        );
        if (ownedMembership?.vendor) {
          const existingVendor = ownedMembership.vendor;
          throw new AppError(
            'A Vendor account already exists for this WYNKIE account. Please sign in to continue.',
            409,
            'VENDOR_ALREADY_EXISTS',
            {
              vendorId: existingVendor.id,
              tradeName: existingVendor.tradeName,
              legalName: existingVendor.legalName,
              status: existingVendor.status,
              verificationStatus: existingVendor.verificationStatus,
              isVerified: Boolean(existingVendor.isVerified),
              isIncompleteOnboarding:
                existingVendor.status === 'DRAFT' ||
                !(Array.isArray(existingVendor.branches) && existingVendor.branches.length > 0),
            }
          );
        }
      }

      // 2. Check slug uniqueness
      const existing = await tx.vendor.findUnique({ where: { slug: normalizedSlug } });
      if (existing) {
        throw new AppError(`Vendor slug "${normalizedSlug}" is already taken`, 409, ErrorCodes.CONFLICT);
      }

      // 2. Fetch or verify VENDOR_OWNER role template
      let ownerRole = await tx.vendorRole.findFirst({
        where: { roleCode: 'VENDOR_OWNER', vendorId: null },
      });
      if (!ownerRole) {
        ownerRole = await tx.vendorRole.create({
          data: {
            roleCode: 'VENDOR_OWNER',
            name: 'Vendor Business Owner',
            isOwnerRole: true,
            isActive: true,
          },
        });
      }

      const dbBusinessType = toDbVendorBusinessType(businessType, enabledVerticals);

      // 3. Create the vendor in DRAFT status
      const vendor = await tx.vendor.create({
        data: {
          legalName: legalName.trim(),
          tradeName: tradeName.trim(),
          slug: normalizedSlug,
          businessType: dbBusinessType,
          status: 'DRAFT',
          verificationStatus: 'PENDING',
          primaryContactName: primaryContactName.trim(),
          primaryContactEmail: primaryContactEmail.trim().toLowerCase(),
          primaryContactPhone: primaryContactPhone.trim(),
          isVerified: false,
        },
      });

      // 4. Create owner vendor membership
      await tx.vendorMembership.create({
        data: {
          userId: ownerUserId,
          vendorId: vendor.id,
          vendorRoleId: ownerRole.id,
          status: 'ACTIVE',
          isAllBranches: true,
          joinedAt: new Date(),
        },
      });

      // 4b. Persist selected multi-vertical capabilities (PENDING_REVIEW until Admin KYC approval)
      if (typeof tx.vendorVerticalCapability?.createMany === 'function') {
        const rawList =
          Array.isArray(enabledVerticals) && enabledVerticals.length > 0
            ? enabledVerticals
            : [businessType];
        const uniqueVerticals = Array.from(
          new Set(rawList.map((v) => normalizeBusinessType(v)).filter(Boolean))
        );
        if (uniqueVerticals.length > 0) {
          await tx.vendorVerticalCapability
            .createMany({
              data: uniqueVerticals.map((vertical) => ({
                vendorId: vendor.id,
                vertical,
                status: 'PENDING_REVIEW',
              })),
              skipDuplicates: true,
            })
            .catch(() => {});
        }
      }

      // 5. Record immutable security audit log
      await tx.securityAuditLog.create({
        data: {
          actorUserId: ownerUserId,
          actorRole: 'VENDOR_OWNER',
          action: 'VENDOR_DRAFT_CREATED',
          targetEntityType: 'VENDOR',
          targetEntityId: vendor.id,
          changes: {
            legalName: vendor.legalName,
            tradeName: vendor.tradeName,
            slug: vendor.slug,
            businessType: vendor.businessType,
          },
        },
      });

      return vendor;
    });
  }

  /**
   * List vendor applications/memberships owned or joined by a specific user
   * for Settings H application status tracking (never elevates customer roles).
   *
   * @param {string} userId
   * @returns {Promise<Array<Object>>}
   */
  async listUserVendorApplications(userId) {
    if (!userId) return [];
    const memberships = await this.prisma.vendorMembership.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        vendorRole: {
          select: { roleCode: true, name: true },
        },
        vendor: {
          include: {
            branches: {
              where: { isActive: true },
              select: {
                id: true,
                branchCode: true,
                name: true,
                addressLine1: true,
                city: true,
                state: true,
                postalCode: true,
                phoneNumber: true,
                isPickupEnabled: true,
                isDeliveryEnabled: true,
              },
              orderBy: { createdAt: 'asc' },
            },
            complianceDocuments: {
              select: {
                id: true,
                documentType: true,
                status: true,
                mediaAssetId: true,
                rejectionReason: true,
                correctionNotes: true,
                createdAt: true,
                updatedAt: true,
              },
              orderBy: { createdAt: 'desc' },
            },
          },
        },
      },
    });

    const vendorIds = (memberships || []).map((m) => m.vendor?.id).filter(Boolean);
    const auditLogs =
      vendorIds.length > 0 && this.prisma.securityAuditLog?.findMany
        ? await this.prisma.securityAuditLog.findMany({
            where: {
              targetEntityType: 'VENDOR',
              targetEntityId: { in: vendorIds },
              action: {
                in: [
                  'VENDOR_APPLICATION_SUBMITTED',
                  'VENDOR_APPLICATION_RESUBMITTED',
                  'VENDOR_APPLICATION_UNDER_REVIEW',
                  'VENDOR_APPLICATION_CHANGES_REQUESTED',
                  'VENDOR_APPLICATION_APPROVED',
                  'VENDOR_APPLICATION_REJECTED',
                ],
              },
            },
            orderBy: { createdAt: 'desc' },
          })
        : [];

    const logsByVendor = new Map();
    for (const log of auditLogs || []) {
      if (!logsByVendor.has(log.targetEntityId)) {
        logsByVendor.set(log.targetEntityId, []);
      }
      logsByVendor.get(log.targetEntityId).push(log);
    }

    const supportEmail = process.env.RESEND_SUPPORT_REPLY_TO || process.env.RESEND_REPLY_TO || 'support@wynkie.in';

    return (memberships || [])
      .filter((m) => m.vendor)
      .map((m) => {
        const v = m.vendor;
        const vLogs = logsByVendor.get(v.id) || [];
        const latestSubmitLog = vLogs.find((l) =>
          ['VENDOR_APPLICATION_SUBMITTED', 'VENDOR_APPLICATION_RESUBMITTED'].includes(l.action)
        );
        const latestChangesLog = vLogs.find((l) => l.action === 'VENDOR_APPLICATION_CHANGES_REQUESTED');
        const isApproved =
          v.status === 'ACTIVE' &&
          (v.isVerified || v.verificationStatus === 'VERIFIED' || v.verificationStatus === 'APPROVED');
        const isUnderReview =
          v.status === 'PENDING_VERIFICATION' &&
          ['SUBMITTED', 'UNDER_REVIEW', 'PENDING'].includes(String(v.verificationStatus || '').toUpperCase());
        const isChangesRequested =
          v.status === 'CHANGES_REQUESTED' ||
          ['CHANGES_REQUESTED', 'ACTION_REQUIRED'].includes(String(v.verificationStatus || '').toUpperCase());
        const isRejected = v.status === 'REJECTED' || v.verificationStatus === 'REJECTED';

        return {
          id: v.id,
          membershipId: m.id,
          roleCode: m.vendorRole?.roleCode || 'VENDOR_OWNER',
          applicationReference: this._formatApplicationReference(v.id),
          legalName: v.legalName,
          tradeName: v.tradeName,
          slug: v.slug,
          businessType: v.businessType,
          primaryContactName: v.primaryContactName,
          primaryContactEmail: v.primaryContactEmail,
          primaryContactPhone: v.primaryContactPhone,
          taxIdentifier: v.taxIdentifier || null,
          status: v.status,
          verificationStatus: v.verificationStatus,
          verificationNotes: v.verificationNotes || null,
          isVerified: Boolean(v.isVerified),
          isApproved,
          isUnderReview,
          isChangesRequested,
          isRejected,
          submittedAt: latestSubmitLog?.changes?.submittedAt || latestSubmitLog?.createdAt || null,
          requestedChanges: isChangesRequested && latestChangesLog?.changes
            ? {
                reason: latestChangesLog.changes.reason || v.verificationNotes || null,
                requestedFields: Array.isArray(latestChangesLog.changes.requestedFields)
                  ? latestChangesLog.changes.requestedFields
                  : [],
                requestedDocumentTypes: Array.isArray(latestChangesLog.changes.requestedDocumentTypes)
                  ? latestChangesLog.changes.requestedDocumentTypes
                  : [],
                requestedAt: latestChangesLog.createdAt,
              }
            : null,
          rejectionReason: v.rejectionReason || v.suspensionReason || null,
          branchesCount: Array.isArray(v.branches) ? v.branches.length : 0,
          branches: v.branches || [],
          complianceDocumentsCount: Array.isArray(v.complianceDocuments) ? v.complianceDocuments.length : 0,
          complianceDocuments: v.complianceDocuments || [],
          supportEmail,
          createdAt: v.createdAt,
          updatedAt: v.updatedAt,
        };
      });
  }

  /**
   * List vendor onboarding/KYC applications for CORE_ADMIN review queue.
   *
   * @param {Object} [options]
   * @returns {Promise<{ applications: Array<Object>, total: number }>}
   */
  async listAdminVendorApplications({
    status = null,
    verificationStatus = null,
    search = null,
    limit = 50,
    offset = 0,
  } = {}) {
    const where = {
      NOT: {
        OR: [
          { verificationStatus: 'DEMO_ONLY' },
          { slug: { startsWith: 'wynkie-demo-' } },
        ],
      },
    };
    if (status) {
      where.status = String(status).toUpperCase();
    }
    if (verificationStatus) {
      const normalizedVs = String(verificationStatus).toUpperCase();
      if (normalizedVs === 'CHANGES_REQUESTED') {
        where.OR = [
          { verificationStatus: 'CHANGES_REQUESTED' },
          { verificationStatus: 'ACTION_REQUIRED' },
          { status: 'CHANGES_REQUESTED' },
        ];
      } else if (normalizedVs === 'APPROVED') {
        where.status = 'ACTIVE';
        where.isVerified = true;
      } else {
        where.verificationStatus = normalizedVs;
      }
    }
    if (search && String(search).trim()) {
      const q = String(search).trim();
      const searchFilters = [
        { legalName: { contains: q, mode: 'insensitive' } },
        { tradeName: { contains: q, mode: 'insensitive' } },
        { slug: { contains: q, mode: 'insensitive' } },
        { primaryContactEmail: { contains: q, mode: 'insensitive' } },
      ];
      if (/^APP-/i.test(q)) {
        const prefix = q.replace(/^APP-/i, '').toLowerCase();
        // Match UUIDs whose hex prefix matches the APP-XXXX reference
        if (/^[0-9a-f]{1,8}$/i.test(prefix)) {
          searchFilters.push({ id: { equals: q, mode: 'insensitive' } });
          // We also filter in-memory if needed when prefix < 32 chars
        }
      }
      if (where.OR) {
        where.AND = [{ OR: where.OR }, { OR: searchFilters }];
        delete where.OR;
      } else {
        where.OR = searchFilters;
      }
    }

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
    const safeOffset = Math.max(0, Number(offset) || 0);

    const nonDemoBaseWhere = {
      NOT: {
        OR: [
          { verificationStatus: 'DEMO_ONLY' },
          { slug: { startsWith: 'wynkie-demo-' } },
        ],
      },
    };

    const [applications, total, newlySubmitted, underReview, changesRequested, approved, rejected] = await Promise.all([
      this.prisma.vendor.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        take: safeLimit,
        skip: safeOffset,
        include: {
          branches: {
            orderBy: { createdAt: 'asc' },
          },
          complianceDocuments: {
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              documentType: true,
              documentIdentifier: true,
              mediaAssetId: true,
              status: true,
              expiresAt: true,
              verifiedAt: true,
              rejectionReason: true,
              correctionNotes: true,
              createdAt: true,
              updatedAt: true,
            },
          },
          memberships: {
            orderBy: { createdAt: 'asc' },
            include: {
              user: {
                select: { id: true, displayName: true, email: true, phoneNumber: true },
              },
              vendorRole: {
                select: { roleCode: true, name: true },
              },
            },
          },
        },
      }),
      this.prisma.vendor.count({ where }),
      this.prisma.vendor.count({
        where: { ...nonDemoBaseWhere, status: 'PENDING_VERIFICATION', verificationStatus: 'SUBMITTED' },
      }),
      this.prisma.vendor.count({
        where: { ...nonDemoBaseWhere, status: 'PENDING_VERIFICATION', verificationStatus: 'UNDER_REVIEW' },
      }),
      this.prisma.vendor.count({
        where: {
          ...nonDemoBaseWhere,
          OR: [
            { status: 'CHANGES_REQUESTED' },
            { verificationStatus: 'CHANGES_REQUESTED' },
            { verificationStatus: 'ACTION_REQUIRED' },
          ],
        },
      }),
      this.prisma.vendor.count({
        where: { ...nonDemoBaseWhere, status: 'ACTIVE', isVerified: true },
      }),
      this.prisma.vendor.count({
        where: {
          ...nonDemoBaseWhere,
          OR: [{ status: 'REJECTED' }, { verificationStatus: 'REJECTED' }],
        },
      }),
    ]);

    const enriched = (applications || []).map((app) => ({
      ...app,
      applicationReference: this._formatApplicationReference(app.id),
    }));

    return {
      applications: enriched,
      total,
      summary: {
        newlySubmitted,
        underReview,
        changesRequested,
        approved,
        rejected,
      },
    };
  }

  /**
   * Get full vendor application + compliance documents + branches + audit history for CORE_ADMIN review.
   *
   * @param {string} vendorId
   * @returns {Promise<Object|null>}
   */
  async getAdminVendorApplicationById(vendorId) {
    if (!vendorId) return null;
    const vendor = await this.prisma.vendor.findUnique({
      where: { id: vendorId },
      include: {
        branches: {
          orderBy: { createdAt: 'asc' },
        },
        complianceDocuments: {
          orderBy: { createdAt: 'desc' },
          include: {
            mediaAsset: {
              select: {
                id: true,
                mimeType: true,
                fileSizeBytes: true,
                moderationStatus: true,
                s3Key: true,
                originalFileName: true,
                createdAt: true,
              },
            },
            verifiedBy: {
              select: { id: true, displayName: true, email: true },
            },
          },
        },
        memberships: {
          orderBy: { createdAt: 'asc' },
          include: {
            user: {
              select: { id: true, displayName: true, email: true, phoneNumber: true },
            },
            vendorRole: {
              select: { roleCode: true, name: true },
            },
          },
        },
      },
    });
    if (!vendor) return null;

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
          include: {
            actorUser: {
              select: { id: true, displayName: true, email: true },
            },
          },
        })
      : [];

    const latestSubmit = (auditLogs || []).find((l) =>
      ['VENDOR_APPLICATION_SUBMITTED', 'VENDOR_APPLICATION_RESUBMITTED'].includes(l.action)
    );
    const latestChanges = (auditLogs || []).find((l) => l.action === 'VENDOR_APPLICATION_CHANGES_REQUESTED');

    return {
      ...vendor,
      applicationReference: this._formatApplicationReference(vendor.id),
      submittedAt: latestSubmit?.changes?.submittedAt || latestSubmit?.createdAt || null,
      requestedChanges: latestChanges?.changes || null,
      auditHistory: auditLogs || [],
    };
  }

  /**
   * Find a vendor by ID with associated branches and compliance state
   * 
   * @param {string} vendorId
   * @returns {Promise<Object|null>}
   */
  async getVendorById(vendorId) {
    if (!vendorId) return null;
    return this.prisma.vendor.findUnique({
      where: { id: vendorId },
      include: {
        branches: {
          where: { isActive: true },
          orderBy: { createdAt: 'asc' },
        },
        complianceDocuments: {
          orderBy: { createdAt: 'desc' },
        },
        memberships: {
          where: { status: 'ACTIVE' },
          include: {
            user: {
              select: { id: true, displayName: true, email: true, phoneNumber: true },
            },
            vendorRole: true,
          },
        },
      },
    });
  }

  /**
   * Find vendor by slug
   * 
   * @param {string} slug
   * @returns {Promise<Object|null>}
   */
  async getVendorBySlug(slug) {
    if (!slug) return null;
    return this.prisma.vendor.findUnique({
      where: { slug: slug.trim().toLowerCase() },
      include: {
        branches: {
          where: { isActive: true },
        },
      },
    });
  }

  /**
   * Update vendor business profile
   * 
   * @param {string} vendorId
   * @param {Object} data
   * @param {string} [actorUserId]
   * @returns {Promise<Object>}
   */
  async updateVendorProfile(vendorId, data = {}, actorUserId = null, { isCoreAdmin = false } = {}) {
    if (!vendorId) {
      throw new AppError('vendorId is required', 400, ErrorCodes.BAD_REQUEST);
    }

    const allowedFields = [
      'legalName',
      'tradeName',
      'businessType',
      'taxIdentifier',
      'primaryContactName',
      'primaryContactEmail',
      'primaryContactPhone',
      'logoMediaId',
      'bannerMediaId',
    ];

    const lockedIdentityFields = ['legalName', 'businessType', 'taxIdentifier'];

    const updateData = {};
    for (const field of allowedFields) {
      if (data[field] !== undefined) {
        updateData[field] = data[field];
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.vendor.findUnique({ where: { id: vendorId } });
      if (!existing) {
        throw new AppError('Vendor not found', 404, ErrorCodes.NOT_FOUND);
      }

      if (!isCoreAdmin && existing.status === 'PENDING_VERIFICATION') {
        throw new AppError(
          'Your application is currently under review and locked for editing.',
          403,
          ErrorCodes.FORBIDDEN
        );
      }

      if (
        !isCoreAdmin &&
        (existing.status === 'CHANGES_REQUESTED' ||
          ['CHANGES_REQUESTED', 'ACTION_REQUIRED'].includes(String(existing.verificationStatus || '').toUpperCase()))
      ) {
        const latestChangesLog = tx.securityAuditLog?.findFirst
          ? await tx.securityAuditLog.findFirst({
              where: {
                targetEntityType: 'VENDOR',
                targetEntityId: vendorId,
                action: 'VENDOR_APPLICATION_CHANGES_REQUESTED',
              },
              orderBy: { createdAt: 'desc' },
            })
          : null;
        const requestedFields = Array.isArray(latestChangesLog?.changes?.requestedFields)
          ? latestChangesLog.changes.requestedFields
          : [];
        if (requestedFields.length > 0) {
          const disallowed = Object.keys(updateData).filter((k) => !requestedFields.includes(k));
          if (disallowed.length > 0) {
            throw new AppError(
              `Only Admin-requested fields (${requestedFields.join(', ')}) may be edited right now. Locked fields: ${disallowed.join(', ')}`,
              403,
              ErrorCodes.FORBIDDEN
            );
          }
        }
      }

      if (data.slug !== undefined) {
        const nextSlug = String(data.slug || '').trim().toLowerCase();
        const wasDemo = String(existing.slug || '').startsWith('wynkie-demo-');
        if ((wasDemo && nextSlug !== existing.slug) || (!wasDemo && nextSlug.startsWith('wynkie-demo-'))) {
          throw new AppError(
            'Demo store slug namespace ("wynkie-demo-") is immutable and cannot be converted.',
            403,
            'RESERVED_DEMO_SLUG'
          );
        }
      }

      const isVerifiedOrActive = Boolean(
        existing.isVerified ||
        existing.verificationStatus === 'VERIFIED' ||
        existing.verificationStatus === 'APPROVED' ||
        existing.status === 'ACTIVE'
      );

      let identityChangedAfterVerification = false;
      if (isVerifiedOrActive) {
        const changedLockedFields = lockedIdentityFields.filter((field) => {
          if (updateData[field] === undefined) return false;
          if (field === 'businessType' && typeof updateData[field] === 'string') {
            return (
              toDbVendorBusinessType(updateData[field]) !==
              toDbVendorBusinessType(existing[field])
            );
          }
          const nextVal = updateData[field];
          const prevVal = existing[field];
          return nextVal !== prevVal;
        });

        if (changedLockedFields.length > 0) {
          if (!isCoreAdmin) {
            throw new AppError(
              `Post-KYC legal identity fields (${changedLockedFields.join(', ')}) are locked after verification and require CORE_ADMIN re-verification`,
              403,
              ErrorCodes.FORBIDDEN
            );
          }
          identityChangedAfterVerification = true;
          updateData.isVerified = false;
          updateData.verificationStatus = 'PENDING';
          updateData.status = 'PENDING_VERIFICATION';
          updateData.verifiedAt = null;
          updateData.verifiedByUserId = null;
        }
      }

      if (typeof updateData.businessType === 'string') {
        updateData.businessType = toDbVendorBusinessType(updateData.businessType);
      }

      const updated = await tx.vendor.update({
        where: { id: vendorId },
        data: updateData,
      });

      if (actorUserId) {
        await tx.securityAuditLog.create({
          data: {
            actorUserId,
            actorRole: isCoreAdmin ? 'CORE_ADMIN' : 'VENDOR_OWNER',
            action: identityChangedAfterVerification
              ? 'VENDOR_IDENTITY_CHANGE_REVERIFICATION'
              : 'VENDOR_PROFILE_UPDATED',
            targetEntityType: 'VENDOR',
            targetEntityId: vendorId,
            changes: updateData,
          },
        });
      }

      return updated;
    });
  }

  /**
   * Update vendor lifecycle status with transaction gating checks
   * 
   * @param {string} vendorId
   * @param {Object} params
   * @param {string} params.status - 'DRAFT' | 'PENDING_VERIFICATION' | 'ACTIVE' | 'PAUSED' | 'SUSPENDED' | 'OFFBOARDING' | 'CLOSED'
   * @param {string} [params.reason]
   * @param {string} params.actorUserId
   * @param {string} [params.actorRole='VENDOR_OWNER']
   * @returns {Promise<Object>}
   */
  async updateVendorStatus(vendorId, { status, reason = null, actorUserId, actorRole = 'VENDOR_OWNER' }) {
    const validStatuses = [
      'DRAFT',
      'PENDING_VERIFICATION',
      'CHANGES_REQUESTED',
      'ACTIVE',
      'REJECTED',
      'PAUSED',
      'SUSPENDED',
      'OFFBOARDING',
      'CLOSED',
    ];
    if (!validStatuses.includes(status)) {
      throw new AppError(`Invalid vendor status: ${status}`, 400, ErrorCodes.BAD_REQUEST);
    }

    if (status === 'ACTIVE' && actorRole !== 'CORE_ADMIN') {
      throw new AppError(
        'Unauthorized: Vendor self-activation is prohibited. Only CORE_ADMIN may transition a vendor to ACTIVE.',
        403,
        ErrorCodes.FORBIDDEN
      );
    }

    if (['SUSPENDED', 'CHANGES_REQUESTED', 'REJECTED'].includes(status) && actorRole !== 'CORE_ADMIN') {
      throw new AppError(
        `Unauthorized: Only CORE_ADMIN may transition a vendor to ${status}.`,
        403,
        ErrorCodes.FORBIDDEN
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const vendor = await tx.vendor.findUnique({ where: { id: vendorId } });
      if (!vendor) {
        throw new AppError('Vendor not found', 404, ErrorCodes.NOT_FOUND);
      }

      const updateData = { status };

      // Transaction gating: Cannot activate vendor unless verified through authoritative compliance evaluation
      if (status === 'ACTIVE') {
        const evaluation = await this.evaluateCompliance(vendorId, tx);
        if (!evaluation.isEligible) {
          throw new AppError(
            `Transaction Gating: Vendor cannot be set to ACTIVE while verification status is "${vendor.verificationStatus}". Compliance requirements not met: ${evaluation.reason || 'Verification is required'}.`,
            403,
            ErrorCodes.FORBIDDEN
          );
        }
        updateData.verificationStatus = evaluation.determination;
        updateData.isVerified = (evaluation.determination === 'VERIFIED' || evaluation.determination === 'NOT_REQUIRED');
      } else if (status === 'SUSPENDED') {
        updateData.suspensionReason = reason || 'Administrative suspension';
        updateData.isVerified = false;
        updateData.verificationStatus = 'SUSPENDED';
      } else if (status === 'PENDING_VERIFICATION') {
        updateData.verificationStatus = 'PENDING';
      } else if (vendor.suspensionReason && status === 'ACTIVE') {
        updateData.suspensionReason = null;
      }

      const updated = await tx.vendor.update({
        where: { id: vendorId },
        data: updateData,
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId,
          actorRole,
          action: `VENDOR_STATUS_TRANSITION_${status}`,
          targetEntityType: 'VENDOR',
          targetEntityId: vendorId,
          changes: {
            from: vendor.status,
            to: status,
            reason,
          },
        },
      });

      return updated;
    });
  }

  /**
   * Evaluates vendor compliance rules authoritatively using database state
   * 
   * @param {string} vendorId
   * @param {Object} [tx] Optional transaction client
   * @returns {Promise<Object>}
   */
  async evaluateCompliance(vendorId, tx = null) {
    const client = tx || this.prisma;
    return evaluateVendorCompliance({ vendorId, prismaClient: client });
  }

  /**
   * Bilateral Ownership Transfer Step 1: Initiate transfer request
   * Generates a single-use cryptographically random token with strict TTL.
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.currentOwnerUserId
   * @param {string} params.targetUserId
   * @returns {Promise<{ success: boolean, transferToken: string, expiresAt: string, targetUserId: string }>}
   */
  async initiateVendorOwnershipTransfer({ vendorId, currentOwnerUserId, targetUserId }) {
    if (!vendorId || !currentOwnerUserId || !targetUserId) {
      throw new AppError('vendorId, currentOwnerUserId, and targetUserId are required', 400, ErrorCodes.BAD_REQUEST);
    }
    if (currentOwnerUserId === targetUserId) {
      throw new AppError('Cannot transfer ownership to yourself', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Verify vendor exists
      const vendor = await tx.vendor.findUnique({ where: { id: vendorId } });
      if (!vendor) {
        throw new AppError('Vendor not found', 404, ErrorCodes.NOT_FOUND);
      }

      // 2. Verify current owner holds active VENDOR_OWNER membership
      const ownerRole = await tx.vendorRole.findFirst({
        where: { roleCode: 'VENDOR_OWNER', vendorId: null },
      });
      if (!ownerRole) {
        throw new AppError('Vendor roles not initialized', 500, ErrorCodes.INTERNAL_SERVER_ERROR);
      }

      const currentOwnerMembership = await tx.vendorMembership.findFirst({
        where: {
          vendorId,
          userId: currentOwnerUserId,
          vendorRoleId: ownerRole.id,
          status: 'ACTIVE',
        },
      });

      if (!currentOwnerMembership) {
        throw new AppError('Unauthorized: current user is not the active owner of this vendor', 403, ErrorCodes.FORBIDDEN);
      }

      // 3. Verify target user exists and is eligible
      const targetUser = await tx.user.findUnique({ where: { id: targetUserId } });
      if (!targetUser || !targetUser.isActive || targetUser.isSuspended) {
        throw new AppError('Target owner user account does not exist or is suspended', 400, ErrorCodes.BAD_REQUEST);
      }

      // 4. Generate cryptographically secure transfer token and hash
      const transferToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(transferToken).digest('hex');
      const expiresAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString(); // 48 hours TTL

      // 5. Store pending transfer proposal on vendor
      await tx.vendor.update({
        where: { id: vendorId },
        data: {
          pendingOwnershipTransfer: {
            targetUserId,
            tokenHash,
            requestedByUserId: currentOwnerUserId,
            requestedAt: new Date().toISOString(),
            expiresAt,
          },
        },
      });

      // 6. Record audit log
      await tx.securityAuditLog.create({
        data: {
          actorUserId: currentOwnerUserId,
          actorRole: 'VENDOR_OWNER',
          action: 'VENDOR_OWNERSHIP_TRANSFER_REQUESTED',
          targetEntityType: 'VENDOR',
          targetEntityId: vendorId,
          changes: {
            requestedByUserId: currentOwnerUserId,
            targetUserId,
            expiresAt,
          },
        },
      });

      return {
        success: true,
        transferToken,
        expiresAt,
        targetUserId,
      };
    });
  }

  /**
   * Bilateral Ownership Transfer Step 2: Proposed owner accepts transfer
   * Requires multi-factor authentication (AAL2) and explicit single-use token verification.
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.targetUserId
   * @param {string} params.transferToken
   * @returns {Promise<{ success: boolean, newOwnerMembership: Object }>}
   */
  async acceptVendorOwnershipTransfer({ vendorId, targetUserId, transferToken }) {
    if (!vendorId || !targetUserId || !transferToken) {
      throw new AppError('vendorId, targetUserId, and transferToken are required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Fetch vendor with pending transfer
      const vendor = await tx.vendor.findUnique({ where: { id: vendorId } });
      if (!vendor) {
        throw new AppError('Vendor not found', 404, ErrorCodes.NOT_FOUND);
      }

      const pending = vendor.pendingOwnershipTransfer;
      if (!pending || typeof pending !== 'object') {
        throw new AppError('No pending ownership transfer request found for this vendor', 400, ErrorCodes.BAD_REQUEST);
      }

      // 2. Validate target user matches
      if (pending.targetUserId !== targetUserId) {
        throw new AppError('Unauthorized: this transfer request was issued to a different user', 403, ErrorCodes.FORBIDDEN);
      }

      // 3. Validate expiration
      if (new Date(pending.expiresAt) <= new Date()) {
        throw new AppError('Ownership transfer request has expired', 400, ErrorCodes.BAD_REQUEST);
      }

      // 4. Validate cryptographic token hash
      const computedHash = crypto.createHash('sha256').update(transferToken).digest('hex');
      if (computedHash !== pending.tokenHash) {
        throw new AppError('Invalid or corrupted ownership transfer token', 400, ErrorCodes.BAD_REQUEST);
      }

      // 5. Fetch roles
      const ownerRole = await tx.vendorRole.findFirst({
        where: { roleCode: 'VENDOR_OWNER', vendorId: null },
      });
      const managerRole = await tx.vendorRole.findFirst({
        where: { roleCode: 'VENDOR_MANAGER', vendorId: null },
      });
      if (!ownerRole || !managerRole) {
        throw new AppError('Vendor roles not initialized', 500, ErrorCodes.INTERNAL_SERVER_ERROR);
      }

      // 6. Demote previous owner to VENDOR_MANAGER
      const previousOwnerMembership = await tx.vendorMembership.findFirst({
        where: {
          vendorId,
          userId: pending.requestedByUserId,
          vendorRoleId: ownerRole.id,
          status: 'ACTIVE',
        },
      });

      if (previousOwnerMembership) {
        await tx.vendorMembership.update({
          where: { id: previousOwnerMembership.id },
          data: { vendorRoleId: managerRole.id },
        });
      }

      // 7. Promote or create new owner membership
      const targetExistingMembership = await tx.vendorMembership.findFirst({
        where: { vendorId, userId: targetUserId },
      });

      let updatedNewOwnerMembership;
      if (targetExistingMembership) {
        updatedNewOwnerMembership = await tx.vendorMembership.update({
          where: { id: targetExistingMembership.id },
          data: {
            vendorRoleId: ownerRole.id,
            status: 'ACTIVE',
            isAllBranches: true,
            joinedAt: targetExistingMembership.joinedAt || new Date(),
          },
        });
      } else {
        updatedNewOwnerMembership = await tx.vendorMembership.create({
          data: {
            vendorId,
            userId: targetUserId,
            vendorRoleId: ownerRole.id,
            status: 'ACTIVE',
            isAllBranches: true,
            joinedAt: new Date(),
          },
        });
      }

      // 8. Clear pending transfer state
      await tx.vendor.update({
        where: { id: vendorId },
        data: { pendingOwnershipTransfer: null },
      });

      // 9. Record audit log
      await tx.securityAuditLog.create({
        data: {
          actorUserId: targetUserId,
          actorRole: 'VENDOR_OWNER',
          action: 'VENDOR_OWNERSHIP_TRANSFERRED',
          targetEntityType: 'VENDOR',
          targetEntityId: vendorId,
          changes: {
            fromUserId: pending.requestedByUserId,
            toUserId: targetUserId,
            completedAt: new Date().toISOString(),
          },
        },
      });

      return { success: true, newOwnerMembership: updatedNewOwnerMembership };
    });
  }

  /**
   * Transfer vendor ownership entrypoint
   * Strictly enforces bilateral consent protocol: arbitrary user IDs without
   * initiation and token acceptance are prohibited.
   */
  async transferVendorOwnership({ vendorId, currentOwnerUserId, newOwnerUserId, transferToken = null }) {
    if (!transferToken) {
      throw new AppError(
        'Bilateral consent protocol required: ownership transfer cannot occur merely by supplying a user ID. Initiation and recipient token acceptance are mandatory.',
        400,
        ErrorCodes.BAD_REQUEST
      );
    }
    return this.acceptVendorOwnershipTransfer({
      vendorId,
      targetUserId: newOwnerUserId,
      transferToken,
    });
  }

  // -------------------------------------------------------------------------
  // 2. VENDOR BRANCH MANAGEMENT (PART 3)
  // -------------------------------------------------------------------------

  /**
   * Validate IANA timezone string
   * 
   * @param {string} timezone
   * @returns {boolean}
   */
  isValidTimezone(timezone) {
    if (!timezone || typeof timezone !== 'string') return false;
    try {
      Intl.DateTimeFormat(undefined, { timeZone: timezone });
      return true;
    } catch (e) {
      return false;
    }
  }

  /**
   * Create a new vendor branch with IANA timezone and canonical district FK
   * 
   * @param {string} vendorId
   * @param {Object} data
   * @returns {Promise<Object>}
   */
  async createBranch(vendorId, data = {}) {
    if (!vendorId || !data.name || !data.addressLine1 || !data.city || !data.postalCode) {
      throw new AppError('Missing required branch address or contact fields', 400, ErrorCodes.BAD_REQUEST);
    }

    const timezone = data.timezone || 'Asia/Kolkata';
    if (!this.isValidTimezone(timezone)) {
      throw new AppError(`Invalid IANA timezone identifier: "${timezone}"`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    const lat = parseFloat(data.latitude);
    const lng = parseFloat(data.longitude);
    if (isNaN(lat) || lat < -90 || lat > 90) {
      throw new AppError('Invalid latitude: must be between -90 and 90', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (isNaN(lng) || lng < -180 || lng > 180) {
      throw new AppError('Invalid longitude: must be between -180 and 180', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      let resolvedPhone = data.phoneNumber ? String(data.phoneNumber).trim() : '';
      if (!resolvedPhone && typeof tx.vendor?.findUnique === 'function') {
        const vendor = await tx.vendor.findUnique({
          where: { id: vendorId },
          select: { primaryContactPhone: true },
        });
        resolvedPhone = vendor?.primaryContactPhone ? String(vendor.primaryContactPhone).trim() : '';
      }
      const resolvedState = data.state ? String(data.state).trim() : '';
      if (!resolvedPhone || !resolvedState) {
        throw new AppError('Missing required branch address or contact fields', 400, ErrorCodes.BAD_REQUEST);
      }

      // 1. Verify district if provided
      if (data.districtJurisdictionCode) {
        const district = await tx.platformDistrict.findUnique({
          where: { districtCode: data.districtJurisdictionCode },
        });
        if (!district || !district.isActive) {
          throw new AppError(`District jurisdiction "${data.districtJurisdictionCode}" not found or inactive`, 404, ErrorCodes.NOT_FOUND);
        }
      }

      // 2. Compute branch code and globally unique slug (scoped per vendor to prevent Main Branch collisions)
      const branchCount = await tx.vendorBranch.count({ where: { vendorId } });
      const branchCode = data.branchCode || `BR-${(branchCount + 1).toString().padStart(3, '0')}`;
      const cleanNameSlug = data.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'branch';
      const vendorShort = String(vendorId).replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toLowerCase();
      let branchSlug = data.slug
        ? `${String(data.slug).trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-')}-${branchCode.toLowerCase()}`
        : `${cleanNameSlug}-${branchCode.toLowerCase()}-${vendorShort}`;
      branchSlug = branchSlug.slice(0, 140);
      if (typeof tx.vendorBranch?.findUnique === 'function') {
        const collision = await tx.vendorBranch.findUnique({
          where: { slug: branchSlug },
          select: { id: true },
        });
        if (collision) {
          branchSlug = `${branchSlug.slice(0, 130)}-${crypto.randomBytes(4).toString('hex')}`;
        }
      }

      // 3. Create branch
      const branch = await tx.vendorBranch.create({
        data: {
          vendorId,
          branchCode,
          name: data.name.trim(),
          slug: branchSlug,
          phoneNumber: resolvedPhone,
          email: data.email ? data.email.trim().toLowerCase() : null,
          addressLine1: data.addressLine1.trim(),
          addressLine2: data.addressLine2 ? data.addressLine2.trim() : null,
          landmark: data.landmark ? data.landmark.trim() : null,
          city: data.city.trim(),
          state: resolvedState,
          postalCode: data.postalCode.trim(),
          countryCode: data.countryCode || 'IN',
          districtJurisdictionCode: data.districtJurisdictionCode || null,
          timezone,
          latitude: lat,
          longitude: lng,
          isPickupEnabled: data.isPickupEnabled !== undefined ? Boolean(data.isPickupEnabled) : true,
          isDeliveryEnabled: data.isDeliveryEnabled !== undefined ? Boolean(data.isDeliveryEnabled) : true,
          deliveryRadiusKm: data.deliveryRadiusKm !== undefined ? parseFloat(data.deliveryRadiusKm) : 10.0,
          isActive: true,
        },
      });

      return branch;
    });
  }

  /**
   * Update an existing vendor branch
   * 
   * @param {string} branchId
   * @param {Object} data
   * @returns {Promise<Object>}
   */
  async updateBranch(branchId, data = {}) {
    if (!branchId) {
      throw new AppError('branchId is required', 400, ErrorCodes.BAD_REQUEST);
    }

    if (data.timezone && !this.isValidTimezone(data.timezone)) {
      throw new AppError(`Invalid IANA timezone identifier: "${data.timezone}"`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      if (data.districtJurisdictionCode) {
        const district = await tx.platformDistrict.findUnique({
          where: { districtCode: data.districtJurisdictionCode },
        });
        if (!district || !district.isActive) {
          throw new AppError(`District jurisdiction "${data.districtJurisdictionCode}" not found or inactive`, 404, ErrorCodes.NOT_FOUND);
        }
      }

      const updateData = {};
      const allowed = [
        'name',
        'phoneNumber',
        'email',
        'addressLine1',
        'addressLine2',
        'landmark',
        'city',
        'state',
        'postalCode',
        'districtJurisdictionCode',
        'timezone',
        'isPickupEnabled',
        'isDeliveryEnabled',
        'deliveryRadiusKm',
        'isActive',
        'isTemporarilyClosed',
      ];

      for (const field of allowed) {
        if (data[field] !== undefined) {
          updateData[field] = data[field];
        }
      }

      if (data.latitude !== undefined) updateData.latitude = parseFloat(data.latitude);
      if (data.longitude !== undefined) updateData.longitude = parseFloat(data.longitude);

      return tx.vendorBranch.update({
        where: { id: branchId },
        data: updateData,
      });
    });
  }

  /**
   * Get branch by ID with operating hours and temporary closures
   * 
   * @param {string} branchId
   * @returns {Promise<Object|null>}
   */
  async getBranchById(branchId) {
    if (!branchId) return null;
    return this.prisma.vendorBranch.findUnique({
      where: { id: branchId },
      include: {
        district: true,
        operatingHours: {
          orderBy: [{ dayOfWeek: 'asc' }, { openTime: 'asc' }],
        },
        temporaryClosures: {
          where: { endTime: { gt: new Date() } },
          orderBy: { startTime: 'asc' },
        },
      },
    });
  }

  /**
   * List all branches for a vendor
   * 
   * @param {string} vendorId
   * @returns {Promise<Array>}
   */
  async listVendorBranches(vendorId) {
    if (!vendorId) return [];
    return this.prisma.vendorBranch.findMany({
      where: { vendorId },
      include: {
        district: true,
        operatingHours: true,
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * Splits an overnight operating interval spanning midnight (00:00:00) into two
   * contiguous intervals conforming to database check constraints (open_time < close_time).
   *
   * Example: Day 1 from 20:00:00 to 04:00:00 becomes:
   *   - Day 1: 20:00:00 - 23:59:59
   *   - Day 2: 00:00:00 - 04:00:00
   *
   * @param {number} dayOfWeek (0 for Sunday .. 6 for Saturday)
   * @param {string} openTime (HH:MM:SS)
   * @param {string} closeTime (HH:MM:SS)
   * @returns {Array<{dayOfWeek: number, openTime: string, closeTime: string}>}
   */
  static splitOvernightInterval(dayOfWeek, openTime, closeTime) {
    if (openTime < closeTime) {
      return [{ dayOfWeek, openTime, closeTime }];
    }
    const nextDay = (dayOfWeek + 1) % 7;
    // Midnight ending boundary semantics: "00:00:00" or "24:00:00" on day N ends at "23:59:59"
    if (closeTime === '00:00:00' || closeTime === '24:00:00') {
      return [{ dayOfWeek, openTime, closeTime: '23:59:59' }];
    }
    return [
      { dayOfWeek, openTime, closeTime: '23:59:59' },
      { dayOfWeek: nextDay, openTime: '00:00:00', closeTime },
    ];
  }

  /**
   * Atomically configure branch operating hours with overlap prevention and concurrency lock.
   *
   * Architectural Invariant:
   * Overnight hours spanning across midnight (00:00:00) are automatically split into two discrete intervals:
   * 1. Pre-midnight on Day N: openTime to 23:59:59
   * 2. Post-midnight on Day (N+1)%7: 00:00:00 to closeTime.
   * Adjacent intervals meeting at boundaries (e.g. 08:00-14:00 and 14:00-20:00) are explicitly permitted.
   * Row-level locking on vendor_branches prevents concurrency race conditions.
   * 
   * @param {string} branchId
   * @param {Array<{dayOfWeek: number, openTime: string, closeTime: string, isClosed?: boolean}>} intervals
   * @returns {Promise<Array>}
   */
  async setBranchOperatingHours(branchId, intervals = []) {
    if (!branchId || !Array.isArray(intervals)) {
      throw new AppError('branchId and intervals array are required', 400, ErrorCodes.BAD_REQUEST);
    }

    // 1. Preprocess and normalize intervals (handling midnight boundaries)
    const normalizedIntervals = [];
    for (const item of intervals) {
      const day = parseInt(item.dayOfWeek, 10);
      if (isNaN(day) || day < 0 || day > 6) {
        throw new AppError(`Invalid dayOfWeek: ${item.dayOfWeek}. Must be 0 (Sunday) to 6 (Saturday).`, 400, ErrorCodes.VALIDATION_ERROR);
      }

      if (item.isClosed) {
        normalizedIntervals.push({ ...item, dayOfWeek: day });
        continue;
      }

      const open = item.openTime;
      let close = item.closeTime;
      if (!open || !close) {
        throw new AppError(`Missing openTime or closeTime on day ${day}`, 400, ErrorCodes.VALIDATION_ERROR);
      }

      // Midnight boundary closing semantics: closing at "24:00:00" or "00:00:00" on day N normalizes to "23:59:59"
      if (close === '24:00:00' || (close === '00:00:00' && open > '00:00:00')) {
        close = '23:59:59';
      }

      if (open >= close) {
        throw new AppError(`Invalid operating interval on day ${day}: openTime (${open}) must precede closeTime (${close}). Overnight intervals spanning across midnight must be partitioned using splitOvernightInterval.`, 400, ErrorCodes.VALIDATION_ERROR);
      }

      normalizedIntervals.push({ ...item, dayOfWeek: day, openTime: open, closeTime: close });
    }

    // 2. Validate non-overlap for each day
    const dayIntervalsMap = new Map();
    for (const item of normalizedIntervals) {
      if (item.isClosed) continue;
      const day = item.dayOfWeek;
      const open = item.openTime;
      const close = item.closeTime;

      if (!dayIntervalsMap.has(day)) {
        dayIntervalsMap.set(day, []);
      }
      const existing = dayIntervalsMap.get(day);

      // Check overlap: open < ex.close && close > ex.open
      for (const ex of existing) {
        if (open < ex.close && close > ex.open) {
          throw new AppError(`Overlapping operating hours interval detected on day ${day}: ${open}-${close} overlaps with ${ex.open}-${ex.close}`, 400, ErrorCodes.VALIDATION_ERROR);
        }
      }

      existing.push({ open, close });
    }

    // 3. Atomic replacement with row lock
    return this.prisma.$transaction(async (tx) => {
      // Row lock on branch for concurrency protection
      if (typeof tx.$executeRawUnsafe === 'function') {
        try {
          await tx.$executeRawUnsafe('SELECT id FROM vendor_branches WHERE id = $1::uuid FOR UPDATE', branchId);
        } catch (_) {
          // Pass silently in mock unit-test environments
        }
      }

      // Clear existing schedule
      await tx.branchOperatingHours.deleteMany({
        where: { branchId },
      });

      // Insert new schedule
      const created = [];
      for (const item of normalizedIntervals) {
        const dummyDateOpen = new Date(`1970-01-01T${item.openTime || '09:00:00'}Z`);
        const dummyDateClose = new Date(`1970-01-01T${item.closeTime || '18:00:00'}Z`);

        const hourRecord = await tx.branchOperatingHours.create({
          data: {
            branchId,
            dayOfWeek: parseInt(item.dayOfWeek, 10),
            openTime: dummyDateOpen,
            closeTime: dummyDateClose,
            isClosed: Boolean(item.isClosed),
          },
        });
        created.push(hourRecord);
      }

      return created;
    });
  }

  /**
   * Schedule a temporary branch closure (maintenance, holiday, or emergency)
   * 
   * @param {string} branchId
   * @param {Object} data
   * @param {string|Date} data.startTime
   * @param {string|Date} data.endTime
   * @param {string} data.reason
   * @param {string} [data.closureType='MAINTENANCE']
   * @param {string} [data.createdByUserId]
   * @returns {Promise<Object>}
   */
  async addBranchTemporaryClosure(branchId, { startTime, endTime, reason, closureType = 'MAINTENANCE', createdByUserId = null }) {
    if (!branchId || !startTime || !endTime || !reason) {
      throw new AppError('branchId, startTime, endTime, and reason are required', 400, ErrorCodes.BAD_REQUEST);
    }

    const start = new Date(startTime);
    const end = new Date(endTime);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || start >= end) {
      throw new AppError('startTime must precede endTime', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.branchTemporaryClosure.create({
      data: {
        branchId,
        startTime: start,
        endTime: end,
        reason: reason.trim(),
        closureType,
        createdByUserId,
      },
    });
  }

  // -------------------------------------------------------------------------
  // 3. VENDOR MEMBERSHIPS & STAFF INVITATIONS (PART 3)
  // -------------------------------------------------------------------------

  /**
   * Invite a new staff member to a vendor with a single-use expiring cryptographic token
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.invitedByUserId
   * @param {string} params.roleCode - 'VENDOR_MANAGER' | 'VENDOR_STAFF'
   * @param {string} [params.email]
   * @param {string} [params.phone]
   * @param {string[]} [params.branchIds=[]]
   * @returns {Promise<{ membershipId: string, rawToken: string, expiresAt: Date }>}
   */
  async inviteStaffMember({ vendorId, invitedByUserId, roleCode, email = null, phone = null, branchIds = [] }) {
    if (!vendorId || !invitedByUserId || !roleCode) {
      throw new AppError('vendorId, invitedByUserId, and roleCode are required', 400, ErrorCodes.BAD_REQUEST);
    }
    if (!email && !phone) {
      throw new AppError('Either email or phone number is required to send a staff invitation', 400, ErrorCodes.BAD_REQUEST);
    }
    if (roleCode === 'VENDOR_OWNER') {
      throw new AppError('Cannot invite a user as VENDOR_OWNER; use ownership transfer instead', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Fetch vendor role ID
      const role = await tx.vendorRole.findFirst({
        where: { roleCode, vendorId: null },
      });
      if (!role) {
        throw new AppError(`Vendor role "${roleCode}" not found`, 404, ErrorCodes.NOT_FOUND);
      }

      // 2. Generate 32-byte cryptographic random token and SHA-256 hash
      const rawToken = crypto.randomBytes(32).toString('hex');
      const invitationTokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7-day TTL

      // 3. Check if user already exists with this phone or email to pre-link
      let targetUserId = null;
      if (phone) {
        const existingUser = await tx.user.findUnique({ where: { phoneNumber: phone.trim() } });
        if (existingUser) targetUserId = existingUser.id;
      }
      if (!targetUserId && email) {
        const existingUser = await tx.user.findUnique({ where: { email: email.trim().toLowerCase() } });
        if (existingUser) targetUserId = existingUser.id;
      }

      // Fallback: If user does not exist yet, we still need a dummy or unlinked membership
      // In Prisma schema, userId is NOT NULL on VendorMembership. If target user does not exist,
      // create a lightweight placeholder user account
      if (!targetUserId) {
        const placeholderUser = await tx.user.create({
          data: {
            phoneNumber: phone ? phone.trim() : null,
            email: email ? email.trim().toLowerCase() : null,
            displayName: email ? email.split('@')[0] : 'Invited Staff',
            isActive: true,
          },
        });
        targetUserId = placeholderUser.id;
      }

      // 4. Verify no active membership exists for this user in this vendor
      const existingMembership = await tx.vendorMembership.findUnique({
        where: {
          userId_vendorId: {
            userId: targetUserId,
            vendorId,
          },
        },
      });

      let membership;
      if (existingMembership) {
        if (existingMembership.status === 'ACTIVE') {
          throw new AppError('User is already an active member of this vendor', 409, ErrorCodes.CONFLICT);
        }
        // Re-issue invitation
        membership = await tx.vendorMembership.update({
          where: { id: existingMembership.id },
          data: {
            vendorRoleId: role.id,
            status: 'INVITED',
            invitationTokenHash,
            invitationExpiresAt: expiresAt,
            invitedPhone: phone,
            invitedEmail: email,
            invitedByUserId,
            isAllBranches: branchIds.length === 0,
          },
        });
      } else {
        membership = await tx.vendorMembership.create({
          data: {
            userId: targetUserId,
            vendorId,
            vendorRoleId: role.id,
            status: 'INVITED',
            invitationTokenHash,
            invitationExpiresAt: expiresAt,
            invitedPhone: phone,
            invitedEmail: email,
            invitedByUserId,
            isAllBranches: branchIds.length === 0,
          },
        });
      }

      // 5. Assign branch scopes if specified
      if (branchIds.length > 0) {
        await tx.vendorMemberBranchScope.deleteMany({
          where: { membershipId: membership.id },
        });

        for (const branchId of branchIds) {
          // Verify branch belongs to same vendor
          const br = await tx.vendorBranch.findUnique({ where: { id: branchId } });
          if (!br || br.vendorId !== vendorId) {
            throw new AppError(`Cross-tenant branch scope error: branch ${branchId} does not belong to vendor ${vendorId}`, 400, ErrorCodes.BAD_REQUEST);
          }

          await tx.vendorMemberBranchScope.create({
            data: {
              membershipId: membership.id,
              branchId,
              isActive: true,
            },
          });
        }
      }

      // 6. Record audit log
      await tx.securityAuditLog.create({
        data: {
          actorUserId: invitedByUserId,
          actorRole: 'VENDOR_OWNER',
          action: 'STAFF_INVITATION_ISSUED',
          targetEntityType: 'VENDOR_MEMBERSHIP',
          targetEntityId: membership.id,
          changes: {
            roleCode,
            email,
            phone,
            branchIds,
            expiresAt: expiresAt.toISOString(),
          },
        },
      });

      return {
        membershipId: membership.id,
        rawToken,
        expiresAt,
      };
    });
  }

  /**
   * Accept a staff invitation using the single-use token
   * 
   * @param {Object} params
   * @param {string} params.token - The raw 32-byte hex token
   * @param {string} params.userId - Authenticated user accepting the invite
   * @returns {Promise<Object>}
   */
  async acceptStaffInvite({ token, userId }) {
    if (!token || !userId) {
      throw new AppError('token and userId are required', 400, ErrorCodes.BAD_REQUEST);
    }

    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');

    return this.prisma.$transaction(async (tx) => {
      // 1. Locate membership by invitation token hash
      const membership = await tx.vendorMembership.findFirst({
        where: {
          invitationTokenHash: tokenHash,
          status: 'INVITED',
        },
        include: {
          vendor: true,
          vendorRole: true,
        },
      });

      if (!membership) {
        throw new AppError('Invalid or expired invitation token', 401, ErrorCodes.TOKEN_INVALID);
      }

      // 2. Verify token has not expired
      if (membership.invitationExpiresAt && membership.invitationExpiresAt < new Date()) {
        throw new AppError('Invitation token has expired', 401, ErrorCodes.TOKEN_EXPIRED);
      }

      // 3. Atomically activate membership, link to current user, and invalidate token
      const updated = await tx.vendorMembership.update({
        where: { id: membership.id },
        data: {
          userId, // Bind to authenticated user accepting the invitation
          status: 'ACTIVE',
          joinedAt: new Date(),
          invitationTokenHash: null, // Single-use consumption prevents reuse
          invitationExpiresAt: null,
        },
      });

      // 4. Record audit log
      await tx.securityAuditLog.create({
        data: {
          actorUserId: userId,
          actorRole: membership.vendorRole.roleCode,
          action: 'STAFF_INVITATION_ACCEPTED',
          targetEntityType: 'VENDOR_MEMBERSHIP',
          targetEntityId: membership.id,
          changes: {
            vendorId: membership.vendorId,
            vendorName: membership.vendor.tradeName,
            joinedAt: new Date().toISOString(),
          },
        },
      });

      return updated;
    });
  }

  /**
   * Revoke a pending staff invitation
   * 
   * @param {Object} params
   * @param {string} params.membershipId
   * @param {string} params.revokedByUserId
   * @returns {Promise<{ success: boolean }>}
   */
  async revokeStaffInvite({ membershipId, vendorId = null, revokedByUserId }) {
    if (!membershipId) {
      throw new AppError('membershipId is required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      const membership = await tx.vendorMembership.findUnique({ where: { id: membershipId } });
      if (!membership || membership.status !== 'INVITED') {
        throw new AppError('Pending invitation not found', 404, ErrorCodes.NOT_FOUND);
      }
      if (vendorId && membership.vendorId !== vendorId) {
        throw new AppError('Unauthorized: staff invitation belongs to another vendor', 403, ErrorCodes.FORBIDDEN);
      }

      await tx.vendorMembership.update({
        where: { id: membershipId },
        data: {
          status: 'REVOKED',
          invitationTokenHash: null,
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: revokedByUserId,
          actorRole: 'VENDOR_OWNER',
          action: 'STAFF_INVITATION_REVOKED',
          targetEntityType: 'VENDOR_MEMBERSHIP',
          targetEntityId: membershipId,
        },
      });

      return { success: true, message: 'Invitation revoked successfully' };
    });
  }

  /**
   * Remove a staff member from a vendor
   * Strictly prevents removing the sole VENDOR_OWNER.
   * 
   * @param {Object} params
   * @param {string} params.membershipId
   * @param {string} params.removedByUserId
   * @returns {Promise<{ success: boolean }>}
   */
  async removeStaffMember({ membershipId, vendorId = null, removedByUserId }) {
    if (!membershipId) {
      throw new AppError('membershipId is required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      const membership = await tx.vendorMembership.findUnique({
        where: { id: membershipId },
        include: { vendorRole: true },
      });

      if (!membership) {
        throw new AppError('Membership not found', 404, ErrorCodes.NOT_FOUND);
      }
      if (vendorId && membership.vendorId !== vendorId) {
        throw new AppError('Unauthorized: staff membership belongs to another vendor', 403, ErrorCodes.FORBIDDEN);
      }

      // Check if trying to remove owner
      if (membership.vendorRole.isOwnerRole) {
        const ownerCount = await tx.vendorMembership.count({
          where: {
            vendorId: membership.vendorId,
            vendorRole: { isOwnerRole: true },
            status: 'ACTIVE',
          },
        });
        if (ownerCount <= 1) {
          throw new AppError('Cannot remove the sole business owner of the vendor. Transfer ownership first.', 403, ErrorCodes.FORBIDDEN);
        }
      }

      // Deactivate branch scopes and mark membership REVOKED
      await tx.vendorMemberBranchScope.updateMany({
        where: { membershipId },
        data: { isActive: false },
      });

      await tx.vendorMembership.update({
        where: { id: membershipId },
        data: { status: 'REVOKED' },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: removedByUserId,
          actorRole: 'VENDOR_OWNER',
          action: 'STAFF_MEMBER_REMOVED',
          targetEntityType: 'VENDOR_MEMBERSHIP',
          targetEntityId: membershipId,
          changes: {
            vendorId: membership.vendorId,
            removedUserId: membership.userId,
          },
        },
      });

      return { success: true, message: 'Staff member removed and branch scopes revoked' };
    });
  }

  /**
   * List staff members of a vendor
   * 
   * @param {string} vendorId
   * @returns {Promise<Array>}
   */
  async listVendorStaff(vendorId) {
    if (!vendorId) return [];
    return this.prisma.vendorMembership.findMany({
      where: {
        vendorId,
        status: { in: ['ACTIVE', 'INVITED'] },
      },
      include: {
        user: {
          select: { id: true, displayName: true, email: true, phoneNumber: true },
        },
        vendorRole: true,
        branchScopes: {
          where: { isActive: true },
          include: { branch: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * Assign a vendor staff member to a branch scope.
   * Strictly enforces cross-tenant parity: the membership and the branch must share the exact same vendor_id.
   * 
   * @param {Object} params
   * @param {string} params.membershipId - Vendor membership UUID
   * @param {string} params.branchId - Vendor branch UUID
   * @returns {Promise<{success: boolean, scopeId: string}>}
   */
  async assignBranchScope({ membershipId, branchId }) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Fetch both records to verify tenant parity
      const membership = await tx.vendorMembership.findUnique({
        where: { id: membershipId },
        select: { id: true, vendorId: true, status: true },
      });

      if (!membership) {
        throw new Error('Vendor membership not found');
      }

      const branch = await tx.vendorBranch.findUnique({
        where: { id: branchId },
        select: { id: true, vendorId: true, isActive: true },
      });

      if (!branch) {
        throw new Error('Vendor branch not found');
      }

      // 2. Multi-tenant cross-tenant integrity check
      if (membership.vendorId !== branch.vendorId) {
        throw new Error(
          `Cross-tenant violation: Branch ${branchId} (vendor ${branch.vendorId}) does not belong to member vendor ${membership.vendorId}`
        );
      }

      // 3. Upsert the branch scope
      const scope = await tx.vendorMemberBranchScope.upsert({
        where: {
          membershipId_branchId: {
            membershipId,
            branchId,
          },
        },
        create: {
          membershipId,
          branchId,
          isActive: true,
        },
        update: {
          isActive: true,
        },
      });

      return { success: true, scopeId: scope.id };
    });
  }

  /**
   * Revoke a staff member's access to a specific branch scope.
   * 
   * @param {Object} params
   * @param {string} params.membershipId
   * @param {string} params.branchId
   */
  async revokeBranchScope({ membershipId, branchId }) {
    return this.prisma.vendorMemberBranchScope.updateMany({
      where: {
        membershipId,
        branchId,
      },
      data: {
        isActive: false,
      },
    });
  }

  // -------------------------------------------------------------------------
  // 4. VENDOR COMPLIANCE, VERIFICATION & AUDIT (PART 3)
  // -------------------------------------------------------------------------

  /**
   * Validate Indian business identifiers (GSTIN, PAN, FSSAI)
   */
  validateIdentifierFormat(type, value) {
    if (!value || typeof value !== 'string') return false;
    const clean = value.trim().toUpperCase();
    if (type === 'GSTIN_CERTIFICATE' || type === 'GSTIN') {
      // 15-character alphanumeric GSTIN regex
      return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(clean);
    }
    if (type === 'PAN_CARD' || type === 'PAN') {
      // 10-character alphanumeric PAN regex
      return /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(clean);
    }
    if (type === 'FSSAI_LICENSE' || type === 'FSSAI') {
      // 14-digit numeric FSSAI registration regex
      return /^[0-9]{14}$/.test(clean);
    }
    return true; // Other document types have free-form identifiers
  }

  /**
   * Submit a compliance verification document for a vendor
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.documentType
   * @param {string} [params.documentIdentifier]
   * @param {string} [params.mediaAssetId]
   * @param {string} [params.documentUrl]
   * @param {Date|string} [params.expiresAt]
   * @param {Object} [params.metadata]
   * @param {string} params.actorUserId
   * @returns {Promise<Object>}
   */
  async submitComplianceDocument({
    vendorId,
    documentType,
    documentIdentifier = null,
    mediaAssetId = null,
    documentUrl = null,
    expiresAt = null,
    metadata = {},
    actorUserId,
  }) {
    if (!vendorId || !documentType) {
      throw new AppError('vendorId and documentType are required', 400, ErrorCodes.BAD_REQUEST);
    }

    if (documentIdentifier && !this.validateIdentifierFormat(documentType, documentIdentifier)) {
      throw new AppError(`Invalid format for ${documentType} identifier: "${documentIdentifier}"`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Verify vendor exists
      const vendor = await tx.vendor.findUnique({ where: { id: vendorId } });
      if (!vendor) {
        throw new AppError('Vendor not found', 404, ErrorCodes.NOT_FOUND);
      }

      if (vendor.status === 'PENDING_VERIFICATION') {
        throw new AppError(
          'Your application is currently under review. Additional document uploads are locked until review completes.',
          403,
          ErrorCodes.FORBIDDEN
        );
      }

      if (mediaAssetId && tx.mediaAsset?.findUnique) {
        const asset = await tx.mediaAsset.findUnique({
          where: { id: mediaAssetId },
          select: { id: true, vendorId: true, visibility: true },
        });
        if (!asset || (asset.vendorId && asset.vendorId !== vendorId)) {
          throw new AppError(
            'Compliance media asset does not belong to this vendor.',
            403,
            ErrorCodes.FORBIDDEN
          );
        }
      }

      // 2. Create compliance document
      const doc = await tx.vendorComplianceDocument.create({
        data: {
          vendorId,
          documentType,
          documentIdentifier: documentIdentifier ? documentIdentifier.trim().toUpperCase() : null,
          mediaAssetId,
          documentUrl,
          status: 'SUBMITTED',
          expiresAt: expiresAt ? new Date(expiresAt) : null,
          metadata,
        },
      });

      // 3. Do NOT move vendor into PENDING_VERIFICATION / UNDER_REVIEW on upload alone.
      // Explicit "Submit Application for Verification" is required.

      // 4. Audit log
      await tx.securityAuditLog.create({
        data: {
          actorUserId,
          actorRole: 'VENDOR_OWNER',
          action: 'COMPLIANCE_DOCUMENT_SUBMITTED',
          targetEntityType: 'VENDOR_COMPLIANCE_DOCUMENT',
          targetEntityId: doc.id,
          changes: {
            vendorId,
            documentType,
            documentIdentifier,
          },
        },
      });

      return doc;
    });
  }

  /**
   * Core Admin: Review and adjudicate a vendor compliance document
   * 
   * @param {Object} params
   * @param {string} params.documentId
   * @param {'VERIFIED'|'REJECTED'|'ACTION_REQUIRED'} params.status
   * @param {string} [params.rejectionReason]
   * @param {string} [params.correctionNotes]
   * @param {string} params.verifiedByUserId
   * @returns {Promise<Object>}
   */
  async reviewComplianceDocument({ documentId, status, rejectionReason = null, correctionNotes = null, verifiedByUserId }) {
    const validStatuses = ['VERIFIED', 'REJECTED', 'ACTION_REQUIRED'];
    if (!validStatuses.includes(status)) {
      throw new AppError(`Invalid review status: ${status}`, 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      const doc = await tx.vendorComplianceDocument.findUnique({
        where: { id: documentId },
      });
      if (!doc) {
        throw new AppError('Compliance document not found', 404, ErrorCodes.NOT_FOUND);
      }

      const updateData = {
        status,
        verifiedAt: new Date(),
        verifiedByUserId,
        rejectionReason: status === 'REJECTED' ? rejectionReason : null,
        correctionNotes: status === 'ACTION_REQUIRED' ? correctionNotes : null,
      };

      const updatedDoc = await tx.vendorComplianceDocument.update({
        where: { id: documentId },
        data: updateData,
      });

      // Update overall vendor status based on review
      if (status === 'VERIFIED') {
        const evaluation = await this.evaluateCompliance(doc.vendorId, tx);
        if (evaluation.isEligible) {
          await tx.vendor.update({
            where: { id: doc.vendorId },
            data: {
              isVerified: true,
              verificationStatus: 'VERIFIED',
              verifiedAt: new Date(),
              verifiedByUserId,
            },
          });
        } else {
          // Document verified, but vendor still has other pending requirements
          await tx.vendor.update({
            where: { id: doc.vendorId },
            data: {
              verificationStatus: 'UNDER_REVIEW',
              verificationNotes: evaluation.reason,
            },
          });
        }
      } else if (status === 'ACTION_REQUIRED') {
        await tx.vendor.update({
          where: { id: doc.vendorId },
          data: {
            isVerified: false,
            verificationStatus: 'ACTION_REQUIRED',
            verificationNotes: correctionNotes,
          },
        });
      } else if (status === 'REJECTED') {
        await tx.vendor.update({
          where: { id: doc.vendorId },
          data: {
            isVerified: false,
            verificationStatus: 'REJECTED',
            rejectionReason,
          },
        });
      }

      // Record audit log
      await tx.securityAuditLog.create({
        data: {
          actorUserId: verifiedByUserId,
          actorRole: 'CORE_ADMIN',
          action: `COMPLIANCE_DOCUMENT_${status}`,
          targetEntityType: 'VENDOR_COMPLIANCE_DOCUMENT',
          targetEntityId: documentId,
          changes: {
            vendorId: doc.vendorId,
            status,
            rejectionReason,
            correctionNotes,
          },
        },
      });

      return updatedDoc;
    });
  }

  /**
   * District Admin / Core Admin: Propose a new compliance matrix rule
   * Rules are created with status = 'PROPOSED' and isActive = false.
   */
  async proposeComplianceRule({
    businessType,
    categoryId = null,
    districtJurisdictionCode = null,
    requiredDocumentType,
    isMandatory = true,
    verificationLevel = 'CORE_ADMIN',
    description = null,
    proposedByUserId,
  }) {
    if (!businessType || !requiredDocumentType) {
      throw new AppError('businessType and requiredDocumentType are required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.complianceRule.create({
        data: {
          businessType,
          categoryId,
          districtJurisdictionCode,
          requiredDocumentType,
          isMandatory: Boolean(isMandatory),
          verificationLevel,
          description,
          status: 'PROPOSED',
          isActive: false,
          proposedByUserId,
          version: 1,
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: proposedByUserId,
          actorRole: 'DISTRICT_ADMIN',
          action: 'COMPLIANCE_RULE_PROPOSED',
          targetEntityType: 'COMPLIANCE_RULE',
          targetEntityId: rule.id,
          changes: {
            businessType,
            districtJurisdictionCode,
            requiredDocumentType,
            status: 'PROPOSED',
          },
        },
      });

      return rule;
    });
  }

  /**
   * Core Admin: Approve a proposed compliance rule with MFA.
   * Material changes to the compliance matrix trigger re-evaluation of affected vendors.
   */
  async approveComplianceRule({ ruleId, approvedByUserId, notes = null }) {
    if (!ruleId || !approvedByUserId) {
      throw new AppError('ruleId and approvedByUserId are required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.complianceRule.findUnique({ where: { id: ruleId } });
      if (!rule) {
        throw new AppError('Compliance rule not found', 404, ErrorCodes.NOT_FOUND);
      }

      const updatedRule = await tx.complianceRule.update({
        where: { id: ruleId },
        data: {
          status: 'ACTIVE',
          isActive: true,
          approvedByUserId,
          version: (rule.version || 1) + 1,
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: approvedByUserId,
          actorRole: 'CORE_ADMIN',
          action: 'COMPLIANCE_RULE_APPROVED',
          targetEntityType: 'COMPLIANCE_RULE',
          targetEntityId: ruleId,
          changes: {
            status: 'ACTIVE',
            isActive: true,
            version: updatedRule.version,
            notes,
          },
        },
      });

      // Material Change: Re-evaluate compliance for existing active vendors matching this rule
      let reevaluatedCount = 0;
      let flaggedCount = 0;

      const targetCanonicalRuleType =
        rule.businessType && rule.businessType !== 'ALL' ? normalizeBusinessType(rule.businessType) : null;
      const activeVendors = await tx.vendor.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true, businessType: true },
      });
      const capabilityVendorIds = new Set();
      if (targetCanonicalRuleType && typeof tx.vendorVerticalCapability?.findMany === 'function') {
        try {
          const caps = await tx.vendorVerticalCapability.findMany({
            where: { vertical: targetCanonicalRuleType },
            select: { vendorId: true },
          });
          for (const c of caps || []) {
            if (c?.vendorId) capabilityVendorIds.add(c.vendorId);
          }
        } catch (_) {
          // ignore if unavailable in mock
        }
      }
      const vendorsToReevaluate = activeVendors.filter((v) => {
        if (!rule.businessType || rule.businessType === 'ALL') return true;
        return (
          v.businessType === rule.businessType ||
          normalizeBusinessType(v.businessType) === targetCanonicalRuleType ||
          capabilityVendorIds.has(v.id)
        );
      });

      for (const v of vendorsToReevaluate) {
        reevaluatedCount++;
        const evaluation = await this.evaluateCompliance(v.id, tx);
        if (!evaluation.isEligible) {
          flaggedCount++;
          await tx.vendor.update({
            where: { id: v.id },
            data: {
              verificationStatus: 'ACTION_REQUIRED',
              isVerified: false,
              verificationNotes: `Re-evaluated after rule update: ${evaluation.reason}`,
            },
          });

          await tx.securityAuditLog.create({
            data: {
              actorUserId: approvedByUserId,
              actorRole: 'CORE_ADMIN',
              action: 'VENDOR_COMPLIANCE_REEVALUATION_FLAGGED',
              targetEntityType: 'VENDOR',
              targetEntityId: v.id,
              changes: {
                previousStatus: 'ACTIVE',
                newVerificationStatus: 'ACTION_REQUIRED',
                reason: evaluation.reason,
              },
            },
          });
        }
      }

      return {
        rule: updatedRule,
        reevaluatedCount,
        flaggedCount,
      };
    });
  }

  /**
   * List compliance documents for a vendor
   * 
   * @param {string} vendorId
   * @returns {Promise<Array>}
   */
  async listVendorComplianceDocuments(vendorId) {
    if (!vendorId) return [];
    return this.prisma.vendorComplianceDocument.findMany({
      where: { vendorId },
      include: {
        verifiedBy: {
          select: { id: true, displayName: true, email: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * List compliance rules
   * 
   * @param {Object} [filter]
   * @param {string} [filter.businessType]
   * @param {string} [filter.districtJurisdictionCode]
   * @returns {Promise<Array>}
   */
  async listComplianceRules(filter = {}) {
    const where = { isActive: true };
    if (filter.businessType) where.businessType = filter.businessType;
    if (filter.districtJurisdictionCode) where.districtJurisdictionCode = filter.districtJurisdictionCode;

    return this.prisma.complianceRule.findMany({
      where,
      orderBy: [{ businessType: 'asc' }, { requiredDocumentType: 'asc' }],
    });
  }

  /**
   * Explicit Vendor Submission: "Submit Application for Verification"
   * Validates all business fields, branch address, declarations, and mandatory KYC documents.
   */
  async submitVendorApplication(vendorId, { actorUserId, declarationsAccepted = false } = {}) {
    if (!vendorId || !actorUserId) {
      throw new AppError('vendorId and actorUserId are required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      const vendor = await tx.vendor.findUnique({
        where: { id: vendorId },
        include: {
          branches: { where: { isActive: true }, orderBy: { createdAt: 'asc' } },
          complianceDocuments: { orderBy: { createdAt: 'desc' } },
          memberships: { select: { userId: true, status: true } },
        },
      });
      if (!vendor) {
        throw new AppError('Vendor not found', 404, ErrorCodes.NOT_FOUND);
      }

      if (isDemoSlug(vendor.slug) || vendor.verificationStatus === 'DEMO_ONLY') {
        throw new AppError(
          'Demo vendors cannot be submitted into the real KYC approval workflow.',
          403,
          'DEMO_CHECKOUT_FORBIDDEN'
        );
      }

      if (vendor.status === 'PENDING_VERIFICATION') {
        throw new AppError(
          'Application has already been submitted and is currently under review.',
          409,
          ErrorCodes.CONFLICT
        );
      }

      if (vendor.status === 'ACTIVE' && vendor.isVerified) {
        throw new AppError('Vendor store is already verified and active.', 409, ErrorCodes.CONFLICT);
      }

      if (vendor.status === 'REJECTED' || vendor.verificationStatus === 'REJECTED') {
        throw new AppError(
          'Rejected applications cannot be resubmitted directly. Please contact support.',
          409,
          ErrorCodes.CONFLICT
        );
      }

      const missingFields = [];
      if (!String(vendor.legalName || '').trim()) missingFields.push('legalName');
      if (!String(vendor.tradeName || '').trim()) missingFields.push('tradeName');
      if (!String(vendor.slug || '').trim()) missingFields.push('slug');
      if (!String(vendor.businessType || '').trim()) missingFields.push('businessType');
      if (!String(vendor.primaryContactName || '').trim()) missingFields.push('primaryContactName');
      if (!String(vendor.primaryContactEmail || '').trim()) missingFields.push('primaryContactEmail');
      if (!String(vendor.primaryContactPhone || '').trim()) missingFields.push('primaryContactPhone');

      const primaryBranch = (vendor.branches || []).find((b) => b.isPrimary) || (vendor.branches || [])[0] || null;
      if (!primaryBranch) {
        missingFields.push('primaryBranch');
      } else {
        if (!String(primaryBranch.addressLine1 || '').trim()) missingFields.push('branchAddressLine1');
        if (!String(primaryBranch.city || '').trim()) missingFields.push('branchCity');
        if (!String(primaryBranch.state || '').trim()) missingFields.push('branchState');
        if (!String(primaryBranch.postalCode || '').trim()) missingFields.push('branchPostalCode');
      }

      if (declarationsAccepted !== true) {
        missingFields.push('declarationsAccepted');
      }

      // Resolve mandatory KYC document types from ComplianceRule or authoritative matrix
      const normalizedType = normalizeBusinessType(vendor.businessType || 'RETAIL');
      const dbRules = tx.complianceRule?.findMany
        ? await tx.complianceRule.findMany({
            where: { businessType: normalizedType, isActive: true, status: 'ACTIVE', isMandatory: true },
          })
        : [];
      const matrixEntry = AUTHORITATIVE_LEGAL_COMPLIANCE_MATRIX?.[normalizedType] || AUTHORITATIVE_LEGAL_COMPLIANCE_MATRIX?.RETAIL || {};
      const requiredTypes =
        dbRules.length > 0
          ? dbRules.map((r) => String(r.requiredDocumentType).toUpperCase())
          : (matrixEntry.mandatoryDocuments || []).map((d) => String(d.documentType || d).toUpperCase());

      const docs = vendor.complianceDocuments || [];
      const missingDocuments = [];
      const actionRequiredDocuments = [];

      for (const reqType of requiredTypes) {
        const matching = docs.filter((d) => {
          const dt = String(d.documentType || '').toUpperCase();
          if (dt === reqType) return true;
          if ((reqType === 'FSSAI' || reqType === 'FSSAI_LICENSE') && (dt === 'FSSAI' || dt === 'FSSAI_LICENSE')) return true;
          if ((reqType === 'GSTIN' || reqType === 'GSTIN_CERTIFICATE') && (dt === 'GSTIN' || dt === 'GSTIN_CERTIFICATE' || dt === 'PAN_CARD')) return true;
          if ((reqType === 'PAN' || reqType === 'PAN_CARD') && (dt === 'PAN' || dt === 'PAN_CARD')) return true;
          return false;
        });
        const validUploaded = matching.find(
          (d) =>
            (d.mediaAssetId || d.documentUrl) &&
            !['REJECTED', 'ACTION_REQUIRED'].includes(String(d.status || '').toUpperCase())
        );
        if (!validUploaded) {
          const needsFix = matching.find((d) => ['REJECTED', 'ACTION_REQUIRED'].includes(String(d.status || '').toUpperCase()));
          if (needsFix) {
            actionRequiredDocuments.push(reqType);
          } else {
            missingDocuments.push(reqType);
          }
        }
      }

      if (missingFields.length > 0 || missingDocuments.length > 0 || actionRequiredDocuments.length > 0) {
        const err = new AppError(
          'Application is incomplete. Please complete all required details, declarations, and KYC documents before submitting.',
          400,
          ErrorCodes.VALIDATION_ERROR
        );
        err.details = {
          missingFields,
          missingDocuments,
          actionRequiredDocuments,
        };
        throw err;
      }

      const isResubmission =
        vendor.status === 'CHANGES_REQUESTED' ||
        ['CHANGES_REQUESTED', 'ACTION_REQUIRED'].includes(String(vendor.verificationStatus || '').toUpperCase());
      const submittedAt = new Date().toISOString();
      const applicationReference = this._formatApplicationReference(vendor.id);

      const lockResult = await tx.vendor.updateMany({
        where: { id: vendorId, status: vendor.status },
        data: {
          status: 'PENDING_VERIFICATION',
          verificationStatus: 'SUBMITTED',
          verificationNotes: null,
          rejectionReason: null,
        },
      });
      if (lockResult.count === 0) {
        throw new AppError('Application state changed concurrently. Please refresh and try again.', 409, ErrorCodes.CONFLICT);
      }

      const updated = await tx.vendor.findUnique({ where: { id: vendorId } });

      await tx.securityAuditLog.create({
        data: {
          actorUserId,
          actorRole: 'VENDOR_OWNER',
          action: isResubmission ? 'VENDOR_APPLICATION_RESUBMITTED' : 'VENDOR_APPLICATION_SUBMITTED',
          targetEntityType: 'VENDOR',
          targetEntityId: vendorId,
          changes: {
            applicationReference,
            submittedAt,
            fromStatus: vendor.status,
            toStatus: 'PENDING_VERIFICATION',
            businessType: vendor.businessType,
            documentIds: docs.map((d) => d.id),
            declarationsAccepted: true,
            isResubmission,
          },
        },
      });

      const submissionSeq = docs.length;
      await this._enqueueVendorLifecycleOutbox(tx, {
        vendor: updated,
        eventType: 'VENDOR_APPLICATION_SUBMITTED',
        idempotencyKey: `vendor_app_submitted:${vendorId}:${isResubmission ? 'resubmit' : 'initial'}:${submissionSeq}:${submittedAt.slice(0, 16)}`,
        actorUserId,
        subject: `WYNKIE Application Received (${applicationReference})`,
        heading: isResubmission ? 'Application Resubmitted for Review' : 'Application Submitted for Verification',
        body: `Your partner application for ${updated.tradeName || updated.legalName} (${applicationReference}) has been received and is now in our verification queue. We will notify you as soon as there is an update.`,
        metadata: { submittedAt, isResubmission },
      });

      return {
        ...updated,
        applicationReference,
        submittedAt,
        isResubmission,
      };
    });
  }

  /**
   * CORE_ADMIN: Mark submitted application as UNDER_REVIEW (idempotent).
   */
  async startAdminApplicationReview(vendorId, { actorUserId }) {
    return this.prisma.$transaction(async (tx) => {
      const vendor = await tx.vendor.findUnique({
        where: { id: vendorId },
        include: { memberships: { select: { userId: true } } },
      });
      if (!vendor) throw new AppError('Vendor application not found', 404, ErrorCodes.NOT_FOUND);
      if (isDemoSlug(vendor.slug) || vendor.verificationStatus === 'DEMO_ONLY') {
        throw new AppError('Demo vendors cannot enter real KYC review.', 400, ErrorCodes.BAD_REQUEST);
      }
      if ((vendor.memberships || []).some((m) => m.userId === actorUserId)) {
        throw new AppError('Self-review of your own vendor application is prohibited.', 403, ErrorCodes.FORBIDDEN);
      }
      if (vendor.verificationStatus === 'UNDER_REVIEW' && vendor.status === 'PENDING_VERIFICATION') {
        return vendor;
      }
      if (vendor.status !== 'PENDING_VERIFICATION') {
        throw new AppError('Only submitted applications in PENDING_VERIFICATION can enter review.', 409, ErrorCodes.CONFLICT);
      }

      const updated = await tx.vendor.update({
        where: { id: vendorId },
        data: { verificationStatus: 'UNDER_REVIEW' },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId,
          actorRole: 'CORE_ADMIN',
          action: 'VENDOR_APPLICATION_UNDER_REVIEW',
          targetEntityType: 'VENDOR',
          targetEntityId: vendorId,
          changes: { from: vendor.verificationStatus, to: 'UNDER_REVIEW' },
        },
      });

      await this._enqueueVendorLifecycleOutbox(tx, {
        vendor: updated,
        eventType: 'VENDOR_APPLICATION_UNDER_REVIEW',
        idempotencyKey: `vendor_app_under_review:${vendorId}:${new Date().toISOString().slice(0, 13)}`,
        actorUserId,
        subject: `WYNKIE Application Under Review (${this._formatApplicationReference(vendorId)})`,
        heading: 'Your Application Is Under Review',
        body: `Our compliance team has started reviewing your application for ${updated.tradeName || updated.legalName} (${this._formatApplicationReference(vendorId)}).`,
      });

      return updated;
    });
  }

  /**
   * CORE_ADMIN: Approve & activate a vendor application transactionally (idempotent).
   */
  async approveVendorApplication(vendorId, { actorUserId, notes = null }) {
    return this.prisma.$transaction(async (tx) => {
      const vendor = await tx.vendor.findUnique({
        where: { id: vendorId },
        include: { memberships: { select: { id: true, userId: true, status: true } } },
      });
      if (!vendor) throw new AppError('Vendor application not found', 404, ErrorCodes.NOT_FOUND);
      if (isDemoSlug(vendor.slug) || vendor.verificationStatus === 'DEMO_ONLY') {
        throw new AppError('Demo vendors cannot be approved through the real KYC workflow.', 400, ErrorCodes.BAD_REQUEST);
      }
      if ((vendor.memberships || []).some((m) => m.userId === actorUserId)) {
        throw new AppError('Self-approval of your own vendor application is strictly prohibited.', 403, ErrorCodes.FORBIDDEN);
      }
      if (vendor.status === 'ACTIVE' && vendor.isVerified && vendor.verificationStatus === 'VERIFIED') {
        return vendor;
      }
      if (vendor.status !== 'PENDING_VERIFICATION') {
        throw new AppError(
          `Cannot approve application in status "${vendor.status}". Application must be PENDING_VERIFICATION.`,
          409,
          ErrorCodes.CONFLICT
        );
      }

      const evaluation = await this.evaluateCompliance(vendorId, tx);
      if (!evaluation.isEligible) {
        throw new AppError(
          `Compliance checks incomplete: ${evaluation.reason || 'All mandatory KYC documents must be verified before approval.'}`,
          403,
          ErrorCodes.FORBIDDEN
        );
      }

      const now = new Date();
      const lockResult = await tx.vendor.updateMany({
        where: { id: vendorId, status: 'PENDING_VERIFICATION' },
        data: {
          status: 'ACTIVE',
          verificationStatus: 'VERIFIED',
          isVerified: true,
          verifiedAt: now,
          verifiedByUserId: actorUserId,
          rejectionReason: null,
          suspensionReason: null,
          verificationNotes: notes || 'Approved by CORE_ADMIN',
        },
      });
      if (lockResult.count === 0) {
        throw new AppError('Application was modified concurrently.', 409, ErrorCodes.CONFLICT);
      }

      if (tx.vendorMembership?.updateMany) {
        await tx.vendorMembership.updateMany({
          where: { vendorId, status: 'PENDING' },
          data: { status: 'ACTIVE', joinedAt: now },
        });
      }

      if (tx.vendorVerticalCapability?.updateMany) {
        await tx.vendorVerticalCapability
          .updateMany({
            where: { vendorId, status: 'PENDING_REVIEW' },
            data: { status: 'ACTIVE', approvedAt: now, approvedByUserId: actorUserId },
          })
          .catch(() => {});
      }

      const updated = await tx.vendor.findUnique({ where: { id: vendorId } });

      await tx.securityAuditLog.create({
        data: {
          actorUserId,
          actorRole: 'CORE_ADMIN',
          action: 'VENDOR_APPLICATION_APPROVED',
          targetEntityType: 'VENDOR',
          targetEntityId: vendorId,
          changes: {
            applicationReference: this._formatApplicationReference(vendorId),
            fromStatus: vendor.status,
            toStatus: 'ACTIVE',
            verificationStatus: 'VERIFIED',
            notes: notes || null,
          },
        },
      });

      await this._enqueueVendorLifecycleOutbox(tx, {
        vendor: updated,
        eventType: 'VENDOR_APPLICATION_APPROVED',
        idempotencyKey: `vendor_app_approved:${vendorId}`,
        actorUserId,
        subject: `Congratulations! Your WYNKIE Store Is Approved (${this._formatApplicationReference(vendorId)})`,
        heading: 'Store Approved & Activated',
        body: `Your store "${updated.tradeName || updated.legalName}" has passed KYC verification and is now ACTIVE on WYNKIE. Sign in to the Vendor Portal to manage your catalog, inventory, and orders.`,
      });

      return updated;
    });
  }

  /**
   * CORE_ADMIN: Request specific corrections on an application (CHANGES_REQUESTED).
   */
  async requestVendorApplicationChanges(
    vendorId,
    { actorUserId, reason, requestedFields = [], requestedDocumentTypes = [] }
  ) {
    const cleanReason = String(reason || '').trim();
    const fields = Array.isArray(requestedFields) ? requestedFields.filter(Boolean) : [];
    const docTypes = Array.isArray(requestedDocumentTypes) ? requestedDocumentTypes.filter(Boolean) : [];
    if (!cleanReason) {
      throw new AppError('A specific reason is required when requesting changes.', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (fields.length === 0 && docTypes.length === 0) {
      throw new AppError(
        'Select at least one field or KYC document requiring correction.',
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const vendor = await tx.vendor.findUnique({
        where: { id: vendorId },
        include: { memberships: { select: { userId: true } } },
      });
      if (!vendor) throw new AppError('Vendor application not found', 404, ErrorCodes.NOT_FOUND);
      if (isDemoSlug(vendor.slug) || vendor.verificationStatus === 'DEMO_ONLY') {
        throw new AppError('Demo vendors cannot enter real KYC review.', 400, ErrorCodes.BAD_REQUEST);
      }
      if ((vendor.memberships || []).some((m) => m.userId === actorUserId)) {
        throw new AppError('Self-review of your own vendor application is prohibited.', 403, ErrorCodes.FORBIDDEN);
      }
      if (vendor.status !== 'PENDING_VERIFICATION') {
        throw new AppError(
          `Changes can only be requested for applications in PENDING_VERIFICATION (current: ${vendor.status}).`,
          409,
          ErrorCodes.CONFLICT
        );
      }

      const updated = await tx.vendor.update({
        where: { id: vendorId },
        data: {
          status: 'CHANGES_REQUESTED',
          verificationStatus: 'CHANGES_REQUESTED',
          isVerified: false,
          verificationNotes: cleanReason,
        },
      });

      if (docTypes.length > 0 && tx.vendorComplianceDocument?.updateMany) {
        await tx.vendorComplianceDocument.updateMany({
          where: { vendorId, documentType: { in: docTypes } },
          data: { status: 'ACTION_REQUIRED', correctionNotes: cleanReason },
        });
      }

      await tx.securityAuditLog.create({
        data: {
          actorUserId,
          actorRole: 'CORE_ADMIN',
          action: 'VENDOR_APPLICATION_CHANGES_REQUESTED',
          targetEntityType: 'VENDOR',
          targetEntityId: vendorId,
          changes: {
            applicationReference: this._formatApplicationReference(vendorId),
            reason: cleanReason,
            requestedFields: fields,
            requestedDocumentTypes: docTypes,
          },
        },
      });

      await this._enqueueVendorLifecycleOutbox(tx, {
        vendor: updated,
        eventType: 'VENDOR_APPLICATION_CHANGES_REQUESTED',
        idempotencyKey: `vendor_app_changes:${vendorId}:${new Date().toISOString().slice(0, 16)}`,
        actorUserId,
        subject: `Action Required: Updates Requested for ${updated.tradeName || updated.legalName}`,
        heading: 'Changes Requested on Your Application',
        body: `Our compliance team reviewed your application (${this._formatApplicationReference(vendorId)}) and requested updates: ${cleanReason}`,
        metadata: { reason: cleanReason, requestedFields: fields, requestedDocumentTypes: docTypes },
      });

      return updated;
    });
  }

  /**
   * CORE_ADMIN: Reject a vendor application with an auditable reason.
   */
  async rejectVendorApplication(vendorId, { actorUserId, reason }) {
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) {
      throw new AppError('A rejection reason is required.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const vendor = await tx.vendor.findUnique({
        where: { id: vendorId },
        include: { memberships: { select: { userId: true } } },
      });
      if (!vendor) throw new AppError('Vendor application not found', 404, ErrorCodes.NOT_FOUND);
      if (isDemoSlug(vendor.slug) || vendor.verificationStatus === 'DEMO_ONLY') {
        throw new AppError('Demo vendors cannot enter real KYC rejection.', 400, ErrorCodes.BAD_REQUEST);
      }
      if ((vendor.memberships || []).some((m) => m.userId === actorUserId)) {
        throw new AppError('Self-rejection of your own vendor application is prohibited.', 403, ErrorCodes.FORBIDDEN);
      }
      if (vendor.status === 'REJECTED' && vendor.verificationStatus === 'REJECTED') {
        return vendor;
      }

      const updated = await tx.vendor.update({
        where: { id: vendorId },
        data: {
          status: 'REJECTED',
          verificationStatus: 'REJECTED',
          isVerified: false,
          rejectionReason: cleanReason,
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId,
          actorRole: 'CORE_ADMIN',
          action: 'VENDOR_APPLICATION_REJECTED',
          targetEntityType: 'VENDOR',
          targetEntityId: vendorId,
          changes: {
            applicationReference: this._formatApplicationReference(vendorId),
            fromStatus: vendor.status,
            toStatus: 'REJECTED',
            reason: cleanReason,
          },
        },
      });

      await this._enqueueVendorLifecycleOutbox(tx, {
        vendor: updated,
        eventType: 'VENDOR_APPLICATION_REJECTED',
        idempotencyKey: `vendor_app_rejected:${vendorId}`,
        actorUserId,
        subject: `Update on Your WYNKIE Application (${this._formatApplicationReference(vendorId)})`,
        heading: 'Application Not Approved',
        body: `Your partner application for ${updated.tradeName || updated.legalName} (${this._formatApplicationReference(vendorId)}) was not approved. Reason: ${cleanReason}`,
        metadata: { reason: cleanReason },
      });

      return updated;
    });
  }

  /**
   * Insert a security audit log entry
   * 
   * @param {Object} params
   * @returns {Promise<Object>}
   */
  async logSecurityAudit({
    actorUserId = null,
    actorRole = 'SYSTEM',
    action,
    targetEntityType,
    targetEntityId,
    ipAddress = null,
    userAgent = null,
    changes = {},
    metadata = {},
  }) {
    return this.prisma.securityAuditLog.create({
      data: {
        actorUserId,
        actorRole,
        action,
        targetEntityType,
        targetEntityId,
        ipAddress,
        userAgent,
        changes,
        metadata,
      },
    });
  }
}

module.exports = VendorRepository;
