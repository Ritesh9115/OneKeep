-- =========================================================================
-- ONE KEEP — Initial Production Database Migration (Part 1 Foundation)
-- Database: PostgreSQL (AWS RDS target) with PostGIS extension
-- =========================================================================

-- Enable core extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "postgis";

-- -------------------------------------------------------------------------
-- DOMAIN 1: IDENTITY, AUTHENTICATION & USERS
-- -------------------------------------------------------------------------

CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "phone_number" VARCHAR(20),
    "phone_verified_at" TIMESTAMPTZ(6),
    "email" VARCHAR(255),
    "email_verified_at" TIMESTAMPTZ(6),
    "display_name" VARCHAR(100),
    "avatar_media_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_suspended" BOOLEAN NOT NULL DEFAULT false,
    "suspension_reason" TEXT,
    "last_login_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_users" PRIMARY KEY ("id"),
    CONSTRAINT "uq_users_phone_number" UNIQUE ("phone_number"),
    CONSTRAINT "uq_users_email" UNIQUE ("email")
);

CREATE INDEX "idx_users_is_active" ON "users" ("is_active");
CREATE INDEX "idx_users_is_suspended" ON "users" ("is_suspended");

CREATE TABLE "auth_identities" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "provider" VARCHAR(30) NOT NULL,
    "provider_subject" VARCHAR(255) NOT NULL,
    "provider_email" VARCHAR(255),
    "last_authenticated_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_auth_identities" PRIMARY KEY ("id"),
    CONSTRAINT "uq_auth_identities_provider_subject" UNIQUE ("provider", "provider_subject"),
    CONSTRAINT "fk_auth_identities_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "idx_auth_identities_user_id" ON "auth_identities" ("user_id");

CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "refresh_token_hash" VARCHAR(64) NOT NULL,
    "device_fingerprint" VARCHAR(255),
    "user_agent" TEXT,
    "ip_address" VARCHAR(45),
    "is_revoked" BOOLEAN NOT NULL DEFAULT false,
    "revoked_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_auth_sessions" PRIMARY KEY ("id"),
    CONSTRAINT "uq_auth_sessions_refresh_token_hash" UNIQUE ("refresh_token_hash"),
    CONSTRAINT "fk_auth_sessions_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "idx_auth_sessions_user_id" ON "auth_sessions" ("user_id");
CREATE INDEX "idx_auth_sessions_is_revoked_expires" ON "auth_sessions" ("is_revoked", "expires_at");

CREATE TABLE "otp_challenges" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "phone_number" VARCHAR(20) NOT NULL,
    "otp_code_hash" VARCHAR(255) NOT NULL,
    "purpose" VARCHAR(30) NOT NULL,
    "attempt_count" INT NOT NULL DEFAULT 0,
    "max_attempts" INT NOT NULL DEFAULT 5,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "ip_address" VARCHAR(45),
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_otp_challenges" PRIMARY KEY ("id"),
    CONSTRAINT "chk_otp_attempt_count" CHECK ("attempt_count" <= "max_attempts")
);

CREATE INDEX "idx_otp_challenges_lookup" ON "otp_challenges" ("phone_number", "purpose", "expires_at");
CREATE INDEX "idx_otp_challenges_consumed_at" ON "otp_challenges" ("consumed_at");

CREATE TABLE "user_addresses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "address_label" VARCHAR(50) NOT NULL DEFAULT 'Home',
    "recipient_name" VARCHAR(100) NOT NULL,
    "recipient_phone" VARCHAR(20) NOT NULL,
    "address_line1" VARCHAR(255) NOT NULL,
    "address_line2" VARCHAR(255),
    "landmark" VARCHAR(150),
    "city" VARCHAR(100) NOT NULL,
    "state" VARCHAR(100) NOT NULL,
    "postal_code" VARCHAR(20) NOT NULL,
    "country_code" CHAR(2) NOT NULL DEFAULT 'IN',
    "latitude" DECIMAL(10, 7),
    "longitude" DECIMAL(10, 7),
    "is_default_delivery" BOOLEAN NOT NULL DEFAULT false,
    "is_default_billing" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_user_addresses" PRIMARY KEY ("id"),
    CONSTRAINT "fk_user_addresses_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chk_user_addresses_lat" CHECK ("latitude" IS NULL OR ("latitude" BETWEEN -90.0000000 AND 90.0000000)),
    CONSTRAINT "chk_user_addresses_lon" CHECK ("longitude" IS NULL OR ("longitude" BETWEEN -180.0000000 AND 180.0000000))
);

CREATE INDEX "idx_user_addresses_user_default" ON "user_addresses" ("user_id", "is_default_delivery");
CREATE UNIQUE INDEX "uq_user_addresses_default_delivery" ON "user_addresses" ("user_id") WHERE "is_default_delivery" = true AND "is_active" = true;
CREATE UNIQUE INDEX "uq_user_addresses_default_billing" ON "user_addresses" ("user_id") WHERE "is_default_billing" = true AND "is_active" = true;
CREATE INDEX "idx_user_addresses_postal_code" ON "user_addresses" ("postal_code");
CREATE INDEX "idx_user_addresses_city" ON "user_addresses" ("city");

