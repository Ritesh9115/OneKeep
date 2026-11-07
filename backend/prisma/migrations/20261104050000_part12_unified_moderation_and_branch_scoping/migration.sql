-- =========================================================================
-- ONE KEEP — Migration: Unified Moderation Audit & Branch Scoping Integrity
-- Module: MOD-12 Remediation
-- Description:
--   1. Adds previous_state, new_state, vendor_id, and branch_id to moderation_actions.
--   2. Enforces append-only immutability trigger denying UPDATE and DELETE on moderation_actions.
--   3. Adds composite index on vendor_conversations(vendor_id, branch_id) for branch-scoped queries.
-- =========================================================================

-- 1. Extend moderation_actions
ALTER TABLE "moderation_actions" ADD COLUMN IF NOT EXISTS "previous_state" VARCHAR(50);
ALTER TABLE "moderation_actions" ADD COLUMN IF NOT EXISTS "new_state" VARCHAR(50);
ALTER TABLE "moderation_actions" ADD COLUMN IF NOT EXISTS "vendor_id" UUID;
ALTER TABLE "moderation_actions" ADD COLUMN IF NOT EXISTS "branch_id" UUID;

-- 2. Indexes
CREATE INDEX IF NOT EXISTS "idx_ma_vendor" ON "moderation_actions"("vendor_id");
CREATE INDEX IF NOT EXISTS "idx_vc_vendor_branch" ON "vendor_conversations"("vendor_id", "branch_id");

-- 3. Immutability Trigger on moderation_actions
CREATE OR REPLACE FUNCTION trg_fn_prevent_moderation_actions_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Illegal mutation: moderation_actions is an immutable append-only audit ledger (attempted %)', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_moderation_actions_mutation ON "moderation_actions";
CREATE TRIGGER trg_prevent_moderation_actions_mutation
BEFORE UPDATE OR DELETE ON "moderation_actions"
FOR EACH ROW
EXECUTE FUNCTION trg_fn_prevent_moderation_actions_mutation();

