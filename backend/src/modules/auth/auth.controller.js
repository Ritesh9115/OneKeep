// =========================================================================
// ONE KEEP — Authentication Controller
// HTTP handlers for profile inspection, session bootstrap, and session revocation
// =========================================================================

const AuthService = require('./auth.service');
const { sendSuccess } = require('../../shared/utils/response');
const { verifyToken } = require('../../infrastructure/auth/supabaseAuth');
const { extractBearerToken } = require('../../middleware/auth/authenticate');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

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
      const profile = await this.authService.getCurrentUserProfile(
        req.auth.userId,
        req.auth.sessionId
      );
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
      let tokenPayload = req.auth ? req.auth.rawTokenPayload : null;

      if (!tokenPayload) {
        const token = extractBearerToken(req);
        if (!token) {
          throw new AppError('Bearer token required for session bootstrap', 401, ErrorCodes.AUTH_REQUIRED);
        }
        tokenPayload = await verifyToken(token);
      }

      const { deviceType, deviceLabel } = req.body || {};
      const userAgent = req.headers['user-agent'] || null;
      const ipAddress = req.ip || req.headers['x-forwarded-for'] || null;

      const result = await this.authService.bootstrapSession({
        tokenPayload,
        deviceType: deviceType || 'UNKNOWN',
        deviceLabel: deviceLabel || null,
        userAgent,
        ipAddress,
      });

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
      const result = await this.authService.revokeSession(req.auth.userId, sessionId);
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
      const result = await this.authService.logout(req.auth.userId, req.auth.sessionId);
      return sendSuccess(res, result, 200, { message: 'Logged out successfully' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/logout-all
   */
  logoutAll = async (req, res, next) => {
    try {
      const result = await this.authService.logoutAll(req.auth.userId);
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
      const result = await this.authService.revokeOtherSessions(req.auth.userId, req.auth.sessionId);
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
      const { email, password, deviceType, deviceLabel } = req.body || {};
      const result = await this.authService.loginWithPassword({
        email,
        password,
        deviceType: deviceType || 'WEB',
        deviceLabel: deviceLabel || null,
        userAgent: req.headers['user-agent'] || null,
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
      });
      return sendSuccess(res, result, 200, { message: 'Signed in successfully' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/signup
   */
  signupWithPassword = async (req, res, next) => {
    try {
      const { email, password, displayName, fullName, phoneNumber, deviceType, deviceLabel } = req.body || {};
      const result = await this.authService.signupWithPassword({
        email,
        password,
        displayName: displayName || fullName || null,
        phoneNumber: phoneNumber || null,
        deviceType: deviceType || 'WEB',
        deviceLabel: deviceLabel || null,
        userAgent: req.headers['user-agent'] || null,
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
      });
      return sendSuccess(res, result, 201, { message: result.message || 'Account created successfully' });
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
      const { targetPortal } = req.body || {};
      const result = await this.authService.issuePortalSsoHandoff({
        userId: req.auth.userId,
        targetPortal,
        sessionId: req.auth.sessionId,
      });
      return sendSuccess(res, result, 200, { message: 'Portal SSO handoff authorized' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/otp/send
   */
  sendOtp = async (req, res, next) => {
    try {
      const { identifier, phone, email, type, purpose } = req.body || {};
      const targetIdentifier = identifier || phone || email;
      const result = await this.authService.sendOtp({
        identifier: targetIdentifier,
        type,
        purpose: purpose || 'LOGIN',
        ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
        userAgent: req.headers['user-agent'] || null,
      });
      return sendSuccess(res, result, 200, { message: 'Verification code dispatched successfully' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/v1/auth/otp/verify
   */
  verifyOtp = async (req, res, next) => {
    try {
      const { identifier, phone, email, type, otp, purpose, displayName } = req.body || {};
      const targetIdentifier = identifier || phone || email;
      const result = await this.authService.verifyOtp({
        identifier: targetIdentifier,
        type,
        otp,
        purpose: purpose || 'LOGIN',
        displayName,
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
      const { email } = req.body || {};
      const result = await this.authService.requestPasswordReset({
        email,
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
      const { email, otp, newPassword } = req.body || {};
      const result = await this.authService.confirmPasswordReset({
        email,
        otp,
        newPassword,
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
}

module.exports = AuthController;
