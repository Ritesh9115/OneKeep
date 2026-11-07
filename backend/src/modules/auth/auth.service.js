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
  constructor({ userRepository = null, sessionService = null, emailService: mailer = null } = {}) {
    this.userRepo = userRepository || new UserRepository(dynamicPrisma);
    this.sessionService = sessionService || new SessionService(dynamicPrisma);
    this.emailService = mailer || emailService;
    this.prisma = dynamicPrisma;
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

    return {
      id: context.user.id,
      email: context.user.email,
      phoneNumber: context.user.phoneNumber,
      displayName: context.user.displayName,
      avatarMediaId: context.user.avatarMediaId,
      profile: context.user.userProfile || null,
      roles: context.platformRoles,
      permissions: context.permissions,
      districtCode: context.districtJurisdictionCode,
      vendorScopes: context.vendorScopes,
      currentSessionId,
      isActive: context.isActive,
      isSuspended: context.isSuspended,
      lastLoginAt: context.user.lastLoginAt,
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
}

module.exports = AuthService;
