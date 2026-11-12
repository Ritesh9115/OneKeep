-- =========================================================================
-- MIGRATION: 20261111220000_phase6_blocks_archive_coupons_applications
-- Forward-only additive Phase 6 schema migration:
-- 1. Social post archival metadata (archived_at, previous_visibility)
-- 2. User/Vendor blocking (user_blocks)
-- 3. Coupon engine tables (coupon_campaigns, coupon_grants, coupon_redemptions,
--    campaign_budget_ledger) + Cart/CheckoutSession/Order coupon/fee breakdown columns
-- 4. Delivery partner applications & advertising inquiries
-- 5. Constraint alignments for Digital POD & Promotional Subsidy ledger balancing
-- 6. Row-Level Security policies & immutability triggers
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1. SOCIAL POSTS ARCHIVE TRACKING
-- -------------------------------------------------------------------------
ALTER TABLE "social_posts"
  ADD COLUMN IF NOT EXISTS "archived_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "previous_visibility" VARCHAR(20);

CREATE INDEX IF NOT EXISTS "social_posts_author_user_id_archived_at_deleted_at_idx"
  ON "social_posts"("author_user_id", "archived_at", "deleted_at");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_sp_prev_visibility'
  ) THEN
    ALTER TABLE "social_posts" ADD CONSTRAINT "chk_sp_prev_visibility"
      CHECK ("previous_visibility" IS NULL OR "previous_visibility" IN ('PUBLIC', 'FOLLOWERS_ONLY', 'RESTRICTED'));
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- 2. USER BLOCKS (TRUST, SAFETY & PRIVACY)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "user_blocks" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "blocker_user_id" UUID NOT NULL,
  "blocked_user_id" UUID,
  "blocked_vendor_id" UUID,
  "reason" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "user_blocks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "user_blocks_blocker_user_id_fkey"
    FOREIGN KEY ("blocker_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "user_blocks_blocked_user_id_fkey"
    FOREIGN KEY ("blocked_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "user_blocks_blocked_vendor_id_fkey"
    FOREIGN KEY ("blocked_vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "chk_ub_no_self_block"
    CHECK ("blocked_user_id" IS NULL OR "blocker_user_id" <> "blocked_user_id"),
  CONSTRAINT "chk_ub_target"
    CHECK (
      ("blocked_user_id" IS NOT NULL AND "blocked_vendor_id" IS NULL)
      OR ("blocked_user_id" IS NULL AND "blocked_vendor_id" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_user_blocks_user_target"
  ON "user_blocks"("blocker_user_id", "blocked_user_id")
  WHERE "blocked_user_id" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_user_blocks_vendor_target"
  ON "user_blocks"("blocker_user_id", "blocked_vendor_id")
  WHERE "blocked_vendor_id" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "user_blocks_blocker_user_id_idx" ON "user_blocks"("blocker_user_id");
CREATE INDEX IF NOT EXISTS "user_blocks_blocked_user_id_idx" ON "user_blocks"("blocked_user_id");
CREATE INDEX IF NOT EXISTS "user_blocks_blocked_vendor_id_idx" ON "user_blocks"("blocked_vendor_id");

-- -------------------------------------------------------------------------
-- 3. COUPON ENGINE TABLES (APPENDIX D)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "coupon_campaigns" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "code" VARCHAR(50),
  "name" VARCHAR(150) NOT NULL,
  "description" TEXT,
  "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
  "funding_source" VARCHAR(20) NOT NULL DEFAULT 'ONE_KEEP',
  "distribution_mode" VARCHAR(30) NOT NULL DEFAULT 'PROMO_CODE',
  "discount_type" VARCHAR(20) NOT NULL,
  "fixed_amount_paise" INTEGER,
  "percentage_basis_points" INTEGER,
  "max_discount_paise" INTEGER NOT NULL,
  "min_eligible_subtotal_paise" INTEGER NOT NULL DEFAULT 0,
  "total_budget_paise" INTEGER,
  "reserved_budget_paise" INTEGER NOT NULL DEFAULT 0,
  "spent_budget_paise" INTEGER NOT NULL DEFAULT 0,
  "max_redemptions" INTEGER,
  "redemption_count" INTEGER NOT NULL DEFAULT 0,
  "per_customer_limit" INTEGER NOT NULL DEFAULT 1,
  "stack_with_vendor_discount" BOOLEAN NOT NULL DEFAULT true,
  "eligibility_scope_type" VARCHAR(30) NOT NULL DEFAULT 'EXPLICIT',
  "vendor_id" UUID,
  "eligible_vendor_ids" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "eligible_category_ids" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "eligible_listing_ids" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "customer_cohort" VARCHAR(30) NOT NULL DEFAULT 'ALL',
  "terms_version" INTEGER NOT NULL DEFAULT 1,
  "starts_at" TIMESTAMPTZ(6) NOT NULL,
  "ends_at" TIMESTAMPTZ(6) NOT NULL,
  "timezone" VARCHAR(50) NOT NULL DEFAULT 'Asia/Kolkata',
  "created_by_user_id" UUID,
  "approved_by_user_id" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "coupon_campaigns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coupon_campaigns_code_key" UNIQUE ("code"),
  CONSTRAINT "coupon_campaigns_vendor_id_fkey"
    FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "coupon_campaigns_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "coupon_campaigns_approved_by_user_id_fkey"
    FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "chk_cc_status"
    CHECK ("status" IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'ENDED', 'REJECTED', 'ARCHIVED')),
  CONSTRAINT "chk_cc_funding"
    CHECK ("funding_source" IN ('ONE_KEEP', 'VENDOR', 'MIXED')),
  CONSTRAINT "chk_cc_distribution"
    CHECK ("distribution_mode" IN ('PROMO_CODE', 'AUTO_APPLY', 'CLAIM_TO_WALLET')),
  CONSTRAINT "chk_cc_discount_type"
    CHECK ("discount_type" IN ('FIXED_AMOUNT', 'PERCENTAGE')),
  CONSTRAINT "chk_cc_amounts"
    CHECK (
      ("fixed_amount_paise" IS NULL OR "fixed_amount_paise" >= 0)
      AND ("percentage_basis_points" IS NULL OR ("percentage_basis_points" >= 0 AND "percentage_basis_points" <= 10000))
      AND "max_discount_paise" >= 0
      AND "min_eligible_subtotal_paise" >= 0
      AND ("total_budget_paise" IS NULL OR "total_budget_paise" >= 0)
      AND "reserved_budget_paise" >= 0
      AND "spent_budget_paise" >= 0
      AND ("max_redemptions" IS NULL OR "max_redemptions" >= 1)
      AND "redemption_count" >= 0
      AND "per_customer_limit" >= 1
    ),
  CONSTRAINT "chk_cc_schedule"
    CHECK ("ends_at" > "starts_at")
);

CREATE INDEX IF NOT EXISTS "coupon_campaigns_status_starts_at_ends_at_idx"
  ON "coupon_campaigns"("status", "starts_at", "ends_at");
CREATE INDEX IF NOT EXISTS "coupon_campaigns_vendor_id_idx" ON "coupon_campaigns"("vendor_id");

CREATE TABLE IF NOT EXISTS "coupon_grants" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "campaign_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "grant_type" VARCHAR(20) NOT NULL DEFAULT 'STANDARD',
  "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  "campaign_terms_snapshot" JSONB NOT NULL,
  "reserved_amount_paise" INTEGER NOT NULL DEFAULT 0,
  "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "coupon_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coupon_grants_campaign_id_fkey"
    FOREIGN KEY ("campaign_id") REFERENCES "coupon_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "coupon_grants_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "chk_cg_grant_type" CHECK ("grant_type" IN ('STANDARD', 'REPLACEMENT')),
  CONSTRAINT "chk_cg_status" CHECK ("status" IN ('ACTIVE', 'SUSPENDED', 'REDEEMED', 'EXPIRED', 'REVOKED', 'SUPERSEDED')),
  CONSTRAINT "chk_cg_reserved_nonneg" CHECK ("reserved_amount_paise" >= 0)
);

CREATE INDEX IF NOT EXISTS "coupon_grants_user_id_status_idx" ON "coupon_grants"("user_id", "status");
CREATE INDEX IF NOT EXISTS "coupon_grants_campaign_id_user_id_idx" ON "coupon_grants"("campaign_id", "user_id");
CREATE INDEX IF NOT EXISTS "coupon_grants_expires_at_idx" ON "coupon_grants"("expires_at");

CREATE TABLE IF NOT EXISTS "coupon_redemptions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "campaign_id" UUID NOT NULL,
  "grant_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "customer_order_id" UUID NOT NULL,
  "payment_intent_id" UUID,
  "discount_paise" INTEGER NOT NULL,
  "platform_funded_paise" INTEGER NOT NULL DEFAULT 0,
  "vendor_funded_paise" INTEGER NOT NULL DEFAULT 0,
  "allocations_json" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "status" VARCHAR(20) NOT NULL DEFAULT 'REDEEMED',
  "redeemed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coupon_redemptions_grant_id_key" UNIQUE ("grant_id"),
  CONSTRAINT "coupon_redemptions_customer_order_id_key" UNIQUE ("customer_order_id"),
  CONSTRAINT "coupon_redemptions_campaign_id_fkey"
    FOREIGN KEY ("campaign_id") REFERENCES "coupon_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "coupon_redemptions_grant_id_fkey"
    FOREIGN KEY ("grant_id") REFERENCES "coupon_grants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "coupon_redemptions_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "coupon_redemptions_customer_order_id_fkey"
    FOREIGN KEY ("customer_order_id") REFERENCES "customer_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "coupon_redemptions_payment_intent_id_fkey"
    FOREIGN KEY ("payment_intent_id") REFERENCES "payment_intents"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "chk_cr_status" CHECK ("status" IN ('REDEEMED', 'REVERSED')),
  CONSTRAINT "chk_cr_amounts" CHECK (
    "discount_paise" >= 0
    AND "platform_funded_paise" >= 0
    AND "vendor_funded_paise" >= 0
  )
);

CREATE INDEX IF NOT EXISTS "coupon_redemptions_campaign_id_user_id_idx"
  ON "coupon_redemptions"("campaign_id", "user_id");

CREATE TABLE IF NOT EXISTS "campaign_budget_ledger" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "campaign_id" UUID NOT NULL,
  "grant_id" UUID,
  "customer_order_id" UUID,
  "entry_type" VARCHAR(30) NOT NULL,
  "amount_paise" INTEGER NOT NULL,
  "idempotency_key" VARCHAR(150) NOT NULL,
  "reason" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "campaign_budget_ledger_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campaign_budget_ledger_idempotency_key_key" UNIQUE ("idempotency_key"),
  CONSTRAINT "campaign_budget_ledger_campaign_id_fkey"
    FOREIGN KEY ("campaign_id") REFERENCES "coupon_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "campaign_budget_ledger_grant_id_fkey"
    FOREIGN KEY ("grant_id") REFERENCES "coupon_grants"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "campaign_budget_ledger_customer_order_id_fkey"
    FOREIGN KEY ("customer_order_id") REFERENCES "customer_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "chk_cbl_entry_type"
    CHECK ("entry_type" IN ('RESERVE', 'CONVERT_TO_SPEND', 'RELEASE', 'SPEND_REVERSAL', 'ADJUSTMENT')),
  CONSTRAINT "chk_cbl_amount" CHECK ("amount_paise" >= 0)
);

