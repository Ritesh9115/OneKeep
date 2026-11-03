// =========================================================================
// ONE KEEP — Authentication & User Session Service
// Coordinates canonical identity resolution, device sessions, and logout flows
// =========================================================================

const UserRepository = require('../../repositories/UserRepository');
const SessionService = require('./session.service');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const { emailService } = require('../../infrastructure/email/email.service');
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
}

module.exports = AuthService;
