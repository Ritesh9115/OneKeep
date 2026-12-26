// =========================================================================
// ONE KEEP — Authentication Controller
// HTTP handlers for profile inspection, session bootstrap, and session revocation
// =========================================================================

const AuthService = require('./auth.service');
const config = require('../../config/env');
const { sendSuccess } = require('../../shared/utils/response');
const { verifyToken } = require('../../infrastructure/auth/supabaseAuth');
const { extractBearerToken } = require('../../middleware/auth/authenticate');
const {
  setRefreshCookie,
  readRefreshCookie,
  clearRefreshCookie,
} = require('./sessionCookie');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const PORTAL_ALLOWLIST = new Set(['SHOP', 'VENDOR', 'ADMIN', 'DELIVERY']);

function resolvePortalBaseUrl(portal = null) {
  const normalizedPortal = String(portal || 'SHOP').trim().toUpperCase();
  if (!PORTAL_ALLOWLIST.has(normalizedPortal)) {
    throw new AppError('Unsupported portal identifier', 400, ErrorCodes.BAD_REQUEST);
  }
  if (normalizedPortal === 'VENDOR') {
    return String(process.env.VENDOR_PORTAL_URL || 'https://vendor.wynkie.in').trim().replace(/\/+$/, '');
  }
  if (normalizedPortal === 'DELIVERY') {
    return String(process.env.DELIVERY_PORTAL_URL || 'https://partner.wynkie.in').trim().replace(/\/+$/, '');
  }
  if (normalizedPortal === 'ADMIN') {
    return String(process.env.ADMIN_PORTAL_URL || 'https://admin.wynkie.in').trim().replace(/\/+$/, '');
  }
  return String(process.env.SHOP_PORTAL_URL || 'https://shop.wynkie.in').trim().replace(/\/+$/, '');
}

function resolveClientCallbackUrl(req, portal = 'SHOP') {
  const basePortalUrl = resolvePortalBaseUrl(portal);
  if (!config.isProduction) {
    const origin = String(req?.headers?.origin || '').trim().replace(/\/+$/, '');
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
      return `${origin}/auth/callback`;
    }
  }
  return `${basePortalUrl}/auth/callback`;
}

function stripInternalAuthFields(result) {
  if (!result || typeof result !== 'object') return result;
  const { _refreshToken, ...publicData } = result;
  return publicData;
}

class AuthController {
  /**
   * @param {AuthService} [authService]
   */
  constructor(authService = null) {
    this.authService = authService || new AuthService();
  }