CREATE TABLE "user_profiles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "preferred_language" VARCHAR(10) NOT NULL DEFAULT 'en',
    "marketing_opt_in" BOOLEAN NOT NULL DEFAULT false,
    "notification_email" BOOLEAN NOT NULL DEFAULT true,
    "notification_sms" BOOLEAN NOT NULL DEFAULT true,
    "notification_push" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_user_profiles" PRIMARY KEY ("id"),
    CONSTRAINT "uq_user_profiles_user_id" UNIQUE ("user_id"),
    CONSTRAINT "fk_user_profiles_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- -------------------------------------------------------------------------
-- DOMAIN 2: RBAC (PLATFORM & VENDOR ROLES / PERMISSIONS)
-- -------------------------------------------------------------------------

CREATE TABLE "permissions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "permission_key" VARCHAR(100) NOT NULL,
    "scope_type" VARCHAR(20) NOT NULL,
    "module" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_permissions" PRIMARY KEY ("id"),
    CONSTRAINT "uq_permissions_key" UNIQUE ("permission_key"),
    CONSTRAINT "chk_permissions_scope" CHECK ("scope_type" IN ('PLATFORM', 'VENDOR', 'BRANCH'))
);

CREATE INDEX "idx_permissions_scope_type" ON "permissions" ("scope_type");
CREATE INDEX "idx_permissions_module" ON "permissions" ("module");

CREATE TABLE "platform_roles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "role_code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "is_system_role" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_platform_roles" PRIMARY KEY ("id"),
    CONSTRAINT "uq_platform_roles_code" UNIQUE ("role_code")
);

CREATE TABLE "platform_role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_platform_role_permissions" PRIMARY KEY ("role_id", "permission_id"),
    CONSTRAINT "fk_prp_role" FOREIGN KEY ("role_id") REFERENCES "platform_roles" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_prp_permission" FOREIGN KEY ("permission_id") REFERENCES "permissions" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "user_platform_roles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "district_jurisdiction_code" VARCHAR(50),
    "granted_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_user_platform_roles" PRIMARY KEY ("id"),
    CONSTRAINT "uq_user_platform_roles" UNIQUE ("user_id", "role_id", "district_jurisdiction_code"),
    CONSTRAINT "fk_upr_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_upr_role" FOREIGN KEY ("role_id") REFERENCES "platform_roles" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_upr_granted_by" FOREIGN KEY ("granted_by_user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "idx_upr_role_id" ON "user_platform_roles" ("role_id");
CREATE UNIQUE INDEX "uq_user_platform_roles_global" ON "user_platform_roles" ("user_id", "role_id") WHERE "district_jurisdiction_code" IS NULL;

-- -------------------------------------------------------------------------
-- DOMAIN 3: VENDORS & BRANCHES (GEOLOCATION)
-- -------------------------------------------------------------------------