CREATE INDEX IF NOT EXISTS "campaign_budget_ledger_campaign_id_created_at_idx"
  ON "campaign_budget_ledger"("campaign_id", "created_at");

-- Append-only ledger immutability trigger on campaign_budget_ledger
CREATE OR REPLACE FUNCTION prevent_campaign_budget_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'campaign_budget_ledger is append-only; UPDATE and DELETE are forbidden';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_campaign_budget_ledger_mutation ON "campaign_budget_ledger";
CREATE TRIGGER trg_prevent_campaign_budget_ledger_mutation
  BEFORE UPDATE OR DELETE ON "campaign_budget_ledger"
  FOR EACH ROW EXECUTE FUNCTION prevent_campaign_budget_ledger_mutation();

-- -------------------------------------------------------------------------
-- 4. EXTEND CARTS, CHECKOUT SESSIONS & ORDERS FOR BREAKDOWN + COUPONS
-- -------------------------------------------------------------------------
ALTER TABLE "carts"
  ADD COLUMN IF NOT EXISTS "cart_type" VARCHAR(20) NOT NULL DEFAULT 'PERSONAL',
  ADD COLUMN IF NOT EXISTS "applied_coupon_code" VARCHAR(50),
  ADD COLUMN IF NOT EXISTS "applied_coupon_campaign_id" UUID;

