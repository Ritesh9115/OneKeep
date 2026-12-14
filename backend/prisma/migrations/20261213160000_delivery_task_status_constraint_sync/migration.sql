-- =========================================================================
-- WYNKIE DELIVERY PHASE 1.1: Synchronize delivery_tasks & shipments status
-- CHECK constraints with DeliveryTaskRepository / delivery.validation states.
-- Additive, forward-only migration (not yet applied to production).
-- =========================================================================

ALTER TABLE "delivery_tasks" DROP CONSTRAINT IF EXISTS "chk_dt_status";
ALTER TABLE "delivery_tasks" ADD CONSTRAINT "chk_dt_status"
  CHECK ("task_status" IN (
    'ASSIGNED',
    'ACCEPTED',
    'DRIVER_ACCEPTED',
    'ARRIVED_AT_STORE',
    'AT_PICKUP',
    'PICKED_UP',
    'IN_TRANSIT',
    'OUT_FOR_DELIVERY',
    'HANDOVER_VERIFIED_PAYMENT_PENDING',
    'EXCEPTION',
    'FAILED',
    'DELIVERED',
    'CANCELLED'
  ));

ALTER TABLE "shipments" DROP CONSTRAINT IF EXISTS "chk_shipments_status";
ALTER TABLE "shipments" ADD CONSTRAINT "chk_shipments_status"
  CHECK ("status" IN (
    'CREATED',
    'PREPARED',
    'DISPATCHED',
    'PICKED_UP',
    'IN_TRANSIT',
    'OUT_FOR_DELIVERY',
    'FAILED',
    'DELIVERED',
    'RETURNED_TO_SELLER',
    'CANCELLED'
  ));