CREATE TABLE "vendors" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "legal_name" VARCHAR(200) NOT NULL,
    "trade_name" VARCHAR(200) NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "business_type" VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
    "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    "tax_identifier" VARCHAR(50),
    "primary_contact_name" VARCHAR(100) NOT NULL,
    "primary_contact_email" VARCHAR(255) NOT NULL,
    "primary_contact_phone" VARCHAR(20) NOT NULL,
    "logo_media_id" UUID,
    "banner_media_id" UUID,
    "commission_rate_override" DECIMAL(5, 2),
    "is_verified" BOOLEAN NOT NULL DEFAULT false,
    "verified_at" TIMESTAMPTZ(6),
    "verified_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_vendors" PRIMARY KEY ("id"),
    CONSTRAINT "uq_vendors_slug" UNIQUE ("slug"),
    CONSTRAINT "fk_vendors_verified_by" FOREIGN KEY ("verified_by_user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_vendors_business_type" CHECK ("business_type" IN ('RETAIL', 'GROCERY', 'RESTAURANT', 'SERVICES', 'RENTALS', 'HYBRID')),
    CONSTRAINT "chk_vendors_status" CHECK ("status" IN ('DRAFT', 'PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'TERMINATED')),
    CONSTRAINT "chk_vendors_commission" CHECK ("commission_rate_override" IS NULL OR ("commission_rate_override" BETWEEN 0 AND 100))
);

CREATE INDEX "idx_vendors_status" ON "vendors" ("status");
CREATE INDEX "idx_vendors_business_type" ON "vendors" ("business_type");
CREATE INDEX "idx_vendors_phone" ON "vendors" ("primary_contact_phone");

CREATE TABLE "vendor_roles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_id" UUID,
    "role_code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "is_owner_role" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_vendor_roles" PRIMARY KEY ("id"),
    CONSTRAINT "uq_vendor_roles_code" UNIQUE ("vendor_id", "role_code"),
    CONSTRAINT "fk_vendor_roles_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "idx_vendor_roles_vendor_id" ON "vendor_roles" ("vendor_id");
CREATE UNIQUE INDEX "uq_vendor_roles_global_code" ON "vendor_roles" ("role_code") WHERE "vendor_id" IS NULL;

CREATE TABLE "vendor_role_permissions" (
    "vendor_role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_vendor_role_permissions" PRIMARY KEY ("vendor_role_id", "permission_id"),
    CONSTRAINT "fk_vrp_role" FOREIGN KEY ("vendor_role_id") REFERENCES "vendor_roles" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_vrp_permission" FOREIGN KEY ("permission_id") REFERENCES "permissions" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "vendor_branches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_id" UUID NOT NULL,
    "branch_code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(150) NOT NULL,
    "phone_number" VARCHAR(20) NOT NULL,
    "email" VARCHAR(255),
    "address_line1" VARCHAR(255) NOT NULL,
    "address_line2" VARCHAR(255),
    "landmark" VARCHAR(150),
    "city" VARCHAR(100) NOT NULL,
    "state" VARCHAR(100) NOT NULL,
    "postal_code" VARCHAR(20) NOT NULL,
    "country_code" CHAR(2) NOT NULL DEFAULT 'IN',
    "latitude" DECIMAL(10, 7) NOT NULL,
    "longitude" DECIMAL(10, 7) NOT NULL,
    "location_geog" geography(Point, 4326),
    "is_pickup_enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_delivery_enabled" BOOLEAN NOT NULL DEFAULT true,
    "delivery_radius_km" DECIMAL(6, 2) NOT NULL DEFAULT 10.00,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_temporarily_closed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_vendor_branches" PRIMARY KEY ("id"),
    CONSTRAINT "uq_vendor_branches_slug" UNIQUE ("slug"),
    CONSTRAINT "uq_vendor_branches_code" UNIQUE ("vendor_id", "branch_code"),
    CONSTRAINT "fk_vendor_branches_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chk_vendor_branches_lat" CHECK ("latitude" BETWEEN -90.0000000 AND 90.0000000),
    CONSTRAINT "chk_vendor_branches_lon" CHECK ("longitude" BETWEEN -180.0000000 AND 180.0000000),
    CONSTRAINT "chk_vendor_branches_radius" CHECK ("delivery_radius_km" > 0)
);

CREATE INDEX "idx_vendor_branches_vendor_active" ON "vendor_branches" ("vendor_id", "is_active");
CREATE INDEX "idx_vendor_branches_city" ON "vendor_branches" ("city");
CREATE INDEX "idx_vendor_branches_coords" ON "vendor_branches" ("latitude", "longitude");
CREATE INDEX "idx_vendor_branches_location_geog" ON "vendor_branches" USING GIST ("location_geog");

-- Automatic PostGIS geography synchronization trigger
CREATE OR REPLACE FUNCTION fn_sync_branch_location_geog()
RETURNS TRIGGER AS $$
BEGIN
    NEW.location_geog := ST_SetSRID(ST_MakePoint(NEW.longitude, NEW.latitude), 4326)::geography;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_sync_vendor_branch_location_geog
BEFORE INSERT OR UPDATE OF "latitude", "longitude" ON "vendor_branches"
FOR EACH ROW EXECUTE FUNCTION fn_sync_branch_location_geog();

CREATE TABLE "branch_operating_hours" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "day_of_week" SMALLINT NOT NULL,
    "open_time" TIME(6) NOT NULL,
    "close_time" TIME(6) NOT NULL,
    "is_closed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_branch_operating_hours" PRIMARY KEY ("id"),
    CONSTRAINT "uq_branch_hours" UNIQUE ("branch_id", "day_of_week", "open_time"),
    CONSTRAINT "fk_boh_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chk_boh_day_of_week" CHECK ("day_of_week" BETWEEN 0 AND 6),
    CONSTRAINT "chk_boh_times" CHECK ("close_time" > "open_time")
);

CREATE INDEX "idx_boh_branch_day" ON "branch_operating_hours" ("branch_id", "day_of_week");

CREATE TABLE "branch_temporary_closures" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "start_time" TIMESTAMPTZ(6) NOT NULL,
    "end_time" TIMESTAMPTZ(6) NOT NULL,
    "reason" VARCHAR(255) NOT NULL,
    "closure_type" VARCHAR(50) NOT NULL DEFAULT 'MAINTENANCE',
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_branch_temporary_closures" PRIMARY KEY ("id"),
    CONSTRAINT "fk_btc_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_btc_created_by" FOREIGN KEY ("created_by_user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_btc_window" CHECK ("end_time" > "start_time"),
    CONSTRAINT "chk_btc_type" CHECK ("closure_type" IN ('MAINTENANCE', 'EMERGENCY', 'HOLIDAY', 'WEATHER', 'STAFF_SHORTAGE'))
);

CREATE INDEX "idx_btc_window" ON "branch_temporary_closures" ("branch_id", "start_time", "end_time");

CREATE TABLE "vendor_memberships" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "vendor_role_id" UUID NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'INVITED',
    "is_all_branches" BOOLEAN NOT NULL DEFAULT false,
    "invited_by_user_id" UUID,
    "joined_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_vendor_memberships" PRIMARY KEY ("id"),
    CONSTRAINT "uq_vendor_memberships" UNIQUE ("user_id", "vendor_id"),
    CONSTRAINT "fk_vm_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_vm_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_vm_role" FOREIGN KEY ("vendor_role_id") REFERENCES "vendor_roles" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_vm_invited_by" FOREIGN KEY ("invited_by_user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_vm_status" CHECK ("status" IN ('INVITED', 'ACTIVE', 'SUSPENDED', 'TERMINATED'))
);

CREATE INDEX "idx_vm_vendor_status" ON "vendor_memberships" ("vendor_id", "status");
CREATE INDEX "idx_vm_role_id" ON "vendor_memberships" ("vendor_role_id");

