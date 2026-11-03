-- =========================================================================
-- WYNKIE — Part 7 Migration: Invoices, Credit Notes, Returns, Payouts,
-- Settlements & Payment Disputes (MOD-07)
-- =========================================================================

-- 1. Extend return_requests with link to resulting refund
ALTER TABLE "return_requests" ADD COLUMN IF NOT EXISTS "refund_id" UUID;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'return_requests_refund_id_fkey'
    ) THEN
        ALTER TABLE "return_requests"
        ADD CONSTRAINT "return_requests_refund_id_fkey"
        FOREIGN KEY ("refund_id") REFERENCES "refunds"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS "return_requests_refund_id_idx" ON "return_requests"("refund_id");

-- 2. Create payment_disputes table for gateway chargebacks and customer disputes
CREATE TABLE IF NOT EXISTS "payment_disputes" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "dispute_number" VARCHAR(50) NOT NULL,
    "gateway_dispute_id" VARCHAR(100),
    "payment_intent_id" UUID NOT NULL,
    "vendor_order_id" UUID,
    "vendor_id" UUID,
    "amount" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "reason" VARCHAR(255) NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'INITIATED',
    "evidence_submitted_at" TIMESTAMPTZ(6),
    "resolved_at" TIMESTAMPTZ(6),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payment_disputes_dispute_number_key" UNIQUE ("dispute_number"),
    CONSTRAINT "payment_disputes_gateway_dispute_id_key" UNIQUE ("gateway_dispute_id"),
    CONSTRAINT "payment_disputes_payment_intent_id_fkey" FOREIGN KEY ("payment_intent_id") REFERENCES "payment_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "payment_disputes_vendor_order_id_fkey" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "payment_disputes_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "payment_disputes_payment_intent_id_idx" ON "payment_disputes"("payment_intent_id");
CREATE INDEX IF NOT EXISTS "payment_disputes_vendor_order_id_idx" ON "payment_disputes"("vendor_order_id");
CREATE INDEX IF NOT EXISTS "payment_disputes_vendor_id_status_idx" ON "payment_disputes"("vendor_id", "status");

-- 3. Create credit_notes table for statutory GST refund accounting
CREATE TABLE IF NOT EXISTS "credit_notes" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "credit_note_number" VARCHAR(50) NOT NULL,
    "invoice_id" UUID,
    "vendor_order_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "refund_id" UUID,
    "customer_name_snapshot" VARCHAR(150) NOT NULL,
    "vendor_gstin_snapshot" VARCHAR(30),
    "subtotal_amount" DECIMAL(12, 2) NOT NULL,
    "tax_amount" DECIMAL(12, 2) NOT NULL,
    "total_amount" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "reason" VARCHAR(255) NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'ISSUED',
    "credit_note_date" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "credit_notes_credit_note_number_key" UNIQUE ("credit_note_number"),
    CONSTRAINT "credit_notes_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "credit_notes_vendor_order_id_fkey" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "credit_notes_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "credit_notes_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "credit_notes_vendor_order_id_idx" ON "credit_notes"("vendor_order_id");
CREATE INDEX IF NOT EXISTS "credit_notes_vendor_id_idx" ON "credit_notes"("vendor_id");
CREATE INDEX IF NOT EXISTS "credit_notes_invoice_id_idx" ON "credit_notes"("invoice_id");

-- 4. Create credit_note_lines table
CREATE TABLE IF NOT EXISTS "credit_note_lines" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "credit_note_id" UUID NOT NULL,
    "order_item_id" UUID,
    "line_index" INT NOT NULL,
    "item_title_snapshot" VARCHAR(255) NOT NULL,
    "quantity" DECIMAL(12, 3) NOT NULL,
    "unit_price" DECIMAL(12, 2) NOT NULL,
    "tax_rate" DECIMAL(5, 4) NOT NULL DEFAULT 0.0000,
    "tax_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "total_amount" DECIMAL(12, 2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "credit_note_lines_credit_note_id_line_index_key" UNIQUE ("credit_note_id", "line_index"),
    CONSTRAINT "credit_note_lines_credit_note_id_fkey" FOREIGN KEY ("credit_note_id") REFERENCES "credit_notes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "credit_note_lines_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "credit_note_lines_credit_note_id_idx" ON "credit_note_lines"("credit_note_id");

