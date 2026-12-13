-- =========================================================================
-- WYNKIE DELIVERY PHASE 1.1: Widen delivery_tasks.task_status to VARCHAR(50)
-- so canonical status HANDOVER_VERIFIED_PAYMENT_PENDING (33 chars), already
-- permitted by chk_dt_status (20261213160000), persists without truncation.
-- Forward-only, non-destructive alteration compatible with existing rows and chk_dt_status.
-- =========================================================================

ALTER TABLE "delivery_tasks"
ALTER COLUMN "task_status" TYPE VARCHAR(50);
