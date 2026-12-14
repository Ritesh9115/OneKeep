// =========================================================================
// WYNKIE — Delivery Express Routes (MOD-08)
// =========================================================================

const express = require('express');
const DeliveryController = require('./delivery.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireRole,
  requireMfa,
  matchesVendorRole,
  resolveVendorContext,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new DeliveryController();

/**
 * Authorize rider assignment for CORE_ADMIN, DISTRICT_ADMIN, or verified vendor owner/manager.
 */
function requireDispatcherOrVendorManager(req, res, next) {
  try {
    if (!req.auth || !req.auth.userId) {
      return res.status(401).json({
        success: false,
        error: { code: 'AUTH_REQUIRED', message: 'Authentication required' },
      });
    }
    const platformRoles = Array.isArray(req.auth.roles) ? req.auth.roles : [];
    if (
      req.auth.isCoreAdmin ||
      req.auth.isRegionalAdmin ||
      req.auth.isDistrictAdmin ||
      platformRoles.includes('CORE_ADMIN') ||
      platformRoles.includes('REGIONAL_ADMIN') ||
      platformRoles.includes('DISTRICT_ADMIN')
    ) {
      return next();
    }
    const scope = resolveVendorContext(req, { allowImplicitSingleVendor: true });
    if (!matchesVendorRole(scope.vendorRole, ['VENDOR_OWNER', 'VENDOR_MANAGER'])) {
      const AppError = require('../../shared/errors/AppError');
      const { ErrorCodes } = require('../../shared/errors/constants');
      return next(new AppError('Access denied: requires VENDOR_OWNER, VENDOR_MANAGER, or platform dispatcher role', 403, ErrorCodes.FORBIDDEN));
    }
    req.vendorScope = scope;
    req.vendorScopeId = scope.vendorId;
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Authorize delivery operations for CORE_ADMIN, DISTRICT_ADMIN, assigned riders (DELIVERY_AGENT/RIDER),
 * or verified vendor members (VENDOR_OWNER, VENDOR_MANAGER, VENDOR_STAFF).
 */
function requireDeliveryActor(req, res, next) {
  try {
    if (!req.auth || !req.auth.userId) {
      return res.status(401).json({
        success: false,
        error: { code: 'AUTH_REQUIRED', message: 'Authentication required' },
      });
    }
    const platformRoles = Array.isArray(req.auth.roles) ? req.auth.roles : [];
    if (
      req.auth.isCoreAdmin ||
      req.auth.isDistrictAdmin ||
      platformRoles.includes('CORE_ADMIN') ||
      platformRoles.includes('DISTRICT_ADMIN') ||
      platformRoles.includes('DELIVERY_PARTNER') ||
      platformRoles.includes('DELIVERY_AGENT') ||
      platformRoles.includes('RIDER')
    ) {
      return next();
    }
    const scope = resolveVendorContext(req, { allowImplicitSingleVendor: true });
    if (!matchesVendorRole(scope.vendorRole, ['VENDOR_OWNER', 'VENDOR_MANAGER', 'VENDOR_STAFF'])) {
      const AppError = require('../../shared/errors/AppError');
      const { ErrorCodes } = require('../../shared/errors/constants');
      return next(new AppError('Access denied: requires delivery agent, vendor member, or dispatcher role', 403, ErrorCodes.FORBIDDEN));
    }
    req.vendorScope = scope;
    req.vendorScopeId = scope.vendorId;
    return next();
  } catch (err) {
    return next(err);
  }
}

// 1. Task Management
router.post('/tasks/dispatch', authenticate, requireActiveUser, requireDispatcherOrVendorManager, sensitiveActionRateLimiter, controller.dispatchTask);
router.get('/tasks', authenticate, requireActiveUser, requireDeliveryActor, controller.listTasks);
router.get('/tasks/:id', authenticate, requireActiveUser, requireDeliveryActor, controller.getTask);
router.get('/tasks/:id/route', authenticate, requireActiveUser, requireDeliveryActor, controller.getTaskRoute);
router.post('/tasks/:id/assign', authenticate, requireActiveUser, requireDispatcherOrVendorManager, sensitiveActionRateLimiter, controller.assignRider);
router.patch('/tasks/:id/status', authenticate, requireActiveUser, requireDeliveryActor, sensitiveActionRateLimiter, controller.updateTaskStatus);
router.post('/tasks/:id/verify-otp', authenticate, requireActiveUser, requireRole('DELIVERY_PARTNER', 'DELIVERY_AGENT', 'RIDER'), sensitiveActionRateLimiter, controller.verifyOtp);
router.post('/tasks/:id/pod-qr', authenticate, requireActiveUser, requireRole('DELIVERY_PARTNER', 'DELIVERY_AGENT', 'RIDER'), sensitiveActionRateLimiter, controller.generatePodQr);
router.post('/tasks/:id/pod-verify', authenticate, requireActiveUser, requireRole('DELIVERY_PARTNER', 'DELIVERY_AGENT', 'RIDER'), sensitiveActionRateLimiter, controller.verifyTaskPodPayment);
router.post('/tasks/:id/complete', authenticate, requireActiveUser, requireRole('DELIVERY_PARTNER', 'DELIVERY_AGENT', 'RIDER'), sensitiveActionRateLimiter, controller.completeTaskDelivery);

// 1b. Rider Availability & Location (strictly authenticated delivery partner self-service)
router.post('/rider/availability', authenticate, requireActiveUser, requireRole('DELIVERY_PARTNER', 'DELIVERY_AGENT', 'RIDER'), sensitiveActionRateLimiter, controller.updateRiderAvailability);
router.get('/rider/availability', authenticate, requireActiveUser, requireRole('DELIVERY_PARTNER', 'DELIVERY_AGENT', 'RIDER'), controller.getRiderAvailability);
router.post('/rider/location', authenticate, requireActiveUser, requireRole('DELIVERY_PARTNER', 'DELIVERY_AGENT', 'RIDER'), sensitiveActionRateLimiter, controller.updateRiderLocation);

// 1c. Phase 3 Smart Dispatch & Batching
function requireMfaIfPlatformDispatcher(req, res, next) {
  const roles = Array.isArray(req.auth?.roles) ? req.auth.roles : [];
  if (
    req.auth?.isCoreAdmin ||
    req.auth?.isRegionalAdmin ||
    req.auth?.isDistrictAdmin ||
    roles.includes('CORE_ADMIN') ||
    roles.includes('REGIONAL_ADMIN') ||
    roles.includes('DISTRICT_ADMIN')
  ) {
    return requireMfa(req, res, next);
  }
  return next();
}

router.post('/dispatch/batches/preview', authenticate, requireActiveUser, requireDispatcherOrVendorManager, sensitiveActionRateLimiter, controller.previewSmartBatches);
router.post('/dispatch/batches/confirm', authenticate, requireActiveUser, requireDispatcherOrVendorManager, requireMfaIfPlatformDispatcher, sensitiveActionRateLimiter, controller.confirmSmartBatch);
router.get('/dispatch/batches/:id', authenticate, requireActiveUser, requireDeliveryActor, controller.getSmartBatch);
router.post('/dispatch/batches/:id/cancel', authenticate, requireActiveUser, requireDispatcherOrVendorManager, requireMfaIfPlatformDispatcher, sensitiveActionRateLimiter, controller.cancelSmartBatch);
router.get('/partner/batches/active', authenticate, requireActiveUser, requireRole('DELIVERY_PARTNER', 'DELIVERY_AGENT', 'RIDER'), controller.getPartnerActiveBatch);

// 1d. Phase 4B Partner Earnings & Payout Requests (self-only authenticated partner)
router.get('/partner/earnings', authenticate, requireActiveUser, requireRole('DELIVERY_PARTNER', 'DELIVERY_AGENT', 'RIDER'), controller.getPartnerEarnings);
router.post('/partner/payouts', authenticate, requireActiveUser, requireRole('DELIVERY_PARTNER', 'DELIVERY_AGENT', 'RIDER'), sensitiveActionRateLimiter, controller.requestPartnerPayout);

// 1e. Phase 4C Three-Way Ratings, Delivery Support & SOS
router.post('/ratings', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.submitRating);
router.get('/ratings/partner/:partnerId', authenticate, requireActiveUser, controller.getPartnerRatings);
router.post('/support/tickets', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.createSupportTicket);
router.get('/support/tickets/:ticketId', authenticate, requireActiveUser, controller.getSupportTicket);
router.post('/support/tickets/:ticketId/messages', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.addSupportMessage);
router.patch('/support/tickets/:ticketId/status', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.updateSupportStatus);
router.post('/safety/sos', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.triggerSos);

// 2. Public Tracking (Privacy-Safe DTO, Rate-Limited)
router.get('/tracking/:trackingNumber', generalRateLimiter, controller.getPublicTracking);

// 3. 3PL Carrier Webhooks (HMAC Signature Verification)
router.post('/webhooks/:carrier', controller.handleCarrierWebhook);

// 4. Delivery Fee Rules (Admin Only for Global Rules)
router.get('/fee-rules', authenticate, requireActiveUser, controller.listFeeRules);
router.post('/fee-rules', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), sensitiveActionRateLimiter, controller.createFeeRule);

// 5. PostGIS Geospatial Delivery Fee Quote
router.post('/quote', generalRateLimiter, controller.getDeliveryQuote);

module.exports = router;

