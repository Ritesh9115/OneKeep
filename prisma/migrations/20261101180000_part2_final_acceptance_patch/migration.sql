-- =========================================================================
-- ONE KEEP — Migration: 20261101180000_part2_final_acceptance_patch
-- Description: Drop misleading refresh_token_hash column from auth_sessions,
--              add UNIQUE constraint to supabase_session_id, and update
--              user_addresses_isolation RLS policy to exact equality allowlist.
-- =========================================================================

-- 1. Correct auth_sessions schema naming and uniqueness
ALTER TABLE "public"."auth_sessions" DROP CONSTRAINT IF EXISTS "uq_auth_sessions_refresh_token_hash";
ALTER TABLE "public"."auth_sessions" DROP COLUMN IF EXISTS "refresh_token_hash";

ALTER TABLE "public"."auth_sessions" DROP CONSTRAINT IF EXISTS "uq_auth_sessions_supabase_session_id";
ALTER TABLE "public"."auth_sessions" ADD CONSTRAINT "uq_auth_sessions_supabase_session_id" UNIQUE ("supabase_session_id");

-- 2. Update user_addresses_isolation RLS policy using exact equality
DROP POLICY IF EXISTS "user_addresses_isolation" ON "public"."user_addresses";
CREATE POLICY "user_addresses_isolation" ON "public"."user_addresses"
FOR ALL TO onekeep_app
USING (
    (user_id = current_app_user_id())
    OR (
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
    )
)
WITH CHECK (
    (user_id = current_app_user_id())
    OR (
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
    )
);