CREATE INDEX IF NOT EXISTS "carts_applied_coupon_campaign_id_idx"
  ON "carts"("applied_coupon_campaign_id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'carts_applied_coupon_campaign_id_fkey') THEN
    ALTER TABLE "carts"
      ADD CONSTRAINT "carts_applied_coupon_campaign_id_fkey"
      FOREIGN KEY ("applied_coupon_campaign_id") REFERENCES "coupon_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_carts_type') THEN
    ALTER TABLE "carts" ADD CONSTRAINT "chk_carts_type" CHECK ("cart_type" IN ('PERSONAL', 'GROUP_CART'));
  END IF;
END $$;

ALTER TABLE "checkout_sessions"
  ADD COLUMN IF NOT EXISTS "packaging_fee_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "platform_fee_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "vendor_discount_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "platform_coupon_discount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "applied_coupon_campaign_id" UUID,
  ADD COLUMN IF NOT EXISTS "applied_coupon_grant_id" UUID,
  ADD COLUMN IF NOT EXISTS "applied_coupon_code" VARCHAR(50),
  ADD COLUMN IF NOT EXISTS "pricing_breakdown_json" JSONB;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'checkout_sessions_applied_coupon_campaign_id_fkey') THEN
    ALTER TABLE "checkout_sessions"
      ADD CONSTRAINT "checkout_sessions_applied_coupon_campaign_id_fkey"
      FOREIGN KEY ("applied_coupon_campaign_id") REFERENCES "coupon_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'checkout_sessions_applied_coupon_grant_id_fkey') THEN
    ALTER TABLE "checkout_sessions"
      ADD CONSTRAINT "checkout_sessions_applied_coupon_grant_id_fkey"
      FOREIGN KEY ("applied_coupon_grant_id") REFERENCES "coupon_grants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cs_extra_amounts') THEN
    ALTER TABLE "checkout_sessions" ADD CONSTRAINT "chk_cs_extra_amounts" CHECK (
      "packaging_fee_amount" >= 0
      AND "platform_fee_amount" >= 0
      AND "vendor_discount_amount" >= 0
      AND "platform_coupon_discount" >= 0
    );
  END IF;
