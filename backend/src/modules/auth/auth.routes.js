// =========================================================================
// ONE KEEP — Authentication Express Routes
// Defines routes for session bootstrapping, active session registry, and logout
// =========================================================================

const express = require('express');
const AuthController = require('./auth.controller');
const { authenticate, optionalAuth } = require('../../middleware/auth/authenticate');
const { requireActiveUser } = require('../../middleware/auth/authorize');
const { authRateLimiter, sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new AuthController();

// 1. Session Bootstrap (exchange verified Supabase token for application session)
router.post('/session/bootstrap', authRateLimiter, optionalAuth, controller.bootstrapSession);

// 1b. Direct Authentication via OTP (Phone / Email)
router.post('/otp/send', authRateLimiter, controller.sendOtp);
router.post('/otp/verify', authRateLimiter, controller.verifyOtp);

// 1c. Password Recovery & Reset
router.post('/password/reset-request', authRateLimiter, controller.requestPasswordReset);
router.post('/password/reset-confirm', authRateLimiter, sensitiveActionRateLimiter, controller.confirmPasswordReset);

// 2. Current Authenticated User Context
router.get('/me', authenticate, requireActiveUser, controller.getMe);

// 3. Application Device Sessions
router.get('/sessions', authenticate, requireActiveUser, controller.listSessions);

// 4. Revoke Individual Device Session
router.delete('/sessions/:sessionId', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.revokeSession);

// 5. Logout Current Application Session
router.post('/logout', authenticate, controller.logout);

// 6. Logout All Devices / Sessions
router.post('/logout-all', authenticate, sensitiveActionRateLimiter, controller.logoutAll);

module.exports = router;

