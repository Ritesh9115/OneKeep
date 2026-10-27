// =========================================================================
// ONE KEEP — Data Access Layer (Repository Registry)
// =========================================================================

const SpatialRepository = require('./SpatialRepository');
const InventoryRepository = require('./InventoryRepository');
const UserRepository = require('./UserRepository');
const VendorRepository = require('./VendorRepository');
const CheckoutRepository = require('./CheckoutRepository');
const OrderRepository = require('./OrderRepository');
const PaymentRepository = require('./PaymentRepository');
const LedgerRepository = require('./LedgerRepository');
const FulfilmentRepository = require('./FulfilmentRepository');

module.exports = {
  SpatialRepository,
  InventoryRepository,
  UserRepository,
  VendorRepository,
  CheckoutRepository,
  OrderRepository,
  PaymentRepository,
  LedgerRepository,
  FulfilmentRepository,
};
