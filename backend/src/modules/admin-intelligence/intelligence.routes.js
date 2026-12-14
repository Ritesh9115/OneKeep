// =========================================================================
// WYNKIE Admin Phase 3 — Platform Intelligence & Control Center Routes
// =========================================================================

const express = require('express');
const AdminIntelligenceController = require('./intelligence.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole, requireMfa } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new AdminIntelligenceController();

const ADMIN_HIERARCHY_ROLES = ['CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN'];

// 1. Central Analytics & Business Intelligence
router.get('/analytics/overview', authenticate, requireActiveUser, controller.getAnalyticsOverview);
router.get('/analytics/geography', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.getGeographicAnalytics);

// 2. Finance, Versioned Commission Policies & Settlements
router.get('/finance/dashboard', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.getFinanceDashboard);
router.get('/finance/ledger', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.listLedgerTransactions);
router.get('/finance/commissions', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.listCommissionPolicies);
router.post('/finance/commissions', authenticate, requireActiveUser, requireRole('CORE_ADMIN', 'REGIONAL_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.createCommissionPolicy);
router.post('/finance/commissions/:policyId/approve', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.approveCommissionPolicy);
router.get('/finance/payouts', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.listPayoutRequests);
router.post('/finance/payouts/:payoutId/action', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.processPayoutAction);

// 3. Delivery Workforce & Operations (Phase 2 KYC Review & Atomic Activation)
router.get('/delivery/applications', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.listDeliveryApplications);
router.get('/delivery/applications/:applicationId', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.getDeliveryApplicationDetail);
router.post('/delivery/applications/:applicationId/documents/:documentId/review', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), requireMfa, sensitiveActionRateLimiter, controller.reviewDeliveryDocument);
router.post('/delivery/applications/:applicationId/verification', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), requireMfa, sensitiveActionRateLimiter, controller.updateDeliveryVerification);
router.post('/delivery/applications/:applicationId/review', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), requireMfa, sensitiveActionRateLimiter, controller.reviewDeliveryApplication);
router.post('/delivery/applications/:applicationId/activate', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), requireMfa, sensitiveActionRateLimiter, controller.activateDeliveryPartner);
router.post('/delivery/partners/:userId/status', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), requireMfa, sensitiveActionRateLimiter, controller.updatePartnerActivationStatus);
router.get('/delivery/operations', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.getDeliveryOperationsDashboard);
router.get('/delivery/fleet', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.getDeliveryFleetTelemetry);
router.post('/delivery/earnings/policies', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.upsertDeliveryEarningPolicy);
router.post('/delivery/payouts/:requestId/adjudicate', authenticate, requireActiveUser, requireRole('CORE_ADMIN', 'REGIONAL_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.adjudicatePartnerPayout);
router.post('/delivery/ledger/adjust', authenticate, requireActiveUser, requireRole('CORE_ADMIN', 'REGIONAL_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.recordPartnerLedgerAdjustment);
router.get('/delivery/safety/incidents', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES, 'CUSTOMER_CARE_SUPERVISOR', 'CUSTOMER_CARE_AGENT'), controller.listSafetyIncidents);
router.post('/delivery/safety/incidents/:incidentId/status', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES, 'CUSTOMER_CARE_SUPERVISOR'), requireMfa, sensitiveActionRateLimiter, controller.updateSafetyIncidentStatus);
router.post('/delivery/ratings/:ratingId/moderate', authenticate, requireActiveUser, requireRole('CORE_ADMIN', 'REGIONAL_ADMIN', 'CUSTOMER_CARE_SUPERVISOR'), requireMfa, sensitiveActionRateLimiter, controller.moderateDeliveryRating);
router.get('/delivery/support/tickets', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES, 'CUSTOMER_CARE_SUPERVISOR', 'CUSTOMER_CARE_AGENT'), controller.listDeliverySupportTickets);
router.get('/delivery/support/tickets/:ticketId', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES, 'CUSTOMER_CARE_SUPERVISOR', 'CUSTOMER_CARE_AGENT'), controller.getDeliverySupportTicket);
router.post('/delivery/support/tickets/:ticketId/messages', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES, 'CUSTOMER_CARE_SUPERVISOR', 'CUSTOMER_CARE_AGENT'), sensitiveActionRateLimiter, controller.addDeliverySupportTicketMessage);
router.post('/delivery/support/tickets/:ticketId/status', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES, 'CUSTOMER_CARE_SUPERVISOR', 'CUSTOMER_CARE_AGENT'), sensitiveActionRateLimiter, controller.updateDeliverySupportTicketStatus);

// 4. Employee Performance & Workforce Analytics
router.get('/workforce/performance', authenticate, requireActiveUser, controller.listEmployeePerformance);
router.post('/workforce/performance/reviews', authenticate, requireActiveUser, requireRole('CORE_ADMIN', 'REGIONAL_ADMIN', 'CUSTOMER_CARE_SUPERVISOR'), requireMfa, sensitiveActionRateLimiter, controller.createPerformanceReview);

// 5. Platform Control Center (Categories, Proposals, Coupons, Campaigns, Config)
router.get('/control/category-proposals', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.listCategoryProposals);
router.post('/control/category-proposals', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), requireMfa, sensitiveActionRateLimiter, controller.createCategoryProposal);
router.post('/control/category-proposals/:proposalId/review', authenticate, requireActiveUser, requireRole('CORE_ADMIN', 'REGIONAL_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.reviewCategoryProposal);
router.get('/control/configs', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.listPlatformConfigs);
router.post('/control/configs', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.upsertPlatformConfig);
router.get('/control/catalog-promotions', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.listCouponsAndCampaigns);

module.exports = router;
