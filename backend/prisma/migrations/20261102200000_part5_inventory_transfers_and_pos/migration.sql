-- =========================================================================
-- ONE KEEP — Migration: Part 5 Inventory, Stock Reservations, Transfers & POS
-- =========================================================================

-- 1. Extend inventory_balances with transfer reservations, quarantine & in-transit tracking
ALTER TABLE "inventory_balances" 
  ADD COLUMN IF NOT EXISTS "transfer_reserved_qty" DECIMAL(12, 3) NOT NULL DEFAULT 0.000,
  ADD COLUMN IF NOT EXISTS "damaged_qty" DECIMAL(12, 3) NOT NULL DEFAULT 0.000,
  ADD COLUMN IF NOT EXISTS "in_transit_qty" DECIMAL(12, 3) NOT NULL DEFAULT 0.000;

ALTER TABLE "inventory_balances" DROP CONSTRAINT IF EXISTS "chk_ib_transfer_reserved";
ALTER TABLE "inventory_balances" ADD CONSTRAINT "chk_ib_transfer_reserved" CHECK ("transfer_reserved_qty" >= 0);

ALTER TABLE "inventory_balances" DROP CONSTRAINT IF EXISTS "chk_ib_damaged";
ALTER TABLE "inventory_balances" ADD CONSTRAINT "chk_ib_damaged" CHECK ("damaged_qty" >= 0);

ALTER TABLE "inventory_balances" DROP CONSTRAINT IF EXISTS "chk_ib_in_transit";
ALTER TABLE "inventory_balances" ADD CONSTRAINT "chk_ib_in_transit" CHECK ("in_transit_qty" >= 0);

ALTER TABLE "inventory_balances" DROP CONSTRAINT IF EXISTS "chk_ib_balance";
ALTER TABLE "inventory_balances" ADD CONSTRAINT "chk_ib_balance" CHECK ("on_hand_qty" >= ("reserved_qty" + "transfer_reserved_qty" + "damaged_qty"));

-- 2. Extend inventory_movements with transfer/damage balances and idempotency keys
ALTER TABLE "inventory_movements" 
  ADD COLUMN IF NOT EXISTS "balance_after_transfer_reserved" DECIMAL(12, 3) NOT NULL DEFAULT 0.000,
  ADD COLUMN IF NOT EXISTS "balance_after_damaged" DECIMAL(12, 3) NOT NULL DEFAULT 0.000,
  ADD COLUMN IF NOT EXISTS "idempotency_key" VARCHAR(100);

CREATE INDEX IF NOT EXISTS "idx_im_idempotency" ON "inventory_movements"("idempotency_key");

ALTER TABLE "inventory_movements" DROP CONSTRAINT IF EXISTS "chk_im_type";
ALTER TABLE "inventory_movements" ADD CONSTRAINT "chk_im_type" CHECK ("movement_type" IN (
  'OPENING_BALANCE', 'PURCHASE_RECEIPT', 'ONLINE_SALE_CONSUME', 
  'OFFLINE_POS_SALE', 'CUSTOMER_RETURN', 'TRANSFER_IN', 
  'TRANSFER_OUT', 'MANUAL_ADJUSTMENT', 'DAMAGE_WRITE_OFF', 'EXPIRY_DISPOSAL',
  'RESERVATION_HOLD', 'RESERVATION_RELEASE_EXPIRED', 'RESERVATION_RELEASE_CANCELLED',
  'TRANSFER_RESERVE', 'TRANSFER_RELEASE', 'DAMAGED_QUARANTINE', 'QUARANTINE_RESTORE',
  'POS_SYNC_ADJUSTMENT', 'IMPORT_BATCH_UPDATE', 'RECONCILIATION_CORRECTION'
));

-- 3. Extend stock_transfers with approval, rejection and cancellation tracking
ALTER TABLE "stock_transfers"
  ADD COLUMN IF NOT EXISTS "rejection_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "cancellation_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "approved_by_user_id" UUID,
  ADD COLUMN IF NOT EXISTS "approved_at" TIMESTAMPTZ(6);

ALTER TABLE "stock_transfers" DROP CONSTRAINT IF EXISTS "fk_st_approved_by";
ALTER TABLE "stock_transfers" ADD CONSTRAINT "fk_st_approved_by" 
  FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "stock_transfers" DROP CONSTRAINT IF EXISTS "chk_st_status";
ALTER TABLE "stock_transfers" ADD CONSTRAINT "chk_st_status" CHECK ("status" IN (
  'REQUESTED', 'APPROVED', 'REJECTED', 'DRAFT', 'DISPATCHED', 'PARTIALLY_RECEIVED', 
  'RECEIVED', 'COMPLETED', 'CANCELLED', 'EXCEPTION'
));

