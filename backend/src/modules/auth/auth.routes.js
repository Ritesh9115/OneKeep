// =========================================================================
// ONE KEEP — Authentication Express Routes
// Defines routes for session bootstrapping, active session registry, and logout
// =========================================================================

const express = require('express');
const AuthController = require('./auth.controller');
const { authenticate, optionalAuth } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole, requireMfa, requireStepUp } = require('../../middleware/auth/authorize');
const { authRateLimiter, accountAttemptRateLimiter, sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new AuthController();

// 1. Session Bootstrap & Public Auth Provider Discovery
router.get('/providers', controller.getProviders);
router.post('/session/bootstrap', authRateLimiter, optionalAuth, controller.bootstrapSession);

// 1b. Direct Authentication via Password / Refresh / Verification
router.post('/login', authRateLimiter, accountAttemptRateLimiter, controller.loginWithPassword);
router.post('/signup', authRateLimiter, controller.signupWithPassword);
router.post('/refresh', authRateLimiter, controller.refreshSession);
router.post('/resend-verification', authRateLimiter, controller.resendVerification);
router.post('/otp/send', authRateLimiter, controller.sendOtp);
router.post('/otp/verify', authRateLimiter, accountAttemptRateLimiter, controller.verifyOtp);
router.post('/employee/otp/send', authRateLimiter, controller.sendEmployeeLoginOtp);
router.post('/employee/otp/verify', authRateLimiter, accountAttemptRateLimiter, controller.verifyEmployeeLoginOtp);

// 1c. Password Recovery, Reset & Authenticated Change
router.post('/password/reset-request', authRateLimiter, controller.requestPasswordReset);
router.post('/password/reset-confirm', authRateLimiter, accountAttemptRateLimiter, sensitiveActionRateLimiter, controller.confirmPasswordReset);
router.post('/password/setup', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.setupInitialPassword);
router.post('/password/change', authenticate, requireActiveUser, requireStepUp('PASSWORD_CHANGE', { allowRecentAuthWhenLowRisk: true }), sensitiveActionRateLimiter, controller.changePassword);

// 1d. Authorized Cross-Portal SSO Handoff (vendor.wynkie.in / delivery.wynkie.in)
router.post('/sso-handoff', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.ssoHandoff);
router.post('/sso-exchange', optionalAuth, sensitiveActionRateLimiter, controller.ssoExchange);

// 2. Current Authenticated User Context
router.get('/me', authenticate, requireActiveUser, controller.getMe);

// 3. Application Device Sessions
router.get('/sessions', authenticate, requireActiveUser, controller.listSessions);
router.post('/sessions/revoke-others', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.revokeOtherSessions);

// 4. Revoke Individual Device Session
router.delete('/sessions/:sessionId', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.revokeSession);

// 5. Logout Current Application Session (supports Bearer JWT or active wynkie_rt cookie)
router.post('/logout', optionalAuth, controller.logout);

// 6. Logout All Devices / Sessions
router.post('/logout-all', authenticate, sensitiveActionRateLimiter, controller.logoutAll);

// 7. Phase 6B: Security Overview, Risk-Based Step-Up & Dual-Control Admin MFA Recovery
router.get('/security/overview', authenticate, requireActiveUser, controller.getSecurityOverview);
router.post('/step-up/challenge', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.issueStepUpChallenge);
router.post('/step-up/verify', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.verifyStepUpChallenge);
router.post('/mfa/audit', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.auditMfaTransition);
router.post('/admin-recovery/request', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), sensitiveActionRateLimiter, controller.requestAdminRecovery);
router.post('/admin-recovery/:requestId/approve', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.approveAdminRecovery);
router.post('/admin-recovery/:requestId/complete', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), sensitiveActionRateLimiter, controller.completeAdminRecovery);

module.exports = router;

