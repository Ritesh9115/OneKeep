// =========================================================================
// WYNKIE — Order Express Routes (Part 6)
// Customer orders, vendor suborders, status transitions, cancellations,
// and grocery item substitutions
// =========================================================================

const express = require('express');
const OrderController = require('./order.controller');
const InvoiceController = require('../invoices/invoice.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const router = express.Router();
const controller = new OrderController();
const invoiceController = new InvoiceController();

// 1. Customer Order Collection
router.get('/', authenticate, requireActiveUser, controller.listCustomerOrders);

// 2. Vendor Suborder Endpoints (declared before parameterized /:id routes)
router.get('/vendor/suborders', authenticate, requireActiveUser, controller.listVendorOrders);
router.get('/suborders/:id', authenticate, requireActiveUser, controller.getVendorSuborder);
router.get('/suborders/:id/invoice', authenticate, requireActiveUser, invoiceController.getOrderInvoice);
router.post('/suborders/:id/accept', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.acceptSuborder);
router.post('/suborders/:id/reject', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.rejectSuborder);
router.post('/suborders/:id/status', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.updateSuborderStatus);
router.post('/suborders/:id/substitute', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.proposeSubstitution);

// 3. Digital POD Doorstep Dynamic QR Endpoints
router.post('/suborders/:id/pod-qr', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.generatePodQr);
router.post('/suborders/:id/verify-pod-payment', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.verifyPodPayment);
router.post('/suborders/:id/invalidate-pod-qr', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.invalidatePodQr);

// 4. Customer Single Order, Receipt, Invoice & Cancellation Endpoints
router.get('/:id/receipt', authenticate, requireActiveUser, controller.getCustomerOrderReceipt);
router.get('/:id/invoice', authenticate, requireActiveUser, invoiceController.getOrderInvoice);
router.post('/:id/cancel', authenticate, requireActiveUser, sensitiveActionRateLimiter, controller.cancelCustomerOrder);
router.get('/:id', authenticate, requireActiveUser, controller.getCustomerOrder);

module.exports = router;

