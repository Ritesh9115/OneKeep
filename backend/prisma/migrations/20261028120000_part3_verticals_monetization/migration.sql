-- =========================================================================
-- ONE KEEP — Database Migration: Part 3 Verticals & Monetization
-- Modules:
-- 1. Restaurants & Menus
-- 2. Service Offerings, Slots, Bookings & Quotations
-- 3. Rental Offerings, Assets, Bookings, Inspections & Deposits
-- 4. Vendor Subscriptions & Entitlements
-- 5. Verified Leads & Monetization
-- 6. Advertising Campaigns & Ad Spend Ledger
-- =========================================================================

-- Enable btree_gist for range exclusion constraints (exclusive rental bookings)
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- -------------------------------------------------------------------------
-- 1. RESTAURANTS & MENUS
-- -------------------------------------------------------------------------

CREATE TABLE "restaurant_menus" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "menu_name" VARCHAR(100) NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "start_time" TIME(6),
    "end_time" TIME(6),
    "days_of_week_json" JSONB NOT NULL DEFAULT '[1,2,3,4,5,6,7]',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_restaurant_menus" PRIMARY KEY ("id"),
    CONSTRAINT "uq_restaurant_menus_slug" UNIQUE ("branch_id", "slug"),
    CONSTRAINT "fk_rm_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "idx_rm_branch_active" ON "restaurant_menus" ("branch_id", "is_active");

CREATE TABLE "restaurant_menu_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "menu_id" UUID NOT NULL,
    "listing_id" UUID NOT NULL,
    "section_name" VARCHAR(100),
    "dietary_type" VARCHAR(30) NOT NULL DEFAULT 'VEG',
    "is_spicy" BOOLEAN NOT NULL DEFAULT false,
    "spice_level" SMALLINT NOT NULL DEFAULT 0,
    "preparation_time_minutes" INTEGER NOT NULL DEFAULT 15,
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    "packaging_fee" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_restaurant_menu_items" PRIMARY KEY ("id"),
    CONSTRAINT "uq_rmi_menu_listing" UNIQUE ("menu_id", "listing_id"),
    CONSTRAINT "fk_rmi_menu" FOREIGN KEY ("menu_id") REFERENCES "restaurant_menus" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_rmi_listing" FOREIGN KEY ("listing_id") REFERENCES "vendor_listings" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chk_rmi_dietary_type" CHECK ("dietary_type" IN ('VEG', 'NON_VEG', 'VEGAN', 'EGG'))
);

CREATE INDEX "idx_rmi_menu_order" ON "restaurant_menu_items" ("menu_id", "display_order");
CREATE INDEX "idx_rmi_dietary" ON "restaurant_menu_items" ("dietary_type");

CREATE TABLE "menu_item_modifiers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "menu_item_id" UUID NOT NULL,
    "group_name" VARCHAR(100) NOT NULL,
    "min_selections" INTEGER NOT NULL DEFAULT 0,
    "max_selections" INTEGER NOT NULL DEFAULT 1,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_menu_item_modifiers" PRIMARY KEY ("id"),
    CONSTRAINT "fk_mim_menu_item" FOREIGN KEY ("menu_item_id") REFERENCES "restaurant_menu_items" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "idx_mim_item_order" ON "menu_item_modifiers" ("menu_item_id", "display_order");

CREATE TABLE "modifier_options" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "modifier_group_id" UUID NOT NULL,
    "option_name" VARCHAR(100) NOT NULL,
    "price_adjustment" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_modifier_options" PRIMARY KEY ("id"),
    CONSTRAINT "fk_mo_modifier_group" FOREIGN KEY ("modifier_group_id") REFERENCES "menu_item_modifiers" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "idx_mo_group_order" ON "modifier_options" ("modifier_group_id", "display_order");

-- -------------------------------------------------------------------------
-- 2. SERVICE OFFERINGS, AVAILABILITY, BOOKINGS & QUOTATIONS
-- -------------------------------------------------------------------------