  /**
   * GET /api/v1/auth/me
   */
  getMe = async (req, res, next) => {
    try {
      const profile =
        req.auth?.user &&
        Array.isArray(req.auth?.roles) &&
        Array.isArray(req.auth?.permissions) &&
        typeof this.authService.formatUserProfileFromContext === 'function'
          ? this.authService.formatUserProfileFromContext(
              {
                user: req.auth.user,
                platformRoles: req.auth.roles,
                permissions: req.auth.permissions,
                districtJurisdictionCode: req.auth.districtCode ?? null,
                vendorScopes: req.auth.vendorScopes || [],
                isActive: req.auth.user.isActive !== false,
                isSuspended: Boolean(req.auth.user.isSuspended),
              },
              req.auth.sessionId,
              { aal: req.auth?.aal || 'aal1' }
            )
          : await this.authService.getCurrentUserProfile(
              req.auth.userId,
              req.auth.sessionId
            );
      if (profile && !profile.aal) {
        profile.aal = req.auth?.aal || 'aal1';
      }
      if (typeof this.authService.attachEmployeeWorkspace === 'function') {
        await this.authService.attachEmployeeWorkspace(profile, req.auth.userId, {
          isEmployeeSession: req.auth?.rawTokenPayload?.rawPayload?.iss === 'wynkie-first-party',
        });
      }
      return sendSuccess(res, profile, 200, { message: 'User profile retrieved successfully' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/session/bootstrap
   */
  bootstrapSession = async (req, res, next) => {
    try {
      const accessToken = extractBearerToken(req);
      let tokenPayload = req.auth ? req.auth.rawTokenPayload : null;

      if (!tokenPayload) {
        if (!accessToken) {
          throw new AppError('Bearer token required for session bootstrap', 401, ErrorCodes.AUTH_REQUIRED);
        }
        tokenPayload = await verifyToken(accessToken);
      }

      const { deviceType, deviceLabel, refreshToken, portal } = req.body || {};
      const resolvedPortal = portal || req.headers['x-wynkie-portal'] || 'SHOP';
      const userAgent = req.headers['user-agent'] || null;
      const ipAddress = req.ip || req.headers['x-forwarded-for'] || null;

      const result = await this.authService.bootstrapSession({
        tokenPayload,
        accessToken: accessToken || null,
        refreshToken: refreshToken || null,
        portal: resolvedPortal,
        deviceType: deviceType || 'UNKNOWN',
        deviceLabel: deviceLabel || null,
        userAgent,
        ipAddress,
      });

      const resolvedSessionId = result?.session?.id || result?.session?.sessionId;
      if (refreshToken && resolvedSessionId && result?.user?.id) {
        setRefreshCookie(req, res, {
          sessionId: resolvedSessionId,
          refreshToken,
          userId: result.user.id,
          expiresAt: result.session.expiresAt,
        });
      }

      return sendSuccess(res, result, 201, { message: 'Application session created successfully' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/v1/auth/sessions
   */
  listSessions = async (req, res, next) => {
    try {
      const sessions = await this.authService.getSessions(
        req.auth.userId,
        req.auth.sessionId
      );
      return sendSuccess(res, { sessions }, 200, { message: 'Active sessions retrieved successfully' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * DELETE /api/v1/auth/sessions/:sessionId
   */
  revokeSession = async (req, res, next) => {
    try {
      const { sessionId } = req.params;
      const portal = req.headers['x-wynkie-portal'] || 'SHOP';
      const result = await this.authService.revokeSession(req.auth.userId, sessionId, {
        portal,
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
        userAgent: req.headers['user-agent'] || null,
      });
      return sendSuccess(res, result, 200, { message: 'Session revoked successfully' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/logout
   */
  logout = async (req, res, next) => {
    try {
      const accessToken = extractBearerToken(req);
      const cookieData = readRefreshCookie(req);
      clearRefreshCookie(req, res);

      if (req.auth?.userId) {
        const result = await this.authService.logout(
          req.auth.userId,
          req.auth.sessionId || cookieData?.sessionId || null,
          accessToken
        );
        return sendSuccess(res, result, 200, { message: 'Logged out successfully' });
      }

      if (cookieData?.userId && cookieData?.sessionId) {
        const result = await this.authService.logout(
          cookieData.userId,
          cookieData.sessionId,
          accessToken
        );
        return sendSuccess(res, result, 200, { message: 'Logged out successfully' });
      }

      throw new AppError('Authentication required to logout', 401, ErrorCodes.AUTH_REQUIRED);
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/logout-all
   */
  logoutAll = async (req, res, next) => {
    try {
      const portal = req.headers['x-wynkie-portal'] || 'SHOP';
      const result = await this.authService.logoutAll(req.auth.userId, {
        portal,
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
        userAgent: req.headers['user-agent'] || null,
      });
      clearRefreshCookie(req, res);
      return sendSuccess(res, result, 200, { message: 'All sessions revoked successfully' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/sessions/revoke-others
   */
  revokeOtherSessions = async (req, res, next) => {
    try {
      const portal = req.headers['x-wynkie-portal'] || 'SHOP';
      const result = await this.authService.revokeOtherSessions(req.auth.userId, req.auth.sessionId, {
        portal,
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
        userAgent: req.headers['user-agent'] || null,
      });
      return sendSuccess(res, result, 200, { message: 'Other sessions revoked successfully' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/login
   */
  loginWithPassword = async (req, res, next) => {
    try {
      const { email, password, deviceType, deviceLabel, portal } = req.body || {};
      const result = await this.authService.loginWithPassword({
        email,
        password,
        portal: portal || req.headers['x-wynkie-portal'] || 'SHOP',
        deviceType: deviceType || 'WEB',
        deviceLabel: deviceLabel || null,
        userAgent: req.headers['user-agent'] || null,
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
      });
      const resolvedSessionId = result?.session?.id || result?.session?.sessionId;
      if (result?._refreshToken && resolvedSessionId && result?.user?.id) {
        setRefreshCookie(req, res, {
          sessionId: resolvedSessionId,
          refreshToken: result._refreshToken,
          userId: result.user.id,
          expiresAt: result.session.expiresAt,
        });
      }
      return sendSuccess(res, stripInternalAuthFields(result), 200, { message: 'Signed in successfully' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/signup
   */
  signupWithPassword = async (req, res, next) => {
    try {
      const { email, password, displayName, fullName, phoneNumber, deviceType, deviceLabel, portal } = req.body || {};
      const resolvedPortal = portal || req.headers['x-wynkie-portal'] || 'SHOP';
      const result = await this.authService.signupWithPassword({
        email,
        password,
        displayName: displayName || fullName || null,
        phoneNumber: phoneNumber || null,
        portal: resolvedPortal,
        redirectTo: resolveClientCallbackUrl(req, resolvedPortal),
        deviceType: deviceType || 'WEB',
        deviceLabel: deviceLabel || null,
        userAgent: req.headers['user-agent'] || null,
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
      });
      const resolvedSessionId = result?.session?.id || result?.session?.sessionId;
      if (result?._refreshToken && resolvedSessionId && result?.user?.id) {
        setRefreshCookie(req, res, {
          sessionId: resolvedSessionId,
          refreshToken: result._refreshToken,
          userId: result.user.id,
          expiresAt: result.session.expiresAt,
        });
      }
      return sendSuccess(res, stripInternalAuthFields(result), 201, {
        message: result.message || 'Account created successfully',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/refresh
   */
  refreshSession = async (req, res, next) => {
    try {
      const cookieData = readRefreshCookie(req);
      if (!cookieData) {
        clearRefreshCookie(req, res);
        throw new AppError('No active persistent session found. Please sign in.', 401, ErrorCodes.AUTH_REQUIRED);
      }
      const result = await this.authService.refreshSession(cookieData);
      const resolvedSessionId = result?.session?.id || result?.session?.sessionId;
      if (result?._refreshToken && resolvedSessionId && result?.user?.id) {
        setRefreshCookie(req, res, {
          sessionId: resolvedSessionId,
          refreshToken: result._refreshToken,
          userId: result.user.id,
          expiresAt: result.session.expiresAt,
        });
      }
      return sendSuccess(res, stripInternalAuthFields(result), 200, { message: 'Session refreshed successfully' });
    } catch (err) {
      if (
        err?.statusCode === 401 &&
        [ErrorCodes.SESSION_REVOKED, ErrorCodes.SESSION_EXPIRED, ErrorCodes.TOKEN_INVALID, ErrorCodes.AUTH_REQUIRED].includes(err.errorCode)
      ) {
        clearRefreshCookie(req, res);
      }
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/resend-verification
   */
  resendVerification = async (req, res, next) => {
    try {
      const { email, portal } = req.body || {};
      const result = await this.authService.resendVerificationEmail({
        email,
        redirectTo: resolveClientCallbackUrl(req, portal || 'SHOP'),
      });
      return sendSuccess(res, result, 200, { message: result.message });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/password/change
   */
  changePassword = async (req, res, next) => {
    try {
      const { currentPassword, newPassword, revokeOtherSessions } = req.body || {};
      const result = await this.authService.changePassword({
        userId: req.auth.userId,
        currentPassword,
        newPassword,
        revokeOtherSessions: revokeOtherSessions !== false,
        currentSessionId: req.auth.sessionId,
      });
      return sendSuccess(res, result, 200, { message: result.message });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/sso-handoff
   */
  ssoHandoff = async (req, res, next) => {
    try {
      const { targetPortal, mode } = req.body || {};
      const result = await this.authService.issuePortalSsoHandoff({
        userId: req.auth.userId,
        targetPortal,
        sessionId: req.auth.sessionId,
        allowOnboarding: String(mode || '').toUpperCase() === 'ONBOARDING',
      });
      return sendSuccess(res, result, 200, { message: 'Portal SSO handoff authorized' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/sso-exchange
   */
  ssoExchange = async (req, res, next) => {
    try {
      const { token, targetPortal, deviceType, deviceLabel } = req.body || {};
      const cookieData = readRefreshCookie(req);
      const callerUserId = req.auth?.userId || cookieData?.userId || null;

      const result = await this.authService.exchangePortalSsoHandoff({
        token,
        targetPortal: targetPortal || 'VENDOR',
        callerUserId,
        cookieRefreshData: cookieData,
        deviceType: deviceType || 'WEB',
        deviceLabel: deviceLabel || null,
        userAgent: req.headers['user-agent'] || null,
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
      });

      const resolvedSessionId = result?.session?.id || result?.session?.sessionId;
      if (result?._refreshToken && resolvedSessionId && result?.user?.id) {
        setRefreshCookie(req, res, {
          sessionId: resolvedSessionId,
          refreshToken: result._refreshToken,
          userId: result.user.id,
          expiresAt: result.session.expiresAt,
        });
      }

      return sendSuccess(res, stripInternalAuthFields(result), 200, {
        message: 'Portal SSO session established',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/otp/send
   */
  sendOtp = async (req, res, next) => {
    try {
      const { identifier, phone, email, type, purpose, existingAccountOnly } = req.body || {};
      const targetIdentifier = identifier || phone || email;
      const result = await this.authService.sendOtp({
        identifier: targetIdentifier,
        type,
        purpose: purpose || 'LOGIN',
        existingAccountOnly: Boolean(existingAccountOnly),
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
        userAgent: req.headers['user-agent'] || null,
      });
      return sendSuccess(res, result, 200, {
        message: result?.message || 'Verification code dispatched successfully',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/otp/verify
   */
  verifyOtp = async (req, res, next) => {
    try {
      const { identifier, phone, email, type, otp, purpose, displayName, existingAccountOnly } = req.body || {};
      const targetIdentifier = identifier || phone || email;
      const result = await this.authService.verifyOtp({
        identifier: targetIdentifier,
        type,
        otp,
        purpose: purpose || 'LOGIN',
        displayName,
        existingAccountOnly: Boolean(existingAccountOnly),
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
        userAgent: req.headers['user-agent'] || null,
      });
      return sendSuccess(res, result, 200, { message: 'Authentication successful' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/password/reset-request
   */
  requestPasswordReset = async (req, res, next) => {
    try {
      const { email, portal, redirectTo } = req.body || {};
      const result = await this.authService.requestPasswordReset({
        email,
        portal: portal || 'SHOP',
        redirectTo: redirectTo || null,
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
        userAgent: req.headers['user-agent'] || null,
      });
      return sendSuccess(res, result, 200, { message: result.message });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/password/reset-confirm
   */
  confirmPasswordReset = async (req, res, next) => {
    try {
      const { email, otp, token, newPassword, recoveryAccessToken, portal } = req.body || {};
      const result = await this.authService.confirmPasswordReset({
        email,
        otp: otp || null,
        token: token || null,
        newPassword,
        recoveryAccessToken: recoveryAccessToken || null,
        portal: portal || 'SHOP',
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
        userAgent: req.headers['user-agent'] || null,
      });
      return sendSuccess(res, result, 200, { message: result.message });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/v1/auth/providers
   */
  getProviders = async (req, res, next) => {
    try {
      const result = await this.authService.getAuthProviders();
      return sendSuccess(res, result, 200);
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/v1/auth/security/overview
   */
  getSecurityOverview = async (req, res, next) => {
    try {
      const portal = req.query?.portal || req.headers['x-wynkie-portal'] || 'SHOP';
      const result = await this.authService.getSecurityOverview({
        userId: req.auth.userId,
        sessionId: req.auth.sessionId || null,
        aal: req.auth.aal || 'aal1',
        roles: req.auth.roles || [],
        portal,
      });
      return sendSuccess(res, result, 200);
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/step-up/challenge
   */
  issueStepUpChallenge = async (req, res, next) => {
    try {
      const { action, targetId, verificationMethod, portal } = req.body || {};
      const result = await this.authService.riskStepUpService.issueChallenge({
        userId: req.auth.userId,
        sessionId: req.auth.sessionId || null,
        action,
        targetId: targetId || null,
        verificationMethod: verificationMethod || 'PASSWORD',
        email: req.auth.user?.email || null,
        portal: portal || req.headers['x-wynkie-portal'] || 'SHOP',
        roles: req.auth.roles || [],
        session: req.auth.session || null,
        aal: req.auth.aal || 'aal1',
      });
      return sendSuccess(res, result, 201, { message: 'Step-up verification challenge issued' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/step-up/verify
   */
  verifyStepUpChallenge = async (req, res, next) => {
    try {
      const { challengeId, password, otp, portal } = req.body || {};
      const result = await this.authService.riskStepUpService.verifyChallenge({
        userId: req.auth.userId,
        sessionId: req.auth.sessionId || null,
        challengeId,
        password: password || null,
        otp: otp || null,
        email: req.auth.user?.email || null,
        aal: req.auth.aal || 'aal1',
        portal: portal || req.headers['x-wynkie-portal'] || 'SHOP',
      });
      return sendSuccess(res, result, 200, { message: 'Step-up verification confirmed' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/mfa/audit
   */
  auditMfaTransition = async (req, res, next) => {
    try {
      const { eventType, factorId, portal } = req.body || {};
      const result = await this.authService.auditMfaTransition({
        userId: req.auth.userId,
        sessionId: req.auth.sessionId || null,
        aal: req.auth.aal || 'aal1',
        portal: portal || req.headers['x-wynkie-portal'] || 'SHOP',
        eventType,
        factorId: factorId || null,
      });
      return sendSuccess(res, result, 200);
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/admin-recovery/request
   */
  requestAdminRecovery = async (req, res, next) => {
    try {
      const { reason } = req.body || {};
      const result = await this.authService.riskStepUpService.requestAdminRecovery({
        userId: req.auth.userId,
        sessionId: req.auth.sessionId || null,
        reason,
        roles: req.auth.roles || [],
        portal: 'ADMIN',
      });
      return sendSuccess(res, result, 201, { message: 'Administrator MFA recovery request submitted for dual-control approval' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/admin-recovery/:requestId/approve
   */
  approveAdminRecovery = async (req, res, next) => {
    try {
      const { requestId } = req.params;
      const result = await this.authService.riskStepUpService.approveAdminRecovery({
        requestId,
        approverUserId: req.auth.userId,
        approverAal: req.auth.aal || 'aal1',
        approverRoles: req.auth.roles || [],
        portal: 'ADMIN',
      });
      return sendSuccess(res, result, 200, { message: 'Administrator MFA recovery approved' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/admin-recovery/:requestId/complete
   */
  completeAdminRecovery = async (req, res, next) => {
    try {
      const { requestId } = req.params;
      const { recoveryToken } = req.body || {};
      const result = await this.authService.riskStepUpService.completeAdminRecovery({
        requestId,
        userId: req.auth.userId,
        recoveryToken,
        portal: 'ADMIN',
      });
      clearRefreshCookie(req, res);
      return sendSuccess(res, result, 200, { message: 'Administrator MFA recovery completed; please sign in and re-enroll MFA' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/password/setup
   * Mandatory one-time password setup for Google-only signups.
   */
  setupInitialPassword = async (req, res, next) => {
    try {
      const { newPassword, confirmPassword } = req.body || {};
      const result = await this.authService.setupInitialPassword({
        userId: req.auth.userId,
        newPassword,
        confirmPassword,
      });
      return sendSuccess(res, result, 200, { message: result.message });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/employee/otp/send
   * Anti-enumeration Employee ID OTP dispatch (never discloses registered email).
   */
  sendEmployeeLoginOtp = async (req, res, next) => {
    try {
      const { employeeId } = req.body || {};
      const result = await this.authService.sendEmployeeLoginOtp({
        employeeId,
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
        userAgent: req.headers['user-agent'] || null,
      });
      return sendSuccess(res, result, 200, { message: result.message });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/employee/otp/verify
   */
  verifyEmployeeLoginOtp = async (req, res, next) => {
    try {
      const { employeeId, otp, deviceType, deviceLabel } = req.body || {};
      const result = await this.authService.verifyEmployeeLoginOtp({
        employeeId,
        otp,
        deviceType: deviceType || 'WEB',
        deviceLabel: deviceLabel || null,
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
        userAgent: req.headers['user-agent'] || null,
      });

      const { refreshToken, ...safeResult } = result || {};
      if (refreshToken && safeResult?.session?.id && safeResult?.user?.id) {
        setRefreshCookie(req, res, {
          sessionId: safeResult.session.id,
          refreshToken,
          userId: safeResult.user.id,
          expiresAt: safeResult.session.expiresAt,
        });
      }

      return sendSuccess(res, safeResult, 200, { message: 'Employee authenticated successfully' });
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = AuthController;