END $$;

ALTER TABLE "customer_orders"
  ALTER COLUMN "order_status" TYPE VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "packaging_fee_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "platform_fee_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "vendor_discount_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "platform_coupon_discount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "applied_coupon_campaign_id" UUID,
  ADD COLUMN IF NOT EXISTS "applied_coupon_grant_id" UUID,
  ADD COLUMN IF NOT EXISTS "coupon_code_snapshot" VARCHAR(50);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customer_orders_applied_coupon_campaign_id_fkey') THEN
    ALTER TABLE "customer_orders"
      ADD CONSTRAINT "customer_orders_applied_coupon_campaign_id_fkey"
      FOREIGN KEY ("applied_coupon_campaign_id") REFERENCES "coupon_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customer_orders_applied_coupon_grant_id_fkey') THEN
    ALTER TABLE "customer_orders"
      ADD CONSTRAINT "customer_orders_applied_coupon_grant_id_fkey"
      FOREIGN KEY ("applied_coupon_grant_id") REFERENCES "coupon_grants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_co_extra_amounts') THEN
    ALTER TABLE "customer_orders" ADD CONSTRAINT "chk_co_extra_amounts" CHECK (
      "packaging_fee_amount" >= 0
      AND "platform_fee_amount" >= 0
      AND "vendor_discount_amount" >= 0
      AND "platform_coupon_discount" >= 0
    );
  END IF;