CREATE TABLE "service_offerings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "listing_id" UUID NOT NULL,
    "pricing_model" VARCHAR(30) NOT NULL DEFAULT 'FIXED',
    "duration_minutes" INTEGER NOT NULL DEFAULT 60,
    "buffer_minutes" INTEGER NOT NULL DEFAULT 15,
    "location_type" VARCHAR(30) NOT NULL DEFAULT 'AT_BRANCH',
    "is_quote_required" BOOLEAN NOT NULL DEFAULT false,
    "max_parallel_bookings" INTEGER NOT NULL DEFAULT 1,
    "cancellation_window_hours" INTEGER NOT NULL DEFAULT 24,
    "advance_booking_days" INTEGER NOT NULL DEFAULT 30,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_service_offerings" PRIMARY KEY ("id"),
    CONSTRAINT "uq_service_offerings_listing_id" UNIQUE ("listing_id"),
    CONSTRAINT "fk_so_listing" FOREIGN KEY ("listing_id") REFERENCES "vendor_listings" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chk_so_pricing_model" CHECK ("pricing_model" IN ('FIXED', 'STARTING_AT', 'HOURLY', 'QUOTE_REQUIRED')),
    CONSTRAINT "chk_so_location_type" CHECK ("location_type" IN ('AT_BRANCH', 'AT_CUSTOMER_HOME', 'ONLINE', 'HYBRID'))
);

CREATE TABLE "service_availability_slots" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "service_offering_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "staff_member_id" UUID,
    "day_of_week" SMALLINT NOT NULL,
    "start_time" TIME(6) NOT NULL,
    "end_time" TIME(6) NOT NULL,
    "slot_capacity" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_service_availability_slots" PRIMARY KEY ("id"),
    CONSTRAINT "uq_sas_slot" UNIQUE ("service_offering_id", "branch_id", "day_of_week", "start_time"),
    CONSTRAINT "fk_sas_service_offering" FOREIGN KEY ("service_offering_id") REFERENCES "service_offerings" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_sas_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_sas_staff" FOREIGN KEY ("staff_member_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "idx_sas_branch_day" ON "service_availability_slots" ("branch_id", "day_of_week");

