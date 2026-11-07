-- Migration: 20261103030000_part6_digital_pod_dynamic_qr
-- Implements WYNKIE Part 6 Founder Decision: Option B - Dynamic UPI QR at Doorstep for Suborders

-- 1. AlterTable vendor_orders
ALTER TABLE "vendor_orders" ADD COLUMN IF NOT EXISTS "payment_status" VARCHAR(30) DEFAULT 'PENDING' NOT NULL;
CREATE INDEX IF NOT EXISTS "idx_vendor_orders_payment_status" ON "vendor_orders"("payment_status");

-- 2. AlterTable payment_intents
ALTER TABLE "payment_intents" ADD COLUMN IF NOT EXISTS "vendor_order_id" UUID;
CREATE INDEX IF NOT EXISTS "idx_payment_intents_vendor_order_id" ON "payment_intents"("vendor_order_id");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_payment_intents_vendor_orders'
    ) THEN
        ALTER TABLE "payment_intents" ADD CONSTRAINT "fk_payment_intents_vendor_orders" 
        FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

-- 3. CreateTable doorstep_pod_qrs
CREATE TABLE IF NOT EXISTS "doorstep_pod_qrs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_order_id" UUID NOT NULL,
    "customer_order_id" UUID NOT NULL,
    "payment_intent_id" UUID,
    "qr_code_id" VARCHAR(100) NOT NULL,
    "qr_payload" TEXT NOT NULL,
    "amount" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "status" VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
    "gateway_provider" VARCHAR(50) NOT NULL DEFAULT 'RAZORPAY',
    "gateway_transaction_id" VARCHAR(100),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "paid_at" TIMESTAMPTZ(6),
    "invalidated_at" TIMESTAMPTZ(6),
    "invalidation_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doorstep_pod_qrs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "uq_doorstep_pod_qrs_qr_code_id" UNIQUE ("qr_code_id"),
    CONSTRAINT "fk_doorstep_pod_qrs_vendor_order" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_doorstep_pod_qrs_customer_order" FOREIGN KEY ("customer_order_id") REFERENCES "customer_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_doorstep_pod_qrs_payment_intent" FOREIGN KEY ("payment_intent_id") REFERENCES "payment_intents"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_doorstep_pod_qrs_vo_status" ON "doorstep_pod_qrs"("vendor_order_id", "status");
CREATE INDEX IF NOT EXISTS "idx_doorstep_pod_qrs_customer_order_id" ON "doorstep_pod_qrs"("customer_order_id");
CREATE INDEX IF NOT EXISTS "idx_doorstep_pod_qrs_expires_at" ON "doorstep_pod_qrs"("expires_at");

