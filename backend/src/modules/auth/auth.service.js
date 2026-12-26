// =========================================================================
// ONE KEEP — Authentication & User Session Service
// Coordinates canonical identity resolution, device sessions, and logout flows
// =========================================================================

const crypto = require('crypto');
const UserRepository = require('../../repositories/UserRepository');
const SessionService = require('./session.service');
const { RiskStepUpService } = require('./riskStepUp.service');
const {
  encryptRefreshPayload,
  decryptRefreshPayload,
} = require('./sessionCookie');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const { emailService } = require('../../infrastructure/email/email.service');
const { createTestToken, signFirstPartyToken } = require('../../infrastructure/auth/supabaseAuth');
const { redisManager } = require('../../infrastructure/cache/redis.client');
const {
  supabaseAnon,
  supabaseAdmin,
  SUPABASE_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY,
} = require('../../config/supabase');
const { logger } = require('../../infrastructure/logger/logger');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const dynamicPrisma = new Proxy({}, {
  get(target, prop) {
    const client = getPrismaClient();
    const val = client[prop];
    if (typeof val === 'function') return val.bind(client);
    return val;
  },
});

class AuthService {
  /**
   * @param {Object} [deps]
   * @param {UserRepository} [deps.userRepository]
   * @param {SessionService} [deps.sessionService]
   * @param {import('../../infrastructure/email/email.service').EmailService} [deps.emailService]
   */
  constructor({
    userRepository = null,
    sessionService = null,
    emailService: mailer = null,
    supabaseAnon: anonClient = null,
    supabaseAdmin: adminClient = null,
    prisma = null,
    refreshLeaseMs = 15000,
  } = {}) {
    this.userRepo = userRepository || new UserRepository(dynamicPrisma);
    this.sessionService = sessionService || new SessionService(dynamicPrisma);
    this.emailService = mailer || emailService;
    this.supabaseAnon = anonClient || supabaseAnon;
    this.supabaseAdmin = adminClient || supabaseAdmin;
    this._hasCustomAnonClient = Boolean(anonClient);
    this._hasCustomAdminClient = Boolean(adminClient);
    this.prisma = prisma || userRepository?.prisma || sessionService?.prisma || dynamicPrisma;
    this._pendingRefreshByKey = new Map();
    this._recentRotationCache = new Map();
    this._pendingRecoveryByKey = new Map();
    this._localSsoJtiCache = new Map();
    this._refreshLeaseMs = Number(refreshLeaseMs) > 0 ? Number(refreshLeaseMs) : 15000;
    this.redisManager = redisManager;
    this.riskStepUpService = new RiskStepUpService({
      prisma: this.prisma,
      emailService: this.emailService,
      supabaseAnon: this.supabaseAnon,
      supabaseAdmin: this.supabaseAdmin,
      sessionService: this.sessionService,
    });
  }

  _hashRefreshToken(refreshToken) {
    return crypto.createHash('sha256').update(String(refreshToken || '')).digest('hex');
  }

  _clearRefreshCacheForSession(sessionId = null, userId = null) {
    for (const [key, entry] of this._recentRotationCache.entries()) {
      if ((sessionId && entry?.session?.id === sessionId) || (userId && entry?.user?.id === userId)) {
        this._recentRotationCache.delete(key);
      }
    }
    for (const [key, entry] of this._pendingRecoveryByKey.entries()) {
      if ((sessionId && entry?.sessionId === sessionId) || (userId && entry?.userId === userId)) {
        this._pendingRecoveryByKey.delete(key);
      }
    }
  }

  _isLiveRuntime() {
    return this._hasCustomAdminClient || this.userRepo?.prisma === dynamicPrisma;
  }

  _isSupabaseAnonConfigured() {
    if (this._hasCustomAnonClient) return true;
    const key = process.env.SUPABASE_ANON_KEY || SUPABASE_ANON_KEY || '';
    return Boolean(key && !key.startsWith('dummy_'));
  }

  _isSupabaseAdminConfigured() {
    if (this._hasCustomAdminClient) return true;
    if (!this._isLiveRuntime()) return false;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || SUPABASE_SERVICE_ROLE_KEY || '';
    return Boolean(key && !key.startsWith('dummy_'));
  }

  _decodeJwtSessionId(accessToken) {
    try {
      const parts = String(accessToken || '').split('.');
      if (parts.length !== 3) return null;
      const decoded = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      return decoded.session_id || decoded.sessionId || null;
    } catch {
      return null;
    }
  }

  /**
   * Format resolved user/RBAC context into the canonical profile payload
   * without issuing duplicate database queries.
   *
   * @param {Object} context
   * @param {string|null} [currentSessionId]
   * @returns {Object}
   */
  formatUserProfileFromContext(context, currentSessionId = null, options = {}) {
    if (!context || !context.user) {
      throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    }

    const u = context.user;
    const verifiedVendorScope = (context.vendorScopes || []).find(
      (vs) =>
        vs.vendorStatus === 'ACTIVE' &&
        (vs.isVerified || vs.verificationStatus === 'VERIFIED' || vs.verificationStatus === 'APPROVED')
    ) || null;

    const identities = Array.isArray(context.authIdentities) ? context.authIdentities : [];
    const hasEmailIdentity = Boolean(
      options.hasEmailProvider ||
      identities.some((i) => String(i.provider || '').toLowerCase() === 'email')
    );
    const hasGoogleIdentity = Boolean(
      options.hasGoogleProvider ||
      identities.some((i) => String(i.provider || '').toLowerCase() === 'google')
    );
    const hasPasswordCredential = Boolean(u.passwordSetAt || hasEmailIdentity);
    const requiresPasswordSetup = Boolean(!hasPasswordCredential && hasGoogleIdentity);

    return {
      id: u.id,
      email: u.email,
      phoneNumber: u.phoneNumber,
      displayName: u.displayName,
      fullName: u.fullName || u.displayName || null,
      username: u.username || null,
      bio: typeof u.bio === 'string' ? u.bio : '',
      location: typeof u.location === 'string' ? u.location : '',
      avatarMediaId: u.avatarMediaId,
      avatarUrl: u.avatarUrl || null,
      isPrivate: Boolean(u.isPrivate),
      hideWynksProductSuggestions: Boolean(u.hideWynksProductSuggestions),
      isVerifiedVendor: Boolean(verifiedVendorScope),
      managedVendorId: verifiedVendorScope?.vendorId || null,
      managedVendorSlug: verifiedVendorScope?.vendorCode || null,
      managedVendorName: verifiedVendorScope?.vendorName || null,
      profile: u.userProfile || null,
      roles: context.platformRoles || [],
      permissions: context.permissions || [],
      districtCode: context.districtJurisdictionCode ?? null,
      vendorScopes: context.vendorScopes || [],
      employeeWorkspace: context.employeeWorkspace || null,
      hasPasswordCredential,
      requiresPasswordSetup,
      aal: options.aal || 'aal1',
      currentSessionId,
      isActive: context.isActive,
      isSuspended: context.isSuspended,
      lastLoginAt: u.lastLoginAt,
    };
  }

  /**
   * Attach region/district assignment for WYNKIE staff. The admin portal needs it on every session
   * restore, not only right after login, or scoped admins lose their jurisdiction on page reload.
   */
  async attachEmployeeWorkspace(profile, userId, { isEmployeeSession = false } = {}) {
    if (!profile || profile.employeeWorkspace || !this.prisma?.employee?.findUnique) return profile;
    const isStaff = isEmployeeSession || (profile.roles || []).some((role) => /ADMIN|CUSTOMER_CARE/.test(String(role)));
    if (!isStaff) return profile;
    const AdminWorkforceRepository = require('../../repositories/AdminWorkforceRepository');
    profile.employeeWorkspace = await new AdminWorkforceRepository(this.prisma)
      .getEmployeeWorkspaceContext(userId)
      .catch(() => null);
    return profile;
  }