CREATE TABLE "service_bookings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_number" VARCHAR(50) NOT NULL,
    "service_offering_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "customer_address_id" UUID,
    "slot_id" UUID,
    "scheduled_start_time" TIMESTAMPTZ(6) NOT NULL,
    "scheduled_end_time" TIMESTAMPTZ(6) NOT NULL,
    "booking_status" VARCHAR(30) NOT NULL DEFAULT 'REQUESTED',
    "agreed_price" NUMERIC(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "customer_notes" TEXT,
    "provider_notes" TEXT,
    "cancellation_reason" TEXT,
    "cancelled_by_user_id" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "vendor_order_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_service_bookings" PRIMARY KEY ("id"),
    CONSTRAINT "uq_service_bookings_number" UNIQUE ("booking_number"),
    CONSTRAINT "fk_sb_service_offering" FOREIGN KEY ("service_offering_id") REFERENCES "service_offerings" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_sb_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_sb_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_sb_customer" FOREIGN KEY ("customer_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_sb_customer_address" FOREIGN KEY ("customer_address_id") REFERENCES "user_addresses" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_sb_slot" FOREIGN KEY ("slot_id") REFERENCES "service_availability_slots" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_sb_cancelled_by" FOREIGN KEY ("cancelled_by_user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_sb_vendor_order" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_service_booking_status" CHECK ("booking_status" IN ('REQUESTED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'DECLINED', 'NO_SHOW'))
);

CREATE INDEX "idx_sb_vendor_status" ON "service_bookings" ("vendor_id", "booking_status");
CREATE INDEX "idx_sb_customer_status" ON "service_bookings" ("customer_id", "booking_status");
CREATE INDEX "idx_sb_branch_time" ON "service_bookings" ("branch_id", "scheduled_start_time");

CREATE TABLE "service_quotations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "quotation_number" VARCHAR(50) NOT NULL,
    "booking_id" UUID,
    "vendor_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "total_estimated_amount" NUMERIC(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "valid_until" TIMESTAMPTZ(6) NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "accepted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_service_quotations" PRIMARY KEY ("id"),
    CONSTRAINT "uq_service_quotations_number" UNIQUE ("quotation_number"),
    CONSTRAINT "fk_sq_booking" FOREIGN KEY ("booking_id") REFERENCES "service_bookings" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_sq_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_sq_customer" FOREIGN KEY ("customer_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_sq_status" CHECK ("status" IN ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED'))
);

CREATE INDEX "idx_sq_vendor_status" ON "service_quotations" ("vendor_id", "status");
CREATE INDEX "idx_sq_customer" ON "service_quotations" ("customer_id");

CREATE TABLE "quotation_line_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "quotation_id" UUID NOT NULL,
    "description" VARCHAR(255) NOT NULL,
    "quantity" NUMERIC(12, 3) NOT NULL DEFAULT 1.000,
    "unit_price" NUMERIC(12, 2) NOT NULL,
    "total_amount" NUMERIC(12, 2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_quotation_line_items" PRIMARY KEY ("id"),
    CONSTRAINT "fk_qli_quotation" FOREIGN KEY ("quotation_id") REFERENCES "service_quotations" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "idx_qli_quotation" ON "quotation_line_items" ("quotation_id");

-- -------------------------------------------------------------------------
-- 3. RENTALS & ASSET MANAGEMENT
-- -------------------------------------------------------------------------

CREATE TABLE "rental_offerings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "listing_id" UUID NOT NULL,
    "billing_cycle" VARCHAR(30) NOT NULL DEFAULT 'DAILY',
    "rate_per_cycle" NUMERIC(12, 2) NOT NULL,
    "security_deposit_amount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    "min_rental_cycles" INTEGER NOT NULL DEFAULT 1,
    "max_rental_cycles" INTEGER,
    "late_return_penalty_per_cycle" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    "requires_inspection" BOOLEAN NOT NULL DEFAULT true,
    "cancellation_window_hours" INTEGER NOT NULL DEFAULT 24,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_rental_offerings" PRIMARY KEY ("id"),
    CONSTRAINT "uq_rental_offerings_listing_id" UNIQUE ("listing_id"),
    CONSTRAINT "fk_ro_listing" FOREIGN KEY ("listing_id") REFERENCES "vendor_listings" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chk_ro_billing_cycle" CHECK ("billing_cycle" IN ('HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY'))
);

CREATE TABLE "rental_assets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "rental_offering_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "asset_tag" VARCHAR(100) NOT NULL,
    "serial_number" VARCHAR(100),
    "asset_name" VARCHAR(150) NOT NULL,
    "asset_condition" VARCHAR(50) NOT NULL DEFAULT 'EXCELLENT',
    "is_exclusive" BOOLEAN NOT NULL DEFAULT true,
    "status" VARCHAR(30) NOT NULL DEFAULT 'AVAILABLE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_rental_assets" PRIMARY KEY ("id"),
    CONSTRAINT "uq_rental_assets_tag" UNIQUE ("branch_id", "asset_tag"),
    CONSTRAINT "fk_ra_rental_offering" FOREIGN KEY ("rental_offering_id") REFERENCES "rental_offerings" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_ra_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_ra_condition" CHECK ("asset_condition" IN ('NEW', 'EXCELLENT', 'GOOD', 'FAIR', 'DAMAGED', 'UNDER_MAINTENANCE')),
    CONSTRAINT "chk_ra_status" CHECK ("status" IN ('AVAILABLE', 'RENTED', 'MAINTENANCE', 'RETIRED'))
);

CREATE INDEX "idx_ra_offering_status" ON "rental_assets" ("rental_offering_id", "status");

CREATE TABLE "rental_bookings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_number" VARCHAR(50) NOT NULL,
    "rental_offering_id" UUID NOT NULL,
    "asset_id" UUID,
    "vendor_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "rental_start_time" TIMESTAMPTZ(6) NOT NULL,
    "rental_end_time" TIMESTAMPTZ(6) NOT NULL,
    "actual_handover_at" TIMESTAMPTZ(6),
    "actual_returned_at" TIMESTAMPTZ(6),
    "booking_status" VARCHAR(30) NOT NULL DEFAULT 'RESERVED',
    "rental_charge_amount" NUMERIC(12, 2) NOT NULL,
    "deposit_required_amount" NUMERIC(12, 2) NOT NULL,
    "late_fee_amount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    "damage_claim_amount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "vendor_order_id" UUID,
    "cancellation_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_rental_bookings" PRIMARY KEY ("id"),
    CONSTRAINT "uq_rental_bookings_number" UNIQUE ("booking_number"),
    CONSTRAINT "fk_rb_rental_offering" FOREIGN KEY ("rental_offering_id") REFERENCES "rental_offerings" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_rb_asset" FOREIGN KEY ("asset_id") REFERENCES "rental_assets" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_rb_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_rb_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_rb_customer" FOREIGN KEY ("customer_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_rb_vendor_order" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_rb_status" CHECK ("booking_status" IN ('RESERVED', 'HANDED_OVER', 'RETURNED', 'COMPLETED', 'CANCELLED', 'DISPUTED'))
);

