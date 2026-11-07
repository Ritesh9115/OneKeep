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
const SocialService = require('./SocialService');
const ReviewService = require('./ReviewService');
const MessagingService = require('./MessagingService');
const ModerationService = require('./ModerationService');
const NotificationService = require('./NotificationService');
const OutboxService = require('./OutboxService');

module.exports = {
  CheckoutService,
  PaymentService,
  RefundService,
  FulfilmentService,
  DeliveryService,
  RestaurantService,
  ServiceBookingService,
  RentalService,
  SocialService,
  ReviewService,
  MessagingService,
  ModerationService,
  NotificationService,
  OutboxService,
};
