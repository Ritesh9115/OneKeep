-- =========================================================================
-- MIGRATION: 20261106030000_part14_post_bookmarks
-- Adds post_bookmarks table for persistent social bookmarks
-- =========================================================================

-- CreateTable post_bookmarks
CREATE TABLE IF NOT EXISTS "post_bookmarks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "post_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "post_bookmarks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "post_bookmarks_post_id_user_id_key" ON "post_bookmarks"("post_id", "user_id");
CREATE INDEX IF NOT EXISTS "post_bookmarks_user_id_created_at_idx" ON "post_bookmarks"("user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "post_bookmarks_post_id_idx" ON "post_bookmarks"("post_id");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'post_bookmarks_post_id_fkey'
    ) THEN
        ALTER TABLE "post_bookmarks" ADD CONSTRAINT "post_bookmarks_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "social_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'post_bookmarks_user_id_fkey'
    ) THEN
        ALTER TABLE "post_bookmarks" ADD CONSTRAINT "post_bookmarks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

