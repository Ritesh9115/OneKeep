// =========================================================================
// ONE KEEP — Data Access Layer (Repository Registry)
// =========================================================================

const SpatialRepository = require('./SpatialRepository');
const InventoryRepository = require('./InventoryRepository');
const StockTransferRepository = require('./StockTransferRepository');
const PosRepository = require('./PosRepository');
const InventoryImportRepository = require('./InventoryImportRepository');
const ReconciliationRepository = require('./ReconciliationRepository');
const UserRepository = require('./UserRepository');
const VendorRepository = require('./VendorRepository');
const CheckoutRepository = require('./CheckoutRepository');
const OrderRepository = require('./OrderRepository');
const PaymentRepository = require('./PaymentRepository');
const LedgerRepository = require('./LedgerRepository');
const FulfilmentRepository = require('./FulfilmentRepository');
const RestaurantRepository = require('./RestaurantRepository');
const ServiceBookingRepository = require('./ServiceBookingRepository');
const RentalRepository = require('./RentalRepository');
const SubscriptionRepository = require('./SubscriptionRepository');
const MonetizationRepository = require('./MonetizationRepository');
const SocialCommunityRepository = require('./SocialCommunityRepository');
const ReviewRepository = require('./ReviewRepository');
const MessagingRepository = require('./MessagingRepository');
const NotificationOutboxRepository = require('./NotificationOutboxRepository');
const DiscoveryTrendingRepository = require('./DiscoveryTrendingRepository');
const AiMetadataRepository = require('./AiMetadataRepository');
const CategoryRepository = require('./CategoryRepository');
const CatalogRepository = require('./CatalogRepository');
const ListingRepository = require('./ListingRepository');
const MediaRepository = require('./MediaRepository');
const VectorSearchRepository = require('./VectorSearchRepository');
const CartRepository = require('./CartRepository');
const ShipmentRepository = require('./ShipmentRepository');
const DeliveryTaskRepository = require('./DeliveryTaskRepository');
const DeliveryFeeRuleRepository = require('./DeliveryFeeRuleRepository');
const CouponRepository = require('./CouponRepository');

module.exports = {
  SpatialRepository,
  InventoryRepository,
  StockTransferRepository,
  PosRepository,
  InventoryImportRepository,
  ReconciliationRepository,
  UserRepository,
  VendorRepository,
  CheckoutRepository,
  OrderRepository,
  PaymentRepository,
  LedgerRepository,
  FulfilmentRepository,
  RestaurantRepository,
  ServiceBookingRepository,
  RentalRepository,
  SubscriptionRepository,
  MonetizationRepository,
  SocialCommunityRepository,
  ReviewRepository,
  MessagingRepository,
  NotificationOutboxRepository,
  DiscoveryTrendingRepository,
  AiMetadataRepository,
  CategoryRepository,
  CatalogRepository,
  ListingRepository,
  MediaRepository,
  VectorSearchRepository,
  CartRepository,
  ShipmentRepository,
  DeliveryTaskRepository,
  DeliveryFeeRuleRepository,
  CouponRepository,
};