END $$;

ALTER TABLE "vendor_orders"
  ADD COLUMN IF NOT EXISTS "packaging_fee_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "vendor_discount_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "platform_coupon_discount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_vo_extra_amounts') THEN
    ALTER TABLE "vendor_orders" ADD CONSTRAINT "chk_vo_extra_amounts" CHECK (
      "packaging_fee_amount" >= 0
      AND "vendor_discount_amount" >= 0
      AND "platform_coupon_discount" >= 0
    );
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- 5. DELIVERY PARTNER APPLICATIONS & ADVERTISING INQUIRIES
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "delivery_partner_applications" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "application_number" VARCHAR(50) NOT NULL,
  "full_name" VARCHAR(120) NOT NULL,
  "phone_number" VARCHAR(20) NOT NULL,
  "email" VARCHAR(255),
  "city" VARCHAR(100) NOT NULL,
  "vehicle_type" VARCHAR(40) NOT NULL,
  "driving_license_number" VARCHAR(60),
  "service_area" VARCHAR(150),
  "availability_type" VARCHAR(30) NOT NULL DEFAULT 'FULL_TIME',
  "status" VARCHAR(30) NOT NULL DEFAULT 'SUBMITTED',
  "review_notes" TEXT,
  "reviewed_by_user_id" UUID,
  "reviewed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "delivery_partner_applications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "delivery_partner_applications_application_number_key" UNIQUE ("application_number"),
  CONSTRAINT "delivery_partner_applications_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "delivery_partner_applications_reviewed_by_user_id_fkey"
    FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "chk_dpa_vehicle_type"
    CHECK ("vehicle_type" IN ('BICYCLE', 'SCOOTER', 'MOTORCYCLE', 'EV_TWO_WHEELER', 'VAN', 'NONE')),
  CONSTRAINT "chk_dpa_availability"
    CHECK ("availability_type" IN ('FULL_TIME', 'PART_TIME', 'WEEKEND')),
  CONSTRAINT "chk_dpa_status"
    CHECK ("status" IN ('SUBMITTED', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'APPROVED', 'REJECTED'))
);

CREATE INDEX IF NOT EXISTS "delivery_partner_applications_user_id_status_idx"
  ON "delivery_partner_applications"("user_id", "status");

CREATE TABLE IF NOT EXISTS "advertising_inquiries" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "vendor_id" UUID,
  "inquiry_number" VARCHAR(50) NOT NULL,
  "business_name" VARCHAR(200) NOT NULL,
  "contact_name" VARCHAR(120) NOT NULL,
  "contact_email" VARCHAR(255) NOT NULL,
  "contact_phone" VARCHAR(20) NOT NULL,
  "city" VARCHAR(100) NOT NULL,
  "category" VARCHAR(80),
  "monthly_budget_inr" DECIMAL(12, 2),
  "campaign_goal" VARCHAR(80) NOT NULL,
  "message" TEXT,
  "status" VARCHAR(30) NOT NULL DEFAULT 'SUBMITTED',
  "review_notes" TEXT,
  "reviewed_by_user_id" UUID,
  "reviewed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "advertising_inquiries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "advertising_inquiries_inquiry_number_key" UNIQUE ("inquiry_number"),
  CONSTRAINT "advertising_inquiries_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "advertising_inquiries_vendor_id_fkey"
    FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "advertising_inquiries_reviewed_by_user_id_fkey"
    FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "chk_aiq_budget"
    CHECK ("monthly_budget_inr" IS NULL OR "monthly_budget_inr" >= 0),
  CONSTRAINT "chk_aiq_status"
    CHECK ("status" IN ('SUBMITTED', 'UNDER_REVIEW', 'CONTACTED', 'APPROVED', 'CLOSED'))
);

CREATE INDEX IF NOT EXISTS "advertising_inquiries_user_id_status_idx"
  ON "advertising_inquiries"("user_id", "status");
CREATE INDEX IF NOT EXISTS "advertising_inquiries_vendor_id_idx"
  ON "advertising_inquiries"("vendor_id");