CREATE TABLE "vendor_member_branch_scopes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "membership_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_vendor_member_branch_scopes" PRIMARY KEY ("id"),
    CONSTRAINT "uq_vmbs_scope" UNIQUE ("membership_id", "branch_id"),
    CONSTRAINT "fk_vmbs_membership" FOREIGN KEY ("membership_id") REFERENCES "vendor_memberships" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_vmbs_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "idx_vmbs_branch_id" ON "vendor_member_branch_scopes" ("branch_id");

-- Cross-Tenant Integrity Check: Prevent vendor membership from scoping to another vendor's branch
CREATE OR REPLACE FUNCTION fn_check_branch_scope_tenant()
RETURNS TRIGGER AS $$
DECLARE
    v_member_vendor_id UUID;
    v_branch_vendor_id UUID;
BEGIN
    SELECT "vendor_id" INTO v_member_vendor_id FROM "vendor_memberships" WHERE "id" = NEW."membership_id";
    SELECT "vendor_id" INTO v_branch_vendor_id FROM "vendor_branches" WHERE "id" = NEW."branch_id";
    
    IF v_member_vendor_id IS NULL OR v_branch_vendor_id IS NULL THEN
        RAISE EXCEPTION 'Membership or Branch not found for branch scope';
    END IF;

    IF v_member_vendor_id <> v_branch_vendor_id THEN
        RAISE EXCEPTION 'Cross-tenant violation: Branch % (vendor %) does not belong to member vendor %',
            NEW."branch_id", v_branch_vendor_id, v_member_vendor_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_check_branch_scope_tenant
BEFORE INSERT OR UPDATE ON "vendor_member_branch_scopes"
FOR EACH ROW
EXECUTE FUNCTION fn_check_branch_scope_tenant();

-- -------------------------------------------------------------------------
-- DOMAIN 4: CATEGORIES & CATALOGUE
-- -------------------------------------------------------------------------

CREATE TABLE "categories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "parent_id" UUID,
    "name" VARCHAR(100) NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "depth" SMALLINT NOT NULL DEFAULT 1,
    "display_order" INT NOT NULL DEFAULT 0,
    "vertical_type" VARCHAR(30) NOT NULL DEFAULT 'PRODUCT',
    "icon_media_id" UUID,
    "banner_media_id" UUID,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_categories" PRIMARY KEY ("id"),
    CONSTRAINT "uq_categories_slug" UNIQUE ("slug"),
    CONSTRAINT "fk_categories_parent" FOREIGN KEY ("parent_id") REFERENCES "categories" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_categories_depth" CHECK ("depth" BETWEEN 1 AND 3),
    CONSTRAINT "chk_categories_vertical" CHECK ("vertical_type" IN ('PRODUCT', 'GROCERY', 'RESTAURANT', 'SERVICE', 'RENTAL'))
);

CREATE INDEX "idx_categories_parent_order" ON "categories" ("parent_id", "display_order");
CREATE INDEX "idx_categories_depth" ON "categories" ("depth");
CREATE INDEX "idx_categories_vertical" ON "categories" ("vertical_type");
CREATE INDEX "idx_categories_enabled" ON "categories" ("is_enabled");

CREATE TABLE "category_attribute_definitions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "category_id" UUID NOT NULL,
    "attribute_key" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "attribute_type" VARCHAR(30) NOT NULL DEFAULT 'TEXT',
    "options_json" JSONB,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "is_filter_enabled" BOOLEAN NOT NULL DEFAULT true,
    "display_order" INT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_category_attribute_defs" PRIMARY KEY ("id"),
    CONSTRAINT "uq_category_attr_key" UNIQUE ("category_id", "attribute_key"),
    CONSTRAINT "fk_cad_category" FOREIGN KEY ("category_id") REFERENCES "categories" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chk_cad_type" CHECK ("attribute_type" IN ('TEXT', 'NUMBER', 'BOOLEAN', 'SELECT', 'MULTISELECT', 'DATE'))
);

CREATE INDEX "idx_cad_filter" ON "category_attribute_definitions" ("category_id", "is_filter_enabled");

CREATE TABLE "brands" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(160) NOT NULL,
    "logo_media_id" UUID,
    "is_verified" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_brands" PRIMARY KEY ("id"),
    CONSTRAINT "uq_brands_slug" UNIQUE ("slug")
);

CREATE INDEX "idx_brands_name" ON "brands" ("name");
CREATE INDEX "idx_brands_active" ON "brands" ("is_active");

CREATE TABLE "catalog_products" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "category_id" UUID NOT NULL,
    "brand_id" UUID,
    "canonical_title" VARCHAR(255) NOT NULL,
    "slug" VARCHAR(280) NOT NULL,
    "description" TEXT,
    "vertical_type" VARCHAR(30) NOT NULL DEFAULT 'PRODUCT',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_canonical_verified" BOOLEAN NOT NULL DEFAULT false,
    "primary_media_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_catalog_products" PRIMARY KEY ("id"),
    CONSTRAINT "uq_catalog_products_slug" UNIQUE ("slug"),
    CONSTRAINT "fk_cp_category" FOREIGN KEY ("category_id") REFERENCES "categories" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_cp_brand" FOREIGN KEY ("brand_id") REFERENCES "brands" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_cp_vertical" CHECK ("vertical_type" IN ('PRODUCT', 'GROCERY', 'RESTAURANT', 'SERVICE', 'RENTAL'))
);

