// =========================================================================
// ONE KEEP — Application Services Registry
// =========================================================================

const CheckoutService = require('./CheckoutService');
const PaymentService = require('./PaymentService');
const RefundService = require('./RefundService');
const FulfilmentService = require('./FulfilmentService');
const DeliveryService = require('./DeliveryService');
const RestaurantService = require('./RestaurantService');
const ServiceBookingService = require('./ServiceBookingService');
const RentalService = require('./RentalService');

module.exports = {
  CheckoutService,
  PaymentService,
  RefundService,
  FulfilmentService,
  DeliveryService,
  RestaurantService,
  ServiceBookingService,
  RentalService,
};
