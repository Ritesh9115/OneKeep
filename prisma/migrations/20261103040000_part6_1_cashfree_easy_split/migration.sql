-- Part 6.1: Cashfree Payment Gateway + Easy Split Integration Migration

-- 1. Vendors Cashfree tracking
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "cashfree_vendor_id" VARCHAR(100);
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "cashfree_status" VARCHAR(30) DEFAULT 'NOT_ONBOARDED';
CREATE UNIQUE INDEX IF NOT EXISTS "vendors_cashfree_vendor_id_key" ON "vendors"("cashfree_vendor_id");

-- 2. Payment Intents Cashfree references
ALTER TABLE "payment_intents" ADD COLUMN IF NOT EXISTS "cashfree_order_id" VARCHAR(100);
ALTER TABLE "payment_intents" ADD COLUMN IF NOT EXISTS "cashfree_payment_id" VARCHAR(100);
ALTER TABLE "payment_intents" ADD COLUMN IF NOT EXISTS "cashfree_payment_session_id" VARCHAR(255);
CREATE INDEX IF NOT EXISTS "payment_intents_cashfree_order_id_idx" ON "payment_intents"("cashfree_order_id");

-- 3. Payment Allocations Easy Split & settlement tracking
ALTER TABLE "payment_allocations" ADD COLUMN IF NOT EXISTS "split_status" VARCHAR(30) DEFAULT 'PENDING';
ALTER TABLE "payment_allocations" ADD COLUMN IF NOT EXISTS "cashfree_split_id" VARCHAR(100);
ALTER TABLE "payment_allocations" ADD COLUMN IF NOT EXISTS "settlement_status" VARCHAR(30) DEFAULT 'UNSETTLED';
ALTER TABLE "payment_allocations" ADD COLUMN IF NOT EXISTS "settled_at" TIMESTAMPTZ(6);
CREATE INDEX IF NOT EXISTS "payment_allocations_split_status_idx" ON "payment_allocations"("split_status");
CREATE INDEX IF NOT EXISTS "payment_allocations_settlement_status_idx" ON "payment_allocations"("settlement_status");

-- 4. Refunds Cashfree tracking
ALTER TABLE "refunds" ADD COLUMN IF NOT EXISTS "cashfree_refund_id" VARCHAR(100);
CREATE INDEX IF NOT EXISTS "refunds_cashfree_refund_id_idx" ON "refunds"("cashfree_refund_id");

-- 5. Doorstep Dynamic UPI QR Cashfree reference
ALTER TABLE "doorstep_pod_qrs" ADD COLUMN IF NOT EXISTS "cashfree_order_id" VARCHAR(100);

