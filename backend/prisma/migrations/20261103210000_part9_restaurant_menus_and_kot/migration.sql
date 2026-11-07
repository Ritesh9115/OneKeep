-- =========================================================================
-- MIGRATION: 20261103210000_part9_restaurant_menus_and_kot
-- Additive Schema Extensions for MOD-09: Restaurant Menus & KOT
-- =========================================================================

-- 1. Add meal_type to restaurant_menus
ALTER TABLE "restaurant_menus" 
ADD COLUMN IF NOT EXISTS "meal_type" VARCHAR(50) DEFAULT 'ALL_DAY';

-- 2. Add allergens_json and out_of_stock_reason to restaurant_menu_items
ALTER TABLE "restaurant_menu_items" 
ADD COLUMN IF NOT EXISTS "allergens_json" JSONB NOT NULL DEFAULT '["UNKNOWN"]'::jsonb,
ADD COLUMN IF NOT EXISTS "out_of_stock_reason" VARCHAR(255);

-- 3. Add selected_options to checkout_items
ALTER TABLE "checkout_items" 
ADD COLUMN IF NOT EXISTS "selected_options" JSONB DEFAULT '{}'::jsonb;

-- 4. Add item_options_snapshot to order_items
ALTER TABLE "order_items" 
ADD COLUMN IF NOT EXISTS "item_options_snapshot" JSONB;

-- 5. Create KOT Sequence Counters table for gapless numbering
CREATE TABLE IF NOT EXISTS "kot_sequence_counters" (
  "branch_id" UUID NOT NULL,
  "business_date" VARCHAR(10) NOT NULL,
  "last_sequence" INTEGER NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kot_sequence_counters_pkey" PRIMARY KEY ("branch_id", "business_date"),
  CONSTRAINT "kot_sequence_counters_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- 6. Create Kitchen Order Tickets table
CREATE TABLE IF NOT EXISTS "kitchen_order_tickets" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "kot_number" VARCHAR(50) NOT NULL,
  "vendor_order_id" UUID NOT NULL,
  "customer_order_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "vendor_id" UUID NOT NULL,
  "kitchen_station" VARCHAR(50) NOT NULL DEFAULT 'MAIN_KITCHEN',
  "status" VARCHAR(30) NOT NULL DEFAULT 'QUEUED',
  "priority" VARCHAR(20) NOT NULL DEFAULT 'STANDARD',
  "special_instructions" TEXT,
  "preparation_started_at" TIMESTAMPTZ(6),
  "ready_at" TIMESTAMPTZ(6),
  "cancelled_at" TIMESTAMPTZ(6),
  "cancellation_reason" TEXT,
  "items_count" INTEGER NOT NULL DEFAULT 0,
  "ticket_metadata" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kitchen_order_tickets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "kitchen_order_tickets_vendor_order_id_fkey" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kitchen_order_tickets_customer_order_id_fkey" FOREIGN KEY ("customer_order_id") REFERENCES "customer_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kitchen_order_tickets_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kitchen_order_tickets_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "kitchen_order_tickets_kot_number_key" ON "kitchen_order_tickets"("kot_number");
CREATE UNIQUE INDEX IF NOT EXISTS "kitchen_order_tickets_vendor_order_id_kitchen_station_key" ON "kitchen_order_tickets"("vendor_order_id", "kitchen_station");
CREATE INDEX IF NOT EXISTS "kitchen_order_tickets_branch_id_status_created_at_idx" ON "kitchen_order_tickets"("branch_id", "status", "created_at");
CREATE INDEX IF NOT EXISTS "kitchen_order_tickets_vendor_order_id_idx" ON "kitchen_order_tickets"("vendor_order_id");

-- 7. Create KOT Items table
CREATE TABLE IF NOT EXISTS "kot_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "kot_id" UUID NOT NULL,
  "order_item_id" UUID,
  "menu_item_id" UUID,
  "item_name" VARCHAR(150) NOT NULL,
  "quantity" DECIMAL(12, 3) NOT NULL,
  "dietary_type" VARCHAR(30),
  "selected_modifiers_json" JSONB,
  "preparation_notes" TEXT,
  "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kot_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "kot_items_kot_id_fkey" FOREIGN KEY ("kot_id") REFERENCES "kitchen_order_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kot_items_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "kot_items_menu_item_id_fkey" FOREIGN KEY ("menu_item_id") REFERENCES "restaurant_menu_items"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "kot_items_kot_id_idx" ON "kot_items"("kot_id");

-- 8. Enable Row Level Security (RLS)
ALTER TABLE "kot_sequence_counters" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kitchen_order_tickets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kot_items" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'kot_sequence_counters' AND policyname = 'kot_sequence_counters_all'
  ) THEN
    CREATE POLICY "kot_sequence_counters_all" ON "kot_sequence_counters" FOR ALL TO PUBLIC USING (true) WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'kitchen_order_tickets' AND policyname = 'kitchen_order_tickets_all'
  ) THEN
    CREATE POLICY "kitchen_order_tickets_all" ON "kitchen_order_tickets" FOR ALL TO PUBLIC USING (true) WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'kot_items' AND policyname = 'kot_items_all'
  ) THEN
    CREATE POLICY "kot_items_all" ON "kot_items" FOR ALL TO PUBLIC USING (true) WITH CHECK (true);
  END IF;
END $$;

