-- Phase 6A: Unified Identity, Account Merge Audit & Auth Lifecycle Audit
-- Preflight:
--   1. Run AccountReconciliationService.generateDryRunReport() before executing any merge.
--   2. Never merge accounts on unverified email strings or conflicting Auth UUIDs without verified linking.
-- Rollback plan:
--   Additive tables/columns only (`account_merge_audits`, `auth_audit_events`, `otp_challenges.claimed_at`). Safe to retain or drop if Phase 6A is reverted prior to merge execution.

ALTER TABLE "otp_challenges" ADD COLUMN IF NOT EXISTS "user_id" UUID;
ALTER TABLE "otp_challenges" ADD COLUMN IF NOT EXISTS "claimed_at" TIMESTAMPTZ(6);
ALTER TABLE "otp_challenges" ADD COLUMN IF NOT EXISTS "claim_token" UUID;
ALTER TABLE "otp_challenges" ADD COLUMN IF NOT EXISTS "provider_operation_id" UUID;
ALTER TABLE "otp_challenges" ADD COLUMN IF NOT EXISTS "reset_status" VARCHAR(40) NOT NULL DEFAULT 'PENDING';

CREATE INDEX IF NOT EXISTS "otp_challenges_user_id_reset_status_idx"
  ON "otp_challenges" ("user_id", "reset_status");
CREATE INDEX IF NOT EXISTS "otp_challenges_phone_number_purpose_reset_status_idx"
  ON "otp_challenges" ("phone_number", "purpose", "reset_status");

CREATE UNIQUE INDEX IF NOT EXISTS "otp_challenges_active_user_op_uidx"
  ON "otp_challenges" ("user_id")
  WHERE "user_id" IS NOT NULL
    AND "reset_status" IN (
      'PROVIDER_UPDATE_IN_PROGRESS',
      'UNKNOWN_PROVIDER_OUTCOME',
      'PROVIDER_SUCCEEDED_FINALIZATION_FAILED'
    );

CREATE TABLE IF NOT EXISTS "account_merge_audits" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "canonical_user_id" UUID NOT NULL,
  "merged_user_id" UUID NOT NULL,
  "verified_email" VARCHAR(255) NOT NULL,
  "classification" VARCHAR(60) NOT NULL,
  "reassigned_tables" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "status" VARCHAR(30) NOT NULL DEFAULT 'COMPLETED',
  "executed_by_user_id" UUID,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "account_merge_audits_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "account_merge_audits_canonical_user_id_merged_user_id_key"
  ON "account_merge_audits" ("canonical_user_id", "merged_user_id");
CREATE INDEX IF NOT EXISTS "account_merge_audits_canonical_user_id_created_at_idx"
  ON "account_merge_audits" ("canonical_user_id", "created_at");
CREATE INDEX IF NOT EXISTS "account_merge_audits_merged_user_id_idx"
  ON "account_merge_audits" ("merged_user_id");

CREATE TABLE IF NOT EXISTS "auth_audit_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID,
  "event_type" VARCHAR(60) NOT NULL,
  "portal" VARCHAR(30) NOT NULL DEFAULT 'SHOP',
  "status" VARCHAR(30) NOT NULL DEFAULT 'SUCCESS',
  "ip_address" VARCHAR(64),
  "user_agent" VARCHAR(255),
  "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "auth_audit_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "auth_audit_events_user_id_event_type_created_at_idx"
  ON "auth_audit_events" ("user_id", "event_type", "created_at");
CREATE INDEX IF NOT EXISTS "auth_audit_events_event_type_created_at_idx"
  ON "auth_audit_events" ("event_type", "created_at");
