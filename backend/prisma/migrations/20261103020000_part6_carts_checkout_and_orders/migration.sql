-- =========================================================================
-- WYNKIE — Part 6 Migration: Carts, Checkout, Multi-Branch Context & Orders
-- =========================================================================

-- 1. Add last_activity_at to carts for inactivity tracking (7-day inactivity rule)
ALTER TABLE "carts" ADD COLUMN IF NOT EXISTS "last_activity_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX IF NOT EXISTS "idx_carts_last_activity" ON "carts"("last_activity_at");

-- 2. Add branch_id and selected_options to cart_items
ALTER TABLE "cart_items" ADD COLUMN IF NOT EXISTS "branch_id" UUID;
ALTER TABLE "cart_items" ADD COLUMN IF NOT EXISTS "selected_options" JSONB DEFAULT '{}';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_ci_branch'
    ) THEN
        ALTER TABLE "cart_items"
        ADD CONSTRAINT "fk_ci_branch"
        FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_cart_items_branch" ON "cart_items"("branch_id");

