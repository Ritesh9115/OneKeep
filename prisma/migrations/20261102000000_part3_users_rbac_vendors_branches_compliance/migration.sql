-- =========================================================================
-- ONE KEEP — Migration: 20261102000000_part3_users_rbac_vendors_branches_compliance
-- Description: Part 3 schema enhancements:
--              1. Vendor verification status, notes, rejection and suspension reasons.
--              2. Vendor branch timezone (IANA identifier).
--              3. Vendor membership staff invitation token hash and expiration.
--              4. Vendor compliance documents repository with RLS.
--              5. Core Admin compliance requirements matrix with RLS.
--              6. Immutable security audit logs with RLS.
--              7. Foundational platform and vendor roles seed.
-- =========================================================================

-- 1. Vendor Model Enhancements
ALTER TABLE "public"."vendors" ADD COLUMN IF NOT EXISTS "verification_status" VARCHAR(30) NOT NULL DEFAULT 'PENDING';
ALTER TABLE "public"."vendors" ADD COLUMN IF NOT EXISTS "verification_notes" TEXT;
ALTER TABLE "public"."vendors" ADD COLUMN IF NOT EXISTS "rejection_reason" TEXT;
ALTER TABLE "public"."vendors" ADD COLUMN IF NOT EXISTS "suspension_reason" TEXT;

CREATE INDEX IF NOT EXISTS "idx_vendors_verification_status" ON "public"."vendors"("verification_status");

-- 2. Vendor Branch Model Enhancements
ALTER TABLE "public"."vendor_branches" ADD COLUMN IF NOT EXISTS "timezone" VARCHAR(50) NOT NULL DEFAULT 'Asia/Kolkata';

-- 3. Vendor Membership Invitation Enhancements
ALTER TABLE "public"."vendor_memberships" ADD COLUMN IF NOT EXISTS "invitation_token_hash" VARCHAR(64);
ALTER TABLE "public"."vendor_memberships" ADD COLUMN IF NOT EXISTS "invitation_expires_at" TIMESTAMPTZ;
ALTER TABLE "public"."vendor_memberships" ADD COLUMN IF NOT EXISTS "invited_phone" VARCHAR(30);
ALTER TABLE "public"."vendor_memberships" ADD COLUMN IF NOT EXISTS "invited_email" VARCHAR(255);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_vm_invitation_token_hash" ON "public"."vendor_memberships"("invitation_token_hash") WHERE ("invitation_token_hash" IS NOT NULL);

