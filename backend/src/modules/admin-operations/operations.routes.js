// =========================================================================
// WYNKIE Admin Phase 2 — Business Operations & Customer Care Routes
// =========================================================================

const express = require('express');
const AdminOperationsController = require('./operations.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole, requireMfa } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new AdminOperationsController();

const ADMIN_HIERARCHY_ROLES = ['CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN'];

// 1. Server-Backed Red-Dot Badges & Hierarchical KYC Drill-Down
router.get('/badges', authenticate, requireActiveUser, controller.getBadges);
router.get('/kyc/hierarchy', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.getKycHierarchy);

// 2. Hierarchical KYC Decisions (Core global, Regional in region, District in district; AAL2 enforced)
router.post('/kyc/:vendorId/start-review', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), requireMfa, sensitiveActionRateLimiter, controller.startKycReview);
router.post('/kyc/:vendorId/approve', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), requireMfa, sensitiveActionRateLimiter, controller.approveKycApplication);
router.post('/kyc/:vendorId/request-changes', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), requireMfa, sensitiveActionRateLimiter, controller.requestKycChanges);
router.post('/kyc/:vendorId/reject', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), requireMfa, sensitiveActionRateLimiter, controller.rejectKycApplication);

// 3. Vendor Management
router.get('/vendors', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.listVendors);
router.get('/vendors/:vendorId', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), controller.getVendorDetail);
router.post('/vendors/:vendorId/lifecycle', authenticate, requireActiveUser, requireRole(...ADMIN_HIERARCHY_ROLES), requireMfa, sensitiveActionRateLimiter, controller.suspendOrRestoreVendor);

// 4. User & Customer Management
router.get('/users', authenticate, requireActiveUser, controller.listUsers);
router.get('/users/:userId', authenticate, requireActiveUser, controller.getUserDetail);
router.post('/users/:userId/status', authenticate, requireActiveUser, requireRole('CORE_ADMIN'), requireMfa, sensitiveActionRateLimiter, controller.updateUserStatus);

// 5. Orders & Disputes Management
router.get('/orders', authenticate, requireActiveUser, controller.listOrders);
router.get('/orders/:orderId', authenticate, requireActiveUser, controller.getOrderDetail);
router.get('/disputes', authenticate, requireActiveUser, controller.listDisputes);
router.post('/disputes', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.createDispute);
router.patch('/disputes/:disputeId', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.updateDispute);

// 6. Customer Care Department (Supervisor & Agent)
router.get('/support/supervisor/dashboard', authenticate, requireActiveUser, controller.getSupportSupervisorDashboard);
router.get('/support/tickets', authenticate, requireActiveUser, controller.listTickets);
router.post('/support/tickets', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.createTicket);
router.get('/support/tickets/:ticketId', authenticate, requireActiveUser, controller.getTicketDetail);
router.post('/support/tickets/:ticketId/assign', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.assignTicket);
router.post('/support/tickets/:ticketId/reply', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.replyToTicket);
router.post('/support/tickets/:ticketId/notes', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.addTicketNote);
router.post('/support/tickets/:ticketId/escalate', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.escalateTicket);
router.patch('/support/tickets/:ticketId/status', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.transitionTicketStatus);

module.exports = router;
