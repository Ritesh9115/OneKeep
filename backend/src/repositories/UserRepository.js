// =========================================================================
// ONE KEEP — User, Authentication & Identity Repository
// Canonical user bootstrap, role/permission resolution, and OTP challenges
// =========================================================================

const crypto = require('crypto');
const { Prisma } = require('@prisma/client');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { resolveMediaAssetUrl } = require('../shared/utils/mediaUrl');

class UserRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  // -------------------------------------------------------------------------
  // 1. CANONICAL IDENTITY & LOOKUP METHODS
  // -------------------------------------------------------------------------

  _extractProfileMeta(user) {
    const meta = (user?.userProfile?.metadata && typeof user.userProfile.metadata === 'object')
      ? user.userProfile.metadata
      : {};
    const avatarUrl =
      meta.avatarUrl ||
      resolveMediaAssetUrl(user?.avatarMedia, { preferThumbnail: true }) ||
      null;
    const derivedUsername =
      meta.username ||
      (user?.displayName
        ? String(user.displayName).trim().toLowerCase().replace(/[^a-z0-9_.]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30)
        : null) ||
      'user';
    return {
      fullName: meta.fullName || user?.displayName || null,
      username: derivedUsername,
      bio: typeof meta.bio === 'string' ? meta.bio : '',
      location: typeof meta.location === 'string' ? meta.location : '',
      avatarUrl,
      isPrivate: Boolean(user?.userProfile?.isPrivate || meta.isPrivate),
      hideWynksProductSuggestions: Boolean(meta.hideWynksProductSuggestions),
    };
  }

  /**
   * Deterministic <= 20-char OTP lookup key matching otp_challenges.phone_number VARCHAR(20).
   */
  _resolveOtpLookupKey(type, normalizedValue) {
    if (type === 'PHONE') {
      return String(normalizedValue).slice(0, 20);
    }
    return `e_${crypto.createHash('sha256').update(normalizedValue).digest('hex').slice(0, 18)}`;
  }

  /**
   * Find a user by their canonical UUID
   * 
   * @param {string} userId
   * @returns {Promise<Object|null>}
   */
  async findUserById(userId) {
    if (!userId) return null;
    let user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        userProfile: true,
        avatarMedia: true,
      },
    });

    if (!user && this.prisma.authIdentity) {
      const identity = await this.prisma.authIdentity.findFirst({
        where: { providerSubject: userId },
        select: { userId: true },
      }).catch(() => null);

      if (identity?.userId) {
        user = await this.prisma.user.findUnique({
          where: { id: identity.userId },
          include: {
            userProfile: true,
            avatarMedia: true,
          },
        });
      }
    }

    if (!user) return null;
    return {
      ...user,
      ...this._extractProfileMeta(user),
    };
  }

  /**
   * Find a user by normalized email address
   * 
   * @param {string} email
   * @returns {Promise<Object|null>}
   */
  async findUserByEmail(email) {
    if (!email) return null;
    const normalized = email.trim().toLowerCase();
    return this.prisma.user.findUnique({
      where: { email: normalized },
      include: {
        userProfile: true,
      },
    });
  }

  /**
   * Find a user by phone number
   * 
   * @param {string} phoneNumber
   * @returns {Promise<Object|null>}
   */
  async findUserByPhone(phoneNumber) {
    if (!phoneNumber) return null;
    const normalized = phoneNumber.trim();
    return this.prisma.user.findUnique({
      where: { phoneNumber: normalized },
      include: {
        userProfile: true,
      },
    });
  }

  /**
   * Compile user, platform roles, permissions, and vendor/branch scopes
   * into the canonical auth context payload.
   *
   * @private
   */
  _compileUserContext(user) {
    if (!user) return null;

    // Compile platform role codes and permissions
    const platformRoles = [];
    const permissions = new Set();
    let districtJurisdictionCode = null;

    for (const upr of user.platformRoles || []) {
      if (upr.role && upr.role.isActive) {
        platformRoles.push(upr.role.roleCode);
        if (upr.districtJurisdictionCode) {
          districtJurisdictionCode = upr.districtJurisdictionCode;
        }
        for (const prp of upr.role.permissions || []) {
          if (prp.permission && prp.permission.isActive) {
            permissions.add(prp.permission.permissionKey);
          }
        }
      }
    }

    // Compile vendor memberships and branch scopes
    const vendorScopes = [];
    for (const vm of user.vendorMemberships || []) {
      if (
        vm.vendor &&
        vm.vendor.status !== 'TERMINATED' &&
        vm.vendor.status !== 'CLOSED' &&
        vm.vendorRole &&
        vm.vendorRole.isActive &&
        vm.status === 'ACTIVE'
      ) {
        const vendorPermissions = [];
        for (const vrp of vm.vendorRole.permissions || []) {
          if (vrp.permission && vrp.permission.isActive) {
            vendorPermissions.push(vrp.permission.permissionKey);
            permissions.add(vrp.permission.permissionKey);
          }
        }

        const branchIds = vm.isAllBranches
          ? [] // All branches allowed
          : (vm.branchScopes || []).map(bs => bs.branchId);

        const { normalizeBusinessType } = require('../modules/compliance/business-types');
        const explicitVerticals = Array.isArray(vm.vendor.verticalCapabilities)
          ? vm.vendor.verticalCapabilities
              .filter((vc) => !vc.status || vc.status === 'ACTIVE')
              .map((vc) => normalizeBusinessType(vc.vertical))
          : [];
        const activeVerticals =
          explicitVerticals.length > 0
            ? Array.from(new Set(explicitVerticals))
            : [normalizeBusinessType(vm.vendor.businessType || 'RETAIL')];

        vendorScopes.push({
          vendorId: vm.vendorId,
          vendorCode: vm.vendor.slug,
          vendorName: vm.vendor.tradeName,
          businessType: vm.vendor.businessType || 'RETAIL',
          activeVerticals,
          vendorStatus: vm.vendor.status,
          verificationStatus: vm.vendor.verificationStatus,
          isVerified: Boolean(vm.vendor.isVerified),
          vendorRole: vm.vendorRole.roleCode,
          isOwnerRole: Boolean(vm.vendorRole.isOwnerRole),
          isAllBranches: vm.isAllBranches,
          branchIds,
          permissions: vendorPermissions,
        });
      }
    }

    const hydratedUser = {
      ...user,
      ...this._extractProfileMeta(user),
    };

    return {
      user: hydratedUser,
      platformRoles,
      permissions: Array.from(permissions),
      districtJurisdictionCode,
      vendorScopes,
      isActive: user.isActive,
      isSuspended: user.isSuspended,
      suspensionReason: user.suspensionReason,
    };
  }

  /**
   * Find complete user context including all platform roles, vendor memberships,
   * branch scopes, and effective permissions from trusted database records.
   * Consolidates into a single parameterized PostgreSQL CTE query when $queryRaw
   * is available, falling back to Prisma ORM queries for mock unit-test clients.
   * 
   * @param {string} userId
   * @returns {Promise<Object|null>}
   */
  async findUserWithRolesAndPermissions(userId) {
    if (!userId) return null;

    // Real PrismaClient instances expose $connect and execute the 1-query CTE against PostgreSQL.
    // Partial test doubles often stub $queryRaw solely for spatial/vector SQL alongside prisma.user ORM mocks.
    const canUseConsolidatedRaw =
      typeof this.prisma?.$queryRaw === 'function' &&
      (typeof this.prisma?.$connect === 'function' || typeof this.prisma?.user?.findUnique !== 'function');

    if (canUseConsolidatedRaw) {
      const lookupId = String(userId);
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(lookupId);

      const rows = isUuid
        ? await this.prisma.$queryRaw`
            WITH resolved_user AS (
              SELECT u.* FROM "public"."users" u WHERE u.id = ${lookupId}::uuid
              UNION ALL
              SELECT u.* FROM "public"."auth_identities" ai
              JOIN "public"."users" u ON u.id = ai.user_id
              WHERE ai.provider_subject = ${lookupId}
                AND NOT EXISTS (SELECT 1 FROM "public"."users" WHERE id = ${lookupId}::uuid)
              LIMIT 1
            )
            SELECT
              ru.id,
              ru.phone_number AS "phoneNumber",
              ru.phone_verified_at AS "phoneVerifiedAt",
              ru.email,
              ru.email_verified_at AS "emailVerifiedAt",
              ru.display_name AS "displayName",
              ru.avatar_media_id AS "avatarMediaId",
              ru.is_active AS "isActive",
              ru.is_suspended AS "isSuspended",
              ru.suspension_reason AS "suspensionReason",
              ru.last_login_at AS "lastLoginAt",
              ru.created_at AS "createdAt",
              ru.updated_at AS "updatedAt",
              CASE
                WHEN up.id IS NULL THEN NULL
                ELSE jsonb_build_object(
                  'id', up.id,
                  'userId', up.user_id,
                  'preferredLanguage', up.preferred_language,
                  'marketingOptIn', up.marketing_opt_in,
                  'notificationEmail', up.notification_email,
                  'notificationSms', up.notification_sms,
                  'notificationPush', up.notification_push,
                  'isPrivate', up.is_private,
                  'metadata', up.metadata,
                  'createdAt', up.created_at,
                  'updatedAt', up.updated_at
                )
              END AS "userProfile",
              CASE
                WHEN am.id IS NULL THEN NULL
                ELSE jsonb_build_object(
                  'id', am.id,
                  'vendorId', am.vendor_id,
                  'uploadedByUserId', am.uploaded_by_user_id,
                  's3Bucket', am.s3_bucket,
                  's3Key', am.s3_key,
                  'originalFileName', am.original_file_name,
                  'mimeType', am.mime_type,
                  'fileSizeBytes', am.file_size_bytes,
                  'contentSha256', am.content_sha256,
                  'perceptualHash', am.perceptual_hash,
                  'width', am.width,
                  'height', am.height,
                  'moderationStatus', am.moderation_status,
                  'moderationNotes', am.moderation_notes,
                  'createdAt', am.created_at,
                  'updatedAt', am.updated_at
                )
              END AS "avatarMedia",
              COALESCE((
                SELECT jsonb_agg(
                  jsonb_build_object(
                    'id', upr.id,
                    'userId', upr.user_id,
                    'roleId', upr.role_id,
                    'districtJurisdictionCode', upr.district_jurisdiction_code,
                    'grantedByUserId', upr.granted_by_user_id,
                    'createdAt', upr.created_at,
                    'district', CASE
                      WHEN pd.id IS NULL THEN NULL
                      ELSE jsonb_build_object(
                        'id', pd.id,
                        'districtCode', pd.district_code,
                        'name', pd.name,
                        'state', pd.state,
                        'countryCode', pd.country_code,
                        'isActive', pd.is_active
                      )
                    END,
                    'role', jsonb_build_object(
                      'id', pr.id,
                      'roleCode', pr.role_code,
                      'name', pr.name,
                      'isActive', pr.is_active,
                      'permissions', COALESCE((
                        SELECT jsonb_agg(
                          jsonb_build_object(
                            'roleId', prp.role_id,
                            'permissionId', prp.permission_id,
                            'permission', jsonb_build_object(
                              'id', p.id,
                              'permissionKey', p.permission_key,
                              'isActive', p.is_active
                            )
                          )
                        )
                        FROM "public"."platform_role_permissions" prp
                        JOIN "public"."permissions" p ON p.id = prp.permission_id
                        WHERE prp.role_id = pr.id
                      ), '[]'::jsonb)
                    )
                  )
                )
                FROM "public"."user_platform_roles" upr
                JOIN "public"."platform_roles" pr ON pr.id = upr.role_id
                LEFT JOIN "public"."platform_districts" pd ON pd.district_code = upr.district_jurisdiction_code
                WHERE upr.user_id = ru.id
              ), '[]'::jsonb) AS platform_roles_json,
              COALESCE((
                SELECT jsonb_agg(
                  jsonb_build_object(
                    'id', vm.id,
                    'userId', vm.user_id,
                    'vendorId', vm.vendor_id,
                    'vendorRoleId', vm.vendor_role_id,
                    'status', vm.status,
                    'isAllBranches', vm.is_all_branches,
                    'vendor', jsonb_build_object(
                      'id', v.id,
                      'slug', v.slug,
                      'tradeName', v.trade_name,
                      'legalName', v.legal_name,
                      'businessType', v.business_type,
                      'status', v.status,
                      'verificationStatus', v.verification_status,
                      'isVerified', v.is_verified
                    ),
                    'vendorRole', jsonb_build_object(
                      'id', vr.id,
                      'roleCode', vr.role_code,
                      'name', vr.name,
                      'isOwnerRole', vr.is_owner_role,
                      'isActive', vr.is_active,
                      'permissions', COALESCE((
                        SELECT jsonb_agg(
                          jsonb_build_object(
                            'vendorRoleId', vrp.vendor_role_id,
                            'permissionId', vrp.permission_id,
                            'permission', jsonb_build_object(
                              'id', vp.id,
                              'permissionKey', vp.permission_key,
                              'isActive', vp.is_active
                            )
                          )
                        )
                        FROM "public"."vendor_role_permissions" vrp
                        JOIN "public"."permissions" vp ON vp.id = vrp.permission_id
                        WHERE vrp.vendor_role_id = vr.id
                      ), '[]'::jsonb)
                    ),
                    'branchScopes', COALESCE((
                      SELECT jsonb_agg(
                        jsonb_build_object(
                          'id', vmbs.id,
                          'membershipId', vmbs.membership_id,
                          'branchId', vmbs.branch_id,
                          'isActive', vmbs.is_active
                        )
                      )
                      FROM "public"."vendor_member_branch_scopes" vmbs
                      WHERE vmbs.membership_id = vm.id AND vmbs.is_active = true
                    ), '[]'::jsonb)
                  )
                )
                FROM "public"."vendor_memberships" vm
                JOIN "public"."vendors" v ON v.id = vm.vendor_id
                JOIN "public"."vendor_roles" vr ON vr.id = vm.vendor_role_id
                WHERE vm.user_id = ru.id AND vm.status = 'ACTIVE'
              ), '[]'::jsonb) AS vendor_memberships_json
            FROM resolved_user ru
            LEFT JOIN "public"."user_profiles" up ON up.user_id = ru.id
            LEFT JOIN "public"."media_assets" am ON am.id = ru.avatar_media_id
          `
        : await this.prisma.$queryRaw`
            WITH resolved_user AS (
              SELECT u.* FROM "public"."auth_identities" ai
              JOIN "public"."users" u ON u.id = ai.user_id
              WHERE ai.provider_subject = ${lookupId}
              LIMIT 1
            )
            SELECT
              ru.id,
              ru.phone_number AS "phoneNumber",
              ru.phone_verified_at AS "phoneVerifiedAt",
              ru.email,
              ru.email_verified_at AS "emailVerifiedAt",
              ru.display_name AS "displayName",
              ru.avatar_media_id AS "avatarMediaId",
              ru.is_active AS "isActive",
              ru.is_suspended AS "isSuspended",
              ru.suspension_reason AS "suspensionReason",
              ru.last_login_at AS "lastLoginAt",
              ru.created_at AS "createdAt",
              ru.updated_at AS "updatedAt",
              CASE
                WHEN up.id IS NULL THEN NULL
                ELSE jsonb_build_object(
                  'id', up.id,
                  'userId', up.user_id,
                  'preferredLanguage', up.preferred_language,
                  'marketingOptIn', up.marketing_opt_in,
                  'notificationEmail', up.notification_email,
                  'notificationSms', up.notification_sms,
                  'notificationPush', up.notification_push,
                  'isPrivate', up.is_private,
                  'metadata', up.metadata,
                  'createdAt', up.created_at,
                  'updatedAt', up.updated_at
                )
              END AS "userProfile",
              CASE
                WHEN am.id IS NULL THEN NULL
                ELSE jsonb_build_object(
                  'id', am.id,
                  'vendorId', am.vendor_id,
                  'uploadedByUserId', am.uploaded_by_user_id,
                  's3Bucket', am.s3_bucket,
                  's3Key', am.s3_key,
                  'originalFileName', am.original_file_name,
                  'mimeType', am.mime_type,
                  'fileSizeBytes', am.file_size_bytes,
                  'contentSha256', am.content_sha256,
                  'perceptualHash', am.perceptual_hash,
                  'width', am.width,
                  'height', am.height,
                  'moderationStatus', am.moderation_status,
                  'moderationNotes', am.moderation_notes,
                  'createdAt', am.created_at,
                  'updatedAt', am.updated_at
                )
              END AS "avatarMedia",
              COALESCE((
                SELECT jsonb_agg(
                  jsonb_build_object(
                    'id', upr.id,
                    'userId', upr.user_id,
                    'roleId', upr.role_id,
                    'districtJurisdictionCode', upr.district_jurisdiction_code,
                    'grantedByUserId', upr.granted_by_user_id,
                    'createdAt', upr.created_at,
                    'district', CASE
                      WHEN pd.id IS NULL THEN NULL
                      ELSE jsonb_build_object(
                        'id', pd.id,
                        'districtCode', pd.district_code,
                        'name', pd.name,
                        'state', pd.state,
                        'countryCode', pd.country_code,
                        'isActive', pd.is_active
                      )
                    END,
                    'role', jsonb_build_object(
                      'id', pr.id,
                      'roleCode', pr.role_code,
                      'name', pr.name,
                      'isActive', pr.is_active,
                      'permissions', COALESCE((
                        SELECT jsonb_agg(
                          jsonb_build_object(
                            'roleId', prp.role_id,
                            'permissionId', prp.permission_id,
                            'permission', jsonb_build_object(
                              'id', p.id,
                              'permissionKey', p.permission_key,
                              'isActive', p.is_active
                            )
                          )
                        )
                        FROM "public"."platform_role_permissions" prp
                        JOIN "public"."permissions" p ON p.id = prp.permission_id
                        WHERE prp.role_id = pr.id
                      ), '[]'::jsonb)
                    )
                  )
                )
                FROM "public"."user_platform_roles" upr
                JOIN "public"."platform_roles" pr ON pr.id = upr.role_id
                LEFT JOIN "public"."platform_districts" pd ON pd.district_code = upr.district_jurisdiction_code
                WHERE upr.user_id = ru.id
              ), '[]'::jsonb) AS platform_roles_json,
              COALESCE((
                SELECT jsonb_agg(
                  jsonb_build_object(
                    'id', vm.id,
                    'userId', vm.user_id,
                    'vendorId', vm.vendor_id,
                    'vendorRoleId', vm.vendor_role_id,
                    'status', vm.status,
                    'isAllBranches', vm.is_all_branches,
                    'vendor', jsonb_build_object(
                      'id', v.id,
                      'slug', v.slug,
                      'tradeName', v.trade_name,
                      'legalName', v.legal_name,
                      'businessType', v.business_type,
                      'status', v.status,
                      'verificationStatus', v.verification_status,
                      'isVerified', v.is_verified
                    ),
                    'vendorRole', jsonb_build_object(
                      'id', vr.id,
                      'roleCode', vr.role_code,
                      'name', vr.name,
                      'isOwnerRole', vr.is_owner_role,
                      'isActive', vr.is_active,
                      'permissions', COALESCE((
                        SELECT jsonb_agg(
                          jsonb_build_object(
                            'vendorRoleId', vrp.vendor_role_id,
                            'permissionId', vrp.permission_id,
                            'permission', jsonb_build_object(
                              'id', vp.id,
                              'permissionKey', vp.permission_key,
                              'isActive', vp.is_active
                            )
                          )
                        )
                        FROM "public"."vendor_role_permissions" vrp
                        JOIN "public"."permissions" vp ON vp.id = vrp.permission_id
                        WHERE vrp.vendor_role_id = vr.id
                      ), '[]'::jsonb)
                    ),
                    'branchScopes', COALESCE((
                      SELECT jsonb_agg(
                        jsonb_build_object(
                          'id', vmbs.id,
                          'membershipId', vmbs.membership_id,
                          'branchId', vmbs.branch_id,
                          'isActive', vmbs.is_active
                        )
                      )
                      FROM "public"."vendor_member_branch_scopes" vmbs
                      WHERE vmbs.membership_id = vm.id AND vmbs.is_active = true
                    ), '[]'::jsonb)
                  )
                )
                FROM "public"."vendor_memberships" vm
                JOIN "public"."vendors" v ON v.id = vm.vendor_id
                JOIN "public"."vendor_roles" vr ON vr.id = vm.vendor_role_id
                WHERE vm.user_id = ru.id AND vm.status = 'ACTIVE'
              ), '[]'::jsonb) AS vendor_memberships_json
            FROM resolved_user ru
            LEFT JOIN "public"."user_profiles" up ON up.user_id = ru.id
            LEFT JOIN "public"."media_assets" am ON am.id = ru.avatar_media_id
          `;

      const row = Array.isArray(rows) ? rows[0] : null;
      if (!row) return null;

      const parseJsonField = (val, fallback) => {
        if (val == null) return fallback;
        if (typeof val === 'string') {
          try {
            return JSON.parse(val);
          } catch {
            return fallback;
          }
        }
        return val;
      };

      const rawUser = {
        id: row.id,
        phoneNumber: row.phoneNumber ?? null,
        phoneVerifiedAt: row.phoneVerifiedAt ?? null,
        email: row.email ?? null,
        emailVerifiedAt: row.emailVerifiedAt ?? null,
        displayName: row.displayName ?? null,
        avatarMediaId: row.avatarMediaId ?? null,
        isActive: row.isActive,
        isSuspended: row.isSuspended,
        suspensionReason: row.suspensionReason ?? null,
        lastLoginAt: row.lastLoginAt ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        userProfile: parseJsonField(row.userProfile, null),
        avatarMedia: parseJsonField(row.avatarMedia, null),
        platformRoles: parseJsonField(row.platform_roles_json, []),
        vendorMemberships: parseJsonField(row.vendor_memberships_json, []),
      };

      return this._compileUserContext(rawUser);
    }

    const includeRules = {
      userProfile: true,
      avatarMedia: true,
      platformRoles: {
        include: {
          role: {
            include: {
              permissions: {
                include: {
                  permission: true,
                },
              },
            },
          },
          district: true,
        },
      },
      vendorMemberships: {
        where: {
          status: 'ACTIVE',
        },
        include: {
          vendor: {
            include: {
              verticalCapabilities: {
                where: { status: 'ACTIVE' },
                select: { vertical: true, status: true },
              },
            },
          },
          vendorRole: {
            include: {
              permissions: {
                include: {
                  permission: true,
                },
              },
            },
          },
          branchScopes: {
            where: {
              isActive: true,
            },
            include: {
              branch: true,
            },
          },
        },
      },
    };

    let user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: includeRules,
    });

    if (!user && this.prisma.authIdentity) {
      const identity = await this.prisma.authIdentity.findFirst({
        where: { providerSubject: userId },
        select: { userId: true },
      }).catch(() => null);

      if (identity?.userId) {
        user = await this.prisma.user.findUnique({
          where: { id: identity.userId },
          include: includeRules,
        });
      }
    }

    return this._compileUserContext(user);
  }

  /**
   * Idempotently bootstrap or link a canonical internal user from Supabase Auth
   * 
   * @param {Object} params
   * @param {string} params.authId - Supabase Auth user UUID
   * @param {string} [params.email]
   * @param {string} [params.phoneNumber]
   * @param {string} [params.displayName]
   * @param {string} [params.provider='email']
   * @returns {Promise<Object>} The canonical User record
   */
  /**
   * Internal transactional execution for user bootstrap.
   * If a unique constraint fails, PostgreSQL aborts the transaction cleanly.
   * Reconciliation happens via the outer retry loop in bootstrapUserFromAuth.
   * 
   * @private
   */
  async _executeBootstrapTransaction(tx, {
    authId,
    normalizedEmail,
    normalizedPhone,
    displayName,
    provider,
    isEmailVerified,
    isPhoneVerified,
  }) {
    // 1. Check if user already exists:
    // Priority A: Direct primary key match on authId (standard path)
    let existingUser = await tx.user.findUnique({
      where: { id: authId },
    });

    // Priority A.1: If authId matches a deactivated merged duplicate user, follow AuthIdentity to canonical User
    if (existingUser && !existingUser.isActive && tx.authIdentity) {
      const linked = await tx.authIdentity.findFirst({
        where: { provider, providerSubject: authId },
        select: { userId: true },
      });
      if (linked?.userId && linked.userId !== existingUser.id) {
        const canonical = await tx.user.findUnique({ where: { id: linked.userId } });
        if (canonical) existingUser = canonical;
      }
    }

    // Priority B: Check if auth_identities maps this providerSubject to a user
    if (!existingUser && tx.authIdentity) {
      const identity = await tx.authIdentity.findFirst({
        where: { provider, providerSubject: authId },
        select: { userId: true },
      });

      if (identity?.userId) {
        existingUser = await tx.user.findUnique({
          where: { id: identity.userId },
        });
      }
    }

    // Priority C: Check by SERVER-VERIFIED email address
    // Strict invariant: Only link to an existing account if email is verified by identity provider/server
    if (!existingUser && normalizedEmail) {
      if (isEmailVerified) {
        existingUser = await tx.user.findUnique({
          where: { email: normalizedEmail },
        });
      } else {
        // If an account already exists with this email but the incoming login has unverified email,
        // safe account linking cannot be performed. Fail closed with unique constraint collision.
        const userWithEmail = await tx.user.findUnique({
          where: { email: normalizedEmail },
        });
        if (userWithEmail) {
          const err = new Error('Unique constraint failed on field: email');
          err.code = 'P2002';
          err.meta = { target: ['email'] };
          throw err;
        }
      }
    }

    // Priority D: Check by SERVER-VERIFIED phone number
    if (!existingUser && normalizedPhone && isPhoneVerified) {
      existingUser = await tx.user.findUnique({
        where: { phoneNumber: normalizedPhone },
      });
    }

    if (!existingUser) {
      // Create the user with the exact Supabase Auth UUID as primary key
      existingUser = await tx.user.create({
        data: {
          id: authId,
          email: normalizedEmail,
          emailVerifiedAt: normalizedEmail && isEmailVerified ? new Date() : null,
          phoneNumber: normalizedPhone,
          phoneVerifiedAt: normalizedPhone && isPhoneVerified ? new Date() : null,
          displayName: displayName || (normalizedEmail ? normalizedEmail.split('@')[0] : 'User'),
          isActive: true,
          isSuspended: false,
          lastLoginAt: new Date(),
        },
      });

      if (tx.userProfile) {
        await tx.userProfile.create({
          data: {
            userId: authId,
            preferredLanguage: 'en',
            notificationEmail: Boolean(normalizedEmail),
            notificationSms: Boolean(normalizedPhone),
          },
        });
      }
    } else {
      // Update last login timestamp and optional missing fields
      const updateData = { lastLoginAt: new Date() };
      if (!existingUser.email && normalizedEmail && isEmailVerified) {
        updateData.email = normalizedEmail;
        updateData.emailVerifiedAt = new Date();
      } else if (existingUser.email && !existingUser.emailVerifiedAt && isEmailVerified) {
        updateData.emailVerifiedAt = new Date();
      }
      if (!existingUser.phoneNumber && normalizedPhone && isPhoneVerified) {
        updateData.phoneNumber = normalizedPhone;
        updateData.phoneVerifiedAt = new Date();
      } else if (existingUser.phoneNumber && !existingUser.phoneVerifiedAt && isPhoneVerified) {
        updateData.phoneVerifiedAt = new Date();
      }
      if (!existingUser.displayName && displayName) {
        updateData.displayName = displayName;
      }

      existingUser = await tx.user.update({
        where: { id: existingUser.id },
        data: updateData,
      });

      // Ensure UserProfile exists
      if (tx.userProfile) {
        const existingProfile = await tx.userProfile.findUnique({
          where: { userId: existingUser.id },
        });
        if (!existingProfile) {
          await tx.userProfile.create({
            data: {
              userId: existingUser.id,
              preferredLanguage: 'en',
              notificationEmail: Boolean(existingUser.email || normalizedEmail),
              notificationSms: Boolean(existingUser.phoneNumber || normalizedPhone),
            },
          });
        }
      }
    }

    // Ensure AuthIdentity mapping exists idempotently
    if (tx.authIdentity) {
      const existingIdentity = await tx.authIdentity.findFirst({
        where: {
          provider,
          providerSubject: authId,
        },
      });

      if (!existingIdentity) {
        await tx.authIdentity.create({
          data: {
            userId: existingUser.id,
            provider,
            providerSubject: authId,
            providerEmail: normalizedEmail,
            lastAuthenticatedAt: new Date(),
          },
        });
      } else {
        await tx.authIdentity.update({
          where: { id: existingIdentity.id },
          data: {
            userId: existingUser.id,
            lastAuthenticatedAt: new Date(),
            providerEmail: normalizedEmail || existingIdentity.providerEmail,
          },
        });
      }
    }

    return existingUser;
  }

  /**
   * Idempotently bootstrap or link a canonical internal user from Supabase Auth
   * 
   * @param {Object} params
   * @param {string} params.authId - Supabase Auth user UUID
   * @param {string} [params.email]
   * @param {string} [params.phoneNumber]
   * @param {string} [params.displayName]
   * @param {string} [params.provider='email']
   * @param {boolean} [params.isEmailVerified=false] - Cryptographically verified by Supabase/provider
   * @param {boolean} [params.isPhoneVerified=false] - Cryptographically verified by Supabase/provider
   * @returns {Promise<Object>} The canonical User record
   */
  async bootstrapUserFromAuth({
    authId,
    email = null,
    phoneNumber = null,
    displayName = null,
    provider = 'email',
    isEmailVerified = false,
    isPhoneVerified = false,
  }) {
    if (!authId) {
      throw new AppError('authId is required for user bootstrap', 400, ErrorCodes.BAD_REQUEST);
    }

    const normalizedEmail = email ? email.trim().toLowerCase() : null;
    const normalizedPhone = phoneNumber ? phoneNumber.trim() : null;

    const params = {
      authId,
      normalizedEmail,
      normalizedPhone,
      displayName,
      provider,
      isEmailVerified,
      isPhoneVerified,
    };

    // Retry loop with clean transaction boundaries:
    // If a concurrent transaction commits a unique constraint in between our check and create,
    // the failed transaction rolls back cleanly in PostgreSQL.
    // We then retry in a fresh transaction, where the lookup will find the committed record.
    const maxAttempts = 3;
    let lastError = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await this.prisma.$transaction(
          async (tx) => {
            return this._executeBootstrapTransaction(tx, params);
          },
          { maxWait: 5000 }
        );
      } catch (err) {
        lastError = err;
        const isConflict =
          err.code === 'P2002' ||
          (err.message && err.message.includes('unique constraint')) ||
          (err.message && err.message.includes('deadlock detected')) ||
          (err.message && err.message.includes('could not serialize access'));

        if (isConflict && attempt < maxAttempts) {
          // Jittered backoff between attempts to allow the competing transaction to commit
          const backoffMs = attempt * 15 + Math.floor(Math.random() * 20);
          await new Promise((resolve) => setTimeout(resolve, backoffMs));
          continue;
        }

        throw err;
      }
    }

    throw lastError;
  }

  /**
   * Update user last login timestamp
   * 
   * @param {string} userId
   * @returns {Promise<Object>}
   */
  async updateLastLogin(userId) {
    if (!userId) return null;
    return this.prisma.user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
    });
  }

  /**
   * Suspend or unsuspend an internal user
   * 
   * @param {string} userId
   * @param {boolean} isSuspended
   * @param {string} [suspensionReason]
   * @returns {Promise<Object>}
   */
  async setUserSuspension(userId, isSuspended, suspensionReason = null) {
    if (!userId) return null;
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        isSuspended,
        suspensionReason: isSuspended ? suspensionReason : null,
      },
    });
  }

  // -------------------------------------------------------------------------
  // 2. OTP CHALLENGE MANAGEMENT
  // -------------------------------------------------------------------------

  /**
   * Hash a plaintext OTP using HMAC-SHA256 with server-side pepper.
   * Plaintext OTPs are NEVER stored in the database.
   * 
   * @param {string} plaintextOtp
   * @returns {string}
   */
  hashOtp(plaintextOtp) {
    const pepper = process.env.OTP_SECRET_PEPPER || 'onekeep_secure_pepper_default';
    return crypto.createHmac('sha256', pepper).update(plaintextOtp).digest('hex');
  }

  /**
   * Issue a new OTP challenge with attempt limits and expiration timestamp.
   * 
   * @param {Object} params
   * @param {string} params.phoneNumber
   * @param {string} params.plaintextOtp
   * @param {string} [params.purpose='LOGIN']
   * @param {number} [params.ttlMinutes=5]
   * @param {string} [params.ipAddress]
   * @param {string} [params.userAgent]
   */
  async createOtpChallenge({
    phoneNumber,
    plaintextOtp,
    purpose = 'LOGIN',
    ttlMinutes = 5,
    ipAddress = null,
    userAgent = null,
    userId = null,
  }) {
    const otpCodeHash = this.hashOtp(plaintextOtp);
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

    return this.prisma.otpChallenge.create({
      data: {
        phoneNumber,
        otpCodeHash,
        purpose,
        attemptCount: 0,
        maxAttempts: 5,
        expiresAt,
        ipAddress,
        userAgent,
        ...(userId ? { userId } : {}),
      },
    });
  }

  /**
   * Verify an entered OTP against active unexpired challenges.
   * Increments attempt_count; marks consumed upon match.
   * 
   * @param {Object} params
   * @param {string} params.phoneNumber
   * @param {string} params.plaintextOtp
   * @param {string} [params.purpose='LOGIN']
   * @returns {Promise<{verified: boolean, error?: string}>}
   */
  async verifyOtp({ phoneNumber, plaintextOtp, purpose = 'LOGIN' }) {
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: {
        phoneNumber,
        purpose,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!challenge) {
      return { verified: false, error: 'CHALLENGE_EXPIRED_OR_NOT_FOUND' };
    }

    if (challenge.attemptCount >= challenge.maxAttempts) {
      return { verified: false, error: 'MAX_ATTEMPTS_EXCEEDED' };
    }

    const calculatedHash = this.hashOtp(plaintextOtp);
    const isMatch = crypto.timingSafeEqual(
      Buffer.from(calculatedHash, 'hex'),
      Buffer.from(challenge.otpCodeHash, 'hex')
    );

    if (!isMatch) {
      if (typeof this.prisma.otpChallenge.updateMany === 'function') {
        const inc = await this.prisma.otpChallenge.updateMany({
          where: {
            id: challenge.id,
            consumedAt: null,
            attemptCount: { lt: challenge.maxAttempts },
          },
          data: { attemptCount: { increment: 1 } },
        });
        if (inc.count === 0) {
          return { verified: false, error: 'MAX_ATTEMPTS_EXCEEDED' };
        }
      } else {
        await this.prisma.otpChallenge.update({
          where: { id: challenge.id },
          data: { attemptCount: challenge.attemptCount + 1 },
        });
      }
      return { verified: false, error: 'INVALID_OTP' };
    }

    // Atomically claim/consume challenge (single-use CAS under concurrency)
    if (typeof this.prisma.otpChallenge.updateMany === 'function') {
      const claimed = await this.prisma.otpChallenge.updateMany({
        where: {
          id: challenge.id,
          otpCodeHash: calculatedHash,
          consumedAt: null,
          expiresAt: { gt: new Date() },
          attemptCount: { lt: challenge.maxAttempts },
        },
        data: { consumedAt: new Date() },
      });
      if (claimed.count !== 1) {
        return { verified: false, error: 'CHALLENGE_ALREADY_CONSUMED_OR_EXPIRED' };
      }
    } else {
      await this.prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { consumedAt: new Date() },
      });
    }

    return { verified: true };
  }

  /**
   * Atomically claim an OTP/recovery challenge with a 30-second lease AND a unique
   * fencing claimToken (UUID). Stale claimants with expired leases cannot finalize,
   * renew, or release a newer claimant's lease.
   */
  async claimOtpChallenge({ phoneNumber, plaintextOtp, purpose = 'PASSWORD_RESET', leaseSeconds = 30 }) {
    const now = new Date();
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: {
        phoneNumber,
        purpose,
        consumedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!challenge) {
      return { claimed: false, error: 'CHALLENGE_EXPIRED_OR_NOT_FOUND' };
    }
    if (
      challenge.resetStatus === 'PROVIDER_UPDATE_IN_PROGRESS' ||
      challenge.resetStatus === 'UNKNOWN_PROVIDER_OUTCOME' ||
      challenge.resetStatus === 'PROVIDER_SUCCEEDED_FINALIZATION_FAILED' ||
      challenge.resetStatus === 'COMPLETED'
    ) {
      return { claimed: false, error: 'CHALLENGE_LOCKED_AFTER_AMBIGUOUS_OR_COMPLETED_OUTCOME' };
    }
    if (challenge.attemptCount >= challenge.maxAttempts) {
      return { claimed: false, error: 'MAX_ATTEMPTS_EXCEEDED' };
    }

    const calculatedHash = this.hashOtp(plaintextOtp);
    const isMatch = crypto.timingSafeEqual(
      Buffer.from(calculatedHash, 'hex'),
      Buffer.from(challenge.otpCodeHash, 'hex')
    );

    if (!isMatch) {
      if (typeof this.prisma.otpChallenge.updateMany === 'function') {
        const inc = await this.prisma.otpChallenge.updateMany({
          where: {
            id: challenge.id,
            consumedAt: null,
            attemptCount: { lt: challenge.maxAttempts },
          },
          data: { attemptCount: { increment: 1 } },
        });
        if (inc.count === 0) {
          return { claimed: false, error: 'MAX_ATTEMPTS_EXCEEDED' };
        }
      } else {
        await this.prisma.otpChallenge.update({
          where: { id: challenge.id },
          data: { attemptCount: challenge.attemptCount + 1 },
        });
      }
      return { claimed: false, error: 'INVALID_OTP' };
    }

    const claimToken = crypto.randomUUID();
    const leaseCutoff = new Date(now.getTime() - leaseSeconds * 1000);
    if (typeof this.prisma.otpChallenge.updateMany === 'function') {
      const claimRes = await this.prisma.otpChallenge.updateMany({
        where: {
          id: challenge.id,
          otpCodeHash: calculatedHash,
          consumedAt: null,
          expiresAt: { gt: now },
          attemptCount: { lt: challenge.maxAttempts },
          resetStatus: {
            notIn: [
              'PROVIDER_UPDATE_IN_PROGRESS',
              'UNKNOWN_PROVIDER_OUTCOME',
              'PROVIDER_SUCCEEDED_FINALIZATION_FAILED',
              'COMPLETED',
            ],
          },
          OR: [{ claimedAt: null }, { claimedAt: { lt: leaseCutoff } }],
        },
        data: { claimedAt: now, claimToken, resetStatus: 'CLAIMED' },
      });
      if (claimRes.count !== 1) {
        return { claimed: false, error: 'CHALLENGE_ALREADY_CLAIMED_OR_CONSUMED' };
      }
    }

    return { claimed: true, challengeId: challenge.id, claimToken };
  }

  async renewOtpChallengeLease(challengeId, claimToken, tx = null) {
    if (!challengeId || !claimToken) return { renewed: false };
    const client = tx || this.prisma;
    if (typeof client.otpChallenge.updateMany === 'function') {
      const res = await client.otpChallenge.updateMany({
        where: { id: challengeId, claimToken, consumedAt: null },
        data: { claimedAt: new Date() },
      });
      return { renewed: res.count === 1 };
    }
    return { renewed: false };
  }

  async beginProviderPasswordUpdate(
    challengeId,
    claimToken,
    { userId = null, providerOperationId = null } = {}
  ) {
    if (!challengeId || !claimToken) return { started: false, conflict: false };
    if (typeof this.prisma.otpChallenge.updateMany === 'function') {
      try {
        const res = await this.prisma.otpChallenge.updateMany({
          where: {
            id: challengeId,
            claimToken,
            consumedAt: null,
            resetStatus: 'CLAIMED',
          },
          data: {
            resetStatus: 'PROVIDER_UPDATE_IN_PROGRESS',
            claimedAt: new Date(),
            ...(userId ? { userId } : {}),
            ...(providerOperationId ? { providerOperationId } : {}),
          },
        });
        return { started: res.count === 1, conflict: false };
      } catch (err) {
        if (
          err?.code === 'P2002' ||
          /otp_challenges_active_user_op_uidx|unique constraint|duplicate key/i.test(String(err?.message || ''))
        ) {
          return { started: false, conflict: true };
        }
        throw err;
      }
    }
    return { started: false, conflict: false };
  }

  async finalizeOtpChallenge(challengeId, claimToken = null, tx = null) {
    if (!challengeId) return { finalized: false };
    const client = tx || this.prisma;
    if (typeof client.otpChallenge.updateMany === 'function') {
      const res = await client.otpChallenge.updateMany({
        where: {
          id: challengeId,
          ...(claimToken ? { claimToken } : {}),
          consumedAt: null,
          resetStatus: { in: ['CLAIMED', 'PROVIDER_UPDATE_IN_PROGRESS'] },
        },
        data: { consumedAt: new Date(), resetStatus: 'COMPLETED' },
      });
      return { finalized: res.count === 1 };
    }
    await client.otpChallenge.update({
      where: { id: challengeId },
      data: { consumedAt: new Date(), resetStatus: 'COMPLETED' },
    });
    return { finalized: true };
  }

  async releaseOtpChallengeClaim(challengeId, claimToken = null, tx = null) {
    if (!challengeId) return { released: false };
    const client = tx || this.prisma;
    if (typeof client.otpChallenge.updateMany === 'function') {
      const res = await client.otpChallenge.updateMany({
        where: {
          id: challengeId,
          ...(claimToken ? { claimToken } : {}),
          consumedAt: null,
        },
        data: { claimedAt: null, claimToken: null, resetStatus: 'PENDING' },
      });
      return { released: res.count === 1 };
    }
    return { released: false };
  }

  async markOtpUnknownOutcome(challengeId, claimToken = null, tx = null) {
    if (!challengeId) return { marked: false };
    const client = tx || this.prisma;
    if (typeof client.otpChallenge.updateMany === 'function') {
      const res = await client.otpChallenge.updateMany({
        where: {
          id: challengeId,
          ...(claimToken ? { claimToken } : {}),
          consumedAt: null,
        },
        data: { consumedAt: new Date(), resetStatus: 'UNKNOWN_PROVIDER_OUTCOME' },
      });
      return { marked: res.count === 1 };
    }
    return { marked: false };
  }

  async markOtpFinalizationFailed(challengeId, claimToken = null, tx = null) {
    if (!challengeId) return { marked: false };
    const client = tx || this.prisma;
    if (typeof client.otpChallenge.updateMany === 'function') {
      const res = await client.otpChallenge.updateMany({
        where: {
          id: challengeId,
          ...(claimToken ? { claimToken } : {}),
        },
        data: {
          consumedAt: new Date(),
          resetStatus: 'PROVIDER_SUCCEEDED_FINALIZATION_FAILED',
        },
      });
      return { marked: res.count === 1 };
    }
    return { marked: false };
  }

  async hasUnresolvedPasswordReset(userId) {
    if (!userId || typeof this.prisma.otpChallenge?.findFirst !== 'function') {
      return null;
    }
    return this.prisma.otpChallenge.findFirst({
      where: {
        userId,
        resetStatus: {
          in: [
            'PROVIDER_UPDATE_IN_PROGRESS',
            'UNKNOWN_PROVIDER_OUTCOME',
            'PROVIDER_SUCCEEDED_FINALIZATION_FAILED',
          ],
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async invalidateSiblingResetChallenges(
    { userId = null, emailDigest = null, excludeChallengeId = null } = {},
    tx = null
  ) {
    const client = tx || this.prisma;
    if (typeof client?.otpChallenge?.updateMany !== 'function') {
      return { invalidated: 0 };
    }
    const now = new Date();
    let invalidated = 0;

    if (emailDigest) {
      const resByKey = await client.otpChallenge.updateMany({
        where: {
          phoneNumber: { in: ['e_' + emailDigest, 'l_' + emailDigest] },
          purpose: { in: ['PASSWORD_RESET', 'PASSWORD_RESET_LINK'] },
          consumedAt: null,
          ...(excludeChallengeId ? { id: { not: excludeChallengeId } } : {}),
        },
        data: { consumedAt: now, resetStatus: 'COMPLETED' },
      });
      invalidated += resByKey?.count || 0;
    }

    if (userId) {
      const resByUser = await client.otpChallenge.updateMany({
        where: {
          userId,
          purpose: { in: ['PASSWORD_RESET', 'PASSWORD_RESET_LINK'] },
          consumedAt: null,
          ...(excludeChallengeId ? { id: { not: excludeChallengeId } } : {}),
        },
        data: { consumedAt: now, resetStatus: 'COMPLETED' },
      });
      invalidated += resByUser?.count || 0;
    }

    return { invalidated };
  }

  async completeFinalizationRecovery(challengeId, { userId = null, emailDigest = null, claimToken = null } = {}, tx = null) {
    if (!challengeId) return { completed: false };
    const run = async (client) => {
      await this.invalidateSiblingResetChallenges(
        { userId, emailDigest, excludeChallengeId: challengeId },
        client
      );
      if (typeof client?.otpChallenge?.updateMany === 'function') {
        const res = await client.otpChallenge.updateMany({
          where: {
            id: challengeId,
            ...(claimToken ? { claimToken } : {}),
            resetStatus: 'PROVIDER_SUCCEEDED_FINALIZATION_FAILED',
          },
          data: { consumedAt: new Date(), resetStatus: 'COMPLETED' },
        });
        return { completed: res.count === 1 };
      }
      return { completed: false };
    };

    if (!tx && this.prisma && typeof this.prisma.$transaction === 'function') {
      return this.prisma.$transaction((txClient) => run(txClient));
    }
    return run(tx || this.prisma);
  }

  // -------------------------------------------------------------------------
  // 3. USER PROFILE MANAGEMENT (PART 3)
  // -------------------------------------------------------------------------

  /**
   * Search public community profiles by displayName or username handle.
   * Never returns private, inactive, suspended, or blocked accounts, and never exposes emails/phones.
   */
  async searchPublicProfiles({ search = '', currentUserId = null, limit = 20, offset = 0 } = {}) {
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
    const safeOffset = Math.max(parseInt(offset, 10) || 0, 0);
    const trimmed = typeof search === 'string' ? search.trim().replace(/^@/, '') : '';

    let excludedUserIds = [];
    if (currentUserId && typeof this.prisma.userBlock?.findMany === 'function') {
      try {
        const blocks = await this.prisma.userBlock.findMany({
          where: {
            OR: [{ blockerUserId: currentUserId }, { blockedUserId: currentUserId }],
          },
          select: { blockerUserId: true, blockedUserId: true },
        });
        excludedUserIds = Array.from(
          new Set(
            (blocks || [])
              .flatMap((b) => [b.blockerUserId, b.blockedUserId])
              .filter((id) => id && id !== currentUserId)
          )
        );
      } catch {
        // Ignore in minimal test mocks
      }
    }

    const where = {
      isActive: true,
      isSuspended: false,
      ...(excludedUserIds.length > 0 ? { id: { notIn: excludedUserIds } } : {}),
      OR: [{ userProfile: null }, { userProfile: { is: { isPrivate: false } } }],
      ...(trimmed
        ? {
            AND: [
              {
                OR: [
                  { displayName: { contains: trimmed, mode: 'insensitive' } },
                  { userProfile: { is: { metadata: { path: ['username'], string_contains: trimmed.toLowerCase() } } } },
                ],
              },
            ],
          }
        : { displayName: { not: null } }),
    };

    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        take: safeLimit,
        skip: safeOffset,
        orderBy: [{ createdAt: 'desc' }],
        select: {
          id: true,
          displayName: true,
          avatarMediaId: true,
          createdAt: true,
          avatarMedia: true,
          userProfile: {
            select: { isPrivate: true, metadata: true },
          },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    const visibleRows = (rows || []).filter((u) => {
      const meta = u.userProfile?.metadata && typeof u.userProfile.metadata === 'object' ? u.userProfile.metadata : {};
      if (u.userProfile?.isPrivate || meta.isPrivate) return false;
      return Boolean((u.displayName && u.displayName.trim()) || meta.username);
    });

    const userIds = visibleRows.map((u) => u.id);
    const followerMap = new Map();
    const postMap = new Map();

    if (userIds.length > 0) {
      if (typeof this.prisma.userFollow?.groupBy === 'function') {
        const fg = await this.prisma.userFollow
          .groupBy({
            by: ['followingUserId'],
            where: { followingUserId: { in: userIds }, status: 'ACCEPTED' },
            _count: { id: true },
          })
          .catch(() => []);
        for (const row of fg || []) {
          followerMap.set(row.followingUserId, row._count?.id || 0);
        }
      }
      if (typeof this.prisma.socialPost?.groupBy === 'function') {
        const pg = await this.prisma.socialPost
          .groupBy({
            by: ['authorUserId'],
            where: {
              authorUserId: { in: userIds },
              deletedAt: null,
              archivedAt: null,
              visibility: { not: 'ARCHIVED' },
              moderationStatus: { not: 'REMOVED' },
            },
            _count: { id: true },
          })
          .catch(() => []);
        for (const row of pg || []) {
          postMap.set(row.authorUserId, row._count?.id || 0);
        }
      }
    }

    const users = visibleRows.map((u) => {
      const meta = u.userProfile?.metadata && typeof u.userProfile.metadata === 'object' ? u.userProfile.metadata : {};
      const displayName = u.displayName || meta.username || 'WYNKIE User';
      return {
        id: u.id,
        displayName,
        fullName: displayName,
        username: meta.username || displayName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'user',
        avatarUrl: meta.avatarUrl || resolveMediaAssetUrl(u.avatarMedia, { preferThumbnail: true }) || null,
        bio: meta.bio || '',
        location: meta.location || '',
        isPrivate: false,
        followersCount: followerMap.get(u.id) || 0,
        postsCount: postMap.get(u.id) || 0,
      };
    });

    return { users, total };
  }

  /**
   * Retrieve public profile details for any user.
   * Strictly separates public display fields from private personal data (email, phone, addresses).
   * 
   * @param {string} userId
   * @param {string|null} [currentUserId]
   * @returns {Promise<Object|null>}
   */
  async getUserPublicProfile(userId, currentUserId = null) {
    if (!userId) return null;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(userId));
    const handle = String(userId).trim().replace(/^@/, '').toLowerCase();

    let user = null;
    if (isUuid) {
      user = await this.prisma.user.findUnique({
        where: { id: userId },
        include: {
          userProfile: true,
          avatarMedia: true,
        },
      });
    } else {
      if (typeof this.prisma.user.findFirst === 'function') {
        user = await this.prisma.user.findFirst({
          where: {
            isActive: true,
            isSuspended: false,
            OR: [
              { userProfile: { is: { metadata: { path: ['username'], equals: handle } } } },
              { displayName: { equals: handle.replace(/_/g, ' '), mode: 'insensitive' } },
              { displayName: { equals: handle, mode: 'insensitive' } },
            ],
          },
          include: {
            userProfile: true,
            avatarMedia: true,
          },
        }).catch(() => null);
      }
      // Fallback for non-UUID unit-test IDs
      if (!user) {
        user = await this.prisma.user.findUnique({
          where: { id: userId },
          include: {
            userProfile: true,
            avatarMedia: true,
          },
        }).catch(() => null);
      }
    }

    if (!user || user.isActive === false || user.isSuspended) {
      return null;
    }

    const isPrivate = Boolean(user.userProfile?.isPrivate || user.userProfile?.metadata?.isPrivate);
    const isOwner = Boolean(currentUserId && currentUserId === user.id);

    let isBlockedByViewer = false;
    let hasBlockedViewer = false;
    if (!isOwner && currentUserId && typeof this.prisma.userBlock?.findFirst === 'function') {
      try {
        const [viewerBlock, targetBlock] = await Promise.all([
          this.prisma.userBlock.findFirst({
            where: { blockerUserId: currentUserId, blockedUserId: user.id },
          }),
          this.prisma.userBlock.findFirst({
            where: { blockerUserId: user.id, blockedUserId: currentUserId },
          }),
        ]);
        isBlockedByViewer = Boolean(viewerBlock);
        hasBlockedViewer = Boolean(targetBlock);
      } catch {
        // Fallback gracefully if mockPrisma does not support userBlock
      }
    }

    if (hasBlockedViewer) {
      return null;
    }

    let followStatus = 'NOT_FOLLOWING';
    let isAcceptedFollower = false;

    if (isOwner) {
      followStatus = 'SELF';
    } else if (currentUserId && this.prisma.userFollow?.findFirst) {
      try {
        const follow = await this.prisma.userFollow.findFirst({
          where: {
            followerUserId: currentUserId,
            followingUserId: user.id,
          },
        });
        if (follow) {
          if (follow.status === 'ACCEPTED') {
            followStatus = 'FOLLOWING';
            isAcceptedFollower = true;
          } else if (follow.status === 'PENDING') {
            followStatus = 'REQUESTED';
          }
        }
      } catch {
        // Fallback gracefully if mockPrisma in unit tests does not support userFollow
      }
    }

    const isLocked = (isPrivate && !isOwner && !isAcceptedFollower) || isBlockedByViewer;

    const postsCount = this.prisma.socialPost?.count
      ? await this.prisma.socialPost.count({
        where: {
          authorUserId: user.id,
          deletedAt: null,
          archivedAt: null,
          visibility: { not: 'ARCHIVED' },
          moderationStatus: { not: 'REMOVED' },
        },
      }).catch(() => 0)
      : 0;

    const followersCount = this.prisma.userFollow?.count
      ? await this.prisma.userFollow.count({ where: { followingUserId: user.id, status: 'ACCEPTED' } }).catch(() => 0)
      : 0;

    const followingCount = this.prisma.userFollow?.count
      ? await this.prisma.userFollow.count({ where: { followerUserId: user.id, status: 'ACCEPTED' } }).catch(() => 0)
      : 0;

    const meta = (user.userProfile?.metadata && typeof user.userProfile.metadata === 'object')
      ? user.userProfile.metadata
      : {};

    let managedVendor = null;
    if (this.prisma.vendorMembership?.findFirst) {
      try {
        const membership = await this.prisma.vendorMembership.findFirst({
          where: {
            userId: user.id,
            status: 'ACTIVE',
            vendor: {
              status: 'ACTIVE',
              OR: [
                { isVerified: true },
                { verificationStatus: { in: ['VERIFIED', 'APPROVED'] } },
              ],
            },
          },
          select: {
            vendor: {
              select: { id: true, slug: true, tradeName: true },
            },
          },
        });
        managedVendor = membership?.vendor || null;
      } catch {
        // Fallback gracefully if mockPrisma in unit tests does not support vendorMembership
      }
    }

    return {
      id: user.id,
      displayName: user.displayName || 'WYNKIE User',
      username: meta.username || user.displayName?.toLowerCase().replace(/\s+/g, '_') || 'user',
      avatarMediaId: user.avatarMediaId,
      avatarUrl: meta.avatarUrl || resolveMediaAssetUrl(user.avatarMedia, { preferThumbnail: true }) || null,
      bio: meta.bio || '',
      location: meta.location || '',
      memberSince: user.createdAt,
      isPrivate,
      isLocked,
      isBlockedByViewer,
      followStatus,
      managedVendorId: managedVendor?.id || null,
      managedVendorSlug: managedVendor?.slug || null,
      managedVendorName: managedVendor?.tradeName || null,
      counts: {
        posts: postsCount,
        followers: followersCount,
        following: followingCount,
      },
      postsCount,
      followersCount,
      followingCount,
    };
  }

  /**
   * Update account privacy setting (Public vs Private)
   * 
   * @param {string} userId
   * @param {Object} options
   * @param {boolean} options.isPrivate
   * @returns {Promise<Object>}
   */
  async updateUserPrivacy(userId, { isPrivate }) {
    if (!userId) {
      throw new AppError('User ID required', 400, ErrorCodes.BAD_REQUEST);
    }
    const priv = Boolean(isPrivate);
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.userProfile.findUnique({ where: { userId } }).catch(() => null);
      const currentMeta = (existing?.metadata && typeof existing.metadata === 'object') ? existing.metadata : {};
      return tx.userProfile.upsert({
        where: { userId },
        create: {
          userId,
          isPrivate: priv,
          metadata: { ...currentMeta, isPrivate: priv },
        },
        update: {
          isPrivate: priv,
          metadata: { ...currentMeta, isPrivate: priv },
        },
      });
    });
  }

  /**
   * Retrieve full private profile for the authenticated account owner
   * 
   * @param {string} userId
   * @returns {Promise<Object>}
   */
  async getUserPrivateProfile(userId) {
    if (!userId) {
      throw new AppError('User ID required', 400, ErrorCodes.BAD_REQUEST);
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        userProfile: true,
        avatarMedia: true,
        userAddresses: {
          where: { isActive: true },
          orderBy: [{ isDefaultDelivery: 'desc' }, { createdAt: 'desc' }],
        },
        platformRoles: {
          include: {
            role: true,
            district: true,
          },
        },
        vendorMemberships: {
          include: {
            vendor: true,
            vendorRole: true,
            branchScopes: {
              where: { isActive: true },
              include: { branch: true },
            },
          },
        },
      },
    });

    if (!user) {
      throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    }

    const profileMeta = this._extractProfileMeta(user);
    return {
      ...user,
      ...profileMeta,
    };
  }

  /**
   * Update permitted personal profile information
   * 
   * @param {string} userId
   * @param {Object} data
   * @param {string} [data.displayName]
   * @param {string} [data.fullName]
   * @param {string} [data.username]
   * @param {string} [data.bio]
   * @param {string} [data.location]
   * @param {string|null} [data.avatarMediaId]
   * @param {string} [data.preferredLanguage]
   * @param {boolean} [data.marketingOptIn]
   * @param {boolean} [data.notificationEmail]
   * @param {boolean} [data.notificationSms]
   * @param {boolean} [data.notificationPush]
   * @param {boolean} [data.hideWynksProductSuggestions]
   * @param {boolean} [data.isPrivate]
   * @param {Object} [data.metadata]
   * @returns {Promise<Object>}
   */
  async updateUserProfile(userId, data = {}) {
    if (!userId) {
      throw new AppError('User ID required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      const existingProfile = typeof tx.userProfile?.findUnique === 'function'
        ? await tx.userProfile.findUnique({ where: { userId } }).catch(() => null)
        : null;
      const existingMeta = (existingProfile?.metadata && typeof existingProfile.metadata === 'object')
        ? { ...existingProfile.metadata }
        : {};

      const userUpdate = {};
      const resolvedDisplayName = data.displayName !== undefined ? data.displayName : data.fullName;
      if (resolvedDisplayName !== undefined) {
        const cleaned = resolvedDisplayName ? String(resolvedDisplayName).trim().slice(0, 100) : null;
        if (cleaned !== null && cleaned.length === 0) {
          throw new AppError('Display name cannot be blank', 422, ErrorCodes.VALIDATION_ERROR);
        }
        userUpdate.displayName = cleaned;
        existingMeta.fullName = cleaned;
      }

      if (data.username !== undefined) {
        const rawHandle = String(data.username || '').trim().replace(/^@+/, '').toLowerCase();
        if (rawHandle) {
          if (!/^[a-z0-9_.]{3,30}$/.test(rawHandle)) {
            throw new AppError(
              'Username must be 3-30 lowercase characters using letters, numbers, dots, or underscores.',
              422,
              ErrorCodes.VALIDATION_ERROR
            );
          }
          if (typeof tx.userProfile?.findFirst === 'function') {
            const conflicting = await tx.userProfile.findFirst({
              where: {
                userId: { not: userId },
                metadata: { path: ['username'], equals: rawHandle },
              },
              select: { userId: true },
            }).catch(() => null);
            if (conflicting) {
              throw new AppError('This username is already taken. Please choose another.', 409, ErrorCodes.CONFLICT);
            }
          }
          existingMeta.username = rawHandle;
        }
      }

      if (data.bio !== undefined) {
        existingMeta.bio = data.bio === null ? '' : String(data.bio).trim().slice(0, 300);
      }

      if (data.location !== undefined) {
        existingMeta.location = data.location === null ? '' : String(data.location).trim().slice(0, 120);
      }

      if (data.hideWynksProductSuggestions !== undefined) {
        existingMeta.hideWynksProductSuggestions = Boolean(data.hideWynksProductSuggestions);
      }

      if (data.avatarMediaId !== undefined) {
        if (data.avatarMediaId === null || data.avatarMediaId === '') {
          userUpdate.avatarMediaId = null;
          existingMeta.avatarUrl = null;
        } else {
          if (typeof tx.mediaAsset?.findFirst === 'function') {
            const mediaAsset = await tx.mediaAsset.findFirst({
              where: {
                id: data.avatarMediaId,
                deletedAt: null,
              },
            }).catch(() => null);
            if (!mediaAsset) {
              throw new AppError('Uploaded avatar media asset not found', 404, ErrorCodes.NOT_FOUND);
            }
            if (mediaAsset.uploadedByUserId && mediaAsset.uploadedByUserId !== userId) {
              throw new AppError('You do not own this media asset', 403, ErrorCodes.FORBIDDEN);
            }
            existingMeta.avatarUrl = resolveMediaAssetUrl(mediaAsset, { preferThumbnail: true }) || existingMeta.avatarUrl || null;
          }
          userUpdate.avatarMediaId = data.avatarMediaId;
        }
      }

      if (Object.keys(userUpdate).length > 0) {
        await tx.user.update({
          where: { id: userId },
          data: userUpdate,
        });
      }

      if (data.metadata !== undefined && typeof data.metadata === 'object' && data.metadata !== null) {
        Object.assign(existingMeta, data.metadata);
      }

      const profileUpdate = {};
      if (data.preferredLanguage !== undefined) {
        profileUpdate.preferredLanguage = String(data.preferredLanguage).trim().slice(0, 10) || 'en';
      }
      if (data.marketingOptIn !== undefined) {
        profileUpdate.marketingOptIn = Boolean(data.marketingOptIn);
      }
      if (data.notificationEmail !== undefined) {
        profileUpdate.notificationEmail = Boolean(data.notificationEmail);
      }
      if (data.notificationSms !== undefined) {
        profileUpdate.notificationSms = Boolean(data.notificationSms);
      }
      if (data.notificationPush !== undefined) {
        profileUpdate.notificationPush = Boolean(data.notificationPush);
      }
      if (data.isPrivate !== undefined) {
        profileUpdate.isPrivate = Boolean(data.isPrivate);
        existingMeta.isPrivate = Boolean(data.isPrivate);
      }

      const metaChanged =
        data.fullName !== undefined ||
        data.displayName !== undefined ||
        data.username !== undefined ||
        data.bio !== undefined ||
        data.location !== undefined ||
        data.hideWynksProductSuggestions !== undefined ||
        data.avatarMediaId !== undefined ||
        data.isPrivate !== undefined ||
        (data.metadata !== undefined && typeof data.metadata === 'object' && data.metadata !== null);

      if (metaChanged) {
        profileUpdate.metadata = existingMeta;
      }

      if (Object.keys(profileUpdate).length > 0 && typeof tx.userProfile?.upsert === 'function') {
        await tx.userProfile.upsert({
          where: { userId },
          create: {
            userId,
            ...profileUpdate,
          },
          update: profileUpdate,
        });
      }

      const refreshed = await tx.user.findUnique({
        where: { id: userId },
        include: {
          userProfile: true,
          avatarMedia: true,
        },
      }).catch(() => null);

      if (refreshed) {
        return {
          ...refreshed,
          ...this._extractProfileMeta(refreshed),
        };
      }
      return this.findUserById(userId);
    });
  }

  /**
   * Request sensitive identity change (Email or Phone Number).
   * Issues a salted cryptographic OTP challenge. Plaintext OTP is NEVER stored.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {'EMAIL'|'PHONE'} params.type
   * @param {string} params.newValue
   * @param {string} [params.ipAddress]
   * @param {string} [params.userAgent]
   * @returns {Promise<{ challengeId: string, type: string, destinationMasked: string }>}
   */
  async requestSensitiveIdentityChange({ userId, type, newValue, ipAddress = null, userAgent = null }) {
    if (!userId || !type || !newValue) {
      throw new AppError('userId, type, and newValue are required', 400, ErrorCodes.BAD_REQUEST);
    }

    let normalizedValue = type === 'EMAIL' ? newValue.trim().toLowerCase() : newValue.trim().replace(/[\s\-()]/g, '');
    if (type === 'PHONE' && !normalizedValue.startsWith('+')) {
      normalizedValue = normalizedValue.length === 10 ? `+91${normalizedValue}` : `+${normalizedValue}`;
    }

    // Check collision against existing users
    if (type === 'EMAIL') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedValue)) {
        throw new AppError('Please enter a valid email address', 422, ErrorCodes.VALIDATION_ERROR);
      }
      const existing = await this.prisma.user.findUnique({ where: { email: normalizedValue } });
      if (existing && existing.id !== userId) {
        throw new AppError('Email address is already in use by another account', 409, ErrorCodes.CONFLICT);
      }
    } else if (type === 'PHONE') {
      if (normalizedValue.length < 10 || normalizedValue.length > 16) {
        throw new AppError('Please enter a valid E.164 phone number', 422, ErrorCodes.VALIDATION_ERROR);
      }
      const existing = await this.prisma.user.findUnique({ where: { phoneNumber: normalizedValue } });
      if (existing && existing.id !== userId) {
        throw new AppError('Phone number is already in use by another account', 409, ErrorCodes.CONFLICT);
      }
    } else {
      throw new AppError('Invalid sensitive change type. Must be EMAIL or PHONE', 400, ErrorCodes.BAD_REQUEST);
    }

    // Generate random 6-digit numeric verification code
    const numericCode = crypto.randomInt(100000, 999999).toString();
    const purpose = `SENSITIVE_CHANGE_${type}`;
    const lookupKey = this._resolveOtpLookupKey(type, normalizedValue);

    const challenge = await this.createOtpChallenge({
      phoneNumber: lookupKey,
      plaintextOtp: numericCode,
      purpose,
      ttlMinutes: 10,
      ipAddress,
      userAgent,
    });

    const destinationMasked = type === 'EMAIL'
      ? normalizedValue.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => `${a}${'*'.repeat(Math.max(b.length, 3))}${c}`)
      : normalizedValue.replace(/(\+\d{1,3}|\d{2})(\d+)(\d{2})/, (_, a, b, c) => `${a}${'*'.repeat(b.length)}${c}`);

    return {
      challengeId: challenge.id,
      type,
      destinationMasked,
      // Note: In development/test environments only, code may be returned for automation test runners
      testOtpCode: process.env.NODE_ENV !== 'production' ? numericCode : undefined,
    };
  }

  /**
   * Verify and apply sensitive identity change (Email or Phone)
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {'EMAIL'|'PHONE'} params.type
   * @param {string} params.newValue
   * @param {string} params.otp
   * @returns {Promise<Object>} Updated user record
   */
  async verifySensitiveIdentityChange({ userId, type, newValue, otp }) {
    if (!userId || !type || !newValue || !otp) {
      throw new AppError('userId, type, newValue, and otp are required', 400, ErrorCodes.BAD_REQUEST);
    }

    let normalizedValue = type === 'EMAIL' ? newValue.trim().toLowerCase() : newValue.trim().replace(/[\s\-()]/g, '');
    if (type === 'PHONE' && !normalizedValue.startsWith('+')) {
      normalizedValue = normalizedValue.length === 10 ? `+91${normalizedValue}` : `+${normalizedValue}`;
    }
    const purpose = `SENSITIVE_CHANGE_${type}`;
    const lookupTarget = this._resolveOtpLookupKey(type, normalizedValue);

    const verifyResult = await this.verifyOtp({
      phoneNumber: lookupTarget,
      plaintextOtp: String(otp).trim(),
      purpose,
    });

    if (!verifyResult.verified) {
      throw new AppError(`Verification failed: ${verifyResult.error}`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const updateData = {};
      if (type === 'EMAIL') {
        updateData.email = normalizedValue;
        updateData.emailVerifiedAt = new Date();
      } else {
        updateData.phoneNumber = normalizedValue;
        updateData.phoneVerifiedAt = new Date();
      }

      const updatedUser = await tx.user.update({
        where: { id: userId },
        data: updateData,
      });

      // Record immutable security audit log
      await tx.securityAuditLog.create({
        data: {
          actorUserId: userId,
          actorRole: 'USER',
          action: `USER_SENSITIVE_CHANGE_${type}`,
          targetEntityType: 'USER',
          targetEntityId: userId,
          changes: {
            field: type.toLowerCase(),
            verifiedAt: new Date().toISOString(),
          },
        },
      });

      return updatedUser;
    });
  }

  /**
   * User self-deactivation.
   * Soft-deactivates account, revokes all sessions, and strictly preserves
   * legally required transaction history, orders, invoices, and audit logs.
   * 
   * @param {string} userId
   * @param {Object} [options]
   * @param {string} [options.reason]
   * @returns {Promise<{ success: boolean }>}
   */
  async deactivateOwnAccount(userId, { reason = 'User requested account deactivation' } = {}) {
    if (!userId) {
      throw new AppError('User ID required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Soft-deactivate user account
      await tx.user.update({
        where: { id: userId },
        data: {
          isActive: false,
          suspensionReason: `DEACTIVATED: ${reason}`,
        },
      });

      // 2. Revoke all active device sessions immediately
      await tx.authSession.updateMany({
        where: {
          userId,
          isRevoked: false,
        },
        data: {
          isRevoked: true,
          revocationReason: 'USER_DEACTIVATED_ACCOUNT',
        },
      });

      // 3. Record immutable security audit log
      await tx.securityAuditLog.create({
        data: {
          actorUserId: userId,
          actorRole: 'USER',
          action: 'USER_ACCOUNT_DEACTIVATED',
          targetEntityType: 'USER',
          targetEntityId: userId,
          changes: { reason, deactivatedAt: new Date().toISOString() },
        },
      });

      return { success: true, message: 'Account deactivated and all sessions terminated safely' };
    });
  }

  /**
   * Core Admin operation: suspend a user account with mandatory reason
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.reason
   * @param {string} params.actorUserId
   * @returns {Promise<Object>}
   */
  async suspendUser({ userId, reason, actorUserId }) {
    if (!userId || !reason) {
      throw new AppError('userId and reason are required for user suspension', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: {
          isSuspended: true,
          suspensionReason: reason,
        },
      });

      // Invalidate all active sessions for the suspended user
      await tx.authSession.updateMany({
        where: { userId, isRevoked: false },
        data: {
          isRevoked: true,
          revocationReason: 'ADMIN_SUSPENDED_USER',
        },
      });

      // Record audit log
      await tx.securityAuditLog.create({
        data: {
          actorUserId,
          actorRole: 'CORE_ADMIN',
          action: 'USER_ACCOUNT_SUSPENDED',
          targetEntityType: 'USER',
          targetEntityId: userId,
          changes: { reason, suspendedAt: new Date().toISOString() },
        },
      });

      return user;
    });
  }

  /**
   * Core Admin operation: reactivate a suspended or deactivated user account
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.actorUserId
   * @returns {Promise<Object>}
   */
  async reactivateUser({ userId, actorUserId }) {
    if (!userId) {
      throw new AppError('User ID required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: {
          isActive: true,
          isSuspended: false,
          suspensionReason: null,
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId,
          actorRole: 'CORE_ADMIN',
          action: 'USER_ACCOUNT_REACTIVATED',
          targetEntityType: 'USER',
          targetEntityId: userId,
          changes: { reactivatedAt: new Date().toISOString() },
        },
      });

      return user;
    });
  }

  // -------------------------------------------------------------------------
  // 4. RBAC & PLATFORM ROLE MANAGEMENT (PART 3)
  // -------------------------------------------------------------------------

  /**
   * Assign a platform role to a user.
   * Strictly enforces district jurisdiction FK integrity if DISTRICT_ADMIN.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.roleCode
   * @param {string} [params.districtJurisdictionCode]
   * @param {string} params.grantedByUserId
   * @returns {Promise<Object>}
   */
  async assignPlatformRole({ userId, roleCode, districtJurisdictionCode = null, grantedByUserId }) {
    if (!userId || !roleCode) {
      throw new AppError('userId and roleCode are required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Verify user exists
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) {
        throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
      }

      // 2. Verify platform role exists and is active
      const role = await tx.platformRole.findUnique({ where: { roleCode } });
      if (!role || !role.isActive) {
        throw new AppError(`Platform role ${roleCode} not found or inactive`, 404, ErrorCodes.NOT_FOUND);
      }

      // 3. District Admin jurisdiction validation
      if (roleCode === 'DISTRICT_ADMIN') {
        if (!districtJurisdictionCode) {
          throw new AppError('districtJurisdictionCode is mandatory for DISTRICT_ADMIN role', 400, ErrorCodes.BAD_REQUEST);
        }
        const district = await tx.platformDistrict.findUnique({
          where: { districtCode: districtJurisdictionCode },
        });
        if (!district || !district.isActive) {
          throw new AppError(`District jurisdiction ${districtJurisdictionCode} not found or inactive`, 404, ErrorCodes.NOT_FOUND);
        }
      } else if (districtJurisdictionCode) {
        throw new AppError(`districtJurisdictionCode cannot be assigned to role ${roleCode}`, 400, ErrorCodes.BAD_REQUEST);
      }

      // 4. Assign or update role
      const existing = await tx.userPlatformRole.findFirst({
        where: { userId, roleId: role.id },
      });

      let assignment;
      if (existing) {
        assignment = await tx.userPlatformRole.update({
          where: { id: existing.id },
          data: {
            districtJurisdictionCode,
            grantedByUserId,
          },
        });
      } else {
        assignment = await tx.userPlatformRole.create({
          data: {
            userId,
            roleId: role.id,
            districtJurisdictionCode,
            grantedByUserId,
          },
        });
      }

      // 5. Audit log
      await tx.securityAuditLog.create({
        data: {
          actorUserId: grantedByUserId,
          actorRole: 'CORE_ADMIN',
          action: 'PLATFORM_ROLE_ASSIGNED',
          targetEntityType: 'USER_PLATFORM_ROLE',
          targetEntityId: assignment.id,
          changes: {
            userId,
            roleCode,
            districtJurisdictionCode,
          },
        },
      });

      return assignment;
    });
  }

  /**
   * Revoke a platform role from a user.
   * Takes immediate effect on subsequent requests without waiting for JWT expiry.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.roleCode
   * @param {string} params.revokedByUserId
   * @returns {Promise<{ success: boolean }>}
   */
  async revokePlatformRole({ userId, roleCode, revokedByUserId }) {
    if (!userId || !roleCode) {
      throw new AppError('userId and roleCode are required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      const role = await tx.platformRole.findUnique({ where: { roleCode } });
      if (!role) {
        throw new AppError(`Platform role ${roleCode} not found`, 404, ErrorCodes.NOT_FOUND);
      }

      const existing = await tx.userPlatformRole.findFirst({
        where: { userId, roleId: role.id },
      });

      if (!existing) {
        return { success: false, message: 'Role was not assigned to user' };
      }

      await tx.userPlatformRole.delete({
        where: { id: existing.id },
      });

      // Audit log
      await tx.securityAuditLog.create({
        data: {
          actorUserId: revokedByUserId,
          actorRole: 'CORE_ADMIN',
          action: 'PLATFORM_ROLE_REVOKED',
          targetEntityType: 'USER_PLATFORM_ROLE',
          targetEntityId: existing.id,
          changes: { userId, roleCode },
        },
      });

      return { success: true, message: `Platform role ${roleCode} revoked successfully` };
    });
  }

  /**
   * List all platform roles
   */
  async listPlatformRoles() {
    return this.prisma.platformRole.findMany({
      where: { isActive: true },
      include: {
        permissions: {
          include: {
            permission: true,
          },
        },
      },
      orderBy: { roleCode: 'asc' },
    });
  }

  /**
   * List all system permissions
   */
  async listPermissions() {
    return this.prisma.permission.findMany({
      where: { isActive: true },
      orderBy: [{ module: 'asc' }, { permissionKey: 'asc' }],
    });
  }

  // -------------------------------------------------------------------------
  // 5. USER ADDRESS BOOK CRUD (PART 6 STABILIZATION)
  // -------------------------------------------------------------------------

  /**
   * List active delivery/billing addresses owned by userId.
   *
   * @param {string} userId
   * @returns {Promise<Array<Object>>}
   */
  async listUserAddresses(userId) {
    if (!userId) {
      throw new AppError('User ID required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.userAddress.findMany({
      where: { userId, isActive: true },
      orderBy: [{ isDefaultDelivery: 'desc' }, { createdAt: 'desc' }],
    });
  }

  /**
   * Create a new delivery/billing address for userId.
   *
   * @param {string} userId
   * @param {Object} data
   * @returns {Promise<Object>}
   */
  async createUserAddress(userId, data = {}) {
    if (!userId) {
      throw new AppError('User ID required', 400, ErrorCodes.BAD_REQUEST);
    }

    const addressLabel = String(data.addressLabel || data.label || 'Home').trim().slice(0, 50) || 'Home';
    const addressLine1 = String(data.addressLine1 || '').trim();
    const city = String(data.city || '').trim();
    const state = String(data.state || '').trim();
    const postalCode = String(data.postalCode || '').trim();

    if (!addressLine1 || !city || !state || !postalCode) {
      throw new AppError(
        'addressLine1, city, state, and postalCode are required',
        422,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, displayName: true, phoneNumber: true },
      });
      if (!user) {
        throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
      }

      const recipientName = String(data.recipientName || user.displayName || '').trim();
      const recipientPhone = String(data.recipientPhone || user.phoneNumber || '').trim();
      if (!recipientName || !recipientPhone) {
        throw new AppError(
          'recipientName and recipientPhone are required',
          422,
          ErrorCodes.VALIDATION_ERROR
        );
      }

      const existingCount = await tx.userAddress.count({
        where: { userId, isActive: true },
      });

      const makeDefaultDelivery =
        data.isDefaultDelivery !== undefined
          ? Boolean(data.isDefaultDelivery)
          : data.isDefault !== undefined
            ? Boolean(data.isDefault)
            : existingCount === 0;

      const makeDefaultBilling =
        data.isDefaultBilling !== undefined ? Boolean(data.isDefaultBilling) : existingCount === 0;

      if (makeDefaultDelivery) {
        await tx.userAddress.updateMany({
          where: { userId, isActive: true, isDefaultDelivery: true },
          data: { isDefaultDelivery: false },
        });
      }

      if (makeDefaultBilling) {
        await tx.userAddress.updateMany({
          where: { userId, isActive: true, isDefaultBilling: true },
          data: { isDefaultBilling: false },
        });
      }

      const latNum = data.latitude !== undefined && data.latitude !== null && data.latitude !== '' ? Number(data.latitude) : null;
      const lngNum = data.longitude !== undefined && data.longitude !== null && data.longitude !== '' ? Number(data.longitude) : null;

      return tx.userAddress.create({
        data: {
          userId,
          addressLabel,
          recipientName: recipientName.slice(0, 100),
          recipientPhone: recipientPhone.slice(0, 20),
          addressLine1: addressLine1.slice(0, 255),
          addressLine2: data.addressLine2 ? String(data.addressLine2).trim().slice(0, 255) : null,
          landmark: data.landmark ? String(data.landmark).trim().slice(0, 150) : null,
          city: city.slice(0, 100),
          state: state.slice(0, 100),
          postalCode: postalCode.slice(0, 20),
          countryCode: String(data.countryCode || 'IN').trim().toUpperCase().slice(0, 2) || 'IN',
          latitude: Number.isFinite(latNum) ? new Prisma.Decimal(latNum.toFixed(7)) : null,
          longitude: Number.isFinite(lngNum) ? new Prisma.Decimal(lngNum.toFixed(7)) : null,
          isDefaultDelivery: makeDefaultDelivery,
          isDefaultBilling: makeDefaultBilling,
          isActive: true,
        },
      });
    });
  }

  /**
   * Update an address owned by userId.
   *
   * @param {string} userId
   * @param {string} addressId
   * @param {Object} data
   * @returns {Promise<Object>}
   */
  async updateUserAddress(userId, addressId, data = {}) {
    if (!userId || !addressId) {
      throw new AppError('userId and addressId are required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.userAddress.findFirst({
        where: { id: addressId, userId, isActive: true },
      });

      if (!existing) {
        throw new AppError('Address not found', 404, ErrorCodes.NOT_FOUND);
      }

      const updateData = {};
      if (data.addressLabel !== undefined || data.label !== undefined) {
        const val = String(data.addressLabel ?? data.label).trim().slice(0, 50);
        if (val) updateData.addressLabel = val;
      }
      if (data.recipientName !== undefined) {
        const val = String(data.recipientName).trim().slice(0, 100);
        if (!val) throw new AppError('recipientName cannot be empty', 422, ErrorCodes.VALIDATION_ERROR);
        updateData.recipientName = val;
      }
      if (data.recipientPhone !== undefined) {
        const val = String(data.recipientPhone).trim().slice(0, 20);
        if (!val) throw new AppError('recipientPhone cannot be empty', 422, ErrorCodes.VALIDATION_ERROR);
        updateData.recipientPhone = val;
      }
      if (data.addressLine1 !== undefined) {
        const val = String(data.addressLine1).trim().slice(0, 255);
        if (!val) throw new AppError('addressLine1 cannot be empty', 422, ErrorCodes.VALIDATION_ERROR);
        updateData.addressLine1 = val;
      }
      if (data.addressLine2 !== undefined) {
        updateData.addressLine2 = data.addressLine2 ? String(data.addressLine2).trim().slice(0, 255) : null;
      }
      if (data.landmark !== undefined) {
        updateData.landmark = data.landmark ? String(data.landmark).trim().slice(0, 150) : null;
      }
      if (data.city !== undefined) {
        const val = String(data.city).trim().slice(0, 100);
        if (!val) throw new AppError('city cannot be empty', 422, ErrorCodes.VALIDATION_ERROR);
        updateData.city = val;
      }
      if (data.state !== undefined) {
        const val = String(data.state).trim().slice(0, 100);
        if (!val) throw new AppError('state cannot be empty', 422, ErrorCodes.VALIDATION_ERROR);
        updateData.state = val;
      }
      if (data.postalCode !== undefined) {
        const val = String(data.postalCode).trim().slice(0, 20);
        if (!val) throw new AppError('postalCode cannot be empty', 422, ErrorCodes.VALIDATION_ERROR);
        updateData.postalCode = val;
      }
      if (data.countryCode !== undefined) {
        updateData.countryCode = String(data.countryCode || 'IN').trim().toUpperCase().slice(0, 2) || 'IN';
      }
      if (data.latitude !== undefined) {
        const latNum = data.latitude !== null && data.latitude !== '' ? Number(data.latitude) : null;
        updateData.latitude = Number.isFinite(latNum) ? new Prisma.Decimal(latNum.toFixed(7)) : null;
      }
      if (data.longitude !== undefined) {
        const lngNum = data.longitude !== null && data.longitude !== '' ? Number(data.longitude) : null;
        updateData.longitude = Number.isFinite(lngNum) ? new Prisma.Decimal(lngNum.toFixed(7)) : null;
      }

      const defaultDelivery = data.isDefaultDelivery !== undefined ? data.isDefaultDelivery : data.isDefault;
      if (defaultDelivery !== undefined) {
        const flag = Boolean(defaultDelivery);
        if (flag) {
          await tx.userAddress.updateMany({
            where: { userId, isActive: true, id: { not: addressId } },
            data: { isDefaultDelivery: false },
          });
        }
        updateData.isDefaultDelivery = flag;
      }

      if (data.isDefaultBilling !== undefined) {
        const flag = Boolean(data.isDefaultBilling);
        if (flag) {
          await tx.userAddress.updateMany({
            where: { userId, isActive: true, id: { not: addressId } },
            data: { isDefaultBilling: false },
          });
        }
        updateData.isDefaultBilling = flag;
      }

      return tx.userAddress.update({
        where: { id: addressId },
        data: updateData,
      });
    });
  }

  /**
   * Soft-delete an address owned by userId.
   *
   * @param {string} userId
   * @param {string} addressId
   * @returns {Promise<{ deleted: boolean, id: string }>}
   */
  async deleteUserAddress(userId, addressId) {
    if (!userId || !addressId) {
      throw new AppError('userId and addressId are required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.userAddress.findFirst({
        where: { id: addressId, userId, isActive: true },
      });
      if (!existing) {
        throw new AppError('Address not found', 404, ErrorCodes.NOT_FOUND);
      }

      await tx.userAddress.update({
        where: { id: addressId },
        data: {
          isActive: false,
          isDefaultDelivery: false,
          isDefaultBilling: false,
        },
      });

      if (existing.isDefaultDelivery) {
        const nextAddr = await tx.userAddress.findFirst({
          where: { userId, isActive: true, id: { not: addressId } },
          orderBy: { createdAt: 'desc' },
        });
        if (nextAddr) {
          await tx.userAddress.update({
            where: { id: nextAddr.id },
            data: { isDefaultDelivery: true },
          });
        }
      }

      return { deleted: true, id: addressId };
    });
  }
}

module.exports = UserRepository;
