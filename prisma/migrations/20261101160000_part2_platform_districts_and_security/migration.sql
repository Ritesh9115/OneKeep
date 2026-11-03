-- =========================================================================
-- ONE KEEP — Migration: 20261101160000_part2_platform_districts_and_security
-- Description: Canonical Platform Districts table, foreign keys, backfill,
--              RLS policies, and tightened purpose-bound user address security
-- =========================================================================

-- 1. Create platform_districts table
CREATE TABLE IF NOT EXISTS "public"."platform_districts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "district_code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "state" VARCHAR(100) NOT NULL,
    "country_code" CHAR(2) NOT NULL DEFAULT 'IN',
    "boundary_polygon" geography(Polygon, 4326),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "platform_districts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "platform_districts_district_code_key" UNIQUE ("district_code")
);

CREATE INDEX IF NOT EXISTS "idx_platform_districts_state" ON "public"."platform_districts"("state");
CREATE INDEX IF NOT EXISTS "idx_platform_districts_is_active" ON "public"."platform_districts"("is_active");

-- 2. Seed canonical districts
INSERT INTO "public"."platform_districts" ("district_code", "name", "state", "country_code", "is_active")
VALUES 
    ('DELHI_CENTRAL', 'Central Delhi', 'Delhi', 'IN', true),
    ('MUMBAI_SOUTH', 'South Mumbai', 'Maharashtra', 'IN', true),
    ('BANGALORE_URBAN', 'Bengaluru Urban', 'Karnataka', 'IN', true),
    ('HYDERABAD', 'Hyderabad', 'Telangana', 'IN', true),
    ('CHENNAI', 'Chennai', 'Tamil Nadu', 'IN', true),
    ('KOLKATA', 'Kolkata', 'West Bengal', 'IN', true),
    ('PUNE', 'Pune', 'Maharashtra', 'IN', true),
    ('AHMEDABAD', 'Ahmedabad', 'Gujarat', 'IN', true)
ON CONFLICT ("district_code") DO UPDATE 
SET "name" = EXCLUDED."name", "state" = EXCLUDED."state", "is_active" = EXCLUDED."is_active", "updated_at" = now();

-- 3. Add Foreign Key constraints
ALTER TABLE "public"."vendor_branches"
    ADD COLUMN IF NOT EXISTS "district_jurisdiction_code" VARCHAR(50);

ALTER TABLE "public"."vendor_branches"
    DROP CONSTRAINT IF EXISTS "fk_vb_district_jurisdiction";
ALTER TABLE "public"."vendor_branches"
    ADD CONSTRAINT "fk_vb_district_jurisdiction"
    FOREIGN KEY ("district_jurisdiction_code")
    REFERENCES "public"."platform_districts"("district_code")
    ON DELETE RESTRICT;

ALTER TABLE "public"."user_platform_roles"
    DROP CONSTRAINT IF EXISTS "fk_upr_district_jurisdiction";
ALTER TABLE "public"."user_platform_roles"
    ADD CONSTRAINT "fk_upr_district_jurisdiction"
    FOREIGN KEY ("district_jurisdiction_code")
    REFERENCES "public"."platform_districts"("district_code")
    ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS "idx_upr_district_jurisdiction" ON "public"."user_platform_roles"("district_jurisdiction_code");

-- 4. Enable RLS and grants on platform_districts
ALTER TABLE "public"."platform_districts" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "platform_districts_public_select" ON "public"."platform_districts";
CREATE POLICY "platform_districts_public_select" ON "public"."platform_districts"
    FOR SELECT TO onekeep_app
    USING (is_active = true OR current_app_user_role() = 'CORE_ADMIN');

DROP POLICY IF EXISTS "platform_districts_admin_mutate" ON "public"."platform_districts";
CREATE POLICY "platform_districts_admin_mutate" ON "public"."platform_districts"
    FOR ALL TO onekeep_app
    USING (current_app_user_role() = 'CORE_ADMIN')
    WITH CHECK (current_app_user_role() = 'CORE_ADMIN');

GRANT SELECT, INSERT, UPDATE, DELETE ON "public"."platform_districts" TO onekeep_app;

-- 5. Tighten purpose-bound user_addresses RLS policy
DROP POLICY IF EXISTS "user_addresses_isolation" ON "public"."user_addresses";
CREATE POLICY "user_addresses_isolation" ON "public"."user_addresses"
    FOR ALL TO onekeep_app
    USING (
        user_id = current_app_user_id()
        OR (
            current_app_user_role() = 'CORE_ADMIN'
            AND NULLIF(current_setting('app.address_access_purpose', true), '') ~ '^(FRAUD_INVESTIGATION|DISPUTE_RESOLUTION|STATUTORY_COMPLIANCE|SUPPORT_ESCALATION)'
            AND (
                NULLIF(current_setting('app.address_target_user_id', true), '') IS NULL
                OR user_id = NULLIF(current_setting('app.address_target_user_id', true), '')::uuid
            )
        )
    )
    WITH CHECK (
        user_id = current_app_user_id()
        OR (
            current_app_user_role() = 'CORE_ADMIN'
            AND NULLIF(current_setting('app.address_access_purpose', true), '') ~ '^(FRAUD_INVESTIGATION|DISPUTE_RESOLUTION|STATUTORY_COMPLIANCE|SUPPORT_ESCALATION)'
            AND (
                NULLIF(current_setting('app.address_target_user_id', true), '') IS NULL
                OR user_id = NULLIF(current_setting('app.address_target_user_id', true), '')::uuid
            )
        )
    );

-- 6. Add device and session lifecycle tracking to auth_sessions
ALTER TABLE "public"."auth_sessions"
    ADD COLUMN IF NOT EXISTS "supabase_session_id" VARCHAR(255),
    ADD COLUMN IF NOT EXISTS "device_type" VARCHAR(50) DEFAULT 'UNKNOWN',
    ADD COLUMN IF NOT EXISTS "device_label" VARCHAR(100),
    ADD COLUMN IF NOT EXISTS "last_activity_at" TIMESTAMPTZ(6) DEFAULT now(),
    ADD COLUMN IF NOT EXISTS "revocation_reason" VARCHAR(255);

CREATE INDEX IF NOT EXISTS "idx_as_user_active" ON "public"."auth_sessions"("user_id", "is_revoked", "expires_at");
CREATE INDEX IF NOT EXISTS "idx_as_supabase_session" ON "public"."auth_sessions"("supabase_session_id");