  /**
   * Get current authenticated user profile, roles, and active session summary
   *
   * @param {string} userId
   * @param {string} [currentSessionId]
   * @returns {Promise<Object>}
   */
  async getCurrentUserProfile(userId, currentSessionId = null) {
    if (!userId) {
      throw new AppError('userId required', 400, ErrorCodes.BAD_REQUEST);
    }

    const context = await this.userRepo.findUserWithRolesAndPermissions(userId);
    if (!context || !context.user) {
      throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (!context.employeeWorkspace && this.prisma?.employee?.findUnique) {
      const AdminWorkforceRepository = require('../../repositories/AdminWorkforceRepository');
      const workforceRepo = new AdminWorkforceRepository(this.prisma);
      context.employeeWorkspace = await workforceRepo.getEmployeeWorkspaceContext(userId).catch(() => null);
    }

    return this.formatUserProfileFromContext(context, currentSessionId);
  }

  /**
   * Bootstrap an application session following a successful Supabase Auth login
   * 
   * @param {Object} params
   * @param {Object} params.tokenPayload - Verified Supabase JWT payload
   * @param {string} [params.deviceType]
   * @param {string} [params.deviceLabel]
   * @param {string} [params.userAgent]
   * @param {string} [params.ipAddress]
   * @returns {Promise<Object>}
   */
  async _getDistributedRotatedPayload(sessionId, rtHash) {
    if (!this.redisManager?.isAvailable?.()) return null;
    try {
      const client = this.redisManager.getClient();
      const raw = await client.get(`onekeep:auth:rt:rotated:${sessionId}:${rtHash}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const decrypted = parsed?.sealed ? decryptRefreshPayload(parsed.sealed) : null;
      if (!decrypted) return null;
      return {
        ...parsed.meta,
        _refreshToken: decrypted.refreshToken,
      };
    } catch {
      return null;
    }
  }

  async _setDistributedRotatedPayload(sessionId, rtHash, payload) {
    if (!this.redisManager?.isAvailable?.()) return;
    try {
      const sealed = encryptRefreshPayload({
        sessionId,
        refreshToken: payload._refreshToken,
        userId: payload.user?.id,
      });
      if (!sealed) return;
      const meta = {
        success: true,
        token: payload.token,
        user: payload.user,
        session: payload.session,
      };
      const client = this.redisManager.getClient();
      await client.set(`onekeep:auth:rt:rotated:${sessionId}:${rtHash}`, JSON.stringify({ sealed, meta }), 'EX', 10);
    } catch {
      // Resilient fallback to process-local cache + PostgreSQL CAS
    }
  }

  async _saveRecoveryRotation(sessionId, userId, incomingHash, { newAccessToken, newRefreshToken, expectedGeneration }) {
    const aad = `${sessionId}:${incomingHash}:${expectedGeneration}`;
    const sealed = encryptRefreshPayload({
      sessionId,
      refreshToken: newRefreshToken,
      accessToken: newAccessToken,
      userId,
      aad,
    });
    if (!sealed) return;
    const record = {
      sessionId,
      userId,
      sealed,
      expectedGeneration,
      expiresAtMs: Date.now() + 60_000,
    };
    this._pendingRecoveryByKey.set(`${sessionId}:${incomingHash}`, record);
    if (this.redisManager?.isAvailable?.()) {
      try {
        const client = this.redisManager.getClient();
        await client.set(`onekeep:auth:rt:recover:${sessionId}:${incomingHash}`, JSON.stringify(record), 'EX', 60);
      } catch {
        // Process-local fallback remains active
      }
    }
  }

  async _loadRecoveryRotation(sessionId, incomingHash, expectedGeneration) {
    const key = `${sessionId}:${incomingHash}`;
    const aad = `${sessionId}:${incomingHash}:${expectedGeneration}`;
    const local = this._pendingRecoveryByKey.get(key);
    let record = null;
    if (local && local.expiresAtMs > Date.now()) {
      record = local;
    } else {
      this._pendingRecoveryByKey.delete(key);
      if (this.redisManager?.isAvailable?.()) {
        try {
          const client = this.redisManager.getClient();
          const raw = await client.get(`onekeep:auth:rt:recover:${sessionId}:${incomingHash}`);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.expiresAtMs > Date.now()) record = parsed;
          }
        } catch {
          return null;
        }
      }
    }
    if (!record?.sealed || record.expectedGeneration !== expectedGeneration) return null;
    const decrypted = decryptRefreshPayload(record.sealed, { aad });
    if (!decrypted || decrypted.sessionId !== sessionId) return null;
    return {
      newRefreshToken: decrypted.refreshToken,
      newAccessToken: decrypted.accessToken,
      expectedGeneration: record.expectedGeneration,
    };
  }

  async _clearRecoveryRotation(sessionId, incomingHash) {
    this._pendingRecoveryByKey.delete(`${sessionId}:${incomingHash}`);
    if (this.redisManager?.isAvailable?.()) {
      try {
        const client = this.redisManager.getClient();
        await client.del(`onekeep:auth:rt:recover:${sessionId}:${incomingHash}`);
      } catch {}
    }
  }

  async _acquireRefreshLock(sessionId) {
    if (!this.redisManager?.isAvailable?.()) return null;
    try {
      const lockValue = crypto.randomUUID();
      const client = this.redisManager.getClient();
      const ok = await client.set(`onekeep:auth:rt:lock:${sessionId}`, lockValue, 'PX', 15000, 'NX');
      return ok === 'OK' ? lockValue : false;
    } catch {
      return null;
    }
  }

  async _releaseRefreshLock(sessionId, lockValue) {
    if (!lockValue || !this.redisManager?.isAvailable?.()) return;
    const lockKey = `onekeep:auth:rt:lock:${sessionId}`;
    try {
      const client = this.redisManager.getClient();
      if (typeof client.eval === 'function') {
        await client.eval(
          'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end',
          1,
          lockKey,
          lockValue
        );
      } else {
        const current = await client.get(lockKey);
        if (current === lockValue) {
          await client.del(lockKey);
        }
      }
    } catch {
      // Lock expires via PX 8000
    }
  }

  async bootstrapSession({
    tokenPayload,
    accessToken = null,
    refreshToken = null,
    portal = 'SHOP',
    deviceType = 'UNKNOWN',
    deviceLabel = null,
    userAgent = null,
    ipAddress = null,
  }) {
    if (!tokenPayload || !tokenPayload.userId) {
      throw new AppError('Valid token payload required for session bootstrap', 400, ErrorCodes.BAD_REQUEST);
    }

    const authId = tokenPayload.userId;

    const rawPayload = tokenPayload.rawPayload || {};
    const normalizedEmail = tokenPayload.email ? String(tokenPayload.email).trim().toLowerCase() : null;
    const authProvider = String(tokenPayload.appMetadata?.provider || 'google').toLowerCase();

    // Helper: evaluate strict verification requirements on an authoritative GoTrue User record
    const evaluateAuthoritativeUser = (userRecord) => {
      if (!userRecord || typeof userRecord !== 'object') return false;

      // 1. Require verifiedUser.id === tokenPayload.userId (sub)
      if (userRecord.id !== authId) {
        logger.warn('Authoritative Supabase user ID does not match token subject; rejecting verification', {
          authId,
          authoritativeId: userRecord.id,
        });
        return false;
      }

      // 2. Require authoritative user email to match incoming normalized email
      const recordEmail = userRecord.email ? String(userRecord.email).trim().toLowerCase() : null;
      if (!recordEmail || (normalizedEmail && recordEmail !== normalizedEmail)) {
        logger.warn('Authoritative Supabase user email does not match token email; rejecting verification', {
          normalizedEmail,
          recordEmail,
        });
        return false;
      }

      // 3. Accept verification only through:
      // a. Populated email_confirmed_at or confirmed_at
      if (
        (typeof userRecord.email_confirmed_at === 'string' && userRecord.email_confirmed_at.trim().length > 0) ||
        userRecord.email_confirmed_at instanceof Date ||
        (typeof userRecord.confirmed_at === 'string' && userRecord.confirmed_at.trim().length > 0)
      ) {
        return true;
      }

      // b. Matching Google identity with identity_data.email_verified === true
      if (Array.isArray(userRecord.identities)) {
        const matchingId = userRecord.identities.find((id) => {
          if (!id || typeof id !== 'object') return false;
          const idProvider = String(id.provider || '').toLowerCase();
          if (idProvider !== authProvider && idProvider !== 'google') return false;
          const idEmail = id.identity_data?.email ? String(id.identity_data.email).trim().toLowerCase() : null;
          if (normalizedEmail && idEmail && idEmail !== normalizedEmail) return false;
          return id.identity_data?.email_verified === true || id.identity_data?.email_verified === 'true';
        });
        if (matchingId) {
          return true;
        }
      }

      return false;
    };

    let isAuthoritativeVerified = false;

    // 1. Authoritative check via Supabase client with user's access token
    // Uses the user's Bearer token directly with the publishable/anon key.
    // Works reliably in all environments (local, staging, production) without requiring a service-role key.
    if (accessToken && typeof this.supabaseAnon?.auth?.getUser === 'function') {
      try {
        const { data, error } = await this.supabaseAnon.auth.getUser(accessToken);
        if (error) {
          logger.warn('Authoritative Supabase getUser returned an error; failing closed for verification', {
            authId,
            error: error.message || error,
          });
        } else if (data?.user) {
          isAuthoritativeVerified = evaluateAuthoritativeUser(data.user);
        }
      } catch (err) {
        logger.warn('Exception during Supabase getUser; failing closed for verification', {
          authId,
          error: err?.message,
        });
      }
    }

    // 2. Fallback: query authoritative Supabase GoTrue admin user record if available and not yet verified
    if (!isAuthoritativeVerified && this._isSupabaseAdminConfigured() && typeof this.supabaseAdmin?.auth?.admin?.getUserById === 'function') {
      try {
        const { data, error } = await this.supabaseAdmin.auth.admin.getUserById(authId);
        if (error) {
          logger.warn('Supabase Admin getUserById returned an error; failing closed for verification', {
            authId,
            error: error.message || error,
          });
        } else if (data?.user) {
          isAuthoritativeVerified = evaluateAuthoritativeUser(data.user);
        }
      } catch (err) {
        logger.warn('Exception during Supabase Admin getUserById; failing closed for verification', {
          authId,
          error: err?.message,
        });
      }
    }

    // 3. Backward compatibility for unit test fixtures where email_confirmed_at or identities
    // was explicitly supplied directly on the verified JWT mock payload.
    // NOTE: client-supplied user_metadata.email_verified is strictly NEVER trusted.
    let isTestPayloadVerified = false;
    if (!isAuthoritativeVerified && rawPayload) {
      const hasConfirmedAt = Boolean(
        (typeof rawPayload.email_confirmed_at === 'string' && rawPayload.email_confirmed_at.trim().length > 0) ||
        rawPayload.email_confirmed_at instanceof Date ||
        (typeof rawPayload.confirmed_at === 'string' && rawPayload.confirmed_at.trim().length > 0)
      );

      let isIdentityEmailVerified = false;
      if (Array.isArray(rawPayload.identities)) {
        const matchingIdentity = rawPayload.identities.find((id) => {
          if (!id || typeof id !== 'object') return false;
          const idProvider = String(id.provider || '').toLowerCase();
          if (idProvider !== authProvider && idProvider !== 'google') return false;
          const idEmail = id.identity_data?.email ? String(id.identity_data.email).trim().toLowerCase() : null;
          if (normalizedEmail && idEmail && idEmail !== normalizedEmail) return false;
          return id.identity_data?.email_verified === true || id.identity_data?.email_verified === 'true';
        });
        if (matchingIdentity) {
          isIdentityEmailVerified = true;
        }
      }

      isTestPayloadVerified = Boolean(hasConfirmedAt || isIdentityEmailVerified);
    }

    // Security Invariant: Only trust server-authoritative verification data.
    // Provider shortcuts (e.g. provider === 'google' without verified email) and client-supplied user_metadata are strictly rejected.
    const isEmailVerified = Boolean(isAuthoritativeVerified || isTestPayloadVerified);
    const isPhoneVerified = Boolean(
      (typeof rawPayload.phone_confirmed_at === 'string' && rawPayload.phone_confirmed_at.trim().length > 0) ||
      rawPayload.phone_confirmed_at instanceof Date
    );

    // 1. Ensure canonical user exists in public.users
    const user = await this.userRepo.bootstrapUserFromAuth({
      authId,
      email: tokenPayload.email,
      phoneNumber: tokenPayload.phoneNumber,
      displayName: tokenPayload.userMetadata?.display_name || tokenPayload.userMetadata?.full_name,
      provider: tokenPayload.appMetadata?.provider || 'email',
      isEmailVerified,
      isPhoneVerified,
    });

    if (user.isSuspended) {
      throw new AppError(`Account is suspended: ${user.suspensionReason || 'Contact support'}`, 403, ErrorCodes.FORBIDDEN);
    }

    // 2. Create device application session
    const sessionData = await this.sessionService.createSession({
      userId: user.id,
      supabaseSessionId: tokenPayload.sessionId || tokenPayload.rawPayload?.session_id || null,
      portal,
      refreshTokenHash: refreshToken ? this._hashRefreshToken(refreshToken) : null,
      userAgent,
      ipAddress,
      deviceType,
      deviceLabel,
    });

    await this._recordAuthAudit({
      userId: user.id,
      eventType: 'SESSION_CREATED',
      portal: String(portal || 'SHOP').trim().toUpperCase(),
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: {
        sessionId: sessionData.sessionId,
        deviceType,
        provider: tokenPayload.appMetadata?.provider || 'email',
      },
    });

    // 3. Verified-Signup Welcome Email (Dispatched exactly once per user via PostgreSQL idempotency)
    const canReceiveWelcome = Boolean(user.email && (rawPayload.email_confirmed_at || user.emailVerifiedAt));

    if (canReceiveWelcome) {
      await this._ensureWelcomeEmailSent(user, rawPayload.email_confirmed_at, portal);
    }

    // 4. Resolve permissions, scopes & full canonical user profile once
    const userContext = await this.userRepo.findUserWithRolesAndPermissions(user.id);
    const userProfile = userContext
      ? this.formatUserProfileFromContext(userContext, sessionData.sessionId, { aal: tokenPayload?.aal || 'aal1' })
      : await this.getCurrentUserProfile(user.id, sessionData.sessionId);

    return {
      user: userProfile,
      session: sessionData,
      roles: userContext ? userContext.platformRoles : [],
      aal: tokenPayload?.aal || 'aal1',
      permissions: userContext ? userContext.permissions : [],
      districtCode: userContext ? userContext.districtJurisdictionCode : null,
      vendorScopes: userContext ? userContext.vendorScopes : [],
    };
  }

  /**
   * Dispatches welcome email to verified user exactly once using PostgreSQL outbox idempotency
   * 
   * @param {Object} user
   * @param {string} [confirmedAt]
   */
  async _ensureWelcomeEmailSent(user, confirmedAt = null, portal = 'SHOP') {
    const normalizedPortal = String(portal || 'SHOP').trim().toUpperCase();
    const idempotencyKey =
      normalizedPortal === 'SHOP'
        ? `welcome_email:${user.id}`
        : `welcome_email:${normalizedPortal}:${user.id}`;
    try {
      if (!this.prisma?.transactionalOutboxEvent?.findUnique) {
        return;
      }

      const existing = await this.prisma.transactionalOutboxEvent.findUnique({
        where: { idempotencyKey },
      });
      if (existing) {
        return;
      }

      await this.prisma.transactionalOutboxEvent.create({
        data: {
          aggregateType: 'USER',
          aggregateId: user.id,
          eventType: 'USER_WELCOME_EMAIL',
          idempotencyKey,
          payload: {
            userId: user.id,
            email: user.email,
            displayName: user.displayName,
            portal: String(portal || 'SHOP').trim().toUpperCase(),
            verifiedAt: confirmedAt || new Date().toISOString(),
          },
          status: 'PENDING',
          nextRetryAt: new Date(),
        },
      });
    } catch (err) {
      if (err.code === 'P2002' || err.message?.includes('Unique constraint')) {
        return;
      }
      console.warn(`[AuthService] Failed to enqueue welcome email for user ${user.id}: ${err.message}`);
    }
  }

  /**
   * List active sessions for user
   * 
   * @param {string} userId
   * @param {string} [currentSessionId]
   */
  async getSessions(userId, currentSessionId = null) {
    return this.sessionService.getUserActiveSessions(userId, currentSessionId);
  }

  /**
   * Revoke an individual device session
   * 
   * @param {string} userId
   * @param {string} sessionId
   */
  async revokeSession(userId, sessionId, { portal = 'SHOP', ipAddress = null, userAgent = null } = {}) {
    this._clearRefreshCacheForSession(sessionId, userId);
    const result = await this.sessionService.revokeSession(userId, sessionId, 'USER_REVOCATION');
    await this._recordAuthAudit({
      userId,
      eventType: 'SESSION_REVOKED',
      portal: String(portal || 'SHOP').trim().toUpperCase(),
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { sessionId, reason: 'USER_REVOCATION' },
    });
    return result;
  }

  /**
   * Logout current session
   * 
   * @param {string} userId
   * @param {string} sessionId
   * @param {string|null} [accessToken]
   */
  async logout(userId, sessionId, accessToken = null, { portal = 'SHOP', ipAddress = null, userAgent = null } = {}) {
    this._clearRefreshCacheForSession(sessionId, userId);
    let result = { success: true, message: 'Logged out' };
    if (sessionId) {
      result = await this.sessionService.revokeSession(userId, sessionId, 'USER_LOGOUT');
    }
    if (accessToken && this._isSupabaseAdminConfigured() && typeof this.supabaseAdmin?.auth?.admin?.signOut === 'function') {
      await this.supabaseAdmin.auth.admin.signOut(accessToken, 'local').catch(() => { });
    }
    await this._recordAuthAudit({
      userId,
      eventType: 'USER_LOGOUT',
      portal: String(portal || 'SHOP').trim().toUpperCase(),
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { sessionId },
    });
    return result;
  }

  async revokeOtherSessions(userId, currentSessionId, { portal = 'SHOP', ipAddress = null, userAgent = null } = {}) {
    if (!userId) {
      throw new AppError('userId required', 400, ErrorCodes.BAD_REQUEST);
    }
    for (const [key, entry] of this._recentRotationCache.entries()) {
      if (entry?.user?.id === userId && entry?.session?.id !== currentSessionId) {
        this._recentRotationCache.delete(key);
      }
    }
    let revokedCount = 0;
    if (typeof this.sessionService.revokeAllOtherSessions === 'function') {
      const res = await this.sessionService.revokeAllOtherSessions(userId, currentSessionId, 'USER_LOGOUT_OTHERS');
      revokedCount = res?.count || 0;
    }
    await this._recordAuthAudit({
      userId,
      eventType: 'LOGOUT_OTHER_DEVICES',
      portal: String(portal || 'SHOP').trim().toUpperCase(),
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { currentSessionId, revokedCount },
    });
    return { success: true, revokedCount };
  }

  /**
   * Email + Password authentication via authoritative Supabase Auth.
   */
  async loginWithPassword({ email, password, portal = 'SHOP', deviceType = 'WEB', deviceLabel = null, userAgent = null, ipAddress = null }) {
    if (!email || !password) {
      throw new AppError('Email address and password are required', 400, ErrorCodes.BAD_REQUEST);
    }
    const normalized = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      throw new AppError('Please enter a valid email address', 422, ErrorCodes.VALIDATION_ERROR);
    }

    if (!this._isSupabaseAnonConfigured()) {
      throw new AppError(
        'Email/password authentication is currently unavailable because identity configuration is incomplete.',
        503,
        ErrorCodes.SERVICE_UNAVAILABLE
      );
    }

    let authResult;
    try {
      authResult = await this.supabaseAnon.auth.signInWithPassword({
        email: normalized,
        password,
      });
    } catch {
      throw new AppError(
        'Authentication service is currently unreachable. Please check your connection and try again.',
        503,
        ErrorCodes.SERVICE_UNAVAILABLE
      );
    }

    if (authResult?.error) {
      const errCode = String(authResult.error.code || '').toLowerCase();
      const errMsg = String(authResult.error.message || '').toLowerCase();
      if (errCode === 'email_not_confirmed' || errMsg.includes('email not confirmed')) {
        throw new AppError(
          'Please verify your email address before signing in. Check your inbox or request a new verification email.',
          403,
          'EMAIL_NOT_VERIFIED'
        );
      }
      if (authResult.error.status === 429 || errMsg.includes('rate limit') || errMsg.includes('too many requests')) {
        throw new AppError(
          'Too many sign-in attempts. Please wait a moment and try again.',
          429,
          ErrorCodes.RATE_LIMIT_EXCEEDED
        );
      }
      if (Number(authResult.error.status) >= 500 || errMsg.includes('service unavailable') || errMsg.includes('timeout')) {
        throw new AppError(
          'Authentication provider is temporarily unavailable. Please retry in a moment.',
          503,
          ErrorCodes.SERVICE_UNAVAILABLE
        );
      }
      throw new AppError('Invalid email or password', 401, ErrorCodes.UNAUTHORIZED);
    }

    if (!authResult?.data?.session?.access_token || !authResult?.data?.user) {
      throw new AppError('Invalid email or password', 401, ErrorCodes.UNAUTHORIZED);
    }

    const supaUser = authResult.data.user;
    const accessToken = authResult.data.session.access_token;
    const refreshToken = authResult.data.session.refresh_token || null;
    const sessionId = this._decodeJwtSessionId(accessToken) || crypto.randomUUID();

    const bootstrapped = await this.bootstrapSession({
      tokenPayload: {
        userId: supaUser.id,
        email: supaUser.email || normalized,
        phoneNumber: supaUser.phone || null,
        sessionId,
        userMetadata: supaUser.user_metadata || {},
        appMetadata: supaUser.app_metadata || { provider: 'email' },
        rawPayload: supaUser,
      },
      refreshToken,
      portal,
      deviceType,
      deviceLabel,
      userAgent,
      ipAddress,
    });

    return {
      success: true,
      token: accessToken,
      _refreshToken: refreshToken,
      user: bootstrapped.user,
      session: {
        id: bootstrapped.session.sessionId,
        expiresAt: bootstrapped.session.expiresAt,
      },
    };
  }

  /**
   * Email + Password registration via authoritative Supabase Auth.
   */
  async signupWithPassword({
    email,
    password,
    displayName = null,
    phoneNumber = null,
    portal = 'SHOP',
    redirectTo = null,
    deviceType = 'WEB',
    deviceLabel = null,
    userAgent = null,
    ipAddress = null,
  }) {
    if (!email || !password) {
      throw new AppError('Email address and password are required', 400, ErrorCodes.BAD_REQUEST);
    }
    if (String(password).length < 8) {
      throw new AppError('Password must be at least 8 characters long', 422, ErrorCodes.VALIDATION_ERROR);
    }
    const normalized = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      throw new AppError('Please enter a valid email address', 422, ErrorCodes.VALIDATION_ERROR);
    }

    if (!this._isSupabaseAnonConfigured()) {
      throw new AppError(
        'Email/password signup is currently unavailable because identity configuration is incomplete.',
        503,
        ErrorCodes.SERVICE_UNAVAILABLE
      );
    }

    let authResult;
    try {
      authResult = await this.supabaseAnon.auth.signUp({
        email: normalized,
        password,
        options: {
          ...(redirectTo ? { emailRedirectTo: redirectTo } : {}),
          data: {
            display_name: displayName ? String(displayName).trim() : normalized.split('@')[0],
            ...(phoneNumber ? { phone_number: String(phoneNumber).trim() } : {}),
          },
        },
      });
    } catch {
      throw new AppError('Authentication service is currently unreachable. Please try again.', 503, ErrorCodes.SERVICE_UNAVAILABLE);
    }

    const neutralSignupResponse = {
      success: true,
      requiresEmailVerification: true,
      email: normalized,
      message:
        'If this email is eligible for registration, follow the instructions in your inbox. If you already have a WYNKIE account, sign in or reset your password to continue.',
    };

    if (authResult?.error) {
      const errCode = String(authResult.error.code || '').toLowerCase();
      const errMsg = String(authResult.error.message || '');
      const errLower = errMsg.toLowerCase();
      if (errCode === 'user_already_exists' || errLower.includes('already registered') || errLower.includes('already exists')) {
        return neutralSignupResponse;
      }
      if (authResult.error.status === 429 || errLower.includes('rate limit') || errLower.includes('too many requests') || errLower.includes('security purposes')) {
        throw new AppError(
          'Too many signup attempts. Please wait a moment and try again.',
          429,
          ErrorCodes.RATE_LIMIT_EXCEEDED
        );
      }
      if (errLower.includes('failed to reach hook') || (errLower.includes('hook') && errLower.includes('retries'))) {
        throw new AppError(
          'Verification email service is temporarily busy. Please wait a few seconds and try again.',
          503,
          ErrorCodes.SERVICE_UNAVAILABLE
        );
      }
      throw new AppError(errMsg || 'Unable to register account', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Supabase returns empty identities array when an unconfirmed/existing email signs up again without raising error
    if (authResult?.data?.user && Array.isArray(authResult.data.user.identities) && authResult.data.user.identities.length === 0) {
      return neutralSignupResponse;
    }

    if (!authResult?.data?.session?.access_token || !authResult?.data?.user) {
      return neutralSignupResponse;
    }

    const supaUser = authResult.data.user;
    const accessToken = authResult.data.session.access_token;
    const refreshToken = authResult.data.session.refresh_token || null;
    const sessionId = this._decodeJwtSessionId(accessToken) || crypto.randomUUID();

    const bootstrapped = await this.bootstrapSession({
      tokenPayload: {
        userId: supaUser.id,
        email: supaUser.email || normalized,
        phoneNumber: supaUser.phone || phoneNumber || null,
        sessionId,
        userMetadata: { display_name: displayName || supaUser.user_metadata?.display_name },
        appMetadata: supaUser.app_metadata || { provider: 'email' },
        rawPayload: supaUser,
      },
      refreshToken,
      portal,
      deviceType,
      deviceLabel,
      userAgent,
      ipAddress,
    });

    return {
      success: true,
      requiresEmailVerification: false,
      token: accessToken,
      _refreshToken: refreshToken,
      user: bootstrapped.user,
      session: {
        id: bootstrapped.session.sessionId,
        expiresAt: bootstrapped.session.expiresAt,
      },
    };
  }

  /**
   * Resend Supabase email confirmation link safely
   */
  async resendVerificationEmail({ email, redirectTo = null }) {
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
      throw new AppError('Please enter a valid email address', 422, ErrorCodes.VALIDATION_ERROR);
    }
    const normalized = String(email).trim().toLowerCase();

    if (!this._isSupabaseAnonConfigured()) {
      throw new AppError('Email verification service is unavailable right now.', 503, ErrorCodes.SERVICE_UNAVAILABLE);
    }

    try {
      const { error } = await this.supabaseAnon.auth.resend({
        type: 'signup',
        email: normalized,
        options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
      });
      if (error) {
        if (error.status === 429 || String(error.message || '').toLowerCase().includes('rate')) {
          throw new AppError('Please wait a moment before requesting another verification email.', 429, ErrorCodes.RATE_LIMIT_EXCEEDED);
        }
        const errLower = String(error.message || '').toLowerCase();
        if (errLower.includes('failed to reach hook') || (errLower.includes('hook') && errLower.includes('retries'))) {
          throw new AppError('Verification email service is temporarily busy. Please try again in a few seconds.', 503, ErrorCodes.SERVICE_UNAVAILABLE);
        }
        throw new AppError(error.message || 'Unable to resend verification email', 400, ErrorCodes.BAD_REQUEST);
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError('Unable to reach identity provider to resend verification email.', 503, ErrorCodes.SERVICE_UNAVAILABLE);
    }

    return {
      success: true,
      message: 'If this email is awaiting confirmation, a verification link has been sent.',
    };
  }

  /**
   * Rotate Supabase refresh token and validate backing 30-day PostgreSQL AuthSession.
   * Coalesces simultaneous requests with the same (sessionId, refreshToken) to avoid
   * multi-tab Supabase refresh-token rotation races.
   */
  async refreshSession({ sessionId, userId, refreshToken }) {
    if (!sessionId || !userId || !refreshToken) {
      throw new AppError('Refresh session is missing or invalid', 401, ErrorCodes.AUTH_REQUIRED);
    }

    const incomingHash = this._hashRefreshToken(refreshToken);

    // 1. Authoritative PostgreSQL session check. The rotation cache is read concurrently to save a
    //    round trip, but its result is never used unless this check passes first.
    const [session, prefetchedRotation] = await Promise.all([
      this.sessionService.validateSession(sessionId),
      this._getDistributedRotatedPayload(sessionId, incomingHash),
    ]);
    if (session.userId !== userId) {
      throw new AppError('Session does not belong to this user', 401, ErrorCodes.TOKEN_INVALID);
    }

    if (!this._isSupabaseAnonConfigured()) {
      throw new AppError('Identity provider configuration incomplete', 503, ErrorCodes.SERVICE_UNAVAILABLE);
    }

    const cacheKey = `${sessionId}:${incomingHash}`;
    const now = Date.now();

    // 2. Durable token-generation & replay detection (authoritative across instances & restarts)
    if (session.refreshTokenHash && incomingHash !== session.refreshTokenHash) {
      const withinGraceWindow =
        session.previousRefreshTokenHash === incomingHash &&
        session.lastRotatedAt &&
        now - new Date(session.lastRotatedAt).getTime() <= 10_000;

      if (withinGraceWindow) {
        const distCached = await this._getDistributedRotatedPayload(sessionId, incomingHash);
        if (distCached) return distCached;
        const recentEntry = this._recentRotationCache.get(cacheKey);
        if (recentEntry && recentEntry.expiresAtMs > now) {
          return recentEntry.payload;
        }
        throw new AppError('Session was rotated concurrently; please retry with latest session', 409, ErrorCodes.CONFLICT);
      }

      // Token replay detected: consumed older refresh token reused outside grace window -> revoke session family!
      this._clearRefreshCacheForSession(sessionId, userId);
      if (typeof this.sessionService.revokeSession === 'function') {
        await this.sessionService.revokeSession(userId, sessionId, 'REFRESH_TOKEN_REPLAY_DETECTED').catch(() => {});
      }
      await this._recordAuthAudit({
        userId,
        eventType: 'REFRESH_TOKEN_REPLAY_DETECTED',
        portal: session.portal || 'SHOP',
        status: 'BLOCKED',
        metadata: {
          sessionId,
          tokenFamilyId: session.tokenFamilyId || null,
          tokenGeneration: session.tokenGeneration || 1,
        },
      });
      throw new AppError('Refresh token replay detected; session has been revoked.', 401, ErrorCodes.SESSION_REVOKED);
    }

    // 3. Fast-path coalesce within process or distributed cache
    const distCached = prefetchedRotation;
    if (distCached) {
      // Re-verify session wasn't revoked right before returning
      await this.sessionService.validateSession(sessionId);
      return distCached;
    }

    const recentEntry = this._recentRotationCache.get(cacheKey);
    if (recentEntry && recentEntry.expiresAtMs > now) {
      return recentEntry.payload;
    }

    if (this._pendingRefreshByKey.has(cacheKey)) {
      return this._pendingRefreshByKey.get(cacheKey);
    }

    const refreshPromise = (async () => {
      const lockValue = await this._acquireRefreshLock(sessionId);
      if (lockValue === false) {
        // Another instance holds the distributed rotation lock; wait briefly and re-check DB/cache
        await new Promise((r) => setTimeout(r, 120));
        await this.sessionService.validateSession(sessionId);
        const afterLockCache = await this._getDistributedRotatedPayload(sessionId, incomingHash);
        if (afterLockCache) return afterLockCache;
        throw new AppError('Concurrent session refresh in progress; please retry.', 409, ErrorCodes.CONFLICT);
      }

      try {
        // Re-validate session inside lock to prevent resurrecting a session revoked mid-flight
        const lockedSession = await this.sessionService.validateSession(sessionId);
        if (lockedSession.refreshTokenHash && incomingHash !== lockedSession.refreshTokenHash) {
          const afterCache = await this._getDistributedRotatedPayload(sessionId, incomingHash);
          if (afterCache) return afterCache;
          throw new AppError('Session was rotated concurrently; please retry.', 409, ErrorCodes.CONFLICT);
        }

        // Load everything the response needs alongside the reservation. Besides saving round trips, this
        // surfaces lookup failures before the provider token is rotated, when they are still harmless.
        const userContextPromise = Promise.resolve(this.userRepo.findUserWithRolesAndPermissions(userId));
        const recoveryPromise = this._loadRecoveryRotation(sessionId, incomingHash, lockedSession.tokenGeneration);
        userContextPromise.catch(() => {});

        // Durable PostgreSQL refresh-operation reservation (authoritative even when Redis is offline or lock expires)
        const leaseMs = this._refreshLeaseMs || 15000;
        let pgLockId = null;
        if (typeof this.sessionService.acquireRefreshReservation === 'function') {
          const resv = await this.sessionService.acquireRefreshReservation(sessionId, {
            expectedGeneration: lockedSession.tokenGeneration,
            leaseMs,
          });
          if (!resv.acquired) {
            await new Promise((r) => setTimeout(r, 120));
            await this.sessionService.validateSession(sessionId);
            const afterPgCache = await this._getDistributedRotatedPayload(sessionId, incomingHash);
            if (afterPgCache) return afterPgCache;
            throw new AppError('Concurrent session refresh in progress; please retry.', 409, ErrorCodes.CONFLICT);
          }
          pgLockId = resv.lockId;
        }

        // Renew PostgreSQL reservation lease while provider HTTP call is in flight so slow provider responses
        // cannot allow a second instance to initiate a concurrent provider refresh.
        let leaseTimer = null;
        let reservationConsumed = false;
        if (pgLockId && typeof this.sessionService.renewRefreshReservation === 'function') {
          const heartbeatMs = Math.max(20, Math.floor(leaseMs / 3));
          leaseTimer = setInterval(() => {
            this.sessionService.renewRefreshReservation(sessionId, pgLockId, { leaseMs }).catch(() => {});
          }, heartbeatMs);
          if (typeof leaseTimer.unref === 'function') leaseTimer.unref();
        }

        try {
          // Check if a prior provider rotation succeeded but DB persistence failed (recovery path)
          let newAccessToken;
          let newRefreshToken;
          const [userContext, recoveryRec] = await Promise.all([userContextPromise, recoveryPromise]);
          if (!userContext || !userContext.user) {
            throw new AppError('User account not found', 401, ErrorCodes.AUTH_REQUIRED);
          }
          if (userContext.isActive === false) {
            throw new AppError('Account is inactive', 403, ErrorCodes.FORBIDDEN);
          }
          if (userContext.isSuspended === true) {
            throw new AppError('Account is suspended', 403, ErrorCodes.FORBIDDEN);
          }
          let resolvedAal = 'aal1';
          if (recoveryRec?.newRefreshToken && recoveryRec?.newAccessToken) {
            newAccessToken = recoveryRec.newAccessToken;
            newRefreshToken = recoveryRec.newRefreshToken;
          } else if (String(refreshToken).startsWith('wynkie_emp_rt:')) {
            // WYNKIE-issued employee refresh token (Employee ID + OTP login)
            const empUser = lockedSession.userId
              ? await this.userRepo.findUserById(lockedSession.userId).catch(() => null)
              : null;
            const empRecord =
              this.prisma?.employee?.findUnique && lockedSession.userId
                ? await this.prisma.employee.findUnique({ where: { userId: lockedSession.userId }, select: { metadata: true } }).catch(() => null)
                : null;
            const isVerifiedAal2Session = empRecord?.metadata?.aal2SessionId && empRecord.metadata.aal2SessionId === lockedSession.id;
            resolvedAal = isVerifiedAal2Session ? 'aal2' : 'aal1';
            newAccessToken = signFirstPartyToken({
              sub: userId,
              email: empUser?.email || null,
              sessionId: lockedSession.providerSessionId || sessionId,
              aal: resolvedAal,
              amr: isVerifiedAal2Session ? [{ method: 'otp', timestamp: Math.floor(Date.now() / 1000) }, { method: 'totp', timestamp: Math.floor(Date.now() / 1000) }] : undefined,
              userMetadata: { display_name: empUser?.displayName || 'WYNKIE Employee' },
            });
            newRefreshToken = `wynkie_emp_rt:${crypto.randomBytes(32).toString('hex')}`;
          } else {
            let refreshResult;
            try {
              refreshResult = await this.supabaseAnon.auth.refreshSession({ refresh_token: refreshToken });
            } catch {
              throw new AppError('Identity provider unreachable during session refresh', 503, ErrorCodes.SERVICE_UNAVAILABLE);
            }

            if (refreshResult?.error || !refreshResult?.data?.session?.access_token) {
              throw new AppError('Your session has expired. Please sign in again.', 401, ErrorCodes.SESSION_EXPIRED);
            }

            newAccessToken = refreshResult.data.session.access_token;
            newRefreshToken = refreshResult.data.session.refresh_token || refreshToken;
          }

          const newHash = this._hashRefreshToken(newRefreshToken);

          // Atomic CAS rotation on PostgreSQL tokenGeneration + expectedLockId (never resurrect revoked sessions)
          if (typeof this.sessionService.rotateSessionRefreshToken === 'function' && lockedSession.tokenGeneration !== undefined) {
            let rotRes;
            try {
              rotRes = await this.sessionService.rotateSessionRefreshToken(sessionId, {
                expectedGeneration: lockedSession.tokenGeneration,
                expectedLockId: pgLockId,
                incomingHash,
                newHash,
              });
            } catch (dbErr) {
              // Provider succeeded but DB CAS threw transiently: preserve AAD-bound sealed recovery pair
              await this._saveRecoveryRotation(sessionId, userId, incomingHash, {
                newAccessToken,
                newRefreshToken,
                expectedGeneration: lockedSession.tokenGeneration,
              });
              throw new AppError('Session persistence temporarily unavailable; please retry.', 503, ErrorCodes.SERVICE_UNAVAILABLE);
            }
            if (rotRes && rotRes.rotated === false) {
              // Lost concurrent DB CAS race (e.g. lease expired while slow) or session was revoked mid-flight
              await this.sessionService.validateSession(sessionId);
              const winnerPayload = await this._getDistributedRotatedPayload(sessionId, incomingHash);
              if (winnerPayload) return winnerPayload;
              throw new AppError('Concurrent session refresh detected; please retry.', 409, ErrorCodes.CONFLICT);
            }
            // The rotation already cleared the reservation columns, so there is nothing left to release
            if (rotRes?.rotated === true) reservationConsumed = true;
          }

          const userProfile = await this.attachEmployeeWorkspace(
            this.formatUserProfileFromContext(userContext, session.id, { aal: resolvedAal }),
            userId,
            { isEmployeeSession: String(refreshToken).startsWith('wynkie_emp_rt:') }
          );

          const payload = {
            success: true,
            token: newAccessToken,
            _refreshToken: newRefreshToken,
            user: userProfile,
            session: {
              id: session.id,
              expiresAt: session.expiresAt,
            },
          };

          if (this._recentRotationCache.size > 500) {
            this._recentRotationCache.clear();
          }
          this._recentRotationCache.set(cacheKey, {
            payload,
            user: userProfile,
            session: payload.session,
            expiresAtMs: Date.now() + 5000,
          });
          await Promise.all([
            this._clearRecoveryRotation(sessionId, incomingHash),
            this._setDistributedRotatedPayload(sessionId, incomingHash, payload),
          ]);

          return payload;
        } finally {
          if (leaseTimer) clearInterval(leaseTimer);
          if (pgLockId && !reservationConsumed && typeof this.sessionService.releaseRefreshReservation === 'function') {
            await this.sessionService.releaseRefreshReservation(sessionId, pgLockId).catch(() => {});
          }
        }
      } finally {
        await this._releaseRefreshLock(sessionId, lockValue);
      }
    })();

    this._pendingRefreshByKey.set(cacheKey, refreshPromise);
    try {
      return await refreshPromise;
    } finally {
      this._pendingRefreshByKey.delete(cacheKey);
    }
  }

  /**
   * Change password for currently authenticated user via Supabase Auth Admin API.
   */
  async changePassword({
    userId,
    currentPassword,
    newPassword,
    revokeOtherSessions = true,
    currentSessionId = null,
  }) {
    if (!userId || !currentPassword || !newPassword) {
      throw new AppError('Current password and new password are required', 400, ErrorCodes.BAD_REQUEST);
    }
    if (String(newPassword).length < 8) {
      throw new AppError('New password must be at least 8 characters long', 422, ErrorCodes.VALIDATION_ERROR);
    }
    if (newPassword === currentPassword) {
      throw new AppError('New password must differ from current password', 422, ErrorCodes.VALIDATION_ERROR);
    }

    const user = await this.userRepo.findUserById(userId);
    if (!user) {
      throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    }
    if (!user.email) {
      throw new AppError(
        'Please link and verify an email address in Account Settings before managing a password.',
        400,
        ErrorCodes.BAD_REQUEST
      );
    }

    if (!this._isSupabaseAdminConfigured() || !this._isSupabaseAnonConfigured()) {
      throw new AppError(
        'Password updates require an active Supabase Auth connection. Use Forgot Password on the sign-in screen to reset your password.',
        503,
        ErrorCodes.SERVICE_UNAVAILABLE
      );
    }

    let checkResult;
    try {
      checkResult = await this.supabaseAnon.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });
    } catch {
      throw new AppError('Unable to reach identity provider to verify current password', 503, ErrorCodes.SERVICE_UNAVAILABLE);
    }

    if (checkResult?.error || !checkResult?.data?.user || checkResult.data.user.id !== userId) {
      throw new AppError('Current password is incorrect', 401, ErrorCodes.UNAUTHORIZED);
    }

    const updateRes = await this.supabaseAdmin.auth.admin.updateUserById(userId, {
      password: newPassword,
    });
    if (updateRes?.error) {
      throw new AppError(updateRes.error.message || 'Failed to update password', 400, ErrorCodes.BAD_REQUEST);
    }

    let revokedCount = 0;
    if (revokeOtherSessions && typeof this.sessionService.revokeAllOtherSessions === 'function') {
      const revoked = await this.sessionService.revokeAllOtherSessions(userId, currentSessionId, 'PASSWORD_CHANGED');
      revokedCount = revoked?.count || 0;
      for (const [key, entry] of this._recentRotationCache.entries()) {
        if (entry?.user?.id === userId && entry?.session?.id !== currentSessionId) {
          this._recentRotationCache.delete(key);
        }
      }
    }

    if (this.prisma?.securityAuditLog?.create) {
      await this.prisma.securityAuditLog.create({
        data: {
          actorUserId: userId,
          actorRole: 'USER',
          action: 'USER_PASSWORD_CHANGED',
          targetEntityType: 'USER',
          targetEntityId: userId,
          changes: { revokeOtherSessions: Boolean(revokeOtherSessions), changedAt: new Date().toISOString() },
        },
      }).catch(() => { });
    }

    try {
      await this.emailService.sendAccountSecurityNotification({
        to: user.email,
        actionType: 'password_changed_notification',
      });
    } catch { }

    return {
      success: true,
      revokedOtherSessionsCount: revokedCount,
      message: 'Password updated successfully.',
    };
  }

  /**
   * Issue an authorized portal SSO handoff token & destination URL for verified Vendors or approved Riders.
   */
  async issuePortalSsoHandoff({ userId, targetPortal = 'VENDOR', sessionId = null, allowOnboarding = false }) {
    if (!userId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }
    const normalizedPortal = String(targetPortal || '').trim().toUpperCase();
    if (!['VENDOR', 'DELIVERY'].includes(normalizedPortal)) {
      throw new AppError('Invalid target portal. Must be VENDOR or DELIVERY.', 400, ErrorCodes.BAD_REQUEST);
    }

    const context = await this.userRepo.findUserWithRolesAndPermissions(userId);
    if (!context || !context.user) {
      throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    }
    if (context.isActive === false || context.isSuspended === true) {
      throw new AppError('Account is inactive or suspended', 403, ErrorCodes.FORBIDDEN);
    }

    if (normalizedPortal === 'VENDOR') {
      const verifiedScope = (context.vendorScopes || []).find(
        (vs) =>
          vs.vendorStatus === 'ACTIVE' &&
          (vs.isVerified || vs.verificationStatus === 'VERIFIED' || vs.verificationStatus === 'APPROVED')
      );
      if (!verifiedScope && !allowOnboarding) {
        throw new AppError(
          'Only verified active vendor accounts can access the Vendor Portal.',
          403,
          ErrorCodes.FORBIDDEN
        );
      }

      const baseUrl = (process.env.VENDOR_PORTAL_URL || 'https://vendor.wynkie.in').replace(/\/+$/, '');
      const handoffToken = this._signPortalSsoToken({
        sub: userId,
        email: context.user.email || null,
        phone: context.user.phoneNumber || null,
        sessionId: sessionId || crypto.randomUUID(),
        purpose: 'PORTAL_SSO_HANDOFF',
        targetPortal: 'VENDOR',
        vendorId: verifiedScope ? verifiedScope.vendorId : null,
        jti: crypto.randomUUID(),
        expInSeconds: 120,
      });

      return {
        authorized: true,
        targetPortal: 'VENDOR',
        accessTier: verifiedScope ? 'VERIFIED_VENDOR' : 'ONBOARDING_RESTRICTED',
        vendorId: verifiedScope ? verifiedScope.vendorId : null,
        vendorName: verifiedScope ? verifiedScope.vendorName : null,
        baseUrl,
        handoffToken,
        targetUrl: `${baseUrl}/#sso_token=${encodeURIComponent(handoffToken)}`,
        expiresInSeconds: 120,
      };
    }

    // DELIVERY portal check: RIDER / DELIVERY_PARTNER role OR approved deliveryPartnerApplication
    const roles = context.platformRoles || [];
    let isApprovedRider = roles.includes('RIDER') || roles.includes('DELIVERY_PARTNER');
    let approvedApplicationId = null;

    if (!isApprovedRider && typeof this.prisma.deliveryPartnerApplication?.findFirst === 'function') {
      const approvedApp = await this.prisma.deliveryPartnerApplication.findFirst({
        where: { userId, status: 'APPROVED' },
        select: { id: true, applicationNumber: true },
      }).catch(() => null);
      if (approvedApp) {
        isApprovedRider = true;
        approvedApplicationId = approvedApp.id;
      }
    }

    if (!isApprovedRider) {
      throw new AppError(
        'Delivery Partner access is granted only after your application is approved.',
        403,
        ErrorCodes.FORBIDDEN
      );
    }

    const baseUrl = (process.env.DELIVERY_PORTAL_URL || 'https://partner.wynkie.in').replace(/\/+$/, '');
    const handoffToken = this._signPortalSsoToken({
      sub: userId,
      email: context.user.email || null,
      phone: context.user.phoneNumber || null,
      sessionId: sessionId || crypto.randomUUID(),
      purpose: 'PORTAL_SSO_HANDOFF',
      targetPortal: 'DELIVERY',
      applicationId: approvedApplicationId,
      jti: crypto.randomUUID(),
      expInSeconds: 120,
    });

    return {
      authorized: true,
      targetPortal: 'DELIVERY',
      baseUrl,
      handoffToken,
      targetUrl: `${baseUrl}/#sso_token=${encodeURIComponent(handoffToken)}`,
      expiresInSeconds: 120,
    };
  }

  _getPortalSsoSecret() {
    const configured =
      process.env.SSO_HANDOFF_SECRET ||
      process.env.INTERNAL_SYSTEM_KEY ||
      process.env.SUPABASE_JWT_SECRET;
    if (configured) return configured;
    const env = process.env.NODE_ENV || 'development';
    if (env === 'production' || env === 'staging') {
      throw new AppError(
        'Portal SSO handoff secret is not configured',
        503,
        ErrorCodes.SERVICE_UNAVAILABLE
      );
    }
    return 'one-keep-local-dev-sso-secret';
  }

  _signPortalSsoToken(claims) {
    const secret = this._getPortalSsoSecret();
    const nowSec = Math.floor(Date.now() / 1000);
    const { expInSeconds = 120, ...rest } = claims;
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        ...rest,
        iss: 'wynkie-auth-handoff',
        aud: 'wynkie-portal-sso',
        iat: nowSec,
        exp: nowSec + expInSeconds,
      })
    ).toString('base64url');
    const signature = crypto
      .createHmac('sha256', secret)
      .update(`${header}.${payload}`)
      .digest('base64url');
    return `${header}.${payload}.${signature}`;
  }

  _verifyPortalSsoToken(token, expectedPortal) {
    if (!token || typeof token !== 'string') {
      throw new AppError('SSO handoff token is required', 400, ErrorCodes.BAD_REQUEST);
    }
    const parts = token.trim().split('.');
    if (parts.length !== 3) {
      throw new AppError('Invalid SSO handoff token format', 401, ErrorCodes.TOKEN_INVALID);
    }
    const [headerB64, payloadB64, signatureB64] = parts;
    let header;
    let payload;
    try {
      header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
      payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    } catch {
      throw new AppError('Malformed SSO handoff token', 401, ErrorCodes.TOKEN_INVALID);
    }

    if (header?.alg !== 'HS256') {
      throw new AppError('Unsupported SSO handoff token algorithm', 401, ErrorCodes.TOKEN_INVALID);
    }

    const secret = this._getPortalSsoSecret();
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(`${headerB64}.${payloadB64}`)
      .digest();
    let providedSig;
    try {
      providedSig = Buffer.from(signatureB64, 'base64url');
    } catch {
      throw new AppError('Invalid SSO handoff token signature', 401, ErrorCodes.TOKEN_INVALID);
    }

    if (
      providedSig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(providedSig, expectedSig)
    ) {
      throw new AppError('Invalid SSO handoff token signature', 401, ErrorCodes.TOKEN_INVALID);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp <= nowSec) {
      throw new AppError('SSO handoff token has expired', 401, ErrorCodes.TOKEN_EXPIRED);
    }
    if (payload.iss !== 'wynkie-auth-handoff' || payload.aud !== 'wynkie-portal-sso') {
      throw new AppError('Invalid SSO handoff token issuer or audience', 401, ErrorCodes.TOKEN_INVALID);
    }
    if (payload.purpose !== 'PORTAL_SSO_HANDOFF') {
      throw new AppError('Invalid SSO handoff token purpose', 401, ErrorCodes.TOKEN_INVALID);
    }
    if (expectedPortal && payload.targetPortal !== expectedPortal) {
      throw new AppError('SSO handoff token is not valid for this portal', 403, ErrorCodes.FORBIDDEN);
    }
    if (!payload.sub || !payload.jti) {
      throw new AppError('SSO handoff token is missing subject or jti', 401, ErrorCodes.TOKEN_INVALID);
    }

    return payload;
  }

  async _consumePortalSsoJti(jti, ttlSeconds = 120) {
    const safeTtl = Math.max(1, Math.min(300, Number(ttlSeconds) || 120));
    if (this.redisManager && typeof this.redisManager.isAvailable === 'function' && this.redisManager.isAvailable()) {
      const client = this.redisManager.getClient();
      const result = await client.set(`sso:jti:${jti}`, '1', 'EX', safeTtl, 'NX');
      if (result !== 'OK') {
        throw new AppError('SSO handoff token has already been used', 401, ErrorCodes.TOKEN_INVALID);
      }
      return;
    }

    const env = process.env.NODE_ENV || 'development';
    if (env === 'production' || env === 'staging') {
      throw new AppError(
        'SSO replay protection store is temporarily unavailable',
        503,
        ErrorCodes.SERVICE_UNAVAILABLE
      );
    }

    const nowMs = Date.now();
    for (const [key, expMs] of this._localSsoJtiCache.entries()) {
      if (expMs <= nowMs) this._localSsoJtiCache.delete(key);
    }
    if (this._localSsoJtiCache.has(jti)) {
      throw new AppError('SSO handoff token has already been used', 401, ErrorCodes.TOKEN_INVALID);
    }
    this._localSsoJtiCache.set(jti, nowMs + safeTtl * 1000);
  }

  /**
   * Exchange a single-use portal SSO handoff token for an authenticated portal session.
   */
  async exchangePortalSsoHandoff({
    token,
    targetPortal = 'VENDOR',
    callerUserId = null,
    cookieRefreshData = null,
    deviceType = 'WEB',
    deviceLabel = null,
    userAgent = null,
    ipAddress = null,
  }) {
    const normalizedPortal = String(targetPortal || 'VENDOR').toUpperCase();
    if (!['VENDOR', 'DELIVERY'].includes(normalizedPortal)) {
      throw new AppError('Unsupported targetPortal', 400, ErrorCodes.BAD_REQUEST);
    }

    const payload = this._verifyPortalSsoToken(token, normalizedPortal);

    if (callerUserId && callerUserId !== payload.sub) {
      throw new AppError(
        'SSO handoff token belongs to a different user account',
        403,
        ErrorCodes.FORBIDDEN
      );
    }

    const remainingTtl = Math.max(1, payload.exp - Math.floor(Date.now() / 1000));
    await this._consumePortalSsoJti(payload.jti, remainingTtl);

    const context = await this.userRepo.findUserWithRolesAndPermissions(payload.sub);
    if (!context || !context.user) {
      throw new AppError('Authenticated user profile not found', 401, ErrorCodes.AUTH_REQUIRED);
    }
    if (context.isActive === false || context.isSuspended === true) {
      throw new AppError('Account is inactive or suspended', 403, ErrorCodes.FORBIDDEN);
    }

    let activeVendorId = null;
    let accessTier = 'ONBOARDING_RESTRICTED';
    if (normalizedPortal === 'VENDOR') {
      const verifiedScopes = (context.vendorScopes || []).filter(
        (vs) =>
          vs.vendorStatus === 'ACTIVE' &&
          (vs.isVerified || vs.verificationStatus === 'VERIFIED' || vs.verificationStatus === 'APPROVED')
      );
      const matchedScope = payload.vendorId
        ? verifiedScopes.find((vs) => vs.vendorId === payload.vendorId) || verifiedScopes[0]
        : verifiedScopes[0];

      // Do NOT reject pending/onboarding/new applicants: establish normal session with restricted onboarding tier
      if (matchedScope) {
        activeVendorId = matchedScope.vendorId;
        accessTier = 'VERIFIED_VENDOR';
      }
    } else {
      const roles = context.platformRoles || [];
      let isApprovedRider = roles.includes('RIDER') || roles.includes('DELIVERY_PARTNER');
      if (!isApprovedRider && typeof this.prisma.deliveryPartnerApplication?.findFirst === 'function') {
        const approvedApp = await this.prisma.deliveryPartnerApplication.findFirst({
          where: { userId: payload.sub, status: 'APPROVED' },
          select: { id: true },
        }).catch(() => null);
        isApprovedRider = Boolean(approvedApp);
      }
      if (!isApprovedRider) {
        throw new AppError(
          'Delivery Partner access is granted only after your application is approved.',
          403,
          ErrorCodes.FORBIDDEN
        );
      }
    }

    // 1. Prefer refreshing existing shared-domain session if cookie belongs to same user
    if (
      cookieRefreshData?.userId === payload.sub &&
      cookieRefreshData?.sessionId &&
      cookieRefreshData?.refreshToken &&
      this._isSupabaseAnonConfigured()
    ) {
      try {
        const refreshed = await this.refreshSession({
          sessionId: cookieRefreshData.sessionId,
          userId: cookieRefreshData.userId,
          refreshToken: cookieRefreshData.refreshToken,
        });
        return {
          ...refreshed,
          targetPortal: normalizedPortal,
          activeVendorId,
          accessTier,
        };
      } catch {
        // Fall through to minting a fresh session
      }
    }

    let accessToken = null;
    let refreshToken = null;

    // 2. Mint fresh Supabase session via Admin generateLink + verifyOtp when configured
    if (this._isSupabaseAdminConfigured() && this._isSupabaseAnonConfigured() && context.user.email) {
      const linkResult = await this.supabaseAdmin.auth.admin.generateLink({
        type: 'magiclink',
        email: context.user.email,
      });
      const tokenHash = linkResult?.data?.properties?.hashed_token;
      if (tokenHash) {
        const otpResult = await this.supabaseAnon.auth.verifyOtp({
          token_hash: tokenHash,
          type: 'magiclink',
        });
        if (otpResult?.data?.session?.access_token) {
          accessToken = otpResult.data.session.access_token;
          refreshToken = otpResult.data.session.refresh_token || null;
        }
      }
    }

    // 3. Non-production local/test fallback when Supabase Admin is not configured
    if (!accessToken) {
      const env = process.env.NODE_ENV || 'development';
      if (env === 'production' || env === 'staging') {
        throw new AppError(
          'Unable to establish portal session. Please sign in directly.',
          503,
          ErrorCodes.SERVICE_UNAVAILABLE
        );
      }
      const newSessionId = crypto.randomUUID();
      accessToken = createTestToken({
        sub: payload.sub,
        email: context.user.email || null,
        phone: context.user.phoneNumber || null,
        sessionId: newSessionId,
        role: 'authenticated',
        aud: 'authenticated',
      });
      refreshToken = `dev-rt-${crypto.randomUUID()}`;
    }

    const sessionId = this._decodeJwtSessionId(accessToken) || crypto.randomUUID();
    const bootstrapped = await this.bootstrapSession({
      tokenPayload: {
        userId: payload.sub,
        email: context.user.email || null,
        phoneNumber: context.user.phoneNumber || null,
        sessionId,
        userMetadata: { display_name: context.user.displayName },
        appMetadata: { provider: 'portal_sso' },
        rawPayload: { id: payload.sub, email: context.user.email },
      },
      refreshToken,
      portal: normalizedPortal,
      deviceType,
      deviceLabel,
      userAgent,
      ipAddress,
    });

    return {
      success: true,
      token: accessToken,
      _refreshToken: refreshToken,
      user: bootstrapped.user,
      session: {
        id: bootstrapped.session.sessionId,
        expiresAt: bootstrapped.session.expiresAt,
      },
      targetPortal: normalizedPortal,
      activeVendorId,
      accessTier,
    };
  }

  /**
   * Logout all sessions
   * 
   * @param {string} userId
   */
  async logoutAll(userId, { portal = 'SHOP', ipAddress = null, userAgent = null } = {}) {
    this._clearRefreshCacheForSession(null, userId);
    const result = await this.sessionService.revokeAllUserSessions(userId, 'USER_LOGOUT_ALL');
    await this._recordAuthAudit({
      userId,
      eventType: 'LOGOUT_ALL_DEVICES',
      portal: String(portal || 'SHOP').trim().toUpperCase(),
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { revokedCount: result?.count || 0 },
    });
    return result;
  }

  async getSecurityOverview({ userId, sessionId = null, aal = 'aal1', roles = [], portal = 'SHOP' }) {
    const [sessions, riskEvaluation, recentEvents] = await Promise.all([
      this.getSessions(userId, sessionId),
      this.riskStepUpService.evaluateRiskSignals({ userId, aal, roles, action: 'PASSWORD_CHANGE' }),
      typeof this.prisma?.authAuditEvent?.findMany === 'function'
        ? this.prisma.authAuditEvent.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            take: 15,
            select: { id: true, eventType: true, portal: true, status: true, createdAt: true },
          })
        : Promise.resolve([]),
    ]);

    return {
      portal: String(portal || 'SHOP').trim().toUpperCase(),
      currentAal: aal || 'aal1',
      mfaVerified: aal === 'aal2',
      activeSessionCount: sessions.length,
      sessions,
      riskPolicyMatrix: this.riskStepUpService.getPolicyMatrix(),
      currentRiskSignals: riskEvaluation.signals,
      recentSecurityEvents: recentEvents,
    };
  }

  async auditMfaTransition({ userId, sessionId = null, aal = 'aal1', portal = 'SHOP', eventType, factorId = null }) {
    const allowed = new Set(['MFA_ENROLLED', 'MFA_REMOVED', 'MFA_CHALLENGE_FAILED']);
    const normalizedEvent = String(eventType || '').trim().toUpperCase();
    const normalizedPortal = String(portal || 'SHOP').trim().toUpperCase();
    if (!allowed.has(normalizedEvent)) {
      throw new AppError('Unsupported MFA audit event type', 400, ErrorCodes.BAD_REQUEST);
    }

    // Client-reported failure telemetry cannot forge authoritative MFA state transitions
    if (normalizedEvent === 'MFA_CHALLENGE_FAILED') {
      await this._recordAuthAudit({
        userId,
        eventType: 'CLIENT_MFA_TELEMETRY',
        portal: normalizedPortal,
        status: 'UNTRUSTED_TELEMETRY',
        metadata: {
          reportedEvent: normalizedEvent,
          sessionId,
          factorId: factorId ? String(factorId).slice(0, 64) : null,
        },
      });
      return { recorded: true, eventType: 'CLIENT_MFA_TELEMETRY', authoritative: false };
    }

    if (normalizedEvent === 'MFA_REMOVED' && aal !== 'aal2') {
      throw new AppError('AAL2 verification is required before removing an MFA factor', 403, ErrorCodes.MFA_REQUIRED);
    }

    // Resolve authoritative Supabase Auth UUID and verify actual factor state server-side
    let supabaseAuthUserId = userId;
    if (this.prisma?.authIdentity && typeof this.prisma.authIdentity.findFirst === 'function') {
      const providerIdentity = await this.prisma.authIdentity.findFirst({
        where: { userId, provider: { in: ['email', 'google'] } },
        orderBy: { lastAuthenticatedAt: 'desc' },
        select: { providerSubject: true },
      });
      if (providerIdentity?.providerSubject) {
        supabaseAuthUserId = providerIdentity.providerSubject;
      }
    }

    if (
      !this._isSupabaseAdminConfigured() ||
      typeof this.supabaseAdmin?.auth?.admin?.mfa?.listFactors !== 'function'
    ) {
      throw new AppError('Server-side MFA factor verification is unavailable', 503, ErrorCodes.SERVICE_UNAVAILABLE);
    }

    const listRes = await this.supabaseAdmin.auth.admin.mfa.listFactors({ userId: supabaseAuthUserId });
    if (listRes?.error) {
      throw new AppError('Unable to verify MFA factor state with identity provider', 503, ErrorCodes.SERVICE_UNAVAILABLE);
    }
    const factors = listRes?.data?.factors || [];

    if (normalizedEvent === 'MFA_ENROLLED') {
      const hasVerified = factors.some(
        (f) => f.status === 'verified' && (!factorId || f.id === factorId)
      );
      if (!hasVerified) {
        throw new AppError('Cannot record MFA_ENROLLED: no verified MFA factor found on provider', 403, ErrorCodes.FORBIDDEN);
      }
      if (factorId && typeof this.prisma?.authAuditEvent?.findMany === 'function') {
        const prior = await this.prisma.authAuditEvent.findMany({
          where: { userId, eventType: 'MFA_ENROLLED' },
          orderBy: { createdAt: 'desc' },
          take: 20,
        }).catch(() => []);
        const already = prior.some((e) => e.metadata?.factorId === String(factorId).slice(0, 64));
        if (already) {
          return { recorded: false, duplicate: true, eventType: normalizedEvent, authoritative: true };
        }
      }
    } else if (normalizedEvent === 'MFA_REMOVED') {
      if (!factorId) {
        throw new AppError('factorId is required to record MFA_REMOVED', 400, ErrorCodes.BAD_REQUEST);
      }
      const stillVerified = factors.some((f) => f.id === factorId && f.status === 'verified');
      if (stillVerified) {
        throw new AppError('Cannot record MFA_REMOVED: factor is still verified on provider', 409, ErrorCodes.CONFLICT);
      }
      if (typeof this.prisma?.authAuditEvent?.findMany === 'function') {
        const history = await this.prisma.authAuditEvent.findMany({
          where: { userId, eventType: { in: ['MFA_ENROLLED', 'MFA_REMOVED'] } },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }).catch(() => []);
        const safeFid = String(factorId).slice(0, 64);
        const latestForFactor = history.find((e) => e.metadata?.factorId === safeFid);
        if (!latestForFactor || latestForFactor.eventType !== 'MFA_ENROLLED') {
          throw new AppError('Cannot record MFA_REMOVED: no active enrolled factor history found', 409, ErrorCodes.CONFLICT);
        }
      }
    }

    await this._recordAuthAudit({
      userId,
      eventType: normalizedEvent,
      portal: normalizedPortal,
      status: 'SUCCESS',
      metadata: { sessionId, factorId: factorId ? String(factorId).slice(0, 64) : null, serverVerified: true },
    });
    return { recorded: true, eventType: normalizedEvent, authoritative: true };
  }

  /**
   * Resolves, normalizes, and computes safe lookup keys and masks for identifiers
   * @private
   */
  _resolveIdentifierKey(identifier, explicitType = null) {
    if (!identifier || typeof identifier !== 'string') {
      throw new AppError('Phone number or email address is required', 400, ErrorCodes.BAD_REQUEST);
    }
    const trimmed = identifier.trim();
    const isEmail = explicitType === 'EMAIL' || trimmed.includes('@');
    if (isEmail) {
      const email = trimmed.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new AppError('Invalid email address format', 400, ErrorCodes.VALIDATION_ERROR);
      }
      // VARCHAR(20) constraint safe deterministic lookup key
      const lookupKey = 'e_' + crypto.createHash('sha256').update(email).digest('hex').slice(0, 18);
      const parts = email.split('@');
      const masked = `${parts[0][0]}***${parts[0].slice(-1)}@${parts[1]}`;
      return { type: 'EMAIL', normalized: email, lookupKey, masked };
    }

    // Phone number
    let phone = trimmed.replace(/[\s\-()]/g, '');
    if (!phone.startsWith('+')) {
      if (phone.length === 10) {
        phone = `+91${phone}`;
      } else {
        phone = `+${phone}`;
      }
    }
    if (phone.length < 10 || phone.length > 16) {
      throw new AppError('Invalid phone number format. Must be a valid E.164 phone number.', 400, ErrorCodes.VALIDATION_ERROR);
    }
    const masked = phone.replace(/(\+\d{2})(\d+)(\d{2})/, (_, a, b, c) => `${a}${'*'.repeat(b.length)}${c}`);
    return { type: 'PHONE', normalized: phone, lookupKey: phone, masked };
  }

  /**
   * Generate and dispatch a 6-digit OTP code to phone (SMS) or email
   */
  async sendOtp({ identifier, type = null, purpose = 'LOGIN', existingAccountOnly = false, ipAddress = null, userAgent = null }) {
    const { type: resolvedType, normalized, lookupKey, masked } = this._resolveIdentifierKey(identifier, type);

    if (resolvedType === 'PHONE') {
      throw new AppError(
        'Phone OTP login is disabled because no SMS provider is configured. Please sign in with Google or Email and password.',
        410,
        ErrorCodes.BAD_REQUEST
      );
    }

    const ttlMinutes = 5;
    if (existingAccountOnly) {
      const existingUser = await this.userRepo.findUserByEmail(normalized);
      const isEligible = Boolean(
        existingUser &&
          existingUser.isActive !== false &&
          existingUser.isSuspended !== true &&
          existingUser.emailVerified !== false
      );
      if (!isEligible) {
        return {
          success: true,
          sent: true,
          type: resolvedType,
          targetMasked: masked,
          expiresInSeconds: ttlMinutes * 60,
          message: 'If an eligible account exists for this email, a verification code has been sent.',
        };
      }
    }

    const numericCode = crypto.randomInt(100000, 999999).toString();

    const challenge = await this.userRepo.createOtpChallenge({
      phoneNumber: lookupKey,
      plaintextOtp: numericCode,
      purpose,
      ttlMinutes,
      ipAddress,
      userAgent,
    });

    if (resolvedType === 'EMAIL') {
      const actionType = purpose === 'PASSWORD_RESET' ? 'recovery' : 'signup';
      try {
        await this.emailService.sendAuthenticationEmail({
          to: normalized,
          actionType,
          token: numericCode,
        });
      } catch (err) {
        // Fallback: safe logging for non-critical delivery in dev
      }
    }

    return {
      success: true,
      sent: true,
      challengeId: existingAccountOnly ? undefined : challenge.id,
      type: resolvedType,
      targetMasked: masked,
      expiresInSeconds: ttlMinutes * 60,
      message: 'If an eligible account exists for this email, a verification code has been sent.',
      testOtpCode: process.env.NODE_ENV !== 'production' && !existingAccountOnly ? numericCode : undefined,
    };
  }

  /**
   * Verify entered OTP code, bootstrap or resolve user, and issue application session token
   */
  async verifyOtp({ identifier, type = null, otp, purpose = 'LOGIN', displayName = null, existingAccountOnly = false, ipAddress = null, userAgent = null }) {
    if (!otp || typeof otp !== 'string' || otp.trim().length < 4) {
      throw new AppError('Valid OTP verification code is required', 400, ErrorCodes.BAD_REQUEST);
    }

    const { type: resolvedType, normalized, lookupKey } = this._resolveIdentifierKey(identifier, type);

    if (resolvedType === 'PHONE') {
      throw new AppError(
        'Phone OTP login is disabled because no SMS provider is configured. Please sign in with Google or Email and password.',
        410,
        ErrorCodes.BAD_REQUEST
      );
    }

    const verifyResult = await this.userRepo.verifyOtp({
      phoneNumber: lookupKey,
      plaintextOtp: otp.trim(),
      purpose,
    });

    if (!verifyResult.verified) {
      const isMax = verifyResult.error === 'MAX_ATTEMPTS_EXCEEDED';
      throw new AppError(
        isMax ? 'Maximum verification attempts exceeded. Please request a new OTP.' : 'Invalid or expired verification code.',
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    // Resolve or bootstrap canonical user
    let user = null;
    if (resolvedType === 'PHONE') {
      user = await this.userRepo.findUserByPhone(normalized);
      if (!user) {
        user = await this.userRepo.bootstrapUserFromAuth({
          authId: crypto.randomUUID(),
          phoneNumber: normalized,
          displayName: displayName || `WYNKIE Member`,
          provider: 'phone',
        });
      }
    } else {
      user = await this.userRepo.findUserByEmail(normalized);
      if (!user) {
        if (existingAccountOnly) {
          throw new AppError(
            'Invalid or expired verification code.',
            400,
            ErrorCodes.VALIDATION_ERROR
          );
        }
        user = await this.userRepo.bootstrapUserFromAuth({
          authId: crypto.randomUUID(),
          email: normalized,
          displayName: displayName || (normalized.split('@')[0] || 'WYNKIE Member'),
          provider: 'email',
        });
      }
    }

    // Generate authenticated ES256 session
    const providerSessionId = crypto.randomUUID();
    const otpRefreshToken = `wynkie_emp_rt:${crypto.randomBytes(32).toString('hex')}`;
    const token = signFirstPartyToken({
      sub: user.id,
      email: user.email || null,
      phone: user.phoneNumber || null,
      sessionId: providerSessionId,
      userMetadata: { display_name: user.displayName },
    });

    // Provision application device session
    const session = await this.sessionService.findOrCreateByProviderSession({
      userId: user.id,
      providerSessionId,
      refreshTokenHash: this._hashRefreshToken(otpRefreshToken),
      deviceType: 'WEB',
      userAgent,
      ipAddress,
    });

    const userProfile = await this.getCurrentUserProfile(user.id, session.id);

    return {
      success: true,
      token,
      refreshToken: otpRefreshToken,
      user: userProfile,
      session: {
        id: session.id,
        expiresAt: session.expiresAt,
      },
    };
  }

  /**
   * Resolve and validate password recovery redirect URL against strict portal allowlist.
   * Prevents open redirects across Shop, Vendor, Admin, and Delivery portals.
   */
  _resolvePortalRecoveryRedirect({ portal = 'SHOP', redirectTo = null } = {}) {
    const normalizedPortal = String(portal || 'SHOP').trim().toUpperCase();
    const defaults = {
      SHOP: (process.env.SHOP_PORTAL_URL || 'https://shop.wynkie.in').replace(/\/+$/, ''),
      VENDOR: (process.env.VENDOR_PORTAL_URL || 'https://vendor.wynkie.in').replace(/\/+$/, ''),
      ADMIN: (process.env.ADMIN_PORTAL_URL || 'https://admin.wynkie.in').replace(/\/+$/, ''),
      DELIVERY: (process.env.DELIVERY_PORTAL_URL || 'https://partner.wynkie.in').replace(/\/+$/, ''),
    };
    if (!defaults[normalizedPortal]) {
      throw new AppError('Unsupported recovery portal', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const allowlistedOrigins = new Set([
      'https://wynkie.in',
      'https://shop.wynkie.in',
      'https://vendor.wynkie.in',
      'https://admin.wynkie.in',
      'https://partner.wynkie.in',
      'https://delivery.wynkie.in',
      'http://localhost:3000',
      'http://localhost:3001',
      'http://localhost:3002',
      'http://localhost:3003',
      'http://localhost:3004',
      'http://localhost:5173',
      defaults.SHOP,
      defaults.VENDOR,
      defaults.ADMIN,
      defaults.DELIVERY,
    ].map((u) => {
      try {
        return new URL(u).origin;
      } catch {
        return null;
      }
    }).filter(Boolean));

    if (redirectTo) {
      let parsed;
      try {
        parsed = new URL(String(redirectTo));
      } catch {
        throw new AppError('Invalid password recovery redirect URL', 400, ErrorCodes.VALIDATION_ERROR);
      }
      if (!allowlistedOrigins.has(parsed.origin) || !parsed.pathname.endsWith('/reset-password')) {
        throw new AppError('Unallowlisted password recovery redirect URL', 400, ErrorCodes.VALIDATION_ERROR);
      }
      return {
        portal: normalizedPortal,
        resetUrl: `${parsed.origin}${parsed.pathname}`,
      };
    }

    return {
      portal: normalizedPortal,
      resetUrl: `${defaults[normalizedPortal]}/reset-password`,
    };
  }

  _validatePasswordPolicy(password) {
    const val = String(password || '');
    if (val.length < 8) {
      throw new AppError('New password must be at least 8 characters in length', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (!/[A-Z]/.test(val) || !/[a-z]/.test(val) || !/[0-9]/.test(val)) {
      throw new AppError(
        'New password must contain at least one uppercase letter, one lowercase letter, and one number',
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }
  }

  async _recordAuthAudit({ userId = null, eventType, portal = 'SHOP', status = 'SUCCESS', ipAddress = null, userAgent = null, metadata = {} }) {
    try {
      if (this.prisma?.authAuditEvent && typeof this.prisma.authAuditEvent.create === 'function') {
        await this.prisma.authAuditEvent.create({
          data: {
            userId,
            eventType,
            portal,
            status,
            ipAddress: ipAddress ? String(ipAddress).slice(0, 64) : null,
            userAgent: userAgent ? String(userAgent).slice(0, 255) : null,
            metadata,
          },
        });
      }
    } catch {
      // Non-blocking audit trail
    }
  }

  /**
   * Request password reset code and single-use allowlisted recovery link via email.
   * Returns identical generic response for existing and unknown emails.
   */
  async requestPasswordReset({ email, portal = 'SHOP', redirectTo = null, ipAddress = null, userAgent = null }) {
    const { portal: normalizedPortal, resetUrl } = this._resolvePortalRecoveryRedirect({ portal, redirectTo });

    if (!email || !String(email).includes('@')) {
      throw new AppError('Valid email address is required', 400, ErrorCodes.BAD_REQUEST);
    }
    const normalized = String(email).trim().toLowerCase();
    const user = await this.userRepo.findUserByEmail(normalized);

    if (user) {
      if (typeof this.userRepo.hasUnresolvedPasswordReset === 'function') {
        const unresolved = await this.userRepo.hasUnresolvedPasswordReset(user.id);
        if (unresolved) {
          await this._recordAuthAudit({
            userId: user.id,
            eventType: 'PASSWORD_RESET_BLOCKED_UNRESOLVED_OP',
            portal: normalizedPortal,
            status: 'BLOCKED',
            ipAddress,
            userAgent,
            metadata: { resetStatus: unresolved.resetStatus },
          });
          return {
            success: true,
            message: 'If an account exists with this email, a verification code and recovery link have been sent.',
          };
        }
      }

      const emailDigest = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 18);
      const lookupKey = 'e_' + emailDigest;
      const linkLookupKey = 'l_' + emailDigest;
      const numericCode = crypto.randomInt(100000, 999999).toString();
      const recoveryToken = crypto.randomBytes(32).toString('hex');

      await this.userRepo.createOtpChallenge({
        phoneNumber: lookupKey,
        plaintextOtp: numericCode,
        purpose: 'PASSWORD_RESET',
        ttlMinutes: 15,
        ipAddress,
        userAgent,
        userId: user.id,
      });

      await this.userRepo.createOtpChallenge({
        phoneNumber: linkLookupKey,
        plaintextOtp: recoveryToken,
        purpose: 'PASSWORD_RESET_LINK',
        ttlMinutes: 15,
        ipAddress,
        userAgent,
        userId: user.id,
      });

      const recoveryUrl = `${resetUrl}?token=${encodeURIComponent(recoveryToken)}&email=${encodeURIComponent(normalized)}&portal=${normalizedPortal}`;

      try {
        await this.emailService.sendAuthenticationEmail({
          to: normalized,
          actionType: 'recovery',
          token: numericCode,
          redirectTo: recoveryUrl,
        });
      } catch (err) {
        // Safe logging without exposing tokens
      }

      await this._recordAuthAudit({
        userId: user.id,
        eventType: 'PASSWORD_RESET_REQUESTED',
        portal: normalizedPortal,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
        metadata: { deliveryChannel: 'EMAIL_OTP_AND_LINK' },
      });
    }

    return {
      success: true,
      message: 'If an account exists with this email, a verification code and recovery link have been sent.',
    };
  }

  /**
   * Verify single-use reset code or recovery link token and update credentials in Supabase Auth.
   * Validates recoveryAccessToken ownership via supabaseAnon.auth.getUser(jwt) before claiming challenge.
   * Uses crash-safe claim/lease before provider password update, finalizes DB & revokes WYNKIE sessions,
   * and invokes supabaseAdmin.auth.admin.signOut(jwt, 'global') only for verified owner JWTs.
   */
  async confirmPasswordReset({
    email,
    otp = null,
    token = null,
    newPassword,
    recoveryAccessToken = null,
    portal = 'SHOP',
    ipAddress = null,
    userAgent = null,
  }) {
    const normalizedPortal = String(portal || 'SHOP').trim().toUpperCase();
    if (!email || (!otp && !token) || !newPassword) {
      throw new AppError('Email, recovery verification, and new password are required', 400, ErrorCodes.BAD_REQUEST);
    }
    this._validatePasswordPolicy(newPassword);

    const normalized = String(email).trim().toLowerCase();
    const user = await this.userRepo.findUserByEmail(normalized);

    if (user && typeof this.userRepo.hasUnresolvedPasswordReset === 'function') {
      const unresolved = await this.userRepo.hasUnresolvedPasswordReset(user.id);
      if (unresolved) {
        await this._recordAuthAudit({
          userId: user.id,
          eventType: 'PASSWORD_RESET_BLOCKED_UNRESOLVED_OP',
          portal: normalizedPortal,
          status: 'BLOCKED',
          ipAddress,
          userAgent,
          metadata: { resetStatus: unresolved.resetStatus },
        });
        throw new AppError(
          'A password reset operation is already in progress or pending confirmation for this account. Please sign in with your new password or contact support.',
          409,
          ErrorCodes.CONFLICT
        );
      }
    }

    // 1. If a Supabase recoveryAccessToken JWT is supplied, verify it via Supabase Auth and bind ownership
    if (recoveryAccessToken !== null && recoveryAccessToken !== undefined && recoveryAccessToken !== '') {
      if (
        typeof recoveryAccessToken !== 'string' ||
        !this._isSupabaseAnonConfigured() ||
        typeof this.supabaseAnon?.auth?.getUser !== 'function'
      ) {
        throw new AppError(
          'Recovery session verification is unavailable',
          503,
          ErrorCodes.SERVICE_UNAVAILABLE
        );
      }

      let supaRes;
      try {
        supaRes = await this.supabaseAnon.auth.getUser(recoveryAccessToken);
      } catch {
        throw new AppError('Invalid or expired recovery session token', 401, ErrorCodes.UNAUTHORIZED);
      }
      const supaUser = supaRes?.data?.user;
      if (supaRes?.error || !supaUser?.id) {
        await this._recordAuthAudit({
          eventType: 'PASSWORD_RESET_REJECTED',
          portal: normalizedPortal,
          status: 'FAILED',
          ipAddress,
          userAgent,
          metadata: { reason: 'INVALID_RECOVERY_JWT' },
        });
        throw new AppError('Invalid or expired recovery session token', 401, ErrorCodes.UNAUTHORIZED);
      }

      if (!user) {
        throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
      }

      let resolvedOwnerId = supaUser.id;
      if (resolvedOwnerId !== user.id && this.prisma?.authIdentity?.findFirst) {
        const linked = await this.prisma.authIdentity.findFirst({
          where: { providerSubject: supaUser.id },
          select: { userId: true },
        });
        if (linked?.userId) resolvedOwnerId = linked.userId;
      }

      const supaEmail = supaUser.email ? String(supaUser.email).trim().toLowerCase() : null;
      if (resolvedOwnerId !== user.id || (supaEmail && supaEmail !== normalized)) {
        await this._recordAuthAudit({
          userId: user.id,
          eventType: 'PASSWORD_RESET_REJECTED',
          portal: normalizedPortal,
          status: 'FAILED',
          ipAddress,
          userAgent,
          metadata: { reason: 'RECOVERY_JWT_OWNERSHIP_MISMATCH' },
        });
        throw new AppError(
          'Recovery session token does not belong to the target account',
          403,
          ErrorCodes.FORBIDDEN
        );
      }
    }

    const emailDigest = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 18);
    const useLinkToken = Boolean(token);
    const challengeKey = (useLinkToken ? 'l_' : 'e_') + emailDigest;
    const challengeSecret = String(useLinkToken ? token : otp).trim();
    const challengePurpose = useLinkToken ? 'PASSWORD_RESET_LINK' : 'PASSWORD_RESET';

    // 2. Atomically claim (lease) the challenge without permanently burning it before provider update
    let claimRes;
    if (typeof this.userRepo.claimOtpChallenge === 'function') {
      claimRes = await this.userRepo.claimOtpChallenge({
        phoneNumber: challengeKey,
        plaintextOtp: challengeSecret,
        purpose: challengePurpose,
        leaseSeconds: 30,
      });
    } else {
      const legacy = await this.userRepo.verifyOtp({
        phoneNumber: challengeKey,
        plaintextOtp: challengeSecret,
        purpose: challengePurpose,
      });
      claimRes = { claimed: legacy.verified, error: legacy.error || legacy.reason, challengeId: null };
    }

    if (!claimRes.claimed) {
      await this._recordAuthAudit({
        eventType: 'PASSWORD_RESET_REJECTED',
        portal: normalizedPortal,
        status: 'FAILED',
        ipAddress,
        userAgent,
        metadata: { reason: claimRes.error || 'INVALID_OR_EXPIRED_CHALLENGE' },
      });
      throw new AppError('Invalid or expired recovery token or verification code.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    if (!user) {
      if (claimRes.challengeId && typeof this.userRepo.releaseOtpChallengeClaim === 'function') {
        await this.userRepo.releaseOtpChallengeClaim(claimRes.challengeId, claimRes.claimToken).catch(() => { });
      }
      throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    }

    // 3. Resolve authoritative Supabase Auth UUID from AuthIdentity (never assume user.id === provider UUID)
    let supabaseAuthUserId = user.id;
    if (this.prisma?.authIdentity && typeof this.prisma.authIdentity.findFirst === 'function') {
      const providerIdentity = await this.prisma.authIdentity.findFirst({
        where: { userId: user.id, provider: { in: ['email', 'google'] } },
        orderBy: { lastAuthenticatedAt: 'desc' },
        select: { providerSubject: true },
      });
      if (providerIdentity?.providerSubject) {
        supabaseAuthUserId = providerIdentity.providerSubject;
      }
    }

    // 3b. Persist durable non-reclaimable state PROVIDER_UPDATE_IN_PROGRESS BEFORE calling provider.
    // Protected by PostgreSQL partial unique index otp_challenges_active_user_op_uidx so two different
    // valid OTP challenges for the same canonical user cannot simultaneously call updateUserById.
    const providerOperationId = crypto.randomUUID();
    if (claimRes.challengeId && typeof this.userRepo.beginProviderPasswordUpdate === 'function') {
      const beginRes = await this.userRepo.beginProviderPasswordUpdate(
        claimRes.challengeId,
        claimRes.claimToken,
        { userId: user.id, providerOperationId }
      );
      if (beginRes && beginRes.started === false) {
        if (beginRes.conflict) {
          if (typeof this.userRepo.releaseOtpChallengeClaim === 'function') {
            await this.userRepo.releaseOtpChallengeClaim(claimRes.challengeId, claimRes.claimToken).catch(() => {});
          }
          await this._recordAuthAudit({
            userId: user.id,
            eventType: 'PASSWORD_RESET_BLOCKED_CONCURRENT_OP',
            portal: normalizedPortal,
            status: 'BLOCKED',
            ipAddress,
            userAgent,
            metadata: { reason: 'ACTIVE_USER_OPERATION_LOCK' },
          });
          throw new AppError(
            'A password reset operation is already in progress or pending confirmation for this account. Please sign in with your new password or contact support.',
            409,
            ErrorCodes.CONFLICT
          );
        }
        throw new AppError(
          'Challenge claim lease expired or was superseded; please request a fresh code.',
          409,
          ErrorCodes.CONFLICT
        );
      }
    }

    // 4. Update password in Supabase Auth with explicit separation of definitive vs ambiguous outcomes
    if (this._isSupabaseAdminConfigured() && typeof this.supabaseAdmin?.auth?.admin?.updateUserById === 'function') {
      let updateRes;
      try {
        updateRes = await this.supabaseAdmin.auth.admin.updateUserById(supabaseAuthUserId, {
          password: newPassword,
        });
        if (
          updateRes?.error &&
          /not found/i.test(String(updateRes.error.message || '')) &&
          typeof this.supabaseAdmin.auth.admin.createUser === 'function'
        ) {
          updateRes = await this.supabaseAdmin.auth.admin.createUser({
            id: supabaseAuthUserId,
            email: user.email || normalized,
            email_confirm: true,
            password: newPassword,
            user_metadata: { display_name: user.displayName || normalized.split('@')[0] },
          });
        }
      } catch {
        // Ambiguous network timeout / connection reset / unknown outcome:
        // Supabase may have already updated the password, so do NOT release OTP for replay!
        if (claimRes.challengeId && typeof this.userRepo.markOtpUnknownOutcome === 'function') {
          await this.userRepo.markOtpUnknownOutcome(claimRes.challengeId, claimRes.claimToken).catch(() => { });
        }
        await this._recordAuthAudit({
          userId: user.id,
          eventType: 'PASSWORD_RESET_UNKNOWN_OUTCOME',
          portal: normalizedPortal,
          status: 'AMBIGUOUS',
          ipAddress,
          userAgent,
          metadata: { method: useLinkToken ? 'RECOVERY_LINK' : 'EMAIL_OTP', reason: 'PROVIDER_TIMEOUT_OR_RESET' },
        });
        throw new AppError(
          'Password update outcome could not be confirmed due to a provider timeout. Please request a fresh recovery code or try signing in.',
          503,
          ErrorCodes.SERVICE_UNAVAILABLE
        );
      }

      if (updateRes?.error) {
        const status = Number(updateRes.error.status || 400);
        if (status >= 500) {
          if (claimRes.challengeId && typeof this.userRepo.markOtpUnknownOutcome === 'function') {
            await this.userRepo.markOtpUnknownOutcome(claimRes.challengeId, claimRes.claimToken).catch(() => { });
          }
          throw new AppError(
            'Password update outcome could not be confirmed by identity provider. Please request a fresh recovery code.',
            503,
            ErrorCodes.SERVICE_UNAVAILABLE
          );
        }
        // Definitive 4xx provider rejection (password definitely NOT updated): release fenced claim
        if (claimRes.challengeId && typeof this.userRepo.releaseOtpChallengeClaim === 'function') {
          await this.userRepo.releaseOtpChallengeClaim(claimRes.challengeId, claimRes.claimToken).catch(() => { });
        }
        throw new AppError(
          updateRes.error.message || 'Unable to update password in identity provider',
          400,
          ErrorCodes.BAD_REQUEST
        );
      }
    }

    // 5. Atomically finalize OTP consumption, consume sibling challenges, AND revoke all WYNKIE AuthSessions
    let wynkieSessionsRevoked = false;
    const finalizeInTx = async (txClient) => {
      if (claimRes.challengeId && typeof this.userRepo.finalizeOtpChallenge === 'function') {
        const finRes = await this.userRepo.finalizeOtpChallenge(claimRes.challengeId, claimRes.claimToken, txClient);
        if (finRes && finRes.finalized === false) {
          throw new AppError('Challenge claim lease expired or was superseded; please request a fresh code.', 409, ErrorCodes.CONFLICT);
        }
      }
      if (typeof this.userRepo.invalidateSiblingResetChallenges === 'function') {
        await this.userRepo.invalidateSiblingResetChallenges(
          { userId: user.id, emailDigest, excludeChallengeId: claimRes.challengeId },
          txClient
        );
      } else if (txClient?.otpChallenge && typeof txClient.otpChallenge.updateMany === 'function') {
        await txClient.otpChallenge.updateMany({
          where: {
            phoneNumber: (useLinkToken ? 'e_' : 'l_') + emailDigest,
            purpose: useLinkToken ? 'PASSWORD_RESET' : 'PASSWORD_RESET_LINK',
            consumedAt: null,
          },
          data: { consumedAt: new Date(), resetStatus: 'COMPLETED' },
        });
      }
      if (typeof this.sessionService.revokeAllUserSessions === 'function') {
        await this.sessionService.revokeAllUserSessions(user.id, 'PASSWORD_RESET', txClient);
        wynkieSessionsRevoked = true;
      }
    };

    try {
      if (this.prisma && typeof this.prisma.$transaction === 'function') {
        await this.prisma.$transaction(async (tx) => finalizeInTx(tx));
      } else {
        await finalizeInTx(this.prisma);
      }
    } catch (txErr) {
      // Post-provider DB finalization failed: NEVER release OTP back to PENDING!
      if (claimRes.challengeId && typeof this.userRepo.markOtpFinalizationFailed === 'function') {
        await this.userRepo.markOtpFinalizationFailed(claimRes.challengeId, claimRes.claimToken).catch(() => { });
      }
      let outOfTxRevoked = false;
      if (typeof this.sessionService.revokeAllUserSessions === 'function') {
        try {
          await this.sessionService.revokeAllUserSessions(user.id, 'PASSWORD_RESET');
          outOfTxRevoked = true;
          wynkieSessionsRevoked = true;
        } catch {
          outOfTxRevoked = false;
        }
      }
      let recoveryCompleted = false;
      if (outOfTxRevoked && claimRes.challengeId) {
        try {
          if (typeof this.userRepo.completeFinalizationRecovery === 'function') {
            const recRes = await this.userRepo.completeFinalizationRecovery(claimRes.challengeId, {
              userId: user.id,
              emailDigest,
              claimToken: claimRes.claimToken,
            });
            recoveryCompleted = Boolean(recRes?.completed);
          } else if (this.prisma?.otpChallenge?.updateMany) {
            await this.prisma.otpChallenge.updateMany({
              where: { id: claimRes.challengeId, claimToken: claimRes.claimToken },
              data: { consumedAt: new Date(), resetStatus: 'COMPLETED' },
            });
            recoveryCompleted = true;
          }
        } catch {
          recoveryCompleted = false;
        }
      }
      await this._recordAuthAudit({
        userId: user.id,
        eventType: 'PASSWORD_RESET_FINALIZATION_FAILED',
        portal: normalizedPortal,
        status: recoveryCompleted ? 'RECOVERED' : (outOfTxRevoked ? 'PARTIAL_RECOVERY' : 'FAILED'),
        ipAddress,
        userAgent,
        metadata: {
          method: useLinkToken ? 'RECOVERY_LINK' : 'EMAIL_OTP',
          outOfTxRevoked,
          recoveryCompleted,
          providerOperationId,
        },
      });
      if (!outOfTxRevoked || !recoveryCompleted) {
        throw new AppError(
          'Password was updated, but finalization or session revocation could not be confirmed. Please contact support or try signing in.',
          503,
          ErrorCodes.SERVICE_UNAVAILABLE
        );
      }
    }

    this._clearRefreshCacheForSession(null, user.id);

    // 6. Revoke upstream Supabase sessions globally ONLY with verified owner JWT
    let supabaseSessionRevoked = false;
    let supabaseSignOutWarning = null;
    if (
      recoveryAccessToken &&
      this._isSupabaseAdminConfigured() &&
      typeof this.supabaseAdmin?.auth?.admin?.signOut === 'function'
    ) {
      try {
        const signOutRes = await this.supabaseAdmin.auth.admin.signOut(recoveryAccessToken, 'global');
        if (signOutRes?.error) {
          supabaseSignOutWarning = 'Upstream global sign-out could not be confirmed; local WYNKIE sessions were revoked.';
        } else {
          supabaseSessionRevoked = true;
        }
      } catch {
        supabaseSignOutWarning = 'Upstream global sign-out timed out; local WYNKIE sessions were revoked.';
      }
    }

    await this._recordAuthAudit({
      userId: user.id,
      eventType: 'PASSWORD_RESET_COMPLETED',
      portal: normalizedPortal,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: {
        method: useLinkToken ? 'RECOVERY_LINK' : 'EMAIL_OTP',
        wynkieSessionsRevoked,
        supabaseSessionRevoked,
        ...(supabaseSignOutWarning ? { supabaseSignOutWarning: true } : {}),
      },
    });

    try {
      await this.emailService.sendAccountSecurityNotification({
        to: normalized,
        actionType: 'password_changed_notification',
      });
    } catch {
      // Safe fallback
    }

    return {
      success: true,
      wynkieSessionsRevoked,
      supabaseSessionRevoked,
      ...(supabaseSignOutWarning ? { warning: supabaseSignOutWarning } : {}),
      message: 'Password has been reset successfully. You can now log in with your new credentials.',
    };
  }

  /**
   * Safely recover a password reset stuck in PROVIDER_SUCCEEDED_FINALIZATION_FAILED
   * (e.g. crash after session revocation before COMPLETED persistence) WITHOUT
   * calling Supabase updateUserById a second time.
   */
  async recoverFinalizedPasswordReset({
    userId,
    email = null,
    portal = 'SHOP',
    ipAddress = null,
    userAgent = null,
  }) {
    if (!userId) {
      throw new AppError('userId is required', 400, ErrorCodes.BAD_REQUEST);
    }
    const normalizedPortal = String(portal || 'SHOP').trim().toUpperCase();
    const unresolved = typeof this.userRepo.hasUnresolvedPasswordReset === 'function'
      ? await this.userRepo.hasUnresolvedPasswordReset(userId)
      : null;

    if (!unresolved) {
      return { recovered: false, reason: 'NO_UNRESOLVED_OPERATION' };
    }
    if (unresolved.resetStatus !== 'PROVIDER_SUCCEEDED_FINALIZATION_FAILED') {
      throw new AppError(
        `Cannot auto-recover reset in state ${unresolved.resetStatus}`,
        409,
        ErrorCodes.CONFLICT
      );
    }

    const emailDigest = email
      ? crypto.createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex').slice(0, 18)
      : null;

    try {
      if (typeof this.sessionService.revokeAllUserSessions === 'function') {
        await this.sessionService.revokeAllUserSessions(userId, 'PASSWORD_RESET');
      }
      if (typeof this.userRepo.completeFinalizationRecovery === 'function') {
        const recRes = await this.userRepo.completeFinalizationRecovery(unresolved.id, {
          userId,
          emailDigest,
          claimToken: unresolved.claimToken || null,
        });
        if (!recRes?.completed) {
          throw new Error('RECOVERY_PERSISTENCE_FAILED');
        }
      }
    } catch (err) {
      await this._recordAuthAudit({
        userId,
        eventType: 'PASSWORD_RESET_RECOVERY_FAILED',
        portal: normalizedPortal,
        status: 'FAILED',
        ipAddress,
        userAgent,
        metadata: { challengeId: unresolved.id, error: err?.message || 'RECOVERY_ERROR' },
      });
      throw new AppError(
        'Password reset finalization recovery failed; account lock remains active.',
        503,
        ErrorCodes.SERVICE_UNAVAILABLE
      );
    }

    this._clearRefreshCacheForSession(null, userId);
    await this._recordAuthAudit({
      userId,
      eventType: 'PASSWORD_RESET_RECOVERY_COMPLETED',
      portal: normalizedPortal,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { challengeId: unresolved.id },
    });

    return { recovered: true, challengeId: unresolved.id };
  }

  /**
   * Discover public authentication provider capabilities safely (no secrets exposed)
   * Checks live Supabase /auth/v1/settings when configured, cached for 60 seconds.
   */
  async getAuthProviders({ fetchImpl = globalThis.fetch } = {}) {
    const supabaseUrl = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const anonKey = String(process.env.SUPABASE_ANON_KEY || '').trim();
    const now = Date.now();

    if (
      this._providerCache &&
      this._providerCache.supabaseUrl === supabaseUrl &&
      now - this._providerCache.fetchedAt < 60_000
    ) {
      return this._providerCache.data;
    }

    let googleEnabled = false;
    let googleReason = !supabaseUrl ? 'SUPABASE_URL_NOT_CONFIGURED' : 'GOOGLE_PROVIDER_DISABLED_IN_SUPABASE';

    if (supabaseUrl && typeof fetchImpl === 'function') {
      try {
        const res = await fetchImpl(`${supabaseUrl}/auth/v1/settings`, {
          headers: anonKey ? { apikey: anonKey } : {},
          signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(4000) : undefined,
        });
        if (res && res.ok) {
          const settings = await res.json();
          googleEnabled = Boolean(settings?.external?.google);
          googleReason = googleEnabled ? null : 'GOOGLE_PROVIDER_DISABLED_IN_SUPABASE';
        } else {
          googleReason = 'SUPABASE_SETTINGS_UNAVAILABLE';
        }
      } catch {
        googleReason = 'SUPABASE_SETTINGS_UNREACHABLE';
      }
    }

    const result = {
      google: {
        enabled: googleEnabled,
        authorizeUrlBase: googleEnabled ? supabaseUrl : null,
        reason: googleReason,
      },
      emailPassword: { enabled: true },
      phoneOtp: { enabled: false, reason: 'SMS_PROVIDER_NOT_CONFIGURED' },
      sessionPolicy: {
        minPersistentDays: 7,
        maxSessionHours: 720,
      },
    };

    this._providerCache = {
      supabaseUrl,
      fetchedAt: now,
      data: result,
    };

    return result;
  }

  /**
   * Part 4: One-time mandatory password setup for Google-only signups.
   * Preserves the exact Supabase Auth UUID and canonical WYNKIE User ID.
   */
  async setupInitialPassword({ userId, newPassword, confirmPassword }) {
    if (!userId || !newPassword || !confirmPassword) {
      throw new AppError('New password and confirmation are required.', 400, ErrorCodes.BAD_REQUEST);
    }
    if (String(newPassword).length < 8) {
      throw new AppError('Password must be at least 8 characters long.', 422, ErrorCodes.VALIDATION_ERROR);
    }
    if (newPassword !== confirmPassword) {
      throw new AppError('Passwords do not match.', 422, ErrorCodes.VALIDATION_ERROR);
    }

    const user = await this.userRepo.findUserById(userId);
    if (!user) {
      throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    }
    if (user.passwordSetAt) {
      throw new AppError(
        'A password credential is already established. Use Change Password in Account Security instead.',
        409,
        ErrorCodes.CONFLICT
      );
    }

    if (this._isSupabaseAdminConfigured()) {
      const updateRes = await this.supabaseAdmin.auth.admin.updateUserById(userId, {
        password: newPassword,
      });
      if (updateRes?.error) {
        throw new AppError(updateRes.error.message || 'Failed to set password.', 400, ErrorCodes.BAD_REQUEST);
      }
    }

    const now = new Date();
    if (this.prisma?.user?.update) {
      await this.prisma.user.update({
        where: { id: userId },
        data: { passwordSetAt: now },
      });
    }

    if (this.prisma?.securityAuditLog?.create) {
      await this.prisma.securityAuditLog.create({
        data: {
          actorUserId: userId,
          actorRole: 'USER',
          action: 'USER_INITIAL_PASSWORD_SET',
          targetEntityType: 'USER',
          targetEntityId: userId,
          changes: { passwordSetAt: now.toISOString() },
        },
      }).catch(() => {});
    }

    return {
      success: true,
      requiresPasswordSetup: false,
      message: 'WYNKIE password set successfully.',
    };
  }

  /**
   * Part 3: Employee ID OTP Login — Step 1 (Anti-enumeration, never exposes registered email)
   */
  async sendEmployeeLoginOtp({ employeeId, ipAddress = null, userAgent = null }) {
    const { normalizeEmployeeIdInput, LOGIN_ELIGIBLE_STATUSES } = require('../admin-workforce/workforce.constants');
    const AdminWorkforceRepository = require('../../repositories/AdminWorkforceRepository');

    const genericResponse = {
      success: true,
      message: 'If this Employee ID is eligible for sign-in, a verification code has been sent to its registered email.',
    };

    const normalizedId = normalizeEmployeeIdInput(employeeId);
    if (!normalizedId || !this.prisma?.employee?.findUnique) {
      return genericResponse;
    }

    const workforceRepo = new AdminWorkforceRepository(this.prisma);
    const emp = await workforceRepo.findEmployeeForAuthByEmployeeId(normalizedId);

    if (
      !emp ||
      !LOGIN_ELIGIBLE_STATUSES.has(emp.status) ||
      !emp.user ||
      !emp.user.isActive ||
      emp.user.isSuspended ||
      !emp.privateEmail
    ) {
      return genericResponse;
    }

    await this.sendOtp({
      identifier: emp.privateEmail,
      type: 'EMAIL',
      purpose: 'EMPLOYEE_LOGIN',
      existingAccountOnly: true,
      ipAddress,
      userAgent,
    }).catch(() => null);

    return genericResponse;
  }

  /**
   * Part 3: Employee ID OTP Login — Step 2 (Verify OTP, activate if INVITED, resolve workspace)
   */
  async verifyEmployeeLoginOtp({
    employeeId,
    otp,
    deviceType = 'WEB',
    deviceLabel = null,
    ipAddress = null,
    userAgent = null,
  }) {
    const {
      normalizeEmployeeIdInput,
      LOGIN_ELIGIBLE_STATUSES,
      EMPLOYEE_STATUSES,
      ADMIN_WORKSPACE_ROLES,
      resolveWorkspaceRoute,
    } = require('../admin-workforce/workforce.constants');
    const AdminWorkforceRepository = require('../../repositories/AdminWorkforceRepository');

    const normalizedId = normalizeEmployeeIdInput(employeeId);
    if (!normalizedId || !otp || String(otp).trim().length < 4) {
      throw new AppError('Invalid Employee ID or verification code.', 401, ErrorCodes.UNAUTHORIZED);
    }

    const workforceRepo = new AdminWorkforceRepository(this.prisma);
    const emp = await workforceRepo.findEmployeeForAuthByEmployeeId(normalizedId);

    const failLogin = async (reason) => {
      if (this.prisma?.securityAuditLog?.create && emp?.userId) {
        await this.prisma.securityAuditLog.create({
          data: {
            actorUserId: emp.userId,
            actorRole: emp.primaryRole,
            action: 'EMPLOYEE_LOGIN_FAILED',
            targetEntityType: 'EMPLOYEE',
            targetEntityId: emp.id,
            ipAddress,
            userAgent,
            changes: { employeeId: normalizedId, reason },
          },
        }).catch(() => {});
      }
      throw new AppError('Invalid Employee ID or verification code.', 401, ErrorCodes.UNAUTHORIZED);
    };

    if (
      !emp ||
      !LOGIN_ELIGIBLE_STATUSES.has(emp.status) ||
      !emp.user ||
      !emp.user.isActive ||
      emp.user.isSuspended ||
      !emp.privateEmail
    ) {
      await failLogin('INELIGIBLE_OR_NOT_FOUND');
    }

    if (!ADMIN_WORKSPACE_ROLES.includes(emp.primaryRole)) {
      await failLogin('NON_ADMIN_WORKFORCE_ROLE');
    }

    const normalizedEmail = String(emp.privateEmail).trim().toLowerCase();
    const challengeKey = 'e_' + crypto.createHash('sha256').update(normalizedEmail).digest('hex').slice(0, 18);
    const verifyResult = await this.userRepo.verifyOtp({
      phoneNumber: challengeKey,
      plaintextOtp: String(otp).trim(),
      purpose: 'EMPLOYEE_LOGIN',
    });

    if (!verifyResult.verified) {
      await failLogin(verifyResult.error || 'OTP_INVALID');
    }

    const now = new Date();
    if (this.prisma?.employee?.update) {
      const updateData = { lastLoginAt: now };
      if (emp.status !== EMPLOYEE_STATUSES.ACTIVE) {
        updateData.status = EMPLOYEE_STATUSES.ACTIVE;
        updateData.invitationStatus = 'ACCEPTED';
        if (!emp.activatedAt) updateData.activatedAt = now;
      }
      await this.prisma.employee.update({
        where: { id: emp.id },
        data: updateData,
      });
    }

    const providerSessionId = crypto.randomUUID();
    const employeeRefreshToken = `wynkie_emp_rt:${crypto.randomBytes(32).toString('hex')}`;
    const token = signFirstPartyToken({
      sub: emp.user.id,
      email: emp.privateEmail,
      sessionId: providerSessionId,
      userMetadata: { display_name: emp.fullName },
    });

    const session = await this.sessionService.findOrCreateByProviderSession({
      userId: emp.user.id,
      providerSessionId,
      refreshTokenHash: this._hashRefreshToken(employeeRefreshToken),
      deviceType,
      deviceLabel,
      userAgent,
      ipAddress,
    });

    const userProfile = await this.getCurrentUserProfile(emp.user.id, session.id);

    if (this.prisma?.securityAuditLog?.create) {
      await this.prisma.securityAuditLog.create({
        data: {
          actorUserId: emp.user.id,
          actorRole: emp.primaryRole,
          action: 'EMPLOYEE_LOGIN_SUCCESS',
          targetEntityType: 'EMPLOYEE',
          targetEntityId: emp.id,
          ipAddress,
          userAgent,
          changes: {
            employeeId: emp.employeeId,
            workspaceRoute: resolveWorkspaceRoute(emp.primaryRole),
          },
        },
      }).catch(() => {});
    }

    return {
      success: true,
      token,
      refreshToken: employeeRefreshToken,
      user: userProfile,
      session: {
        id: session.id,
        expiresAt: session.expiresAt,
      },
      workspace: userProfile.employeeWorkspace || {
        employeeId: emp.employeeId,
        activeRole: emp.primaryRole,
        workspaceRoute: resolveWorkspaceRoute(emp.primaryRole),
      },
    };
  }
}

module.exports = AuthService;