-- 4. Vendor Compliance Documents Table
CREATE TABLE IF NOT EXISTS "public"."vendor_compliance_documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_id" UUID NOT NULL,
    "document_type" VARCHAR(50) NOT NULL,
    "document_identifier" VARCHAR(100),
    "media_asset_id" UUID,
    "document_url" TEXT,
    "status" VARCHAR(30) NOT NULL DEFAULT 'SUBMITTED',
    "expires_at" TIMESTAMPTZ,
    "verified_at" TIMESTAMPTZ,
    "verified_by_user_id" UUID,
    "rejection_reason" TEXT,
    "correction_notes" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pk_vendor_compliance_documents" PRIMARY KEY ("id"),
    CONSTRAINT "fk_vcd_vendor" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE RESTRICT,
    CONSTRAINT "fk_vcd_media" FOREIGN KEY ("media_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE SET NULL,
    CONSTRAINT "fk_vcd_verified_by" FOREIGN KEY ("verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_vcd_vendor_id" ON "public"."vendor_compliance_documents"("vendor_id");
CREATE INDEX IF NOT EXISTS "idx_vcd_status" ON "public"."vendor_compliance_documents"("status");
CREATE INDEX IF NOT EXISTS "idx_vcd_document_type" ON "public"."vendor_compliance_documents"("document_type");

-- 5. Compliance Rules Matrix Table
CREATE TABLE IF NOT EXISTS "public"."compliance_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "business_type" VARCHAR(50) NOT NULL,
    "category_id" UUID,
    "district_jurisdiction_code" VARCHAR(50),
    "required_document_type" VARCHAR(50) NOT NULL,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT true,
    "verification_level" VARCHAR(30) NOT NULL DEFAULT 'CORE_ADMIN',
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pk_compliance_rules" PRIMARY KEY ("id"),
    CONSTRAINT "fk_cr_category" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE SET NULL,
    CONSTRAINT "fk_cr_district" FOREIGN KEY ("district_jurisdiction_code") REFERENCES "public"."platform_districts"("district_code") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_cr_business_type" ON "public"."compliance_rules"("business_type");
CREATE INDEX IF NOT EXISTS "idx_cr_district" ON "public"."compliance_rules"("district_jurisdiction_code");

-- 6. Immutable Security Audit Logs Table
CREATE TABLE IF NOT EXISTS "public"."security_audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_user_id" UUID,
    "actor_role" VARCHAR(50) NOT NULL,
    "action" VARCHAR(100) NOT NULL,
    "target_entity_type" VARCHAR(50) NOT NULL,
    "target_entity_id" VARCHAR(100) NOT NULL,
    "ip_address" VARCHAR(45),
    "user_agent" TEXT,
    "changes" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pk_security_audit_logs" PRIMARY KEY ("id"),
    CONSTRAINT "fk_sal_actor" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_sal_actor" ON "public"."security_audit_logs"("actor_user_id");
CREATE INDEX IF NOT EXISTS "idx_sal_target" ON "public"."security_audit_logs"("target_entity_type", "target_entity_id");
CREATE INDEX IF NOT EXISTS "idx_sal_action" ON "public"."security_audit_logs"("action");
CREATE INDEX IF NOT EXISTS "idx_sal_created_at" ON "public"."security_audit_logs"("created_at" DESC);

-- 7. Row Level Security & Permissions for onekeep_app Runtime Role
ALTER TABLE "public"."vendor_compliance_documents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."compliance_rules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."security_audit_logs" ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON "public"."vendor_compliance_documents" TO onekeep_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "public"."compliance_rules" TO onekeep_app;
GRANT SELECT, INSERT ON "public"."security_audit_logs" TO onekeep_app;

-- RLS Policies for vendor_compliance_documents
DROP POLICY IF EXISTS "vcd_vendor_isolation" ON "public"."vendor_compliance_documents";
CREATE POLICY "vcd_vendor_isolation" ON "public"."vendor_compliance_documents"
FOR ALL TO onekeep_app
USING (
    vendor_id = current_app_vendor_id()
    OR current_app_user_role() = 'CORE_ADMIN'
)
WITH CHECK (
    vendor_id = current_app_vendor_id()
    OR current_app_user_role() = 'CORE_ADMIN'
);

-- RLS Policies for compliance_rules
DROP POLICY IF EXISTS "compliance_rules_read" ON "public"."compliance_rules";
CREATE POLICY "compliance_rules_read" ON "public"."compliance_rules"
FOR SELECT TO onekeep_app
USING (
    is_active = true
    OR current_app_user_role() = 'CORE_ADMIN'
    OR (current_app_user_role() = 'DISTRICT_ADMIN' AND district_jurisdiction_code = current_app_district_code())
);

DROP POLICY IF EXISTS "compliance_rules_admin_modify" ON "public"."compliance_rules";
CREATE POLICY "compliance_rules_admin_modify" ON "public"."compliance_rules"
FOR ALL TO onekeep_app
USING (current_app_user_role() = 'CORE_ADMIN')
WITH CHECK (current_app_user_role() = 'CORE_ADMIN');

-- RLS Policies for security_audit_logs
DROP POLICY IF EXISTS "sal_insert" ON "public"."security_audit_logs";
CREATE POLICY "sal_insert" ON "public"."security_audit_logs"
FOR INSERT TO onekeep_app
WITH CHECK (true);

DROP POLICY IF EXISTS "sal_select" ON "public"."security_audit_logs";
CREATE POLICY "sal_select" ON "public"."security_audit_logs"
FOR SELECT TO onekeep_app
USING (current_app_user_role() = 'CORE_ADMIN');

-- 8. Seed Platform Roles & System Vendor Roles
INSERT INTO "public"."platform_roles" (role_code, name, description, is_system_role, is_active)
VALUES 
    ('CORE_ADMIN', 'Core Platform Administrator', 'Full platform-wide administrative authority', true, true),
    ('DISTRICT_ADMIN', 'District Administrator', 'Jurisdiction-scoped regional platform administrator', true, true),
    ('CUSTOMER_CARE', 'Customer Care Specialist', 'Customer dispute resolution, inquiries, and customer profile assistance', true, true),
    ('FINANCE_ADMIN', 'Finance Administrator', 'Platform settlements, financial ledger reviews, and payouts', true, true)
ON CONFLICT (role_code) DO NOTHING;

INSERT INTO "public"."vendor_roles" (role_code, name, description, is_owner_role, is_active, vendor_id)
VALUES 
    ('VENDOR_OWNER', 'Vendor Business Owner', 'Full control over vendor organization, legal identity, and payouts', true, true, NULL),
    ('VENDOR_MANAGER', 'Vendor Store Manager', 'Delegated operational management over branches, catalog, and staff', false, true, NULL),
    ('VENDOR_STAFF', 'Branch Staff / Cashier', 'Branch-scoped order fulfillment and inventory assistance', false, true, NULL)
ON CONFLICT (role_code) WHERE (vendor_id IS NULL) DO NOTHING;