-- -------------------------------------------------------------------------
-- 6. EXPAND EXISTING CHECK CONSTRAINTS (POD, VERIFIED PREPAID, COUPONS)
-- -------------------------------------------------------------------------
ALTER TABLE "stock_reservations" DROP CONSTRAINT IF EXISTS "chk_sr_status";
ALTER TABLE "stock_reservations" ADD CONSTRAINT "chk_sr_status"
  CHECK ("reservation_status" IN ('PENDING', 'ACTIVE', 'ORDER_COMMITTED', 'CONSUMED', 'RELEASED_EXPIRED', 'RELEASED_CANCELLED'));

ALTER TABLE "customer_orders" DROP CONSTRAINT IF EXISTS "chk_co_order_status";
ALTER TABLE "customer_orders" ADD CONSTRAINT "chk_co_order_status"
  CHECK ("order_status" IN ('PLACED', 'CONFIRMED', 'CONFIRMED_PENDING_POD_PAYMENT', 'PROCESSING', 'COMPLETED', 'CANCELLED', 'EXPIRED_RESERVATION_REFUND_PENDING'));

ALTER TABLE "customer_orders" DROP CONSTRAINT IF EXISTS "chk_co_payment_status";
ALTER TABLE "customer_orders" ADD CONSTRAINT "chk_co_payment_status"
  CHECK ("payment_status" IN ('PENDING', 'AUTHORIZED', 'PAID', 'PARTIALLY_PAID', 'COLLECTION_DUE', 'PARTIALLY_REFUNDED', 'REFUND_PENDING', 'REFUNDED', 'FAILED'));

ALTER TABLE "payment_intents" DROP CONSTRAINT IF EXISTS "chk_pi_status";
ALTER TABLE "payment_intents" ADD CONSTRAINT "chk_pi_status"
  CHECK ("status" IN ('CREATED', 'REQUIRES_PAYMENT_METHOD', 'AUTHORIZED_PENDING_POD_DELIVERY', 'AWAITING_DOORSTEP_QR_PAYMENT', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'CANCELLED'));

ALTER TABLE "vendor_ledger_entries" DROP CONSTRAINT IF EXISTS "chk_vle_account";
ALTER TABLE "vendor_ledger_entries" ADD CONSTRAINT "chk_vle_account"
  CHECK ("account_type" IN (
    'ASSET_GATEWAY_CLEARING',
    'LIABILITY_VENDOR_PAYABLE',
    'REVENUE_PLATFORM_COMMISSION',
    'EXPENSE_COMMISSION_CLAWBACK',
    'EXPENSE_PROMOTIONAL_SUBSIDY',
    'LIABILITY_REFUND_PAYABLE',
    'LIABILITY_DELIVERY_PAYABLE',
    'BANK_PAYOUT_CLEARING',
    'LIABILITY_DISPUTE_HOLD'
  ));

