// =========================================================================
// ONE KEEP — Authentication & User Session Service
// Coordinates canonical identity resolution, device sessions, and logout flows
// =========================================================================

const crypto = require('crypto');
const UserRepository = require('../../repositories/UserRepository');
const SessionService = require('./session.service');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const { emailService } = require('../../infrastructure/email/email.service');
const { createTestToken } = require('../../infrastructure/auth/supabaseAuth');
const {
  supabaseAnon,
  supabaseAdmin,
  SUPABASE_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY,
} = require('../../config/supabase');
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
  } = {}) {
    this.userRepo = userRepository || new UserRepository(dynamicPrisma);
    this.sessionService = sessionService || new SessionService(dynamicPrisma);
    this.emailService = mailer || emailService;
    this.supabaseAnon = anonClient || supabaseAnon;
    this.supabaseAdmin = adminClient || supabaseAdmin;
    this._hasCustomAnonClient = Boolean(anonClient);
    this._hasCustomAdminClient = Boolean(adminClient);
    this.prisma = prisma || userRepository?.prisma || sessionService?.prisma || dynamicPrisma;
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

    const u = context.user;
    const verifiedVendorScope = (context.vendorScopes || []).find(
      (vs) =>
        vs.vendorStatus === 'ACTIVE' &&
        (vs.isVerified || vs.verificationStatus === 'VERIFIED' || vs.verificationStatus === 'APPROVED')
    ) || null;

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
      roles: context.platformRoles,
      permissions: context.permissions,
      districtCode: context.districtJurisdictionCode,
      vendorScopes: context.vendorScopes,
      currentSessionId,
      isActive: context.isActive,
      isSuspended: context.isSuspended,
      lastLoginAt: u.lastLoginAt,
    };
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
  async bootstrapSession({
    tokenPayload,
    deviceType = 'UNKNOWN',
    deviceLabel = null,
    userAgent = null,
    ipAddress = null,
  }) {
    if (!tokenPayload || !tokenPayload.userId) {
      throw new AppError('Valid token payload required for session bootstrap', 400, ErrorCodes.BAD_REQUEST);
    }

    const authId = tokenPayload.userId;

    // 1. Ensure canonical user exists in public.users
    const user = await this.userRepo.bootstrapUserFromAuth({
      authId,
      email: tokenPayload.email,
      phoneNumber: tokenPayload.phoneNumber,
      displayName: tokenPayload.userMetadata?.display_name || tokenPayload.userMetadata?.full_name,
      provider: tokenPayload.appMetadata?.provider || 'email',
    });

    if (user.isSuspended) {
      throw new AppError(`Account is suspended: ${user.suspensionReason || 'Contact support'}`, 403, ErrorCodes.FORBIDDEN);
    }

    // 2. Create device application session
    const sessionData = await this.sessionService.createSession({
      userId: user.id,
      supabaseSessionId: tokenPayload.sessionId || tokenPayload.rawPayload?.session_id || null,
      userAgent,
      ipAddress,
      deviceType,
      deviceLabel,
    });

    // 3. Verified-Signup Welcome Email (Dispatched exactly once per user via PostgreSQL idempotency)
    const rawPayload = tokenPayload.rawPayload || {};
    const isEmailVerified = Boolean(rawPayload.email_confirmed_at || user.emailVerifiedAt);

    if (user.email && isEmailVerified) {
      await this._ensureWelcomeEmailSent(user, rawPayload.email_confirmed_at);
    }

    // 4. Resolve permissions & scopes
    const userContext = await this.userRepo.findUserWithRolesAndPermissions(user.id);

    return {
      user: {
        id: user.id,
        email: user.email,
        phoneNumber: user.phoneNumber,
        displayName: user.displayName,
      },
      session: sessionData,
      roles: userContext ? userContext.platformRoles : [],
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
  async _ensureWelcomeEmailSent(user, confirmedAt = null) {
    const idempotencyKey = `welcome_email:${user.id}`;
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
            verifiedAt: confirmedAt || new Date().toISOString(),
          },
          status: 'PROCESSED',
          processedAt: new Date(),
        },
      });

      await this.emailService.sendWelcomeEmail({
        to: user.email,
        displayName: user.displayName,
      });
    } catch (err) {
      if (err.code === 'P2002' || err.message?.includes('Unique constraint')) {
        return;
      }
      console.warn(`[AuthService] Failed to send welcome email to user ${user.id}: ${err.message}`);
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
  async revokeSession(userId, sessionId) {
    return this.sessionService.revokeSession(userId, sessionId, 'USER_REVOCATION');
  }

  /**
   * Logout current session
   * 
   * @param {string} userId
   * @param {string} sessionId
   */
  async logout(userId, sessionId) {
    if (sessionId) {
      return this.sessionService.revokeSession(userId, sessionId, 'USER_LOGOUT');
    }
    return { success: true, message: 'Logged out' };
  }

  async revokeOtherSessions(userId, currentSessionId) {
    if (!userId) {
      throw new AppError('userId required', 400, ErrorCodes.BAD_REQUEST);
    }
    if (typeof this.sessionService.revokeAllOtherSessions === 'function') {
      const res = await this.sessionService.revokeAllOtherSessions(userId, currentSessionId, 'USER_LOGOUT_OTHERS');
      return { success: true, revokedCount: res?.count || 0 };
    }
    return { success: true, revokedCount: 0 };
  }

  /**
   * Email + Password authentication via authoritative Supabase Auth.
   */
  async loginWithPassword({ email, password, deviceType = 'WEB', deviceLabel = null, userAgent = null, ipAddress = null }) {
    if (!email || !password) {
      throw new AppError('Email address and password are required', 400, ErrorCodes.BAD_REQUEST);
    }
    const normalized = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      throw new AppError('Please enter a valid email address', 422, ErrorCodes.VALIDATION_ERROR);
    }

    if (!this._isSupabaseAnonConfigured()) {
      throw new AppError(
        'Email/password authentication requires active Supabase Auth configuration. Please sign in with Phone OTP or Email OTP.',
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
    } catch (err) {
      throw new AppError(
        'Identity provider is currently unreachable. Please try again or use Phone OTP.',
        503,
        ErrorCodes.SERVICE_UNAVAILABLE
      );
    }

    if (authResult?.error || !authResult?.data?.session?.access_token || !authResult?.data?.user) {
      throw new AppError('Invalid email or password', 401, ErrorCodes.UNAUTHORIZED);
    }

    const supaUser = authResult.data.user;
    const accessToken = authResult.data.session.access_token;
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
      deviceType,
      deviceLabel,
      userAgent,
      ipAddress,
    });

    const userProfile = await this.getCurrentUserProfile(bootstrapped.user.id, bootstrapped.session.sessionId);

    return {
      success: true,
      token: accessToken,
      user: userProfile,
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
        'Email/password signup requires active Supabase Auth configuration. Please create your account with Mobile OTP.',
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
          data: {
            display_name: displayName ? String(displayName).trim() : normalized.split('@')[0],
            ...(phoneNumber ? { phone_number: String(phoneNumber).trim() } : {}),
          },
        },
      });
    } catch {
      throw new AppError('Identity provider is currently unreachable. Please use Mobile OTP.', 503, ErrorCodes.SERVICE_UNAVAILABLE);
    }

    if (authResult?.error) {
      throw new AppError(authResult.error.message || 'Unable to register account', 400, ErrorCodes.VALIDATION_ERROR);
    }

    if (!authResult?.data?.session?.access_token || !authResult?.data?.user) {
      return {
        success: true,
        requiresEmailVerification: true,
        email: normalized,
        message: 'Verification email sent. Confirm your email address to activate sign-in.',
      };
    }

    const supaUser = authResult.data.user;
    const accessToken = authResult.data.session.access_token;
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
      deviceType,
      deviceLabel,
      userAgent,
      ipAddress,
    });

    const userProfile = await this.getCurrentUserProfile(bootstrapped.user.id, bootstrapped.session.sessionId);

    return {
      success: true,
      requiresEmailVerification: false,
      token: accessToken,
      user: userProfile,
      session: {
        id: bootstrapped.session.sessionId,
        expiresAt: bootstrapped.session.expiresAt,
      },
    };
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
        'Password updates require an active Supabase Auth connection. Use Forgot Password via Email OTP or sign in with Google/OTP.',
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
      }).catch(() => {});
    }

    try {
      await this.emailService.sendAccountSecurityNotification({
        to: user.email,
        actionType: 'password_changed_notification',
      });
    } catch {}

    return {
      success: true,
      revokedOtherSessionsCount: revokedCount,
      message: 'Password updated successfully.',
    };
  }

  /**
   * Issue an authorized portal SSO handoff token & destination URL for verified Vendors or approved Riders.
   */
  async issuePortalSsoHandoff({ userId, targetPortal = 'VENDOR', sessionId = null }) {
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

    if (normalizedPortal === 'VENDOR') {
      const verifiedScope = (context.vendorScopes || []).find(
        (vs) =>
          vs.vendorStatus === 'ACTIVE' &&
          (vs.isVerified || vs.verificationStatus === 'VERIFIED' || vs.verificationStatus === 'APPROVED')
      );
      if (!verifiedScope) {
        throw new AppError(
          'Only verified active vendor accounts can access the Vendor Portal.',
          403,
          ErrorCodes.FORBIDDEN
        );
      }

      const baseUrl = (process.env.VENDOR_PORTAL_URL || 'https://vendor.wynkie.in').replace(/\/+$/, '');
      const handoffToken = createTestToken(
        {
          sub: userId,
          email: context.user.email || null,
          phone: context.user.phoneNumber || null,
          sessionId: sessionId || crypto.randomUUID(),
          purpose: 'PORTAL_SSO_HANDOFF',
          targetPortal: 'VENDOR',
          vendorId: verifiedScope.vendorId,
          expInSeconds: 120,
        }
      );

      return {
        authorized: true,
        targetPortal: 'VENDOR',
        vendorId: verifiedScope.vendorId,
        vendorName: verifiedScope.vendorName,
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

    const baseUrl = (process.env.DELIVERY_PORTAL_URL || 'https://delivery.wynkie.in').replace(/\/+$/, '');
    const handoffToken = createTestToken(
      {
        sub: userId,
        email: context.user.email || null,
        phone: context.user.phoneNumber || null,
        sessionId: sessionId || crypto.randomUUID(),
        purpose: 'PORTAL_SSO_HANDOFF',
        targetPortal: 'DELIVERY',
        applicationId: approvedApplicationId,
        expInSeconds: 120,
      }
    );

    return {
      authorized: true,
      targetPortal: 'DELIVERY',
      baseUrl,
      handoffToken,
      targetUrl: `${baseUrl}/#sso_token=${encodeURIComponent(handoffToken)}`,
      expiresInSeconds: 120,
    };
  }

  /**
   * Logout all sessions
   * 
   * @param {string} userId
   */
  async logoutAll(userId) {
    return this.sessionService.revokeAllUserSessions(userId, 'USER_LOGOUT_ALL');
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
  async sendOtp({ identifier, type = null, purpose = 'LOGIN', ipAddress = null, userAgent = null }) {
    const { type: resolvedType, normalized, lookupKey, masked } = this._resolveIdentifierKey(identifier, type);

    const numericCode = crypto.randomInt(100000, 999999).toString();
    const ttlMinutes = 5;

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
      challengeId: challenge.id,
      type: resolvedType,
      targetMasked: masked,
      expiresInSeconds: ttlMinutes * 60,
      testOtpCode: process.env.NODE_ENV !== 'production' ? numericCode : undefined,
    };
  }

  /**
   * Verify entered OTP code, bootstrap or resolve user, and issue application session token
   */
  async verifyOtp({ identifier, type = null, otp, purpose = 'LOGIN', displayName = null, ipAddress = null, userAgent = null }) {
    if (!otp || typeof otp !== 'string' || otp.trim().length < 4) {
      throw new AppError('Valid OTP verification code is required', 400, ErrorCodes.BAD_REQUEST);
    }

    const { type: resolvedType, normalized, lookupKey } = this._resolveIdentifierKey(identifier, type);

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
        user = await this.userRepo.bootstrapUserFromAuth({
          authId: crypto.randomUUID(),
          email: normalized,
          displayName: displayName || (normalized.split('@')[0] || 'WYNKIE Member'),
          provider: 'email',
        });
      }
    }

    // Generate authenticated JWT session
    const providerSessionId = crypto.randomUUID();
    const token = createTestToken({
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
      deviceType: 'WEB',
      userAgent,
      ipAddress,
    });

    const userProfile = await this.getCurrentUserProfile(user.id, session.id);

    return {
      success: true,
      token,
      user: userProfile,
      session: {
        id: session.id,
        expiresAt: session.expiresAt,
      },
    };
  }

  /**
   * Request password reset code via email
   */
  async requestPasswordReset({ email, ipAddress = null, userAgent = null }) {
    if (!email || !email.includes('@')) {
      throw new AppError('Valid email address is required', 400, ErrorCodes.BAD_REQUEST);
    }
    const normalized = email.trim().toLowerCase();
    const user = await this.userRepo.findUserByEmail(normalized);

    if (user) {
      const lookupKey = 'e_' + crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 18);
      const numericCode = crypto.randomInt(100000, 999999).toString();
      await this.userRepo.createOtpChallenge({
        phoneNumber: lookupKey,
        plaintextOtp: numericCode,
        purpose: 'PASSWORD_RESET',
        ttlMinutes: 15,
        ipAddress,
        userAgent,
      });

      try {
        await this.emailService.sendAuthenticationEmail({
          to: normalized,
          actionType: 'recovery',
          token: numericCode,
        });
      } catch (err) {
        // Safe logging
      }
    }

    return {
      success: true,
      message: 'If an account exists with this email, a verification code has been sent.',
    };
  }

  /**
   * Verify reset code and update credentials
   */
  async confirmPasswordReset({ email, otp, newPassword, ipAddress = null, userAgent = null }) {
    if (!email || !otp || !newPassword) {
      throw new AppError('Email, verification code, and new password are required', 400, ErrorCodes.BAD_REQUEST);
    }
    if (newPassword.length < 8) {
      throw new AppError('New password must be at least 8 characters in length', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const normalized = email.trim().toLowerCase();
    const lookupKey = 'e_' + crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 18);

    const verifyResult = await this.userRepo.verifyOtp({
      phoneNumber: lookupKey,
      plaintextOtp: otp.trim(),
      purpose: 'PASSWORD_RESET',
    });

    if (!verifyResult.verified) {
      throw new AppError('Invalid or expired verification code.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const user = await this.userRepo.findUserByEmail(normalized);
    if (!user) {
      throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (this._isSupabaseAdminConfigured() && typeof this.supabaseAdmin?.auth?.admin?.updateUserById === 'function') {
      let updateRes = await this.supabaseAdmin.auth.admin.updateUserById(user.id, {
        password: newPassword,
      });
      if (
        updateRes?.error &&
        /not found/i.test(String(updateRes.error.message || '')) &&
        typeof this.supabaseAdmin.auth.admin.createUser === 'function'
      ) {
        updateRes = await this.supabaseAdmin.auth.admin.createUser({
          id: user.id,
          email: user.email || normalized,
          email_confirm: true,
          password: newPassword,
          user_metadata: { display_name: user.displayName || normalized.split('@')[0] },
        });
      }
      if (updateRes?.error) {
        throw new AppError(
          updateRes.error.message || 'Unable to update password in identity provider',
          400,
          ErrorCodes.BAD_REQUEST
        );
      }
    }

    // Send security notification email
    try {
      await this.emailService.sendAccountSecurityNotification({
        to: normalized,
        actionType: 'password_changed_notification',
      });
    } catch (err) {
      // Safe fallback
    }

    return {
      success: true,
      message: 'Password has been reset successfully. You can now log in with your new credentials.',
    };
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
      otp: { enabled: true },
    };

    this._providerCache = {
      supabaseUrl,
      fetchedAt: now,
      data: result,
    };

    return result;
  }
}

module.exports = AuthService;
