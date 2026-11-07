-- =========================================================================
-- ONE KEEP — Part 3 Carry-Forward: Security Audit Log RLS & Legal Matrix Seed
-- Migration: 20261102040000_part3_carry_forward_audit_rls_and_matrix
-- =========================================================================

-- 1. Anti-Forgery Protection on security_audit_logs
-- Enforces that non-admin clients under onekeep_app cannot forge audit records
-- with another user's actor_user_id. The actor_user_id must match current_app_user_id().
DROP POLICY IF EXISTS "sal_insert" ON "public"."security_audit_logs";
CREATE POLICY "sal_insert" ON "public"."security_audit_logs"
FOR INSERT TO onekeep_app
WITH CHECK (
    (actor_user_id IS NOT NULL AND actor_user_id = current_app_user_id())
    OR current_app_user_role() = 'CORE_ADMIN'
    OR current_app_user_role() = 'SYSTEM'
);

-- 2. Seed Authoritative, Versioned Legal Compliance Matrix Rules
INSERT INTO "public"."compliance_rules" (
    id, business_type, required_document_type, is_mandatory, verification_level,
    description, is_active, status, version, created_at, updated_at
)
SELECT 
    gen_random_uuid(), 'RESTAURANT', 'FSSAI_LICENSE', true, 'CORE_ADMIN',
    'Food Safety and Standards Act, 2006 (Section 31): Mandatory FSSAI food business registration or license',
    true, 'ACTIVE', 1, now(), now()
WHERE NOT EXISTS (
    SELECT 1 FROM "public"."compliance_rules" 
    WHERE business_type = 'RESTAURANT' AND required_document_type = 'FSSAI_LICENSE'
);

INSERT INTO "public"."compliance_rules" (
    id, business_type, required_document_type, is_mandatory, verification_level,
    description, is_active, status, version, created_at, updated_at
)
SELECT 
    gen_random_uuid(), 'PHARMACY', 'DRUG_LICENSE', true, 'CORE_ADMIN',
    'Drugs and Cosmetics Act, 1940 (Rules 59-70): Mandatory retail drug license',
    true, 'ACTIVE', 1, now(), now()
WHERE NOT EXISTS (
    SELECT 1 FROM "public"."compliance_rules" 
    WHERE business_type = 'PHARMACY' AND required_document_type = 'DRUG_LICENSE'
);

INSERT INTO "public"."compliance_rules" (
    id, business_type, required_document_type, is_mandatory, verification_level,
    description, is_active, status, version, created_at, updated_at
)
SELECT 
    gen_random_uuid(), 'RETAIL', 'GSTIN_CERTIFICATE', true, 'CORE_ADMIN',
    'Central Goods and Services Tax Act, 2017 (Section 22 & 24): Mandatory GSTIN registration certificate',
    true, 'ACTIVE', 1, now(), now()
WHERE NOT EXISTS (
    SELECT 1 FROM "public"."compliance_rules" 
    WHERE business_type = 'RETAIL' AND required_document_type = 'GSTIN_CERTIFICATE'
);

INSERT INTO "public"."compliance_rules" (
    id, business_type, required_document_type, is_mandatory, verification_level,
    description, is_active, status, version, created_at, updated_at
)
SELECT 
    gen_random_uuid(), 'GROCERY', 'FSSAI_LICENSE', true, 'CORE_ADMIN',
    'Food Safety and Standards Act, 2006 (Section 31): Mandatory FSSAI license for packaged and fresh food retail',
    true, 'ACTIVE', 1, now(), now()
WHERE NOT EXISTS (
    SELECT 1 FROM "public"."compliance_rules" 
    WHERE business_type = 'GROCERY' AND required_document_type = 'FSSAI_LICENSE'
);