-- 4. Extend stock_transfer_items with discrepancy and quality categories
ALTER TABLE "stock_transfer_items"
  ADD COLUMN IF NOT EXISTS "damaged_qty" DECIMAL(12, 3) NOT NULL DEFAULT 0.000,
  ADD COLUMN IF NOT EXISTS "missing_qty" DECIMAL(12, 3) NOT NULL DEFAULT 0.000,
  ADD COLUMN IF NOT EXISTS "excess_qty" DECIMAL(12, 3) NOT NULL DEFAULT 0.000,
  ADD COLUMN IF NOT EXISTS "discrepancy_reason" TEXT;

ALTER TABLE "stock_transfer_items" DROP CONSTRAINT IF EXISTS "chk_sti_received";
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "chk_sti_received" CHECK ("received_qty" >= 0);

ALTER TABLE "stock_transfer_items" DROP CONSTRAINT IF EXISTS "chk_sti_damaged";
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "chk_sti_damaged" CHECK ("damaged_qty" >= 0);

ALTER TABLE "stock_transfer_items" DROP CONSTRAINT IF EXISTS "chk_sti_missing";
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "chk_sti_missing" CHECK ("missing_qty" >= 0);

-- 5. Extend import_jobs with preview summary payload
ALTER TABLE "import_jobs"
  ADD COLUMN IF NOT EXISTS "preview_summary_json" JSONB;

-- 6. POS Integration Configuration Table
CREATE TABLE IF NOT EXISTS "pos_integration_configs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "provider_name" VARCHAR(50) NOT NULL,
    "sync_mode" VARCHAR(30) NOT NULL DEFAULT 'WEBHOOK_PUSH',
    "api_key_hash" VARCHAR(255),
    "webhook_secret_hash" VARCHAR(255),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "settings_json" JSONB NOT NULL DEFAULT '{}',
    "last_sync_at" TIMESTAMPTZ(6),
    "last_sync_status" VARCHAR(30),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_pos_integration_configs" PRIMARY KEY ("id"),
    CONSTRAINT "uq_pos_branch_provider" UNIQUE ("branch_id", "provider_name"),
    CONSTRAINT "fk_pos_cfg_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_pos_cfg_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_pos_cfg_vendor" ON "pos_integration_configs"("vendor_id", "is_active");
CREATE INDEX IF NOT EXISTS "idx_pos_cfg_branch" ON "pos_integration_configs"("branch_id");

-- 7. POS Sync Events Table
CREATE TABLE IF NOT EXISTS "pos_sync_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "config_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "external_event_id" VARCHAR(100) NOT NULL,
    "event_type" VARCHAR(40) NOT NULL,
    "external_sku" VARCHAR(100) NOT NULL,
    "listing_variant_id" UUID,
    "quantity_delta" DECIMAL(12, 3) NOT NULL,
    "raw_payload_json" JSONB NOT NULL DEFAULT '{}',
    "processing_status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    "failure_reason" TEXT,
    "processed_at" TIMESTAMPTZ(6),
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_pos_sync_events" PRIMARY KEY ("id"),
    CONSTRAINT "uq_pos_event_id" UNIQUE ("config_id", "external_event_id"),
    CONSTRAINT "fk_pos_evt_config" FOREIGN KEY ("config_id") REFERENCES "pos_integration_configs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_pos_evt_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_pos_evt_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_pos_evt_variant" FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_pos_evt_branch_status" ON "pos_sync_events"("branch_id", "processing_status");
CREATE INDEX IF NOT EXISTS "idx_pos_evt_sku" ON "pos_sync_events"("external_sku");

-- 8. Inventory Reconciliation Exceptions Table
CREATE TABLE IF NOT EXISTS "inventory_reconciliations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "listing_variant_id" UUID NOT NULL,
    "expected_qty" DECIMAL(12, 3) NOT NULL,
    "actual_qty" DECIMAL(12, 3) NOT NULL,
    "discrepancy_delta" DECIMAL(12, 3) NOT NULL,
    "discrepancy_type" VARCHAR(40) NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'OPEN',
    "resolution_notes" TEXT,
    "resolved_by_user_id" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_inventory_reconciliations" PRIMARY KEY ("id"),
    CONSTRAINT "fk_ir_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_ir_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_ir_variant" FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_ir_resolved_by" FOREIGN KEY ("resolved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_ir_branch_status" ON "inventory_reconciliations"("branch_id", "status");
