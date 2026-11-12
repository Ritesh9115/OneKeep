-- =========================================================================
-- WYNKIE PHASE 6: Expand customer_orders status constraints for DELIVERED
-- fulfillments and CANCELLED unpaid/POD payment terminations.
-- Additive, forward-only migration.
-- =========================================================================

ALTER TABLE "customer_orders" DROP CONSTRAINT IF EXISTS "chk_co_order_status";
ALTER TABLE "customer_orders" ADD CONSTRAINT "chk_co_order_status"
  CHECK ("order_status" IN (
    'PLACED',
    'CONFIRMED',
    'CONFIRMED_PENDING_POD_PAYMENT',
    'PROCESSING',
    'DELIVERED',
    'COMPLETED',
    'CANCELLED',
    'EXPIRED_RESERVATION_REFUND_PENDING'
  ));

ALTER TABLE "customer_orders" DROP CONSTRAINT IF EXISTS "chk_co_payment_status";
ALTER TABLE "customer_orders" ADD CONSTRAINT "chk_co_payment_status"
  CHECK ("payment_status" IN (
    'PENDING',
    'AUTHORIZED',
    'PAID',
    'PARTIALLY_PAID',
    'COLLECTION_DUE',
    'PARTIALLY_REFUNDED',
    'REFUND_PENDING',
    'REFUNDED',
    'CANCELLED',
    'FAILED'
  ));
