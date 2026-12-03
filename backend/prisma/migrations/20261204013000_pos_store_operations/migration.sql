-- WYNKIE Phase 4: POS & Advanced Store Operations (Local / Unapplied)
-- Reuses existing vendors, vendor_branches, listing_variants, inventory_balances,
-- inventory_movements, invoices, and credit_notes tables.
--
-- PREFLIGHT CHECK QUERY (run read-only before applying in production):
-- SELECT COUNT(*) AS existing_invoices_without_vendor_order
-- FROM invoices WHERE vendor_order_id IS NULL;

ALTER TABLE "invoices"
  ALTER COLUMN "vendor_order_id" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "pos_sale_id" UUID;

CREATE UNIQUE INDEX IF NOT EXISTS "invoices_pos_sale_id_key"
  ON "invoices" ("pos_sale_id")
  WHERE "pos_sale_id" IS NOT NULL;

ALTER TABLE "invoice_lines"
  ALTER COLUMN "order_item_id" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "pos_sale_item_id" UUID;

ALTER TABLE "credit_notes"
  ALTER COLUMN "vendor_order_id" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "pos_return_id" UUID;

CREATE UNIQUE INDEX IF NOT EXISTS "credit_notes_pos_return_id_key"
  ON "credit_notes" ("pos_return_id")
  WHERE "pos_return_id" IS NOT NULL;

ALTER TABLE "credit_note_lines"
  ADD COLUMN IF NOT EXISTS "pos_return_item_id" UUID;

CREATE TABLE IF NOT EXISTS "pos_registers" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "vendor_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "register_code" VARCHAR(50) NOT NULL,
  "register_name" VARCHAR(120) NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "assigned_user_ids_json" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "pos_registers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "pos_registers_branch_id_register_code_key"
  ON "pos_registers" ("branch_id", "register_code");
CREATE INDEX IF NOT EXISTS "pos_registers_vendor_id_branch_id_idx"
  ON "pos_registers" ("vendor_id", "branch_id");

CREATE TABLE IF NOT EXISTS "pos_shifts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "vendor_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "register_id" UUID NOT NULL REFERENCES "pos_registers"("id") ON DELETE RESTRICT,
  "cashier_user_id" UUID NOT NULL,
  "status" VARCHAR(30) NOT NULL DEFAULT 'OPEN',
  "opening_float" DECIMAL(12, 2) NOT NULL,
  "expected_closing_cash" DECIMAL(12, 2),
  "actual_counted_cash" DECIMAL(12, 2),
  "cash_variance" DECIMAL(12, 2),
  "approved_by_user_id" UUID,
  "approval_notes" TEXT,
  "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "closed_at" TIMESTAMPTZ(6),
  CONSTRAINT "pos_shifts_pkey" PRIMARY KEY ("id")
);

-- Prevent concurrent duplicate OPEN shifts on the same register
CREATE UNIQUE INDEX IF NOT EXISTS "uq_pos_shifts_one_open_per_register"
  ON "pos_shifts" ("register_id")
  WHERE "status" = 'OPEN';
CREATE INDEX IF NOT EXISTS "pos_shifts_register_id_status_idx"
  ON "pos_shifts" ("register_id", "status");
CREATE INDEX IF NOT EXISTS "pos_shifts_vendor_id_branch_id_idx"
  ON "pos_shifts" ("vendor_id", "branch_id");

CREATE TABLE IF NOT EXISTS "pos_sales" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "sale_number" VARCHAR(50) NOT NULL UNIQUE,
  "vendor_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "register_id" UUID NOT NULL REFERENCES "pos_registers"("id") ON DELETE RESTRICT,
  "shift_id" UUID NOT NULL REFERENCES "pos_shifts"("id") ON DELETE RESTRICT,
  "cashier_user_id" UUID NOT NULL,
  "customer_id" UUID,
  "walk_in_customer_name" VARCHAR(150),
  "walk_in_customer_phone" VARCHAR(20),
  "customer_gstin" VARCHAR(30),
  "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING_PAYMENT',
  "subtotal_amount" DECIMAL(12, 2) NOT NULL,
  "discount_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  "tax_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  "total_amount" DECIMAL(12, 2) NOT NULL,
  "discount_reason" VARCHAR(255),
  "discount_approved_by_user_id" UUID,
  "exchange_from_sale_id" UUID,
  "idempotency_key" VARCHAR(120) NOT NULL UNIQUE,
  "completed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "pos_sales_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "pos_sales_vendor_id_branch_id_created_at_idx"
  ON "pos_sales" ("vendor_id", "branch_id", "created_at");
CREATE INDEX IF NOT EXISTS "pos_sales_shift_id_idx"
  ON "pos_sales" ("shift_id");

