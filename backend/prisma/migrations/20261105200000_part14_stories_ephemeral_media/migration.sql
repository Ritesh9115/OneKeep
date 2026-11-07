-- =========================================================================
-- MIGRATION: 20261105200000_part14_stories_ephemeral_media
-- Creates stories and story_views tables with 24-hour expiration support
-- =========================================================================

-- CreateTable stories
CREATE TABLE IF NOT EXISTS "stories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "author_user_id" UUID NOT NULL,
    "author_vendor_id" UUID,
    "media_asset_id" UUID,
    "media_url" VARCHAR(1000) NOT NULL,
    "media_type" VARCHAR(20) NOT NULL DEFAULT 'IMAGE',
    "caption" VARCHAR(500),
    "category" VARCHAR(50),
    "view_count" INTEGER NOT NULL DEFAULT 0,
    "visibility" VARCHAR(20) NOT NULL DEFAULT 'PUBLIC',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stories_pkey" PRIMARY KEY ("id")
);

-- CreateTable story_views
CREATE TABLE IF NOT EXISTS "story_views" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "story_id" UUID NOT NULL,
    "viewer_id" UUID NOT NULL,
    "viewed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "story_views_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "stories_author_user_id_created_at_idx" ON "stories"("author_user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "stories_author_vendor_id_created_at_idx" ON "stories"("author_vendor_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "stories_expires_at_idx" ON "stories"("expires_at");
CREATE INDEX IF NOT EXISTS "stories_visibility_expires_at_idx" ON "stories"("visibility", "expires_at");
CREATE INDEX IF NOT EXISTS "stories_is_active_expires_at_idx" ON "stories"("is_active", "expires_at");

CREATE UNIQUE INDEX IF NOT EXISTS "story_views_story_id_viewer_id_key" ON "story_views"("story_id", "viewer_id");
CREATE INDEX IF NOT EXISTS "story_views_story_id_idx" ON "story_views"("story_id");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'stories_author_user_id_fkey'
    ) THEN
        ALTER TABLE "stories" ADD CONSTRAINT "stories_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'stories_author_vendor_id_fkey'
    ) THEN
        ALTER TABLE "stories" ADD CONSTRAINT "stories_author_vendor_id_fkey" FOREIGN KEY ("author_vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'stories_media_asset_id_fkey'
    ) THEN
        ALTER TABLE "stories" ADD CONSTRAINT "stories_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'story_views_story_id_fkey'
    ) THEN
        ALTER TABLE "story_views" ADD CONSTRAINT "story_views_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "stories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'story_views_viewer_id_fkey'
    ) THEN
        ALTER TABLE "story_views" ADD CONSTRAINT "story_views_viewer_id_fkey" FOREIGN KEY ("viewer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