CREATE INDEX "idx_rb_vendor_status" ON "rental_bookings" ("vendor_id", "booking_status");
CREATE INDEX "idx_rb_asset_status" ON "rental_bookings" ("asset_id", "booking_status");
CREATE INDEX "idx_rb_customer" ON "rental_bookings" ("customer_id");
CREATE INDEX "idx_rb_time_range" ON "rental_bookings" ("rental_start_time", "rental_end_time");

-- Concurrency-safe Exclusion Constraint preventing overlapping bookings for the same exclusive rental asset
ALTER TABLE "rental_bookings" ADD CONSTRAINT "ex_rental_bookings_no_overlap"
EXCLUDE USING gist (
    "asset_id" WITH =,
    tstzrange("rental_start_time", "rental_end_time", '[)') WITH &&
)
WHERE ("booking_status" IN ('RESERVED', 'HANDED_OVER') AND "asset_id" IS NOT NULL);

CREATE TABLE "rental_inspections" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "rental_booking_id" UUID NOT NULL,
    "asset_id" UUID,
    "inspection_type" VARCHAR(30) NOT NULL,
    "inspector_user_id" UUID NOT NULL,
    "checklist_json" JSONB NOT NULL DEFAULT '{}',
    "fuel_or_battery_level" NUMERIC(5, 2),
    "has_damage_reported" BOOLEAN NOT NULL DEFAULT false,
    "damage_description" TEXT,
    "photo_media_ids" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_rental_inspections" PRIMARY KEY ("id"),
    CONSTRAINT "fk_ri_rental_booking" FOREIGN KEY ("rental_booking_id") REFERENCES "rental_bookings" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_ri_asset" FOREIGN KEY ("asset_id") REFERENCES "rental_assets" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_ri_inspector" FOREIGN KEY ("inspector_user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_ri_type" CHECK ("inspection_type" IN ('PRE_HANDOVER', 'POST_RETURN'))
);

CREATE INDEX "idx_ri_booking" ON "rental_inspections" ("rental_booking_id");
CREATE INDEX "idx_ri_type" ON "rental_inspections" ("inspection_type");

CREATE TABLE "rental_deposits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "rental_booking_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "held_amount" NUMERIC(12, 2) NOT NULL,
    "deducted_amount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    "refunded_amount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "deposit_status" VARCHAR(30) NOT NULL DEFAULT 'HELD',
    "refunded_at" TIMESTAMPTZ(6),
    "ledger_entry_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_rental_deposits" PRIMARY KEY ("id"),
    CONSTRAINT "uq_rental_deposits_booking_id" UNIQUE ("rental_booking_id"),
    CONSTRAINT "fk_rd_rental_booking" FOREIGN KEY ("rental_booking_id") REFERENCES "rental_bookings" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_rd_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_rd_ledger_entry" FOREIGN KEY ("ledger_entry_id") REFERENCES "vendor_ledger_entries" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_rd_status" CHECK ("deposit_status" IN ('HELD', 'PARTIALLY_REFUNDED', 'FULLY_REFUNDED', 'FORFEITED'))
);

CREATE INDEX "idx_rd_vendor_status" ON "rental_deposits" ("vendor_id", "deposit_status");

-- -------------------------------------------------------------------------
-- 4. VENDOR SUBSCRIPTIONS & ENTITLEMENTS
-- -------------------------------------------------------------------------