CREATE INDEX IF NOT EXISTS "idx_ir_vendor_status" ON "inventory_reconciliations"("vendor_id", "status");
CREATE INDEX IF NOT EXISTS "idx_ir_type" ON "inventory_reconciliations"("discrepancy_type");

-- 9. Triggers: Movement Immutability & Tenant Isolation
CREATE OR REPLACE FUNCTION fn_prevent_inventory_movement_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Inventory movement ledger entries are strictly immutable and cannot be updated or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_inventory_movement_mutation ON inventory_movements;
CREATE TRIGGER trg_prevent_inventory_movement_mutation
  BEFORE UPDATE OR DELETE ON inventory_movements
  FOR EACH ROW
  EXECUTE FUNCTION fn_prevent_inventory_movement_mutation();

CREATE OR REPLACE FUNCTION fn_check_inventory_balance_tenant()
RETURNS TRIGGER AS $$
DECLARE
  branch_vendor UUID;
  listing_vendor UUID;
BEGIN
  SELECT vendor_id INTO branch_vendor FROM vendor_branches WHERE id = NEW.branch_id;
  SELECT vl.vendor_id INTO listing_vendor 
  FROM listing_variants lv
  JOIN vendor_listings vl ON vl.id = lv.listing_id
  WHERE lv.id = NEW.listing_variant_id;

  IF branch_vendor IS NULL OR listing_vendor IS NULL OR branch_vendor <> listing_vendor THEN
    RAISE EXCEPTION 'Cross-tenant inventory balance invariant violation: branch % (vendor %) and listing variant % (vendor %) do not belong to the same vendor tenant',
      NEW.branch_id, branch_vendor, NEW.listing_variant_id, listing_vendor;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_inventory_balance_tenant ON inventory_balances;
CREATE TRIGGER trg_check_inventory_balance_tenant
  BEFORE INSERT OR UPDATE ON inventory_balances
  FOR EACH ROW
  EXECUTE FUNCTION fn_check_inventory_balance_tenant();

CREATE OR REPLACE FUNCTION fn_check_stock_transfer_tenant()
RETURNS TRIGGER AS $$
DECLARE
  src_vendor UUID;
  tgt_vendor UUID;
BEGIN
  SELECT vendor_id INTO src_vendor FROM vendor_branches WHERE id = NEW.source_branch_id;
  SELECT vendor_id INTO tgt_vendor FROM vendor_branches WHERE id = NEW.target_branch_id;

  IF src_vendor <> NEW.vendor_id OR tgt_vendor <> NEW.vendor_id THEN
    RAISE EXCEPTION 'Cross-tenant stock transfer violation: source branch % and target branch % must both belong to transfer vendor %',
      NEW.source_branch_id, NEW.target_branch_id, NEW.vendor_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_stock_transfer_tenant ON stock_transfers;
CREATE TRIGGER trg_check_stock_transfer_tenant
  BEFORE INSERT OR UPDATE ON stock_transfers
  FOR EACH ROW
  EXECUTE FUNCTION fn_check_stock_transfer_tenant();

-- 10. Enable RLS and Configure Runtime Security
ALTER TABLE "pos_integration_configs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pos_sync_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_reconciliations" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'onekeep_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "pos_integration_configs" TO onekeep_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "pos_sync_events" TO onekeep_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "inventory_reconciliations" TO onekeep_app;
  END IF;
END $$;

-- Policies for pos_integration_configs
DROP POLICY IF EXISTS pos_integration_configs_tenant ON "pos_integration_configs";
CREATE POLICY pos_integration_configs_tenant ON "pos_integration_configs"
  FOR ALL TO onekeep_app
  USING (
    vendor_id = current_app_vendor_id()
    OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
  )
  WITH CHECK (
    vendor_id = current_app_vendor_id()
    OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
  );

-- Policies for pos_sync_events
DROP POLICY IF EXISTS pos_sync_events_tenant ON "pos_sync_events";
CREATE POLICY pos_sync_events_tenant ON "pos_sync_events"
  FOR ALL TO onekeep_app
  USING (
    vendor_id = current_app_vendor_id()
    OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
  )
  WITH CHECK (
    vendor_id = current_app_vendor_id()
    OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
  );

-- Policies for inventory_reconciliations
DROP POLICY IF EXISTS inventory_reconciliations_tenant ON "inventory_reconciliations";
CREATE POLICY inventory_reconciliations_tenant ON "inventory_reconciliations"
  FOR ALL TO onekeep_app
  USING (
    vendor_id = current_app_vendor_id()
    OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
  )
  WITH CHECK (
    vendor_id = current_app_vendor_id()
    OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
  );