-- -------------------------------------------------------------------------
-- 7. ROW-LEVEL SECURITY & LEAST-PRIVILEGE GRANTS
-- -------------------------------------------------------------------------
ALTER TABLE IF EXISTS "comment_likes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_blocks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coupon_campaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coupon_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coupon_redemptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "campaign_budget_ledger" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "delivery_partner_applications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "advertising_inquiries" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'onekeep_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."comment_likes" TO onekeep_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."user_blocks" TO onekeep_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."coupon_campaigns" TO onekeep_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."coupon_grants" TO onekeep_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."coupon_redemptions" TO onekeep_app;
    GRANT SELECT, INSERT ON TABLE "public"."campaign_budget_ledger" TO onekeep_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."delivery_partner_applications" TO onekeep_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."advertising_inquiries" TO onekeep_app;

    -- comment_likes RLS
    DROP POLICY IF EXISTS comment_likes_select ON "comment_likes";
    DROP POLICY IF EXISTS comment_likes_modify ON "comment_likes";
    CREATE POLICY comment_likes_select ON "comment_likes" FOR SELECT TO onekeep_app USING (true);
    CREATE POLICY comment_likes_modify ON "comment_likes" FOR ALL TO onekeep_app
      USING (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN')
      WITH CHECK (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');

    -- social_posts archived exclusion from public read
    DROP POLICY IF EXISTS social_posts_select ON "social_posts";
    CREATE POLICY social_posts_select ON "social_posts" FOR SELECT TO onekeep_app
      USING (
        (visibility = 'PUBLIC' AND archived_at IS NULL AND moderation_status = 'APPROVED' AND deleted_at IS NULL)
        OR author_user_id = current_app_user_id()
        OR (author_vendor_id IS NOT NULL AND author_vendor_id = current_app_vendor_id())
        OR current_app_user_role() = 'CORE_ADMIN'
      );

    DROP POLICY IF EXISTS post_media_select ON "post_media";
    CREATE POLICY post_media_select ON "post_media" FOR SELECT TO onekeep_app
      USING (
        post_id IN (SELECT id FROM social_posts WHERE visibility = 'PUBLIC' AND archived_at IS NULL AND moderation_status = 'APPROVED' AND deleted_at IS NULL)
        OR post_id IN (SELECT id FROM social_posts WHERE author_user_id = current_app_user_id())
        OR current_app_user_role() = 'CORE_ADMIN'
      );

    DROP POLICY IF EXISTS post_listing_tags_select ON "post_listing_tags";
    CREATE POLICY post_listing_tags_select ON "post_listing_tags" FOR SELECT TO onekeep_app
      USING (
        post_id IN (SELECT id FROM social_posts WHERE visibility = 'PUBLIC' AND archived_at IS NULL AND moderation_status = 'APPROVED' AND deleted_at IS NULL)
        OR post_id IN (SELECT id FROM social_posts WHERE author_user_id = current_app_user_id())
        OR current_app_user_role() = 'CORE_ADMIN'
      );

    -- user_blocks RLS
    DROP POLICY IF EXISTS user_blocks_select ON "user_blocks";
    DROP POLICY IF EXISTS user_blocks_modify ON "user_blocks";
    CREATE POLICY user_blocks_select ON "user_blocks" FOR SELECT TO onekeep_app
      USING (
        blocker_user_id = current_app_user_id()
        OR blocked_user_id = current_app_user_id()
        OR blocked_vendor_id = current_app_vendor_id()
        OR current_app_user_role() = 'CORE_ADMIN'
      );
    CREATE POLICY user_blocks_modify ON "user_blocks" FOR ALL TO onekeep_app
      USING (blocker_user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN')
      WITH CHECK (blocker_user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');

    -- coupon_campaigns RLS
    DROP POLICY IF EXISTS coupon_campaigns_select ON "coupon_campaigns";
    DROP POLICY IF EXISTS coupon_campaigns_modify ON "coupon_campaigns";
    DROP POLICY IF EXISTS coupon_campaigns_insert ON "coupon_campaigns";
    DROP POLICY IF EXISTS coupon_campaigns_update ON "coupon_campaigns";
    DROP POLICY IF EXISTS coupon_campaigns_delete ON "coupon_campaigns";
    CREATE POLICY coupon_campaigns_select ON "coupon_campaigns" FOR SELECT TO onekeep_app
      USING (
        status = 'ACTIVE'
        OR vendor_id = current_app_vendor_id()
        OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
      );
    CREATE POLICY coupon_campaigns_insert ON "coupon_campaigns" FOR INSERT TO onekeep_app
      WITH CHECK (
        vendor_id = current_app_vendor_id()
        OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
      );
    CREATE POLICY coupon_campaigns_update ON "coupon_campaigns" FOR UPDATE TO onekeep_app
      USING (
        vendor_id = current_app_vendor_id()
        OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
      )
      WITH CHECK (
        vendor_id = current_app_vendor_id()
        OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
      );
    CREATE POLICY coupon_campaigns_delete ON "coupon_campaigns" FOR DELETE TO onekeep_app
      USING (
        vendor_id = current_app_vendor_id()
        OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
      );

    -- coupon_grants RLS
    DROP POLICY IF EXISTS coupon_grants_select ON "coupon_grants";
    DROP POLICY IF EXISTS coupon_grants_modify ON "coupon_grants";
    CREATE POLICY coupon_grants_select ON "coupon_grants" FOR SELECT TO onekeep_app
      USING (user_id = current_app_user_id() OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'));
    CREATE POLICY coupon_grants_modify ON "coupon_grants" FOR ALL TO onekeep_app
      USING (user_id = current_app_user_id() OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'))
      WITH CHECK (user_id = current_app_user_id() OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'));

    -- coupon_redemptions RLS (immutable write under system/admin oversight)
    DROP POLICY IF EXISTS coupon_redemptions_select ON "coupon_redemptions";
    DROP POLICY IF EXISTS coupon_redemptions_modify ON "coupon_redemptions";
    CREATE POLICY coupon_redemptions_select ON "coupon_redemptions" FOR SELECT TO onekeep_app
      USING (
        user_id = current_app_user_id()
        OR campaign_id IN (SELECT id FROM coupon_campaigns WHERE vendor_id = current_app_vendor_id())
        OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
      );
    CREATE POLICY coupon_redemptions_modify ON "coupon_redemptions" FOR ALL TO onekeep_app
      USING (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'))
      WITH CHECK (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'));

    -- campaign_budget_ledger RLS (append-only)
    REVOKE UPDATE, DELETE ON TABLE "public"."campaign_budget_ledger" FROM onekeep_app;
    DROP POLICY IF EXISTS campaign_budget_ledger_select ON "campaign_budget_ledger";
    DROP POLICY IF EXISTS campaign_budget_ledger_insert ON "campaign_budget_ledger";
    CREATE POLICY campaign_budget_ledger_select ON "campaign_budget_ledger" FOR SELECT TO onekeep_app
      USING (
        current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        OR campaign_id IN (SELECT id FROM coupon_campaigns WHERE vendor_id = current_app_vendor_id())
      );
    CREATE POLICY campaign_budget_ledger_insert ON "campaign_budget_ledger" FOR INSERT TO onekeep_app
      WITH CHECK (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'));

    -- delivery_partner_applications RLS
    DROP POLICY IF EXISTS delivery_partner_applications_select ON "delivery_partner_applications";
    DROP POLICY IF EXISTS delivery_partner_applications_modify ON "delivery_partner_applications";
    CREATE POLICY delivery_partner_applications_select ON "delivery_partner_applications" FOR SELECT TO onekeep_app
      USING (
        user_id = current_app_user_id()
        OR current_app_user_role() IN ('CORE_ADMIN', 'DISTRICT_ADMIN')
      );
    CREATE POLICY delivery_partner_applications_modify ON "delivery_partner_applications" FOR ALL TO onekeep_app
      USING (
        user_id = current_app_user_id()
        OR current_app_user_role() IN ('CORE_ADMIN', 'DISTRICT_ADMIN')
      )
      WITH CHECK (
        user_id = current_app_user_id()
        OR current_app_user_role() IN ('CORE_ADMIN', 'DISTRICT_ADMIN')
      );

    -- advertising_inquiries RLS
    DROP POLICY IF EXISTS advertising_inquiries_select ON "advertising_inquiries";
    DROP POLICY IF EXISTS advertising_inquiries_modify ON "advertising_inquiries";
    CREATE POLICY advertising_inquiries_select ON "advertising_inquiries" FOR SELECT TO onekeep_app
      USING (
        user_id = current_app_user_id()
        OR (vendor_id IS NOT NULL AND vendor_id = current_app_vendor_id())
        OR current_app_user_role() IN ('CORE_ADMIN', 'DISTRICT_ADMIN')
      );
    CREATE POLICY advertising_inquiries_modify ON "advertising_inquiries" FOR ALL TO onekeep_app
      USING (
        user_id = current_app_user_id()
        OR current_app_user_role() IN ('CORE_ADMIN', 'DISTRICT_ADMIN')
      )
      WITH CHECK (
        user_id = current_app_user_id()
        OR current_app_user_role() IN ('CORE_ADMIN', 'DISTRICT_ADMIN')
      );
  END IF;
END $$;