CREATE TABLE "subscription_plans" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "plan_code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "billing_interval" VARCHAR(20) NOT NULL,
    "price" NUMERIC(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "max_listings" INTEGER NOT NULL DEFAULT 50,
    "max_branches" INTEGER NOT NULL DEFAULT 1,
    "commission_discount_rate" NUMERIC(5, 4) NOT NULL DEFAULT 0.0000,
    "features_json" JSONB NOT NULL DEFAULT '{}',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_subscription_plans" PRIMARY KEY ("id"),
    CONSTRAINT "uq_subscription_plans_code" UNIQUE ("plan_code"),
    CONSTRAINT "chk_sp_interval" CHECK ("billing_interval" IN ('MONTHLY', 'QUARTERLY', 'ANNUAL'))
);

CREATE INDEX "idx_sp_active" ON "subscription_plans" ("is_active");

CREATE TABLE "vendor_subscriptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
    "current_period_start" TIMESTAMPTZ(6) NOT NULL,
    "current_period_end" TIMESTAMPTZ(6) NOT NULL,
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "external_subscription_id" VARCHAR(100),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_vendor_subscriptions" PRIMARY KEY ("id"),
    CONSTRAINT "uq_vs_external_id" UNIQUE ("external_subscription_id"),
    CONSTRAINT "fk_vs_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_vs_plan" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_vs_status" CHECK ("status" IN ('TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED'))
);

CREATE INDEX "idx_vs_vendor_status" ON "vendor_subscriptions" ("vendor_id", "status");
CREATE INDEX "idx_vs_period_end" ON "vendor_subscriptions" ("current_period_end");

-- -------------------------------------------------------------------------
-- 5. VERIFIED LEADS & MONETIZATION
-- -------------------------------------------------------------------------

CREATE TABLE "verified_leads" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "lead_number" VARCHAR(50) NOT NULL,
    "vendor_id" UUID NOT NULL,
    "branch_id" UUID,
    "service_offering_id" UUID,
    "customer_id" UUID NOT NULL,
    "customer_name" VARCHAR(100) NOT NULL,
    "customer_phone" VARCHAR(20) NOT NULL,
    "customer_email" VARCHAR(255),
    "inquiry_details" TEXT NOT NULL,
    "preferred_date" TIMESTAMPTZ(6),
    "status" VARCHAR(30) NOT NULL DEFAULT 'NEW',
    "consent_given_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lead_source" VARCHAR(50) NOT NULL DEFAULT 'ORGANIC_SEARCH',
    "is_charged" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_verified_leads" PRIMARY KEY ("id"),
    CONSTRAINT "uq_verified_leads_number" UNIQUE ("lead_number"),
    CONSTRAINT "fk_vlead_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_vlead_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_vlead_service_offering" FOREIGN KEY ("service_offering_id") REFERENCES "service_offerings" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_vlead_customer" FOREIGN KEY ("customer_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_vlead_status" CHECK ("status" IN ('NEW', 'CONTACTED', 'QUOTED', 'WON', 'LOST', 'SPAM'))
);

CREATE INDEX "idx_vlead_vendor_status" ON "verified_leads" ("vendor_id", "status");
CREATE INDEX "idx_vlead_branch" ON "verified_leads" ("branch_id");
CREATE INDEX "idx_vlead_customer" ON "verified_leads" ("customer_id");

CREATE TABLE "lead_charge_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "lead_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "charge_amount" NUMERIC(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "charge_status" VARCHAR(30) NOT NULL DEFAULT 'CHARGED',
    "ledger_entry_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_lead_charge_events" PRIMARY KEY ("id"),
    CONSTRAINT "uq_lce_lead_id" UNIQUE ("lead_id"),
    CONSTRAINT "fk_lce_lead" FOREIGN KEY ("lead_id") REFERENCES "verified_leads" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_lce_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_lce_ledger_entry" FOREIGN KEY ("ledger_entry_id") REFERENCES "vendor_ledger_entries" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_lce_status" CHECK ("charge_status" IN ('CHARGED', 'DISPUTED', 'REFUNDED', 'WAIVED'))
);

CREATE INDEX "idx_lce_vendor" ON "lead_charge_events" ("vendor_id");

