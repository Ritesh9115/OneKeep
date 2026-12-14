const express = require('express');
const PartnerController = require('./partner.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new PartnerController();

router.get('/summary', authenticate, requireActiveUser, controller.getSummary);
router.get('/delivery', authenticate, requireActiveUser, controller.listDeliveryApplications);
router.post('/delivery', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.submitDeliveryApplication);

// Phase 2 Delivery Partner Onboarding, KYC & Training APIs
router.get('/delivery/me', authenticate, requireActiveUser, controller.getDeliveryOnboardingState);
router.put('/delivery/draft', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.saveDeliveryDraft);
router.post('/delivery/documents', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.attachDeliveryDocument);
router.post('/delivery/training/complete', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.completeDeliveryTraining);
router.post('/delivery/submit', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.submitDeliveryOnboarding);

router.get('/advertising', authenticate, requireActiveUser, controller.listAdvertisingInquiries);
router.post('/advertising', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.submitAdvertisingInquiry);

module.exports = router;