CREATE INDEX "idx_cp_category" ON "catalog_products" ("category_id");
CREATE INDEX "idx_cp_brand" ON "catalog_products" ("brand_id");
CREATE INDEX "idx_cp_title" ON "catalog_products" ("canonical_title");
CREATE INDEX "idx_cp_active" ON "catalog_products" ("is_active");

CREATE TABLE "catalog_variants" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "catalog_product_id" UUID NOT NULL,
    "variant_name" VARCHAR(150) NOT NULL,
    "sku_canonical" VARCHAR(100),
    "attributes_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "primary_media_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_catalog_variants" PRIMARY KEY ("id"),
    CONSTRAINT "fk_cv_product" FOREIGN KEY ("catalog_product_id") REFERENCES "catalog_products" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "idx_cv_product" ON "catalog_variants" ("catalog_product_id");
CREATE INDEX "idx_cv_sku" ON "catalog_variants" ("sku_canonical");

CREATE TABLE "vendor_listings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_id" UUID NOT NULL,
    "catalog_product_id" UUID,
    "category_id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "slug" VARCHAR(280) NOT NULL,
    "description" TEXT,
    "listing_status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    "rejection_reason" TEXT,
    "is_available_online" BOOLEAN NOT NULL DEFAULT true,
    "is_available_pos" BOOLEAN NOT NULL DEFAULT true,
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_vendor_listings" PRIMARY KEY ("id"),
    CONSTRAINT "uq_vendor_listings_slug" UNIQUE ("vendor_id", "slug"),
    CONSTRAINT "fk_vl_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_vl_catalog_product" FOREIGN KEY ("catalog_product_id") REFERENCES "catalog_products" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_vl_category" FOREIGN KEY ("category_id") REFERENCES "categories" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_vl_status" CHECK ("listing_status" IN ('DRAFT', 'UNDER_REVIEW', 'PUBLISHED', 'ARCHIVED', 'REJECTED'))
);

CREATE INDEX "idx_vl_vendor_status" ON "vendor_listings" ("vendor_id", "listing_status");
CREATE INDEX "idx_vl_category" ON "vendor_listings" ("category_id");
CREATE INDEX "idx_vl_catalog_product" ON "vendor_listings" ("catalog_product_id");

CREATE TABLE "listing_variants" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "listing_id" UUID NOT NULL,
    "catalog_variant_id" UUID,
    "vendor_sku" VARCHAR(100) NOT NULL,
    "variant_title" VARCHAR(150) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "mrp" DECIMAL(12, 2) NOT NULL,
    "selling_price" DECIMAL(12, 2) NOT NULL,
    "cost_price" DECIMAL(12, 2),
    "quantity_unit" VARCHAR(20) NOT NULL DEFAULT 'UNIT',
    "is_weighted" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "attributes_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_listing_variants" PRIMARY KEY ("id"),
    CONSTRAINT "uq_listing_variants_sku" UNIQUE ("listing_id", "vendor_sku"),
    CONSTRAINT "fk_lv_listing" FOREIGN KEY ("listing_id") REFERENCES "vendor_listings" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_lv_catalog_variant" FOREIGN KEY ("catalog_variant_id") REFERENCES "catalog_variants" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_lv_mrp" CHECK ("mrp" > 0),
    CONSTRAINT "chk_lv_price" CHECK ("selling_price" > 0 AND "selling_price" <= "mrp"),
    CONSTRAINT "chk_lv_cost" CHECK ("cost_price" IS NULL OR "cost_price" >= 0),
    CONSTRAINT "chk_lv_currency" CHECK (length("currency") = 3),
    CONSTRAINT "chk_lv_unit" CHECK ("quantity_unit" IN ('UNIT', 'KG', 'GRAM', 'LITRE', 'ML', 'PIECE', 'PACK', 'HOUR', 'DAY'))
);

CREATE INDEX "idx_lv_catalog_variant" ON "listing_variants" ("catalog_variant_id");
CREATE INDEX "idx_lv_price" ON "listing_variants" ("selling_price");
CREATE INDEX "idx_lv_active" ON "listing_variants" ("is_active");

CREATE TABLE "product_identifiers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "catalog_variant_id" UUID,
    "listing_variant_id" UUID,
    "id_type" VARCHAR(30) NOT NULL,
    "id_value" VARCHAR(100) NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_product_identifiers" PRIMARY KEY ("id"),
    CONSTRAINT "fk_pi_catalog_variant" FOREIGN KEY ("catalog_variant_id") REFERENCES "catalog_variants" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_pi_listing_variant" FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chk_pi_type" CHECK ("id_type" IN ('EAN_13', 'UPC_A', 'GTIN_14', 'ISBN', 'SERIAL_NO', 'CUSTOM_SKU')),
    CONSTRAINT "chk_pi_exclusive_owner" CHECK (
        ("catalog_variant_id" IS NOT NULL AND "listing_variant_id" IS NULL) OR
        ("catalog_variant_id" IS NULL AND "listing_variant_id" IS NOT NULL)
    )
);

