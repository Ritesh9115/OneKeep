// =========================================================================
// WYNKIE — Order Express Routes (Part 6)
// Customer orders, vendor suborders, status transitions, cancellations,
// and grocery item substitutions
// =========================================================================

const express = require('express');
const OrderController = require('./order.controller');
const InvoiceController = require('../invoices/invoice.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireVendorScope,
  requireVendorRole,
} = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new OrderController();
const invoiceController = new InvoiceController();

const requireOrderVendorAccess = [
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER', 'VENDOR_STAFF'),
];

// 1. Customer Order Collection
router.get('/', authenticate, requireActiveUser, controller.listCustomerOrders);

// 2. Vendor Suborder Endpoints (declared before parameterized /:id routes)
router.get('/vendor/suborders', ...requireOrderVendorAccess, controller.listVendorOrders);
router.get('/suborders/:id', ...requireOrderVendorAccess, controller.getVendorSuborder);
router.get('/suborders/:id/invoice', authenticate, requireActiveUser, invoiceController.getOrderInvoice);
router.post('/suborders/:id/accept', ...requireOrderVendorAccess, sensitiveActionRateLimiter, controller.acceptSuborder);
router.post('/suborders/:id/reject', ...requireOrderVendorAccess, sensitiveActionRateLimiter, controller.rejectSuborder);
router.post('/suborders/:id/status', ...requireOrderVendorAccess, sensitiveActionRateLimiter, controller.updateSuborderStatus);
router.post('/suborders/:id/substitute', ...requireOrderVendorAccess, sensitiveActionRateLimiter, controller.proposeSubstitution);

// 3. Digital POD Doorstep Dynamic QR Endpoints
router.post('/suborders/:id/pod-qr', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.generatePodQr);
router.post('/suborders/:id/verify-pod-payment', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.verifyPodPayment);
router.post('/suborders/:id/invalidate-pod-qr', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.invalidatePodQr);

// 4. Customer Single Order, Receipt, Invoice & Cancellation Endpoints
router.get('/:id/receipt', authenticate, requireActiveUser, controller.getCustomerOrderReceipt);
router.get('/:id/invoice', authenticate, requireActiveUser, invoiceController.getOrderInvoice);
router.post(
  '/:id/delivery-tasks/:taskId/handover-otp',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.regenerateDeliveryHandoverOtp
);
router.post('/:id/cancel', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.cancelCustomerOrder);
router.get('/:id', authenticate, requireActiveUser, controller.getCustomerOrder);

module.exports = router;

