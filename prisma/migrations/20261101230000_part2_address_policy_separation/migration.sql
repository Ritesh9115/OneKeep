-- =========================================================================
-- ONE KEEP — Migration: 20261101230000_part2_address_policy_separation
-- Description: Replace unified user_addresses_isolation RLS policy with
--              separate customer own-address CRUD policy and Core Admin
--              purpose-bound SELECT-only policy (mutations strictly blocked).
-- =========================================================================

-- Drop legacy combined policy
DROP POLICY IF EXISTS "user_addresses_isolation" ON "public"."user_addresses";
DROP POLICY IF EXISTS "user_addresses_customer_crud" ON "public"."user_addresses";
DROP POLICY IF EXISTS "user_addresses_admin_select" ON "public"."user_addresses";

-- 1. Customer own-address CRUD policy
CREATE POLICY "user_addresses_customer_crud" ON "public"."user_addresses"
FOR ALL TO onekeep_app
USING (user_id = current_app_user_id())
WITH CHECK (user_id = current_app_user_id());

-- 2. Core Admin purpose-bound SELECT-only policy (administrative mutations blocked by RLS)
CREATE POLICY "user_addresses_admin_select" ON "public"."user_addresses"
FOR SELECT TO onekeep_app
USING (
    (current_app_user_role() = 'CORE_ADMIN')
    AND (NULLIF(current_setting('app.is_core_admin', true), '') = 'true')
    AND (NULLIF(current_setting('app.address_access_purpose', true), '') IN (
        'FRAUD_INVESTIGATION',
        'DISPUTE_RESOLUTION',
        'STATUTORY_COMPLIANCE',
        'SUPPORT_ESCALATION'
    ))
    AND (NULLIF(current_setting('app.address_target_user_id', true), '') IS NOT NULL)
    AND (user_id = (NULLIF(current_setting('app.address_target_user_id', true), ''))::uuid)
);

