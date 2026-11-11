-- Forward-only additive migration: Add status to user_follows and is_private to user_profiles
ALTER TABLE "user_follows" ADD COLUMN IF NOT EXISTS "status" VARCHAR(20) NOT NULL DEFAULT 'ACCEPTED';
ALTER TABLE "user_profiles" ADD COLUMN IF NOT EXISTS "is_private" BOOLEAN NOT NULL DEFAULT false;

-- Create index on user_follows(following_user_id, status) for fast pending request and privacy lookups
CREATE INDEX IF NOT EXISTS "idx_user_follows_following_status" ON "user_follows" ("following_user_id", "status");
CREATE INDEX IF NOT EXISTS "idx_user_follows_follower_status" ON "user_follows" ("follower_user_id", "status");

