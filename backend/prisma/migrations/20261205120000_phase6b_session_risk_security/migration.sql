-- Phase 6B: Multi-Device Sessions, Concurrency-Safe Refresh Token Rotation,
-- Risk-Based Step-Up Challenges, and Dual-Control Administrator MFA Recovery

ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "portal" VARCHAR(30) NOT NULL DEFAULT 'SHOP';
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "refresh_token_hash" VARCHAR(128);
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "previous_refresh_token_hash" VARCHAR(128);
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "token_family_id" UUID;
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "token_generation" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "last_rotated_at" TIMESTAMPTZ(6);
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "refresh_lock_id" UUID;
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "refresh_lock_expires_at" TIMESTAMPTZ(6);
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "refresh_lock_generation" INTEGER;

CREATE INDEX IF NOT EXISTS "auth_sessions_token_family_id_idx"
  ON "auth_sessions" ("token_family_id");

CREATE TABLE IF NOT EXISTS "auth_step_up_challenges" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "session_id" UUID,
  "action" VARCHAR(80) NOT NULL,
  "target_id" VARCHAR(128),
  "verification_method" VARCHAR(40) NOT NULL DEFAULT 'PASSWORD_OR_OTP',
  "required_level" VARCHAR(30) NOT NULL DEFAULT 'STEP_UP',
  "challenge_hash" VARCHAR(128),
  "proof_token_hash" VARCHAR(128),
  "attempt_count" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 5,
  "verified_at" TIMESTAMPTZ(6),
  "consumed_at" TIMESTAMPTZ(6),
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "auth_step_up_challenges_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "auth_step_up_challenges_user_id_action_expires_at_idx"
  ON "auth_step_up_challenges" ("user_id", "action", "expires_at");
CREATE INDEX IF NOT EXISTS "auth_step_up_challenges_proof_token_hash_idx"
  ON "auth_step_up_challenges" ("proof_token_hash");

CREATE TABLE IF NOT EXISTS "admin_recovery_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "target_user_id" UUID NOT NULL,
  "requested_by_session_id" UUID,
  "approved_by_admin_id" UUID,
  "reason" TEXT NOT NULL,
  "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL',
  "recovery_token_hash" VARCHAR(128),
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "approved_at" TIMESTAMPTZ(6),
  "completed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "admin_recovery_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "admin_recovery_requests_target_user_id_status_idx"
  ON "admin_recovery_requests" ("target_user_id", "status");