CREATE INDEX "idx_pi_catalog_variant" ON "product_identifiers" ("catalog_variant_id");
CREATE INDEX "idx_pi_listing_variant" ON "product_identifiers" ("listing_variant_id");
CREATE UNIQUE INDEX "uq_product_identifiers_global" ON "product_identifiers" ("id_type", "id_value") WHERE "id_type" IN ('EAN_13', 'UPC_A', 'GTIN_14', 'ISBN');
CREATE UNIQUE INDEX "uq_product_identifiers_listing_sku" ON "product_identifiers" ("listing_variant_id", "id_type", "id_value") WHERE "listing_variant_id" IS NOT NULL;

CREATE TABLE "listing_attribute_values" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "listing_id" UUID NOT NULL,
    "attribute_definition_id" UUID NOT NULL,
    "value_text" TEXT,
    "value_number" DECIMAL(14, 4),
    "value_boolean" BOOLEAN,
    "value_json" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_listing_attribute_values" PRIMARY KEY ("id"),
    CONSTRAINT "uq_listing_attr_val" UNIQUE ("listing_id", "attribute_definition_id"),
    CONSTRAINT "fk_lav_listing" FOREIGN KEY ("listing_id") REFERENCES "vendor_listings" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_lav_def" FOREIGN KEY ("attribute_definition_id") REFERENCES "category_attribute_definitions" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "idx_lav_definition" ON "listing_attribute_values" ("attribute_definition_id");

-- -------------------------------------------------------------------------
-- DOMAIN 5: MEDIA PIPELINE & DEDUPLICATION
-- -------------------------------------------------------------------------

CREATE TABLE "media_assets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_id" UUID,
    "uploaded_by_user_id" UUID,
    "s3_bucket" VARCHAR(100) NOT NULL,
    "s3_key" VARCHAR(500) NOT NULL,
    "original_file_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "file_size_bytes" BIGINT NOT NULL,
    "content_sha256" VARCHAR(64) NOT NULL,
    "perceptual_hash" VARCHAR(64),
    "width" INT,
    "height" INT,
    "moderation_status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    "moderation_notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_media_assets" PRIMARY KEY ("id"),
    CONSTRAINT "uq_media_assets_s3_key" UNIQUE ("s3_key"),
    CONSTRAINT "fk_ma_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_ma_uploaded_by" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_ma_file_size" CHECK ("file_size_bytes" > 0),
    CONSTRAINT "chk_ma_moderation" CHECK ("moderation_status" IN ('PENDING', 'APPROVED', 'FLAGGED', 'REJECTED'))
);

CREATE INDEX "idx_media_assets_sha256" ON "media_assets" ("content_sha256");
CREATE INDEX "idx_media_assets_vendor" ON "media_assets" ("vendor_id");
CREATE INDEX "idx_media_assets_moderation" ON "media_assets" ("moderation_status");

-- Backfill foreign keys for media assets on earlier tables
ALTER TABLE "users" ADD CONSTRAINT "fk_users_avatar_media" FOREIGN KEY ("avatar_media_id") REFERENCES "media_assets" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "vendors" ADD CONSTRAINT "fk_vendors_logo_media" FOREIGN KEY ("logo_media_id") REFERENCES "media_assets" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "vendors" ADD CONSTRAINT "fk_vendors_banner_media" FOREIGN KEY ("banner_media_id") REFERENCES "media_assets" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "categories" ADD CONSTRAINT "fk_categories_icon_media" FOREIGN KEY ("icon_media_id") REFERENCES "media_assets" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "categories" ADD CONSTRAINT "fk_categories_banner_media" FOREIGN KEY ("banner_media_id") REFERENCES "media_assets" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "brands" ADD CONSTRAINT "fk_brands_logo_media" FOREIGN KEY ("logo_media_id") REFERENCES "media_assets" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "catalog_products" ADD CONSTRAINT "fk_cp_primary_media" FOREIGN KEY ("primary_media_id") REFERENCES "media_assets" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "catalog_variants" ADD CONSTRAINT "fk_cv_primary_media" FOREIGN KEY ("primary_media_id") REFERENCES "media_assets" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "media_derivatives" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "media_asset_id" UUID NOT NULL,
    "variant_type" VARCHAR(50) NOT NULL,
    "s3_key" VARCHAR(500) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "width" INT NOT NULL,
    "height" INT NOT NULL,
    "file_size_bytes" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_media_derivatives" PRIMARY KEY ("id"),
    CONSTRAINT "uq_media_derivatives_key" UNIQUE ("s3_key"),
    CONSTRAINT "uq_media_derivatives_variant" UNIQUE ("media_asset_id", "variant_type"),
    CONSTRAINT "fk_md_asset" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chk_md_dimensions" CHECK ("width" > 0 AND "height" > 0 AND "file_size_bytes" > 0),
    CONSTRAINT "chk_md_type" CHECK ("variant_type" IN ('THUMBNAIL', 'MEDIUM', 'LARGE', 'WEBP', 'AVIF'))
);

CREATE TABLE "catalog_product_media" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "catalog_product_id" UUID NOT NULL,
    "media_asset_id" UUID NOT NULL,
    "display_order" INT NOT NULL DEFAULT 0,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_catalog_product_media" PRIMARY KEY ("id"),
    CONSTRAINT "uq_cpm_link" UNIQUE ("catalog_product_id", "media_asset_id"),
    CONSTRAINT "fk_cpm_product" FOREIGN KEY ("catalog_product_id") REFERENCES "catalog_products" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_cpm_media" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "idx_cpm_product_order" ON "catalog_product_media" ("catalog_product_id", "display_order");
