// =========================================================================
// WYNKIE — Invoice & Credit Note Express Routes (MOD-07)
// =========================================================================

const express = require('express');
const InvoiceController = require('./invoice.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const {
  requireActiveUser,
  requireVendorScope,
  requireVendorRole,
} = require('../../middleware/auth/authorize');

const router = express.Router();
const controller = new InvoiceController();

// 1. API-FIN-06: Vendor lists issued tax invoices (strictly vendor-scoped)
router.get(
  '/vendor',
  authenticate,
  requireActiveUser,
  requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
  requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
  controller.listVendorInvoices
);

// 2. API-FIN-05: Customer/Vendor retrieves tax invoice for an order
router.get('/order/:id', authenticate, requireActiveUser, controller.getOrderInvoice);

// 3. API-FIN-07: Get Credit Note by ID
router.get('/credit-notes/:id', authenticate, requireActiveUser, controller.getCreditNote);

module.exports = router;

