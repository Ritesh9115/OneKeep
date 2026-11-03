-- =========================================================================
-- ONE KEEP — Migration: Moderation Actions Immutability & TRUNCATE Protection
-- Module: MOD-12 Pre-Merge Security Audit & Hardening
-- Description:
--   1. Statement-level trigger preventing TRUNCATE on moderation_actions.
--   2. Explicit privilege revocations (TRUNCATE, UPDATE, DELETE) for onekeep_app.
--   3. Revoke TRUNCATE from PUBLIC, anon, and authenticated roles.
-- =========================================================================

-- 1. Statement-level TRUNCATE trigger
DROP TRIGGER IF EXISTS trg_prevent_moderation_actions_truncate ON "moderation_actions";
CREATE TRIGGER trg_prevent_moderation_actions_truncate
BEFORE TRUNCATE ON "moderation_actions"
FOR EACH STATEMENT
EXECUTE FUNCTION trg_fn_prevent_moderation_actions_mutation();

-- 2. Restrict privileges for application role
REVOKE TRUNCATE, UPDATE, DELETE ON "moderation_actions" FROM "onekeep_app";

-- 3. Revoke TRUNCATE from public and API roles
REVOKE TRUNCATE ON "moderation_actions" FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE TRUNCATE ON "moderation_actions" FROM "anon";
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE TRUNCATE ON "moderation_actions" FROM "authenticated";
    END IF;
END $$;