CREATE INDEX "idx_cpm_media" ON "catalog_product_media" ("media_asset_id");

CREATE TABLE "listing_media" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "listing_id" UUID NOT NULL,
    "media_asset_id" UUID NOT NULL,
    "display_order" INT NOT NULL DEFAULT 0,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_listing_media" PRIMARY KEY ("id"),
    CONSTRAINT "uq_listing_media_link" UNIQUE ("listing_id", "media_asset_id"),
    CONSTRAINT "fk_lm_listing" FOREIGN KEY ("listing_id") REFERENCES "vendor_listings" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_lm_media" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "idx_lm_listing_order" ON "listing_media" ("listing_id", "display_order");
CREATE INDEX "idx_lm_media" ON "listing_media" ("media_asset_id");

-- -------------------------------------------------------------------------
-- DOMAIN 6: INVENTORY, STOCK BALANCES, MOVEMENTS & RESERVATIONS
-- -------------------------------------------------------------------------

CREATE TABLE "inventory_balances" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "listing_variant_id" UUID NOT NULL,
    "on_hand_qty" DECIMAL(12, 3) NOT NULL DEFAULT 0.000,
    "reserved_qty" DECIMAL(12, 3) NOT NULL DEFAULT 0.000,
    "reorder_threshold_qty" DECIMAL(12, 3) NOT NULL DEFAULT 0.000,
    "last_movement_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_inventory_balances" PRIMARY KEY ("id"),
    CONSTRAINT "uq_inventory_balance_branch_sku" UNIQUE ("branch_id", "listing_variant_id"),
    CONSTRAINT "fk_ib_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_ib_sku" FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_ib_on_hand" CHECK ("on_hand_qty" >= 0),
    CONSTRAINT "chk_ib_reserved" CHECK ("reserved_qty" >= 0),
    CONSTRAINT "chk_ib_balance" CHECK ("on_hand_qty" >= "reserved_qty")
);

CREATE INDEX "idx_ib_sku" ON "inventory_balances" ("listing_variant_id");

CREATE TABLE "inventory_movements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "listing_variant_id" UUID NOT NULL,
    "movement_type" VARCHAR(40) NOT NULL,
    "quantity_delta" DECIMAL(12, 3) NOT NULL,
    "balance_after_on_hand" DECIMAL(12, 3) NOT NULL,
    "balance_after_reserved" DECIMAL(12, 3) NOT NULL,
    "unit_cost_price" DECIMAL(12, 2),
    "reference_document_type" VARCHAR(50),
    "reference_document_id" VARCHAR(100),
    "reason" TEXT,
    "performed_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_inventory_movements" PRIMARY KEY ("id"),
    CONSTRAINT "fk_im_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_im_sku" FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_im_performed_by" FOREIGN KEY ("performed_by_user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_im_delta" CHECK (
        ("movement_type" IN ('RESERVATION_HOLD', 'RESERVATION_RELEASE_EXPIRED', 'RESERVATION_RELEASE_CANCELLED') AND "quantity_delta" = 0) OR
        ("movement_type" NOT IN ('RESERVATION_HOLD', 'RESERVATION_RELEASE_EXPIRED', 'RESERVATION_RELEASE_CANCELLED') AND "quantity_delta" != 0)
    ),
    CONSTRAINT "chk_im_on_hand" CHECK ("balance_after_on_hand" >= 0),
    CONSTRAINT "chk_im_reserved" CHECK ("balance_after_reserved" >= 0),
    CONSTRAINT "chk_im_type" CHECK ("movement_type" IN (
        'OPENING_BALANCE', 'PURCHASE_RECEIPT', 'ONLINE_SALE_CONSUME', 
        'OFFLINE_POS_SALE', 'CUSTOMER_RETURN', 'TRANSFER_IN', 
        'TRANSFER_OUT', 'MANUAL_ADJUSTMENT', 'DAMAGE_WRITE_OFF', 'EXPIRY_DISPOSAL',
        'RESERVATION_HOLD', 'RESERVATION_RELEASE_EXPIRED', 'RESERVATION_RELEASE_CANCELLED'
    ))
);

CREATE INDEX "idx_im_audit" ON "inventory_movements" ("branch_id", "listing_variant_id", "created_at");
CREATE INDEX "idx_im_type" ON "inventory_movements" ("movement_type");
CREATE INDEX "idx_im_ref_doc" ON "inventory_movements" ("reference_document_type", "reference_document_id");

CREATE TABLE "stock_reservations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "listing_variant_id" UUID NOT NULL,
    "quantity" DECIMAL(12, 3) NOT NULL,
    "reservation_status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    "checkout_session_id" VARCHAR(100) NOT NULL,
    "user_id" UUID,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "released_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_stock_reservations" PRIMARY KEY ("id"),
    CONSTRAINT "fk_sr_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_sr_sku" FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_sr_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_sr_qty" CHECK ("quantity" > 0),
    CONSTRAINT "chk_sr_status" CHECK ("reservation_status" IN ('PENDING', 'CONSUMED', 'RELEASED_EXPIRED', 'RELEASED_CANCELLED'))
);