-- 5. Extend payout_requests with idempotency key
ALTER TABLE "payout_requests" ADD COLUMN IF NOT EXISTS "idempotency_key" VARCHAR(100);
CREATE UNIQUE INDEX IF NOT EXISTS "payout_requests_idempotency_key_key" ON "payout_requests"("idempotency_key");

-- 5b. Update vendor_ledger_entries account_type check constraint to include LIABILITY_DISPUTE_HOLD
ALTER TABLE "vendor_ledger_entries" DROP CONSTRAINT IF EXISTS "chk_vle_account";
ALTER TABLE "vendor_ledger_entries" ADD CONSTRAINT "chk_vle_account" CHECK (
  account_type IN (
    'ASSET_GATEWAY_CLEARING',
    'LIABILITY_VENDOR_PAYABLE',
    'REVENUE_PLATFORM_COMMISSION',
    'EXPENSE_COMMISSION_CLAWBACK',
    'LIABILITY_REFUND_PAYABLE',
    'LIABILITY_DELIVERY_PAYABLE',
    'BANK_PAYOUT_CLEARING',
    'LIABILITY_DISPUTE_HOLD'
  )
);

-- 6. Enable Row-Level Security (RLS) on all Domain 14 and Domain 15 tables
ALTER TABLE "invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoice_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "credit_notes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "credit_note_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vendor_payout_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "settlement_batches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payout_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_disputes" ENABLE ROW LEVEL SECURITY;

-- 7. Invoices RLS Policies
DROP POLICY IF EXISTS "invoices_vendor_select" ON "invoices";
CREATE POLICY "invoices_vendor_select" ON "invoices"
    FOR SELECT TO onekeep_app
    USING ("vendor_id"::text = NULLIF(current_setting('app.current_vendor_id', true), ''));

DROP POLICY IF EXISTS "invoices_admin_all" ON "invoices";
CREATE POLICY "invoices_admin_all" ON "invoices"
    FOR ALL TO onekeep_app
    USING (
        current_setting('app.is_core_admin', true) = 'true'
        OR current_setting('app.current_user_role', true) IN ('CORE_ADMIN', 'FINANCE_ADMIN', 'SUPER_ADMIN')
    );

-- 8. Invoice Lines RLS Policies
DROP POLICY IF EXISTS "invoice_lines_vendor_select" ON "invoice_lines";
CREATE POLICY "invoice_lines_vendor_select" ON "invoice_lines"
    FOR SELECT TO onekeep_app
    USING (
        "invoice_id" IN (
            SELECT "id" FROM "invoices"
            WHERE "vendor_id"::text = NULLIF(current_setting('app.current_vendor_id', true), '')
        )
    );

DROP POLICY IF EXISTS "invoice_lines_admin_all" ON "invoice_lines";
CREATE POLICY "invoice_lines_admin_all" ON "invoice_lines"
    FOR ALL TO onekeep_app
    USING (
        current_setting('app.is_core_admin', true) = 'true'
        OR current_setting('app.current_user_role', true) IN ('CORE_ADMIN', 'FINANCE_ADMIN', 'SUPER_ADMIN')
    );

-- 9. Credit Notes RLS Policies
DROP POLICY IF EXISTS "credit_notes_vendor_select" ON "credit_notes";
CREATE POLICY "credit_notes_vendor_select" ON "credit_notes"
    FOR SELECT TO onekeep_app
    USING ("vendor_id"::text = NULLIF(current_setting('app.current_vendor_id', true), ''));

DROP POLICY IF EXISTS "credit_notes_admin_all" ON "credit_notes";
CREATE POLICY "credit_notes_admin_all" ON "credit_notes"
    FOR ALL TO onekeep_app
    USING (
        current_setting('app.is_core_admin', true) = 'true'
        OR current_setting('app.current_user_role', true) IN ('CORE_ADMIN', 'FINANCE_ADMIN', 'SUPER_ADMIN')
    );

-- 10. Credit Note Lines RLS Policies
DROP POLICY IF EXISTS "credit_note_lines_vendor_select" ON "credit_note_lines";
CREATE POLICY "credit_note_lines_vendor_select" ON "credit_note_lines"
    FOR SELECT TO onekeep_app
    USING (
        "credit_note_id" IN (
            SELECT "id" FROM "credit_notes"
            WHERE "vendor_id"::text = NULLIF(current_setting('app.current_vendor_id', true), '')
        )
    );

