-- =========================================================================
-- ONE KEEP — Database Migration: Part 2 Remediation
-- Fixes:
-- 1. Restrictive deletion of order items (prevent cascade deletion of purchase history)
-- 2. Deduplication unique constraint on delivery tracking events
-- 3. Idempotent posting unique constraint on vendor ledger entries
-- 4. Cross-tenant branch trigger on vendor_orders
-- 5. Immutability trigger on vendor_ledger_entries (prevent UPDATE/DELETE)
-- =========================================================================

-- 1. Restrict deletion of order_items to preserve historical purchase records
ALTER TABLE "order_items" DROP CONSTRAINT IF EXISTS "fk_oi_vendor_order";
ALTER TABLE "order_items" ADD CONSTRAINT "fk_oi_vendor_order" 
    FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders" ("id") 
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2. Deduplication unique constraint on delivery tracking events
ALTER TABLE "delivery_tracking_events" ADD CONSTRAINT "uq_dte_task_provider_event" 
    UNIQUE ("delivery_task_id", "provider_event_id");

-- 3. Idempotent posting unique constraint on vendor ledger entries
ALTER TABLE "vendor_ledger_entries" ADD CONSTRAINT "uq_vle_vendor_ref_account_entry" 
    UNIQUE ("vendor_id", "reference_type", "reference_id", "account_type", "entry_type");

-- 4. Cross-tenant branch check for vendor orders
CREATE OR REPLACE FUNCTION fn_check_vendor_order_branch_tenant()
RETURNS TRIGGER AS $$
DECLARE
    v_branch_vendor_id UUID;
BEGIN
    SELECT vendor_id INTO v_branch_vendor_id
    FROM vendor_branches
    WHERE id = NEW.branch_id;

    IF v_branch_vendor_id IS NULL THEN
        RAISE EXCEPTION 'Target branch % does not exist', NEW.branch_id;
    END IF;

    IF v_branch_vendor_id <> NEW.vendor_id THEN
        RAISE EXCEPTION 'Cross-tenant violation: vendor order tenant (%) does not match branch tenant (%)', 
            NEW.vendor_id, v_branch_vendor_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_vendor_order_branch_tenant ON vendor_orders;
CREATE TRIGGER trg_check_vendor_order_branch_tenant
    BEFORE INSERT OR UPDATE OF vendor_id, branch_id
    ON vendor_orders
    FOR EACH ROW
    EXECUTE FUNCTION fn_check_vendor_order_branch_tenant();

-- 5. Immutability trigger on vendor_ledger_entries (prevents UPDATE and DELETE)
CREATE OR REPLACE FUNCTION fn_prevent_ledger_entry_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Financial ledger entries are strictly immutable and cannot be updated or deleted (Batch ID: %)', 
        OLD.journal_batch_id;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_ledger_entry_mutation ON vendor_ledger_entries;
CREATE TRIGGER trg_prevent_ledger_entry_mutation
    BEFORE UPDATE OR DELETE
    ON vendor_ledger_entries
    FOR EACH ROW
    EXECUTE FUNCTION fn_prevent_ledger_entry_mutation();