CREATE INDEX "idx_sr_reaper" ON "stock_reservations" ("reservation_status", "expires_at");
CREATE INDEX "idx_sr_checkout_session" ON "stock_reservations" ("checkout_session_id");
CREATE INDEX "idx_sr_branch_sku" ON "stock_reservations" ("branch_id", "listing_variant_id");

CREATE TABLE "stock_transfers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_id" UUID NOT NULL,
    "source_branch_id" UUID NOT NULL,
    "target_branch_id" UUID NOT NULL,
    "transfer_number" VARCHAR(50) NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    "dispatch_notes" TEXT,
    "dispatched_by_user_id" UUID,
    "dispatched_at" TIMESTAMPTZ(6),
    "received_by_user_id" UUID,
    "received_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_stock_transfers" PRIMARY KEY ("id"),
    CONSTRAINT "uq_stock_transfers_number" UNIQUE ("transfer_number"),
    CONSTRAINT "fk_st_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_st_source" FOREIGN KEY ("source_branch_id") REFERENCES "vendor_branches" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_st_target" FOREIGN KEY ("target_branch_id") REFERENCES "vendor_branches" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_st_dispatched_by" FOREIGN KEY ("dispatched_by_user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_st_received_by" FOREIGN KEY ("received_by_user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_st_distinct_branches" CHECK ("source_branch_id" != "target_branch_id"),
    CONSTRAINT "chk_st_status" CHECK ("status" IN ('DRAFT', 'DISPATCHED', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CANCELLED'))
);

CREATE INDEX "idx_st_vendor_status" ON "stock_transfers" ("vendor_id", "status");
CREATE INDEX "idx_st_source" ON "stock_transfers" ("source_branch_id");
CREATE INDEX "idx_st_target" ON "stock_transfers" ("target_branch_id");

CREATE TABLE "stock_transfer_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "transfer_id" UUID NOT NULL,
    "listing_variant_id" UUID NOT NULL,
    "dispatched_qty" DECIMAL(12, 3) NOT NULL,
    "received_qty" DECIMAL(12, 3) NOT NULL DEFAULT 0.000,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_stock_transfer_items" PRIMARY KEY ("id"),
    CONSTRAINT "uq_sti_item" UNIQUE ("transfer_id", "listing_variant_id"),
    CONSTRAINT "fk_sti_transfer" FOREIGN KEY ("transfer_id") REFERENCES "stock_transfers" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_sti_sku" FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_sti_dispatched" CHECK ("dispatched_qty" > 0),
    CONSTRAINT "chk_sti_received" CHECK ("received_qty" >= 0 AND "received_qty" <= "dispatched_qty")
);

CREATE INDEX "idx_sti_sku" ON "stock_transfer_items" ("listing_variant_id");

-- -------------------------------------------------------------------------
-- DOMAIN 7: CATALOGUE & INVENTORY IMPORTS
-- -------------------------------------------------------------------------

CREATE TABLE "import_jobs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_id" UUID NOT NULL,
    "branch_id" UUID,
    "job_type" VARCHAR(40) NOT NULL,
    "media_asset_id" UUID,
    "status" VARCHAR(30) NOT NULL DEFAULT 'QUEUED',
    "total_rows" INT NOT NULL DEFAULT 0,
    "processed_rows" INT NOT NULL DEFAULT 0,
    "successful_rows" INT NOT NULL DEFAULT 0,
    "failed_rows" INT NOT NULL DEFAULT 0,
    "error_summary" TEXT,
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_import_jobs" PRIMARY KEY ("id"),
    CONSTRAINT "fk_ij_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_ij_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_ij_media" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_ij_created_by" FOREIGN KEY ("created_by_user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_ij_type" CHECK ("job_type" IN ('CATALOG_PRODUCTS', 'VENDOR_LISTINGS', 'INVENTORY_BALANCES', 'PRICE_UPDATE')),
    CONSTRAINT "chk_ij_status" CHECK ("status" IN ('QUEUED', 'VALIDATING', 'VALIDATED', 'PROCESSING', 'COMPLETED', 'FAILED', 'PARTIALLY_FAILED')),
    CONSTRAINT "chk_ij_counts" CHECK ("total_rows" >= 0 AND "processed_rows" >= 0 AND "successful_rows" >= 0 AND "failed_rows" >= 0)
);

CREATE INDEX "idx_ij_vendor_status" ON "import_jobs" ("vendor_id", "status");
CREATE INDEX "idx_ij_status_created" ON "import_jobs" ("status", "created_at");

CREATE TABLE "import_rows" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "job_id" UUID NOT NULL,
    "row_index" INT NOT NULL,
    "raw_data_json" JSONB NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    "matched_entity_type" VARCHAR(50),
    "matched_entity_id" VARCHAR(100),
    "validation_errors_json" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_import_rows" PRIMARY KEY ("id"),
    CONSTRAINT "uq_import_rows_index" UNIQUE ("job_id", "row_index"),
    CONSTRAINT "fk_ir_job" FOREIGN KEY ("job_id") REFERENCES "import_jobs" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chk_ir_index" CHECK ("row_index" >= 1),
    CONSTRAINT "chk_ir_status" CHECK ("status" IN ('PENDING', 'MATCHED_CANONICAL', 'CREATED_NEW', 'SKIPPED', 'ERROR'))
);

CREATE INDEX "idx_ir_job_status" ON "import_rows" ("job_id", "status");
