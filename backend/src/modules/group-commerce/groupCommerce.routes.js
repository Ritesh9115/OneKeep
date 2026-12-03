// =========================================================================
// WYNKIE — Phase 5: Group Commerce Express Routes (/api/v1/group-carts)
// =========================================================================

const express = require('express');
const GroupCommerceController = require('./groupCommerce.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireRole,
  requireMfa,
  requireVendorScope,
  requireVendorRole,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new GroupCommerceController();

const requireCustomer = [authenticate, requireActiveUser];
const requireCoreAdminAal2 = [authenticate, requireActiveUser, requireRole('CORE_ADMIN'), requireMfa];

// Cashfree Split-Contribution Webhook (fail-closed signature verified)
router.post('/webhooks/cashfree-contribution', controller.handleContributionWebhook);

// Admin & Operations Overview + Moderation (CORE_ADMIN + AAL2 MFA)
router.get('/admin/overview', ...requireCoreAdminAal2, generalRateLimiter, controller.getAdminOverview);
router.post('/admin/moderation/:reportId', ...requireCoreAdminAal2, sensitiveActionRateLimiter, controller.moderateReport);

// Vendor Fulfilment Commitment
router.post(
  '/vendor-orders/:vendorOrderId/commitment',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
  sensitiveActionRateLimiter,
  controller.updateVendorCommitment
);

// Group Cart & Membership
router.post('/', ...requireCustomer, sensitiveActionRateLimiter, controller.createGroupCart);
router.get('/', ...requireCustomer, generalRateLimiter, controller.listMyGroupCarts);
router.post('/invites/respond', ...requireCustomer, sensitiveActionRateLimiter, controller.respondToInvite);
router.get('/:groupCartId', ...requireCustomer, generalRateLimiter, controller.getGroupCartDetails);
router.post('/:groupCartId/invites', ...requireCustomer, sensitiveActionRateLimiter, controller.createInvite);
router.post('/:groupCartId/leave', ...requireCustomer, sensitiveActionRateLimiter, controller.leaveGroup);
router.post('/:groupCartId/members/:userId/remove', ...requireCustomer, sensitiveActionRateLimiter, controller.removeMember);

// Collaborative Cart Items
router.post('/:groupCartId/items', ...requireCustomer, sensitiveActionRateLimiter, controller.addCartItem);
router.patch('/:groupCartId/items/:itemId', ...requireCustomer, sensitiveActionRateLimiter, controller.updateCartItem);
router.delete('/:groupCartId/items/:itemId', ...requireCustomer, sensitiveActionRateLimiter, controller.removeCartItem);

// Connected Group DM & Moderation Reports
router.get('/:groupCartId/messages', ...requireCustomer, generalRateLimiter, controller.getGroupMessages);
router.post('/:groupCartId/messages', ...requireCustomer, sensitiveActionRateLimiter, controller.sendGroupMessage);
router.post('/:groupCartId/reports', ...requireCustomer, sensitiveActionRateLimiter, controller.reportGroupContent);

// Split-Payment Checkout, Revisions & Contributions
router.post('/:groupCartId/checkout', ...requireCustomer, sensitiveActionRateLimiter, controller.initiateGroupCheckout);
router.post('/:groupCartId/checkout/revise', ...requireCustomer, sensitiveActionRateLimiter, controller.reviseGroupCheckout);
router.post('/contributions/:contributionId/pay', ...requireCustomer, sensitiveActionRateLimiter, controller.initiateContributionPayment);
router.post('/contributions/:contributionId/confirm-revision', ...requireCustomer, sensitiveActionRateLimiter, controller.confirmRevisedContribution);

module.exports = router;
