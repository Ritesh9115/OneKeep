-- Forward-only additive migration: Add is_pinned and like_count to post_comments
ALTER TABLE "post_comments" ADD COLUMN IF NOT EXISTS "is_pinned" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "post_comments" ADD COLUMN IF NOT EXISTS "like_count" INTEGER NOT NULL DEFAULT 0;

-- Create comment_likes table for persistent comment likes with unique constraint per user & comment
CREATE TABLE IF NOT EXISTS "comment_likes" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "comment_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "comment_likes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "comment_likes_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "post_comments"("id") ON DELETE CASCADE,
  CONSTRAINT "comment_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "comment_likes_comment_user_unique" UNIQUE ("comment_id", "user_id")
);

CREATE INDEX IF NOT EXISTS "idx_post_comments_pinned" ON "post_comments"("post_id", "is_pinned");
CREATE INDEX IF NOT EXISTS "idx_comment_likes_comment_id" ON "comment_likes"("comment_id");
CREATE INDEX IF NOT EXISTS "idx_comment_likes_user_id" ON "comment_likes"("user_id");