DROP POLICY IF EXISTS "credit_note_lines_admin_all" ON "credit_note_lines";
CREATE POLICY "credit_note_lines_admin_all" ON "credit_note_lines"
    FOR ALL TO onekeep_app
    USING (
        current_setting('app.is_core_admin', true) = 'true'
        OR current_setting('app.current_user_role', true) IN ('CORE_ADMIN', 'FINANCE_ADMIN', 'SUPER_ADMIN')
    );

-- 11. Vendor Payout Accounts RLS Policies
DROP POLICY IF EXISTS "vendor_payout_accounts_vendor_all" ON "vendor_payout_accounts";
CREATE POLICY "vendor_payout_accounts_vendor_all" ON "vendor_payout_accounts"
    FOR ALL TO onekeep_app
    USING ("vendor_id"::text = NULLIF(current_setting('app.current_vendor_id', true), ''))
    WITH CHECK ("vendor_id"::text = NULLIF(current_setting('app.current_vendor_id', true), ''));

DROP POLICY IF EXISTS "vendor_payout_accounts_admin_all" ON "vendor_payout_accounts";
CREATE POLICY "vendor_payout_accounts_admin_all" ON "vendor_payout_accounts"
    FOR ALL TO onekeep_app
    USING (
        current_setting('app.is_core_admin', true) = 'true'
        OR current_setting('app.current_user_role', true) IN ('CORE_ADMIN', 'FINANCE_ADMIN', 'SUPER_ADMIN')
    );

-- 12. Settlement Batches RLS Policies
DROP POLICY IF EXISTS "settlement_batches_admin_all" ON "settlement_batches";
CREATE POLICY "settlement_batches_admin_all" ON "settlement_batches"
    FOR ALL TO onekeep_app
    USING (
        current_setting('app.is_core_admin', true) = 'true'
        OR current_setting('app.current_user_role', true) IN ('CORE_ADMIN', 'FINANCE_ADMIN', 'SUPER_ADMIN')
    );

DROP POLICY IF EXISTS "settlement_batches_vendor_select" ON "settlement_batches";
CREATE POLICY "settlement_batches_vendor_select" ON "settlement_batches"
    FOR SELECT TO onekeep_app
    USING (
        "id" IN (
            SELECT "settlement_batch_id" FROM "payout_requests"
            WHERE "vendor_id"::text = NULLIF(current_setting('app.current_vendor_id', true), '')
        )
    );

-- 13. Payout Requests RLS Policies
DROP POLICY IF EXISTS "payout_requests_vendor_select" ON "payout_requests";
CREATE POLICY "payout_requests_vendor_select" ON "payout_requests"
    FOR SELECT TO onekeep_app
    USING ("vendor_id"::text = NULLIF(current_setting('app.current_vendor_id', true), ''));

DROP POLICY IF EXISTS "payout_requests_admin_all" ON "payout_requests";
CREATE POLICY "payout_requests_admin_all" ON "payout_requests"
    FOR ALL TO onekeep_app
    USING (
        current_setting('app.is_core_admin', true) = 'true'
        OR current_setting('app.current_user_role', true) IN ('CORE_ADMIN', 'FINANCE_ADMIN', 'SUPER_ADMIN')
    );

-- 14. Payment Disputes RLS Policies
DROP POLICY IF EXISTS "payment_disputes_vendor_select" ON "payment_disputes";
CREATE POLICY "payment_disputes_vendor_select" ON "payment_disputes"
    FOR SELECT TO onekeep_app
    USING ("vendor_id"::text = NULLIF(current_setting('app.current_vendor_id', true), ''));

DROP POLICY IF EXISTS "payment_disputes_admin_all" ON "payment_disputes";
CREATE POLICY "payment_disputes_admin_all" ON "payment_disputes"
    FOR ALL TO onekeep_app
    USING (
        current_setting('app.is_core_admin', true) = 'true'
        OR current_setting('app.current_user_role', true) IN ('CORE_ADMIN', 'FINANCE_ADMIN', 'SUPER_ADMIN')
    );