CREATE TABLE IF NOT EXISTS "pos_sale_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "pos_sale_id" UUID NOT NULL REFERENCES "pos_sales"("id") ON DELETE CASCADE,
  "listing_variant_id" UUID NOT NULL,
  "item_title_snapshot" VARCHAR(255) NOT NULL,
  "sku_snapshot" VARCHAR(100) NOT NULL,
  "hsn_code_snapshot" VARCHAR(30),
  "quantity" DECIMAL(12, 3) NOT NULL,
  "unit_price" DECIMAL(12, 2) NOT NULL,
  "discount_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  "tax_rate" DECIMAL(5, 4) NOT NULL DEFAULT 0.0000,
  "tax_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  "total_amount" DECIMAL(12, 2) NOT NULL,
  "returned_quantity" DECIMAL(12, 3) NOT NULL DEFAULT 0.000,
  CONSTRAINT "pos_sale_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "pos_sale_items_pos_sale_id_idx"
  ON "pos_sale_items" ("pos_sale_id");

CREATE TABLE IF NOT EXISTS "pos_tenders" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "pos_sale_id" UUID NOT NULL REFERENCES "pos_sales"("id") ON DELETE CASCADE,
  "payment_method" VARCHAR(20) NOT NULL,
  "amount" DECIMAL(12, 2) NOT NULL,
  "currency" CHAR(3) NOT NULL DEFAULT 'INR',
  "cash_received" DECIMAL(12, 2),
  "cash_change_given" DECIMAL(12, 2),
  "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
  "gateway_provider" VARCHAR(30),
  "gateway_order_id" VARCHAR(120),
  "gateway_payment_id" VARCHAR(120),
  "qr_payload" TEXT,
  "expires_at" TIMESTAMPTZ(6),
  "external_terminal_ref" VARCHAR(120),
  "recorded_by_user_id" UUID,
  "verified_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "pos_tenders_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "pos_tenders_pos_sale_id_idx"
  ON "pos_tenders" ("pos_sale_id");
CREATE INDEX IF NOT EXISTS "pos_tenders_gateway_order_id_idx"
  ON "pos_tenders" ("gateway_order_id");

CREATE TABLE IF NOT EXISTS "pos_drawer_movements" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "shift_id" UUID NOT NULL REFERENCES "pos_shifts"("id") ON DELETE RESTRICT,
  "vendor_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "movement_type" VARCHAR(30) NOT NULL,
  "amount" DECIMAL(12, 2) NOT NULL,
  "reason" VARCHAR(255) NOT NULL,
  "performed_by_user_id" UUID NOT NULL,
  "pos_sale_id" UUID,
  "pos_return_id" UUID,
  "idempotency_key" VARCHAR(120) NOT NULL UNIQUE,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "pos_drawer_movements_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "pos_drawer_movements_shift_id_created_at_idx"
  ON "pos_drawer_movements" ("shift_id", "created_at");

CREATE TABLE IF NOT EXISTS "pos_returns" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "return_number" VARCHAR(50) NOT NULL UNIQUE,
  "pos_sale_id" UUID NOT NULL REFERENCES "pos_sales"("id") ON DELETE RESTRICT,
  "vendor_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "shift_id" UUID REFERENCES "pos_shifts"("id") ON DELETE SET NULL,
  "refund_method" VARCHAR(20) NOT NULL,
  "subtotal_amount" DECIMAL(12, 2) NOT NULL,
  "tax_amount" DECIMAL(12, 2) NOT NULL,
  "total_amount" DECIMAL(12, 2) NOT NULL,
  "reason" VARCHAR(255) NOT NULL,
  "status" VARCHAR(30) NOT NULL DEFAULT 'COMPLETED',
  "gateway_refund_id" VARCHAR(120),
  "external_refund_ref" VARCHAR(120),
  "refund_failure_reason" VARCHAR(255),
  "refund_confirmed_at" TIMESTAMPTZ(6),
  "approved_by_user_id" UUID,
  "processed_by_user_id" UUID NOT NULL,
  "idempotency_key" VARCHAR(120) NOT NULL UNIQUE,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "pos_returns_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "pos_returns_pos_sale_id_idx"
  ON "pos_returns" ("pos_sale_id");
CREATE INDEX IF NOT EXISTS "pos_returns_vendor_id_branch_id_idx"
  ON "pos_returns" ("vendor_id", "branch_id");

CREATE TABLE IF NOT EXISTS "pos_return_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "pos_return_id" UUID NOT NULL REFERENCES "pos_returns"("id") ON DELETE CASCADE,
  "pos_sale_item_id" UUID NOT NULL REFERENCES "pos_sale_items"("id") ON DELETE RESTRICT,
  "listing_variant_id" UUID NOT NULL,
  "quantity" DECIMAL(12, 3) NOT NULL,
  "refund_amount" DECIMAL(12, 2) NOT NULL,
  "disposition" VARCHAR(30) NOT NULL,
  CONSTRAINT "pos_return_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "pos_return_items_pos_return_id_idx"
  ON "pos_return_items" ("pos_return_id");
