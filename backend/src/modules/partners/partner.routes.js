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
router.get('/advertising', authenticate, requireActiveUser, controller.listAdvertisingInquiries);
router.post('/advertising', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.submitAdvertisingInquiry);

module.exports = router;
