-- =========================================================================
-- WYNKIE Smart Delivery — Phase 4B: Partner Earnings & Financial Ledger
-- Dedicated immutable partner ledger, configurable earning policies, and
-- payout request workflow isolated from vendor payouts.
-- =========================================================================

CREATE TABLE "delivery_earning_policies" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "policy_code" VARCHAR(50) NOT NULL,
    "district_id" UUID,
    "delivery_type" VARCHAR(20) NOT NULL DEFAULT 'STANDARD',
    "base_pay_amount" DECIMAL(12,2) NOT NULL,
    "per_km_rate_amount" DECIMAL(12,2) NOT NULL,
    "min_pay_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    "max_pay_amount" DECIMAL(12,2),
    "distance_source" VARCHAR(40) NOT NULL DEFAULT 'BRANCH_TO_DROP_HAVERSINE',
    "min_payout_threshold" DECIMAL(12,2) NOT NULL DEFAULT 100.00,
    "is_approved" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "approved_by_user_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_earning_policies_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_dep_rates_nonneg" CHECK ("base_pay_amount" >= 0 AND "per_km_rate_amount" >= 0 AND "min_pay_amount" >= 0 AND "min_payout_threshold" >= 0)
);

CREATE TABLE "delivery_partner_payout_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "request_number" VARCHAR(50) NOT NULL,
    "partner_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL',
    "bank_account_last4" CHAR(4),
    "ifsc_code" VARCHAR(20),
    "idempotency_key" VARCHAR(120) NOT NULL,
    "gateway_provider" VARCHAR(30),
    "gateway_transfer_ref" VARCHAR(100),
    "failure_reason" TEXT,
    "reviewed_by_user_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "settled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_partner_payout_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_dppr_amount_pos" CHECK ("amount" > 0),
    CONSTRAINT "chk_dppr_status" CHECK ("status" IN ('PENDING_APPROVAL', 'APPROVED', 'PROCESSING', 'PAID', 'FAILED', 'REJECTED'))
);

CREATE TABLE "delivery_partner_ledger_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "partner_id" UUID NOT NULL,
    "delivery_task_id" UUID,
    "batch_id" UUID,
    "policy_id" UUID,
    "payout_request_id" UUID,
    "entry_type" VARCHAR(30) NOT NULL,
    "direction" VARCHAR(10) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "payable_distance_km" DECIMAL(10,3),
    "idempotency_key" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "metadata" JSONB,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_partner_ledger_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_dple_entry_type" CHECK ("entry_type" IN ('TASK_EARNING', 'INCENTIVE', 'ADJUSTMENT', 'REVERSAL', 'PAYOUT_DEBIT', 'PAYOUT_REVERSAL')),
    CONSTRAINT "chk_dple_direction" CHECK ("direction" IN ('CREDIT', 'DEBIT')),
    CONSTRAINT "chk_dple_amount_nonneg" CHECK ("amount" >= 0)
);

CREATE UNIQUE INDEX "delivery_earning_policies_policy_code_key" ON "delivery_earning_policies"("policy_code");
CREATE UNIQUE INDEX "delivery_partner_payout_requests_request_number_key" ON "delivery_partner_payout_requests"("request_number");
CREATE UNIQUE INDEX "delivery_partner_payout_requests_idempotency_key_key" ON "delivery_partner_payout_requests"("idempotency_key");
CREATE UNIQUE INDEX "delivery_partner_ledger_entries_idempotency_key_key" ON "delivery_partner_ledger_entries"("idempotency_key");

-- Prevent duplicate TASK_EARNING entries for the same delivery task at DB level
CREATE UNIQUE INDEX "uq_dple_task_earning" ON "delivery_partner_ledger_entries"("delivery_task_id") WHERE "entry_type" = 'TASK_EARNING';

CREATE INDEX "delivery_earning_policies_district_id_delivery_type_is_active_idx" ON "delivery_earning_policies"("district_id", "delivery_type", "is_active");
CREATE INDEX "delivery_partner_payout_requests_partner_id_status_idx" ON "delivery_partner_payout_requests"("partner_id", "status");
CREATE INDEX "delivery_partner_payout_requests_status_idx" ON "delivery_partner_payout_requests"("status");
CREATE INDEX "delivery_partner_ledger_entries_partner_id_created_at_idx" ON "delivery_partner_ledger_entries"("partner_id", "created_at");
CREATE INDEX "delivery_partner_ledger_entries_delivery_task_id_idx" ON "delivery_partner_ledger_entries"("delivery_task_id");
CREATE INDEX "delivery_partner_ledger_entries_payout_request_id_idx" ON "delivery_partner_ledger_entries"("payout_request_id");

ALTER TABLE "delivery_earning_policies"
    ADD CONSTRAINT "delivery_earning_policies_district_id_fkey"
    FOREIGN KEY ("district_id") REFERENCES "platform_districts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "delivery_earning_policies"
    ADD CONSTRAINT "delivery_earning_policies_approved_by_user_id_fkey"
    FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "delivery_partner_payout_requests"
    ADD CONSTRAINT "delivery_partner_payout_requests_partner_id_fkey"
    FOREIGN KEY ("partner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "delivery_partner_payout_requests"
    ADD CONSTRAINT "delivery_partner_payout_requests_reviewed_by_user_id_fkey"
    FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "delivery_partner_ledger_entries"
    ADD CONSTRAINT "delivery_partner_ledger_entries_partner_id_fkey"
    FOREIGN KEY ("partner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "delivery_partner_ledger_entries"
    ADD CONSTRAINT "delivery_partner_ledger_entries_delivery_task_id_fkey"
    FOREIGN KEY ("delivery_task_id") REFERENCES "delivery_tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "delivery_partner_ledger_entries"
    ADD CONSTRAINT "delivery_partner_ledger_entries_batch_id_fkey"
    FOREIGN KEY ("batch_id") REFERENCES "delivery_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "delivery_partner_ledger_entries"
    ADD CONSTRAINT "delivery_partner_ledger_entries_policy_id_fkey"
    FOREIGN KEY ("policy_id") REFERENCES "delivery_earning_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "delivery_partner_ledger_entries"
    ADD CONSTRAINT "delivery_partner_ledger_entries_payout_request_id_fkey"
    FOREIGN KEY ("payout_request_id") REFERENCES "delivery_partner_payout_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "delivery_partner_ledger_entries"
    ADD CONSTRAINT "delivery_partner_ledger_entries_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Enforce ledger immutability at PostgreSQL trigger level
CREATE OR REPLACE FUNCTION prevent_delivery_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'delivery_partner_ledger_entries is immutable; use REVERSAL or ADJUSTMENT entries instead';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_prevent_delivery_ledger_update
BEFORE UPDATE ON "delivery_partner_ledger_entries"
FOR EACH ROW EXECUTE FUNCTION prevent_delivery_ledger_mutation();

CREATE TRIGGER trg_prevent_delivery_ledger_delete
BEFORE DELETE ON "delivery_partner_ledger_entries"
FOR EACH ROW EXECUTE FUNCTION prevent_delivery_ledger_mutation();
