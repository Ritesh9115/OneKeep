-- =========================================================================
-- WYNKIE MIGRATION: Part 8 Delivery, Shipments & 3PL Logistics Integration
-- Models: shipments, delivery_tasks, delivery_tracking_events, delivery_fee_rules
-- =========================================================================

-- 1. Shipments Table Enhancements
ALTER TABLE "public"."shipments" 
    ADD COLUMN IF NOT EXISTS "carrier_code" VARCHAR(50) DEFAULT 'WYNKIE_FLEET',
    ADD COLUMN IF NOT EXISTS "tracking_number" VARCHAR(100),
    ADD COLUMN IF NOT EXISTS "label_url" TEXT,
    ADD COLUMN IF NOT EXISTS "external_shipment_id" VARCHAR(100),
    ADD COLUMN IF NOT EXISTS "picked_up_at" TIMESTAMPTZ(6),
    ADD COLUMN IF NOT EXISTS "dimensions_length_cm" DECIMAL(6, 2),
    ADD COLUMN IF NOT EXISTS "dimensions_width_cm" DECIMAL(6, 2),
    ADD COLUMN IF NOT EXISTS "dimensions_height_cm" DECIMAL(6, 2),
    ADD COLUMN IF NOT EXISTS "parcel_metadata" JSONB;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_shipments_tracking_number" ON "public"."shipments"("tracking_number");
CREATE INDEX IF NOT EXISTS "idx_shipments_carrier_code" ON "public"."shipments"("carrier_code");
CREATE INDEX IF NOT EXISTS "idx_shipments_status" ON "public"."shipments"("status");

-- 2. Delivery Tasks Table Enhancements
ALTER TABLE "public"."delivery_tasks"
    ADD COLUMN IF NOT EXISTS "vendor_order_id" UUID,
    ADD COLUMN IF NOT EXISTS "delivery_type" VARCHAR(20) DEFAULT 'STANDARD',
    ADD COLUMN IF NOT EXISTS "assigned_rider_id" UUID,
    ADD COLUMN IF NOT EXISTS "estimated_delivery_at" TIMESTAMPTZ(6),
    ADD COLUMN IF NOT EXISTS "picked_up_at" TIMESTAMPTZ(6),
    ADD COLUMN IF NOT EXISTS "delivered_at" TIMESTAMPTZ(6),
    ADD COLUMN IF NOT EXISTS "otp_hash" VARCHAR(128),
    ADD COLUMN IF NOT EXISTS "otp_expires_at" TIMESTAMPTZ(6),
    ADD COLUMN IF NOT EXISTS "is_otp_verified" BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS "otp_verified_at" TIMESTAMPTZ(6),
    ADD COLUMN IF NOT EXISTS "otp_attempts" INT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "pickup_latitude" DECIMAL(10, 7),
    ADD COLUMN IF NOT EXISTS "pickup_longitude" DECIMAL(10, 7),
    ADD COLUMN IF NOT EXISTS "delivery_latitude" DECIMAL(10, 7),
    ADD COLUMN IF NOT EXISTS "delivery_longitude" DECIMAL(10, 7),
    ADD COLUMN IF NOT EXISTS "gps_accuracy_meters" DECIMAL(6, 2),
    ADD COLUMN IF NOT EXISTS "gps_captured_at" TIMESTAMPTZ(6),
    ADD COLUMN IF NOT EXISTS "failure_reason" TEXT,
    ADD COLUMN IF NOT EXISTS "exception_details" JSONB,
    ADD COLUMN IF NOT EXISTS "reassignment_count" INT DEFAULT 0;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_delivery_tasks_vendor_order') THEN
        ALTER TABLE "public"."delivery_tasks" 
            ADD CONSTRAINT "fk_delivery_tasks_vendor_order" 
            FOREIGN KEY ("vendor_order_id") REFERENCES "public"."vendor_orders"("id") 
            ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_delivery_tasks_rider') THEN
        ALTER TABLE "public"."delivery_tasks" 
            ADD CONSTRAINT "fk_delivery_tasks_rider" 
            FOREIGN KEY ("assigned_rider_id") REFERENCES "public"."users"("id") 
            ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_delivery_tasks_vendor_order" ON "public"."delivery_tasks"("vendor_order_id");
CREATE INDEX IF NOT EXISTS "idx_delivery_tasks_assigned_rider" ON "public"."delivery_tasks"("assigned_rider_id");
CREATE INDEX IF NOT EXISTS "idx_delivery_tasks_task_status" ON "public"."delivery_tasks"("task_status");
CREATE INDEX IF NOT EXISTS "idx_delivery_tasks_delivery_type" ON "public"."delivery_tasks"("delivery_type");

-- 3. Delivery Tracking Events Table Enhancements
ALTER TABLE "public"."delivery_tracking_events"
    ADD COLUMN IF NOT EXISTS "accuracy_meters" DECIMAL(6, 2),
    ADD COLUMN IF NOT EXISTS "metadata" JSONB;

CREATE INDEX IF NOT EXISTS "idx_dte_status" ON "public"."delivery_tracking_events"("delivery_task_id", "status");

-- 4. Delivery Fee Rules Table Enhancements
ALTER TABLE "public"."delivery_fee_rules"
    ADD COLUMN IF NOT EXISTS "delivery_type" VARCHAR(20) DEFAULT 'STANDARD',
    ADD COLUMN IF NOT EXISTS "surge_multiplier" DECIMAL(4, 2) DEFAULT 1.00,
    ADD COLUMN IF NOT EXISTS "effective_from" TIMESTAMPTZ(6),
    ADD COLUMN IF NOT EXISTS "effective_until" TIMESTAMPTZ(6),
    ADD COLUMN IF NOT EXISTS "created_by_user_id" UUID;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_dfr_created_by') THEN
        ALTER TABLE "public"."delivery_fee_rules" 
            ADD CONSTRAINT "fk_dfr_created_by" 
            FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") 
            ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_dfr_delivery_type" ON "public"."delivery_fee_rules"("delivery_type", "is_active");

-- 5. Seed Delivery Agent Platform Role
INSERT INTO "public"."platform_roles" (role_code, name, description, is_system_role, is_active)
VALUES ('DELIVERY_AGENT', 'Delivery Agent / Rider', 'Assigned delivery task courier for local last-mile fulfillment', true, true)
ON CONFLICT (role_code) DO NOTHING;