-- -------------------------------------------------------------------------
-- 6. ADVERTISING & CAMPAIGNS
-- -------------------------------------------------------------------------

CREATE TABLE "ad_campaigns" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "campaign_number" VARCHAR(50) NOT NULL,
    "vendor_id" UUID NOT NULL,
    "campaign_name" VARCHAR(150) NOT NULL,
    "campaign_type" VARCHAR(30) NOT NULL DEFAULT 'SPONSORED_LISTING',
    "listing_id" UUID,
    "target_branch_id" UUID,
    "target_category_id" UUID,
    "daily_budget" NUMERIC(12, 2) NOT NULL,
    "total_budget" NUMERIC(12, 2) NOT NULL,
    "spent_amount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    "start_date" TIMESTAMPTZ(6) NOT NULL,
    "end_date" TIMESTAMPTZ(6) NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_ad_campaigns" PRIMARY KEY ("id"),
    CONSTRAINT "uq_ad_campaigns_number" UNIQUE ("campaign_number"),
    CONSTRAINT "fk_ac_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_ac_listing" FOREIGN KEY ("listing_id") REFERENCES "vendor_listings" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_ac_target_branch" FOREIGN KEY ("target_branch_id") REFERENCES "vendor_branches" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_ac_target_category" FOREIGN KEY ("target_category_id") REFERENCES "categories" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_ac_type" CHECK ("campaign_type" IN ('SPONSORED_LISTING', 'BANNER_AD', 'FEATURED_BRANCH')),
    CONSTRAINT "chk_ac_status" CHECK ("status" IN ('DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'COMPLETED', 'BUDGET_EXHAUSTED'))
);

CREATE INDEX "idx_ac_vendor_status" ON "ad_campaigns" ("vendor_id", "status");
CREATE INDEX "idx_ac_type_status" ON "ad_campaigns" ("campaign_type", "status");
CREATE INDEX "idx_ac_dates" ON "ad_campaigns" ("start_date", "end_date");

CREATE TABLE "ad_spend_ledger" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "campaign_id" UUID NOT NULL,
    "event_date" DATE NOT NULL,
    "impressions_count" INTEGER NOT NULL DEFAULT 0,
    "clicks_count" INTEGER NOT NULL DEFAULT 0,
    "conversions_count" INTEGER NOT NULL DEFAULT 0,
    "spend_amount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "ledger_entry_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_ad_spend_ledger" PRIMARY KEY ("id"),
    CONSTRAINT "uq_asl_campaign_date" UNIQUE ("campaign_id", "event_date"),
    CONSTRAINT "fk_asl_campaign" FOREIGN KEY ("campaign_id") REFERENCES "ad_campaigns" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_asl_ledger_entry" FOREIGN KEY ("ledger_entry_id") REFERENCES "vendor_ledger_entries" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "idx_asl_campaign" ON "ad_spend_ledger" ("campaign_id");

-- -------------------------------------------------------------------------
-- 7. CROSS-TENANT INTEGRITY TRIGGERS
-- -------------------------------------------------------------------------

-- A. Service Bookings: Branch must belong to booking vendor
CREATE OR REPLACE FUNCTION fn_check_service_booking_branch_tenant()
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
        RAISE EXCEPTION 'Cross-tenant violation: service booking vendor (%) does not match branch vendor (%)', 
            NEW.vendor_id, v_branch_vendor_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_service_booking_branch_tenant ON service_bookings;
CREATE TRIGGER trg_check_service_booking_branch_tenant
    BEFORE INSERT OR UPDATE OF vendor_id, branch_id
    ON service_bookings
    FOR EACH ROW
    EXECUTE FUNCTION fn_check_service_booking_branch_tenant();

-- B. Rental Bookings: Branch must belong to booking vendor
CREATE OR REPLACE FUNCTION fn_check_rental_booking_branch_tenant()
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
        RAISE EXCEPTION 'Cross-tenant violation: rental booking vendor (%) does not match branch vendor (%)', 
            NEW.vendor_id, v_branch_vendor_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_rental_booking_branch_tenant ON rental_bookings;
CREATE TRIGGER trg_check_rental_booking_branch_tenant
    BEFORE INSERT OR UPDATE OF vendor_id, branch_id
    ON rental_bookings
    FOR EACH ROW
    EXECUTE FUNCTION fn_check_rental_booking_branch_tenant();

-- C. Rental Assets: Branch must belong to rental offering vendor
CREATE OR REPLACE FUNCTION fn_check_rental_asset_branch_tenant()
RETURNS TRIGGER AS $$
DECLARE
    v_offering_vendor_id UUID;
    v_branch_vendor_id UUID;
BEGIN
    SELECT vl.vendor_id INTO v_offering_vendor_id
    FROM rental_offerings ro
    JOIN vendor_listings vl ON ro.listing_id = vl.id
    WHERE ro.id = NEW.rental_offering_id;

    SELECT vendor_id INTO v_branch_vendor_id
    FROM vendor_branches
    WHERE id = NEW.branch_id;

    IF v_offering_vendor_id IS NULL THEN
        RAISE EXCEPTION 'Rental offering % does not exist', NEW.rental_offering_id;
    END IF;

    IF v_branch_vendor_id IS NULL THEN
        RAISE EXCEPTION 'Target branch % does not exist', NEW.branch_id;
    END IF;

    IF v_offering_vendor_id <> v_branch_vendor_id THEN
        RAISE EXCEPTION 'Cross-tenant violation: rental offering vendor (%) does not match branch vendor (%)', 
            v_offering_vendor_id, v_branch_vendor_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_rental_asset_branch_tenant ON rental_assets;
CREATE TRIGGER trg_check_rental_asset_branch_tenant
    BEFORE INSERT OR UPDATE OF rental_offering_id, branch_id
    ON rental_assets
    FOR EACH ROW
    EXECUTE FUNCTION fn_check_rental_asset_branch_tenant();

-- D. Service Slots: Branch must belong to service offering vendor
CREATE OR REPLACE FUNCTION fn_check_service_slot_branch_tenant()
RETURNS TRIGGER AS $$
DECLARE
    v_offering_vendor_id UUID;
    v_branch_vendor_id UUID;
BEGIN
    SELECT vl.vendor_id INTO v_offering_vendor_id
    FROM service_offerings so
    JOIN vendor_listings vl ON so.listing_id = vl.id
    WHERE so.id = NEW.service_offering_id;

    SELECT vendor_id INTO v_branch_vendor_id
    FROM vendor_branches
    WHERE id = NEW.branch_id;

    IF v_offering_vendor_id IS NULL THEN
        RAISE EXCEPTION 'Service offering % does not exist', NEW.service_offering_id;
    END IF;

    IF v_branch_vendor_id IS NULL THEN
        RAISE EXCEPTION 'Target branch % does not exist', NEW.branch_id;
    END IF;

    IF v_offering_vendor_id <> v_branch_vendor_id THEN
        RAISE EXCEPTION 'Cross-tenant violation: service offering vendor (%) does not match branch vendor (%)', 
            v_offering_vendor_id, v_branch_vendor_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_service_slot_branch_tenant ON service_availability_slots;
CREATE TRIGGER trg_check_service_slot_branch_tenant
    BEFORE INSERT OR UPDATE OF service_offering_id, branch_id
    ON service_availability_slots
    FOR EACH ROW
    EXECUTE FUNCTION fn_check_service_slot_branch_tenant();

-- E. Verified Leads: Branch must belong to lead vendor
CREATE OR REPLACE FUNCTION fn_check_verified_lead_branch_tenant()
RETURNS TRIGGER AS $$
DECLARE
    v_branch_vendor_id UUID;
BEGIN
    IF NEW.branch_id IS NOT NULL THEN
        SELECT vendor_id INTO v_branch_vendor_id
        FROM vendor_branches
        WHERE id = NEW.branch_id;

        IF v_branch_vendor_id IS NULL THEN
            RAISE EXCEPTION 'Target branch % does not exist', NEW.branch_id;
        END IF;

        IF v_branch_vendor_id <> NEW.vendor_id THEN
            RAISE EXCEPTION 'Cross-tenant violation: verified lead vendor (%) does not match branch vendor (%)', 
                NEW.vendor_id, v_branch_vendor_id;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_verified_lead_branch_tenant ON verified_leads;
CREATE TRIGGER trg_check_verified_lead_branch_tenant
    BEFORE INSERT OR UPDATE OF vendor_id, branch_id
    ON verified_leads
    FOR EACH ROW
    EXECUTE FUNCTION fn_check_verified_lead_branch_tenant();

-- F. Ad Campaigns: Target branch must belong to campaign vendor
CREATE OR REPLACE FUNCTION fn_check_ad_campaign_branch_tenant()
RETURNS TRIGGER AS $$
DECLARE
    v_branch_vendor_id UUID;
BEGIN
    IF NEW.target_branch_id IS NOT NULL THEN
        SELECT vendor_id INTO v_branch_vendor_id
        FROM vendor_branches
        WHERE id = NEW.target_branch_id;

        IF v_branch_vendor_id IS NULL THEN
            RAISE EXCEPTION 'Target branch % does not exist', NEW.target_branch_id;
        END IF;

        IF v_branch_vendor_id <> NEW.vendor_id THEN
            RAISE EXCEPTION 'Cross-tenant violation: ad campaign vendor (%) does not match target branch vendor (%)', 
                NEW.vendor_id, v_branch_vendor_id;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_ad_campaign_branch_tenant ON ad_campaigns;
CREATE TRIGGER trg_check_ad_campaign_branch_tenant
    BEFORE INSERT OR UPDATE OF vendor_id, target_branch_id
    ON ad_campaigns
    FOR EACH ROW
    EXECUTE FUNCTION fn_check_ad_campaign_branch_tenant();

-- -------------------------------------------------------------------------
-- 8. FINANCIAL ESCROW, BUDGET & TIME RANGE CHECK CONSTRAINTS
-- -------------------------------------------------------------------------

ALTER TABLE "service_bookings"
    ADD CONSTRAINT "chk_sb_time_and_price"
    CHECK ("scheduled_end_time" > "scheduled_start_time" AND "agreed_price" >= 0.00);

ALTER TABLE "rental_bookings"
    ADD CONSTRAINT "chk_rb_time_and_amounts"
    CHECK ("rental_end_time" > "rental_start_time" AND "rental_charge_amount" >= 0.00 AND "deposit_required_amount" >= 0.00 AND "late_fee_amount" >= 0.00 AND "damage_claim_amount" >= 0.00);

ALTER TABLE "rental_deposits"
    ADD CONSTRAINT "chk_rd_escrow_amounts"
    CHECK ("held_amount" >= 0.00 AND "deducted_amount" >= 0.00 AND "refunded_amount" >= 0.00 AND ("deducted_amount" + "refunded_amount") <= "held_amount");

ALTER TABLE "subscription_plans"
    ADD CONSTRAINT "chk_sp_price_and_discount"
    CHECK ("price" >= 0.00 AND "commission_discount_rate" >= 0.0000 AND "commission_discount_rate" <= 1.0000);

ALTER TABLE "lead_charge_events"
    ADD CONSTRAINT "chk_lce_charge_amount"
    CHECK ("charge_amount" >= 0.00);

ALTER TABLE "ad_campaigns"
    ADD CONSTRAINT "chk_ac_budgets_and_dates"
    CHECK ("daily_budget" > 0.00 AND "total_budget" >= "daily_budget" AND "spent_amount" >= 0.00 AND "end_date" >= "start_date");

ALTER TABLE "ad_spend_ledger"
    ADD CONSTRAINT "chk_asl_metrics_and_spend"
    CHECK ("impressions_count" >= 0 AND "clicks_count" >= 0 AND "conversions_count" >= 0 AND "spend_amount" >= 0.00);

-- -------------------------------------------------------------------------
-- 9. ROW LEVEL SECURITY (RLS) ENABLEMENT (100% COVERAGE)
-- -------------------------------------------------------------------------

ALTER TABLE "restaurant_menus" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "restaurant_menu_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "menu_item_modifiers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "modifier_options" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "service_offerings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "service_availability_slots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "service_bookings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "service_quotations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "quotation_line_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rental_offerings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rental_assets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rental_bookings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rental_inspections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rental_deposits" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vendor_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "verified_leads" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "lead_charge_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ad_campaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ad_spend_ledger" ENABLE ROW LEVEL SECURITY;

