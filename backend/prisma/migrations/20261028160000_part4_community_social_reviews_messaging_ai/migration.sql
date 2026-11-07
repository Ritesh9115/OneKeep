-- =========================================================================
-- ONE KEEP — Migration: Part 4 (Community, Social, Reviews, Messaging, Notifications, Trending & AI)
-- Forward-only additive migration for 23 Part 4 tables
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1. COMMUNITY & SOCIAL
-- -------------------------------------------------------------------------

CREATE TABLE "social_posts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "author_user_id" UUID NOT NULL,
    "author_vendor_id" UUID,
    "post_type" VARCHAR(20) NOT NULL DEFAULT 'STANDARD',
    "caption" TEXT,
    "visibility" VARCHAR(20) NOT NULL DEFAULT 'PUBLIC',
    "moderation_status" VARCHAR(20) NOT NULL DEFAULT 'APPROVED',
    "is_pinned" BOOLEAN NOT NULL DEFAULT false,
    "like_count" INTEGER NOT NULL DEFAULT 0,
    "comment_count" INTEGER NOT NULL DEFAULT 0,
    "share_count" INTEGER NOT NULL DEFAULT 0,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_social_posts" PRIMARY KEY ("id")
);

CREATE TABLE "post_media" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "post_id" UUID NOT NULL,
    "media_asset_id" UUID NOT NULL,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "aspect_ratio" VARCHAR(20),
    "media_metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_post_media" PRIMARY KEY ("id")
);

CREATE TABLE "post_listing_tags" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "post_id" UUID NOT NULL,
    "listing_id" UUID NOT NULL,
    "x_coordinate" DECIMAL(5,2),
    "y_coordinate" DECIMAL(5,2),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_post_listing_tags" PRIMARY KEY ("id")
);

CREATE TABLE "user_follows" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "follower_user_id" UUID NOT NULL,
    "following_user_id" UUID,
    "following_vendor_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_user_follows" PRIMARY KEY ("id")
);

CREATE TABLE "post_reactions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "post_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "reaction_type" VARCHAR(20) NOT NULL DEFAULT 'LIKE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_post_reactions" PRIMARY KEY ("id")
);

CREATE TABLE "post_comments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "post_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "parent_comment_id" UUID,
    "comment_text" TEXT NOT NULL,
    "moderation_status" VARCHAR(20) NOT NULL DEFAULT 'APPROVED',
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_post_comments" PRIMARY KEY ("id")
);

CREATE TABLE "hashtags" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tag" VARCHAR(100) NOT NULL,
    "post_count" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_hashtags" PRIMARY KEY ("id")
);

CREATE TABLE "post_hashtags" (
    "post_id" UUID NOT NULL,
    "hashtag_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_post_hashtags" PRIMARY KEY ("post_id","hashtag_id")
);

CREATE TABLE "content_reports" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "reporter_user_id" UUID NOT NULL,
    "target_type" VARCHAR(30) NOT NULL,
    "target_id" UUID NOT NULL,
    "reason_category" VARCHAR(50) NOT NULL,
    "details" TEXT,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_content_reports" PRIMARY KEY ("id")
);

CREATE TABLE "moderation_actions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "report_id" UUID,
    "moderator_user_id" UUID NOT NULL,
    "target_type" VARCHAR(30) NOT NULL,
    "target_id" UUID NOT NULL,
    "action_type" VARCHAR(30) NOT NULL,
    "action_notes" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_moderation_actions" PRIMARY KEY ("id")
);

-- -------------------------------------------------------------------------
-- 2. VERIFIED REVIEWS & RATINGS
-- -------------------------------------------------------------------------

CREATE TABLE "verified_reviews" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "reviewer_user_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "vendor_listing_id" UUID,
    "order_item_id" UUID,
    "service_booking_id" UUID,
    "rental_booking_id" UUID,
    "review_type" VARCHAR(20) NOT NULL DEFAULT 'ORDER_ITEM',
    "rating_value" SMALLINT NOT NULL,
    "title" VARCHAR(200),
    "review_text" TEXT,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PUBLISHED',
    "is_verified_purchase" BOOLEAN NOT NULL DEFAULT true,
    "verified_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "helpful_count" INTEGER NOT NULL DEFAULT 0,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_verified_reviews" PRIMARY KEY ("id")
);

CREATE TABLE "review_responses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "review_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "responder_user_id" UUID NOT NULL,
    "response_text" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_review_responses" PRIMARY KEY ("id")
);

-- -------------------------------------------------------------------------
-- 3. CUSTOMER-VENDOR MESSAGING
-- -------------------------------------------------------------------------

CREATE TABLE "vendor_conversations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_number" VARCHAR(50) NOT NULL,
    "customer_user_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "branch_id" UUID,
    "context_type" VARCHAR(30),
    "context_order_id" UUID,
    "context_booking_id" UUID,
    "context_listing_id" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    "last_message_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "customer_unread_count" INTEGER NOT NULL DEFAULT 0,
    "vendor_unread_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_vendor_conversations" PRIMARY KEY ("id")
);

CREATE TABLE "conversation_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_id" UUID NOT NULL,
    "sender_user_id" UUID NOT NULL,
    "sender_type" VARCHAR(20) NOT NULL,
    "message_text" TEXT NOT NULL,
    "media_asset_id" UUID,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMPTZ(6),
    "is_edited" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMPTZ(6),
    "client_message_id" VARCHAR(100),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_conversation_messages" PRIMARY KEY ("id")
);

CREATE TABLE "conversation_participants" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" VARCHAR(20) NOT NULL,
    "last_read_message_id" UUID,
    "last_read_at" TIMESTAMPTZ(6),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_conversation_participants" PRIMARY KEY ("id")
);

-- -------------------------------------------------------------------------
-- 4. NOTIFICATIONS & TRANSACTIONAL OUTBOX
-- -------------------------------------------------------------------------

CREATE TABLE "user_notifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "recipient_user_id" UUID NOT NULL,
    "actor_user_id" UUID,
    "vendor_id" UUID,
    "notification_type" VARCHAR(50) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "reference_type" VARCHAR(50),
    "reference_id" UUID,
    "action_url" VARCHAR(500),
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_user_notifications" PRIMARY KEY ("id")
);

CREATE TABLE "notification_preferences" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "channel" VARCHAR(30) NOT NULL,
    "category" VARCHAR(50) NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_notification_preferences" PRIMARY KEY ("id")
);

CREATE TABLE "transactional_outbox_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "aggregate_type" VARCHAR(50) NOT NULL,
    "aggregate_id" UUID NOT NULL,
    "event_type" VARCHAR(100) NOT NULL,
    "idempotency_key" VARCHAR(150) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "next_retry_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimed_by" VARCHAR(100),
    "claimed_at" TIMESTAMPTZ(6),
    "processed_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_transactional_outbox_events" PRIMARY KEY ("id")
);

-- -------------------------------------------------------------------------
-- 5. TRENDING & DISCOVERY AGGREGATES
-- -------------------------------------------------------------------------

CREATE TABLE "discovery_trending_snapshots" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "entity_type" VARCHAR(30) NOT NULL,
    "entity_id" UUID NOT NULL,
    "category_id" UUID,
    "branch_id" UUID,
    "calculation_window" VARCHAR(20) NOT NULL,
    "metric_type" VARCHAR(50) NOT NULL,
    "score_value" DECIMAL(12,3) NOT NULL,
    "rank_position" INTEGER,
    "raw_data_summary" JSONB,
    "snapshot_time" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_discovery_trending_snapshots" PRIMARY KEY ("id")
);

-- -------------------------------------------------------------------------
-- 6. AI INTERACTION & SEARCH METADATA
-- -------------------------------------------------------------------------

CREATE TABLE "ai_interaction_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "vendor_id" UUID,
    "session_type" VARCHAR(30) NOT NULL DEFAULT 'SHOPPING_ASSISTANT',
    "title" VARCHAR(200),
    "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    "last_interaction_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_ai_interaction_sessions" PRIMARY KEY ("id")
);

CREATE TABLE "ai_interaction_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "session_id" UUID NOT NULL,
    "role" VARCHAR(20) NOT NULL,
    "content_text" TEXT NOT NULL,
    "intent_detected" VARCHAR(100),
    "structured_payload" JSONB,
    "referenced_product_id" UUID,
    "referenced_listing_id" UUID,
    "referenced_branch_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_ai_interaction_messages" PRIMARY KEY ("id")
);

CREATE TABLE "ai_tool_executions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "session_id" UUID NOT NULL,
    "tool_name" VARCHAR(100) NOT NULL,
    "idempotency_key" VARCHAR(150) NOT NULL,
    "parameters" JSONB NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'SUCCESS',
    "result_summary" JSONB,
    "execution_duration_ms" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_ai_tool_executions" PRIMARY KEY ("id")
);

CREATE TABLE "ai_search_query_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID,
    "session_id" UUID,
    "raw_query" TEXT NOT NULL,
    "normalized_query" TEXT,
    "results_count" INTEGER NOT NULL DEFAULT 0,
    "user_feedback" VARCHAR(20),
    "feedback_notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_ai_search_query_logs" PRIMARY KEY ("id")
);

-- -------------------------------------------------------------------------
-- INDEXES & UNIQUE CONSTRAINTS
-- -------------------------------------------------------------------------

-- Domain 22: Social
CREATE INDEX "idx_sp_author_user" ON "social_posts"("author_user_id", "created_at" DESC);
CREATE INDEX "idx_sp_author_vendor" ON "social_posts"("author_vendor_id", "created_at" DESC);
CREATE INDEX "idx_sp_moderation" ON "social_posts"("moderation_status", "created_at" DESC);
CREATE INDEX "idx_sp_visibility" ON "social_posts"("visibility", "created_at" DESC);

CREATE UNIQUE INDEX "uq_pm_post_media" ON "post_media"("post_id", "media_asset_id");
CREATE INDEX "idx_pm_post_display" ON "post_media"("post_id", "display_order");

CREATE UNIQUE INDEX "uq_plt_post_listing" ON "post_listing_tags"("post_id", "listing_id");
CREATE INDEX "idx_plt_listing" ON "post_listing_tags"("listing_id");

CREATE INDEX "idx_uf_follower" ON "user_follows"("follower_user_id");
CREATE INDEX "idx_uf_following_user" ON "user_follows"("following_user_id");
CREATE INDEX "idx_uf_following_vendor" ON "user_follows"("following_vendor_id");
CREATE UNIQUE INDEX "uq_uf_follower_user" ON "user_follows"("follower_user_id", "following_user_id") WHERE "following_user_id" IS NOT NULL;
CREATE UNIQUE INDEX "uq_uf_follower_vendor" ON "user_follows"("follower_user_id", "following_vendor_id") WHERE "following_vendor_id" IS NOT NULL;

CREATE UNIQUE INDEX "uq_pr_post_user_reaction" ON "post_reactions"("post_id", "user_id", "reaction_type");
CREATE INDEX "idx_pr_post_reaction" ON "post_reactions"("post_id", "reaction_type");

CREATE INDEX "idx_pc_post_parent" ON "post_comments"("post_id", "parent_comment_id", "created_at");
CREATE INDEX "idx_pc_user" ON "post_comments"("user_id");

CREATE UNIQUE INDEX "uq_hashtags_tag" ON "hashtags"("tag");
CREATE INDEX "idx_post_hashtags_tag" ON "post_hashtags"("hashtag_id");

CREATE UNIQUE INDEX "uq_cr_reporter_target" ON "content_reports"("reporter_user_id", "target_type", "target_id");
CREATE INDEX "idx_cr_status_created" ON "content_reports"("status", "created_at");
CREATE INDEX "idx_cr_target" ON "content_reports"("target_type", "target_id");

CREATE INDEX "idx_ma_target" ON "moderation_actions"("target_type", "target_id");
CREATE INDEX "idx_ma_moderator" ON "moderation_actions"("moderator_user_id");

-- Domain 23: Reviews
CREATE INDEX "idx_vr_vendor_status" ON "verified_reviews"("vendor_id", "status");
CREATE INDEX "idx_vr_listing_status" ON "verified_reviews"("vendor_listing_id", "status");
CREATE INDEX "idx_vr_reviewer" ON "verified_reviews"("reviewer_user_id");
CREATE UNIQUE INDEX "uq_vr_order_item_reviewer" ON "verified_reviews"("order_item_id", "reviewer_user_id") WHERE "order_item_id" IS NOT NULL;
CREATE UNIQUE INDEX "uq_vr_service_booking_reviewer" ON "verified_reviews"("service_booking_id", "reviewer_user_id") WHERE "service_booking_id" IS NOT NULL;
CREATE UNIQUE INDEX "uq_vr_rental_booking_reviewer" ON "verified_reviews"("rental_booking_id", "reviewer_user_id") WHERE "rental_booking_id" IS NOT NULL;

CREATE UNIQUE INDEX "uq_rr_review" ON "review_responses"("review_id");

-- Domain 24: Messaging
CREATE UNIQUE INDEX "uq_vc_number" ON "vendor_conversations"("conversation_number");
CREATE INDEX "idx_vc_customer_last_msg" ON "vendor_conversations"("customer_user_id", "last_message_at" DESC);
CREATE INDEX "idx_vc_vendor_last_msg" ON "vendor_conversations"("vendor_id", "last_message_at" DESC);
CREATE INDEX "idx_vc_status" ON "vendor_conversations"("status");
CREATE UNIQUE INDEX "uq_vc_customer_vendor_order" ON "vendor_conversations"("customer_user_id", "vendor_id", "context_order_id") WHERE "context_order_id" IS NOT NULL;
CREATE UNIQUE INDEX "uq_vc_customer_vendor_booking" ON "vendor_conversations"("customer_user_id", "vendor_id", "context_booking_id") WHERE "context_booking_id" IS NOT NULL;

CREATE INDEX "idx_cm_conversation_created" ON "conversation_messages"("conversation_id", "created_at" ASC);
CREATE INDEX "idx_cm_sender" ON "conversation_messages"("sender_user_id");
CREATE UNIQUE INDEX "uq_cm_conv_client_msg" ON "conversation_messages"("conversation_id", "client_message_id") WHERE "client_message_id" IS NOT NULL;

CREATE UNIQUE INDEX "uq_cp_conversation_user" ON "conversation_participants"("conversation_id", "user_id");
CREATE INDEX "idx_cp_user" ON "conversation_participants"("user_id");

-- Domain 25: Notifications & Outbox
CREATE INDEX "idx_un_recipient_unread" ON "user_notifications"("recipient_user_id", "is_read", "created_at" DESC);
CREATE INDEX "idx_un_recipient_created" ON "user_notifications"("recipient_user_id", "created_at" DESC);

CREATE UNIQUE INDEX "uq_np_user_channel_category" ON "notification_preferences"("user_id", "channel", "category");

CREATE UNIQUE INDEX "uq_toe_idempotency" ON "transactional_outbox_events"("idempotency_key");
CREATE INDEX "idx_toe_status_retry" ON "transactional_outbox_events"("status", "next_retry_at");
CREATE INDEX "idx_toe_aggregate" ON "transactional_outbox_events"("aggregate_type", "aggregate_id");

-- Domain 26: Trending
CREATE UNIQUE INDEX "uq_dts_metric_window_snapshot" ON "discovery_trending_snapshots"("entity_type", "entity_id", "calculation_window", "metric_type", "snapshot_time");
CREATE INDEX "idx_dts_entity_window_score" ON "discovery_trending_snapshots"("entity_type", "calculation_window", "metric_type", "score_value" DESC);
CREATE INDEX "idx_dts_category_window_score" ON "discovery_trending_snapshots"("category_id", "calculation_window", "metric_type", "score_value" DESC);
CREATE INDEX "idx_dts_branch_window_score" ON "discovery_trending_snapshots"("branch_id", "calculation_window", "metric_type", "score_value" DESC);

-- Domain 27: AI Metadata
CREATE INDEX "idx_ais_user_last_interaction" ON "ai_interaction_sessions"("user_id", "last_interaction_at" DESC);
CREATE INDEX "idx_ais_status" ON "ai_interaction_sessions"("status");

CREATE INDEX "idx_aim_session_created" ON "ai_interaction_messages"("session_id", "created_at" ASC);
CREATE INDEX "idx_aim_intent" ON "ai_interaction_messages"("intent_detected");

CREATE UNIQUE INDEX "uq_ate_idempotency" ON "ai_tool_executions"("idempotency_key");
CREATE INDEX "idx_ate_session_tool" ON "ai_tool_executions"("session_id", "tool_name");

CREATE INDEX "idx_asql_user_created" ON "ai_search_query_logs"("user_id", "created_at" DESC);
CREATE INDEX "idx_asql_results_count" ON "ai_search_query_logs"("results_count");

-- -------------------------------------------------------------------------
-- FOREIGN KEY CONSTRAINTS
-- -------------------------------------------------------------------------

-- Domain 22: Social
ALTER TABLE "social_posts" ADD CONSTRAINT "fk_sp_author_user" FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE CASCADE;
ALTER TABLE "social_posts" ADD CONSTRAINT "fk_sp_author_vendor" FOREIGN KEY ("author_vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL;

ALTER TABLE "post_media" ADD CONSTRAINT "fk_pm_post" FOREIGN KEY ("post_id") REFERENCES "social_posts"("id") ON DELETE CASCADE;
ALTER TABLE "post_media" ADD CONSTRAINT "fk_pm_media_asset" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT;

ALTER TABLE "post_listing_tags" ADD CONSTRAINT "fk_plt_post" FOREIGN KEY ("post_id") REFERENCES "social_posts"("id") ON DELETE CASCADE;
ALTER TABLE "post_listing_tags" ADD CONSTRAINT "fk_plt_listing" FOREIGN KEY ("listing_id") REFERENCES "vendor_listings"("id") ON DELETE CASCADE;

ALTER TABLE "user_follows" ADD CONSTRAINT "fk_uf_follower" FOREIGN KEY ("follower_user_id") REFERENCES "users"("id") ON DELETE CASCADE;
ALTER TABLE "user_follows" ADD CONSTRAINT "fk_uf_following_user" FOREIGN KEY ("following_user_id") REFERENCES "users"("id") ON DELETE CASCADE;
ALTER TABLE "user_follows" ADD CONSTRAINT "fk_uf_following_vendor" FOREIGN KEY ("following_vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE;

ALTER TABLE "post_reactions" ADD CONSTRAINT "fk_pr_post" FOREIGN KEY ("post_id") REFERENCES "social_posts"("id") ON DELETE CASCADE;
ALTER TABLE "post_reactions" ADD CONSTRAINT "fk_pr_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;

ALTER TABLE "post_comments" ADD CONSTRAINT "fk_pc_post" FOREIGN KEY ("post_id") REFERENCES "social_posts"("id") ON DELETE CASCADE;
ALTER TABLE "post_comments" ADD CONSTRAINT "fk_pc_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;
ALTER TABLE "post_comments" ADD CONSTRAINT "fk_pc_parent" FOREIGN KEY ("parent_comment_id") REFERENCES "post_comments"("id") ON DELETE CASCADE;

ALTER TABLE "post_hashtags" ADD CONSTRAINT "fk_ph_post" FOREIGN KEY ("post_id") REFERENCES "social_posts"("id") ON DELETE CASCADE;
ALTER TABLE "post_hashtags" ADD CONSTRAINT "fk_ph_hashtag" FOREIGN KEY ("hashtag_id") REFERENCES "hashtags"("id") ON DELETE CASCADE;

ALTER TABLE "content_reports" ADD CONSTRAINT "fk_cr_reporter" FOREIGN KEY ("reporter_user_id") REFERENCES "users"("id") ON DELETE CASCADE;

ALTER TABLE "moderation_actions" ADD CONSTRAINT "fk_ma_report" FOREIGN KEY ("report_id") REFERENCES "content_reports"("id") ON DELETE SET NULL;
ALTER TABLE "moderation_actions" ADD CONSTRAINT "fk_ma_moderator" FOREIGN KEY ("moderator_user_id") REFERENCES "users"("id") ON DELETE RESTRICT;

-- Domain 23: Reviews
ALTER TABLE "verified_reviews" ADD CONSTRAINT "fk_vr_reviewer" FOREIGN KEY ("reviewer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT;
ALTER TABLE "verified_reviews" ADD CONSTRAINT "fk_vr_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT;
ALTER TABLE "verified_reviews" ADD CONSTRAINT "fk_vr_listing" FOREIGN KEY ("vendor_listing_id") REFERENCES "vendor_listings"("id") ON DELETE SET NULL;
ALTER TABLE "verified_reviews" ADD CONSTRAINT "fk_vr_order_item" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE RESTRICT;
ALTER TABLE "verified_reviews" ADD CONSTRAINT "fk_vr_service_booking" FOREIGN KEY ("service_booking_id") REFERENCES "service_bookings"("id") ON DELETE RESTRICT;
ALTER TABLE "verified_reviews" ADD CONSTRAINT "fk_vr_rental_booking" FOREIGN KEY ("rental_booking_id") REFERENCES "rental_bookings"("id") ON DELETE RESTRICT;

ALTER TABLE "review_responses" ADD CONSTRAINT "fk_rr_review" FOREIGN KEY ("review_id") REFERENCES "verified_reviews"("id") ON DELETE CASCADE;
ALTER TABLE "review_responses" ADD CONSTRAINT "fk_rr_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT;
ALTER TABLE "review_responses" ADD CONSTRAINT "fk_rr_responder" FOREIGN KEY ("responder_user_id") REFERENCES "users"("id") ON DELETE RESTRICT;

-- Domain 24: Messaging
ALTER TABLE "vendor_conversations" ADD CONSTRAINT "fk_vc_customer" FOREIGN KEY ("customer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT;
ALTER TABLE "vendor_conversations" ADD CONSTRAINT "fk_vc_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT;
ALTER TABLE "vendor_conversations" ADD CONSTRAINT "fk_vc_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id") ON DELETE SET NULL;
ALTER TABLE "vendor_conversations" ADD CONSTRAINT "fk_vc_order" FOREIGN KEY ("context_order_id") REFERENCES "customer_orders"("id") ON DELETE SET NULL;
ALTER TABLE "vendor_conversations" ADD CONSTRAINT "fk_vc_booking" FOREIGN KEY ("context_booking_id") REFERENCES "service_bookings"("id") ON DELETE SET NULL;
ALTER TABLE "vendor_conversations" ADD CONSTRAINT "fk_vc_listing" FOREIGN KEY ("context_listing_id") REFERENCES "vendor_listings"("id") ON DELETE SET NULL;

ALTER TABLE "conversation_messages" ADD CONSTRAINT "fk_cm_conversation" FOREIGN KEY ("conversation_id") REFERENCES "vendor_conversations"("id") ON DELETE CASCADE;
ALTER TABLE "conversation_messages" ADD CONSTRAINT "fk_cm_sender" FOREIGN KEY ("sender_user_id") REFERENCES "users"("id") ON DELETE RESTRICT;
ALTER TABLE "conversation_messages" ADD CONSTRAINT "fk_cm_media" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL;

ALTER TABLE "conversation_participants" ADD CONSTRAINT "fk_cp_conversation" FOREIGN KEY ("conversation_id") REFERENCES "vendor_conversations"("id") ON DELETE CASCADE;
ALTER TABLE "conversation_participants" ADD CONSTRAINT "fk_cp_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;
ALTER TABLE "conversation_participants" ADD CONSTRAINT "fk_cp_last_read_msg" FOREIGN KEY ("last_read_message_id") REFERENCES "conversation_messages"("id") ON DELETE SET NULL;

-- Domain 25: Notifications & Outbox
ALTER TABLE "user_notifications" ADD CONSTRAINT "fk_un_recipient" FOREIGN KEY ("recipient_user_id") REFERENCES "users"("id") ON DELETE CASCADE;
ALTER TABLE "user_notifications" ADD CONSTRAINT "fk_un_actor" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "user_notifications" ADD CONSTRAINT "fk_un_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL;

ALTER TABLE "notification_preferences" ADD CONSTRAINT "fk_np_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;

-- Domain 26: Trending
ALTER TABLE "discovery_trending_snapshots" ADD CONSTRAINT "fk_dts_category" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL;
ALTER TABLE "discovery_trending_snapshots" ADD CONSTRAINT "fk_dts_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id") ON DELETE SET NULL;

-- Domain 27: AI Metadata
ALTER TABLE "ai_interaction_sessions" ADD CONSTRAINT "fk_ais_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;
ALTER TABLE "ai_interaction_sessions" ADD CONSTRAINT "fk_ais_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL;

ALTER TABLE "ai_interaction_messages" ADD CONSTRAINT "fk_aim_session" FOREIGN KEY ("session_id") REFERENCES "ai_interaction_sessions"("id") ON DELETE CASCADE;
ALTER TABLE "ai_interaction_messages" ADD CONSTRAINT "fk_aim_product" FOREIGN KEY ("referenced_product_id") REFERENCES "catalog_products"("id") ON DELETE SET NULL;
ALTER TABLE "ai_interaction_messages" ADD CONSTRAINT "fk_aim_listing" FOREIGN KEY ("referenced_listing_id") REFERENCES "vendor_listings"("id") ON DELETE SET NULL;
ALTER TABLE "ai_interaction_messages" ADD CONSTRAINT "fk_aim_branch" FOREIGN KEY ("referenced_branch_id") REFERENCES "vendor_branches"("id") ON DELETE SET NULL;

ALTER TABLE "ai_tool_executions" ADD CONSTRAINT "fk_ate_session" FOREIGN KEY ("session_id") REFERENCES "ai_interaction_sessions"("id") ON DELETE CASCADE;

ALTER TABLE "ai_search_query_logs" ADD CONSTRAINT "fk_asql_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "ai_search_query_logs" ADD CONSTRAINT "fk_asql_session" FOREIGN KEY ("session_id") REFERENCES "ai_interaction_sessions"("id") ON DELETE SET NULL;

-- -------------------------------------------------------------------------
-- CHECK CONSTRAINTS
-- -------------------------------------------------------------------------

-- Domain 22: Social
ALTER TABLE "user_follows" ADD CONSTRAINT "chk_uf_target" CHECK (
  ("following_user_id" IS NOT NULL AND "following_vendor_id" IS NULL) OR
  ("following_user_id" IS NULL AND "following_vendor_id" IS NOT NULL)
);

ALTER TABLE "user_follows" ADD CONSTRAINT "chk_uf_no_self_follow" CHECK (
  "following_user_id" IS NULL OR "follower_user_id" != "following_user_id"
);

ALTER TABLE "social_posts" ADD CONSTRAINT "chk_sp_type" CHECK (
  "post_type" IN ('STANDARD', 'REEL_VIDEO', 'ANNOUNCEMENT', 'PRODUCT_SHOWCASE')
);

ALTER TABLE "social_posts" ADD CONSTRAINT "chk_sp_visibility" CHECK (
  "visibility" IN ('PUBLIC', 'FOLLOWERS_ONLY', 'RESTRICTED', 'ARCHIVED')
);

ALTER TABLE "social_posts" ADD CONSTRAINT "chk_sp_moderation" CHECK (
  "moderation_status" IN ('PENDING_REVIEW', 'APPROVED', 'FLAGGED', 'REMOVED')
);

-- Domain 23: Reviews
ALTER TABLE "verified_reviews" ADD CONSTRAINT "chk_vr_rating_range" CHECK (
  "rating_value" >= 1 AND "rating_value" <= 5
);

ALTER TABLE "verified_reviews" ADD CONSTRAINT "chk_vr_status" CHECK (
  "status" IN ('PENDING_REVIEW', 'PUBLISHED', 'FLAGGED', 'HIDDEN', 'REMOVED')
);

ALTER TABLE "verified_reviews" ADD CONSTRAINT "chk_vr_type" CHECK (
  "review_type" IN ('ORDER_ITEM', 'SERVICE_BOOKING', 'RENTAL_BOOKING', 'VENDOR_EXPERIENCE')
);

-- Domain 24: Messaging
ALTER TABLE "vendor_conversations" ADD CONSTRAINT "chk_vc_status" CHECK (
  "status" IN ('ACTIVE', 'ARCHIVED', 'BLOCKED_BY_CUSTOMER', 'BLOCKED_BY_VENDOR')
);

ALTER TABLE "conversation_messages" ADD CONSTRAINT "chk_cm_sender_type" CHECK (
  "sender_type" IN ('CUSTOMER', 'VENDOR_STAFF', 'SYSTEM')
);

-- Domain 25: Notifications & Outbox
ALTER TABLE "transactional_outbox_events" ADD CONSTRAINT "chk_toe_status" CHECK (
  "status" IN ('PENDING', 'PROCESSING', 'PUBLISHED', 'FAILED', 'DEAD_LETTER')
);

ALTER TABLE "transactional_outbox_events" ADD CONSTRAINT "chk_toe_attempts" CHECK (
  "attempt_count" >= 0 AND "max_attempts" > 0
);

-- Domain 26: Trending
ALTER TABLE "discovery_trending_snapshots" ADD CONSTRAINT "chk_dts_window" CHECK (
  "calculation_window" IN ('DAILY_24H', 'WEEKLY_7D', 'MONTHLY_30D')
);

-- Domain 27: AI Metadata
ALTER TABLE "ai_interaction_sessions" ADD CONSTRAINT "chk_ais_status" CHECK (
  "status" IN ('ACTIVE', 'COMPLETED', 'ARCHIVED')
);

ALTER TABLE "ai_interaction_messages" ADD CONSTRAINT "chk_aim_role" CHECK (
  "role" IN ('USER', 'ASSISTANT', 'SYSTEM', 'TOOL')
);

-- -------------------------------------------------------------------------
-- CROSS-TENANT INTEGRITY TRIGGERS
-- -------------------------------------------------------------------------

-- 1. Ensure verified review vendor matches listing vendor
CREATE OR REPLACE FUNCTION fn_check_verified_review_vendor_match()
RETURNS TRIGGER AS $$
DECLARE
  v_listing_vendor_id UUID;
BEGIN
  IF NEW.vendor_listing_id IS NOT NULL THEN
    SELECT vendor_id INTO v_listing_vendor_id FROM vendor_listings WHERE id = NEW.vendor_listing_id;
    IF v_listing_vendor_id IS NOT NULL AND v_listing_vendor_id != NEW.vendor_id THEN
      RAISE EXCEPTION 'Cross-tenant violation: Review listing vendor (%) does not match review vendor (%)',
        v_listing_vendor_id, NEW.vendor_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_check_verified_review_vendor_match
BEFORE INSERT OR UPDATE ON "verified_reviews"
FOR EACH ROW
EXECUTE FUNCTION fn_check_verified_review_vendor_match();

-- 2. Ensure conversation branch matches conversation vendor
CREATE OR REPLACE FUNCTION fn_check_conversation_branch_tenant()
RETURNS TRIGGER AS $$
DECLARE
  v_branch_vendor_id UUID;
BEGIN
  IF NEW.branch_id IS NOT NULL THEN
    SELECT vendor_id INTO v_branch_vendor_id FROM vendor_branches WHERE id = NEW.branch_id;
    IF v_branch_vendor_id IS NOT NULL AND v_branch_vendor_id != NEW.vendor_id THEN
      RAISE EXCEPTION 'Cross-tenant violation: Conversation branch vendor (%) does not match conversation vendor (%)',
        v_branch_vendor_id, NEW.vendor_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_check_conversation_branch_tenant
BEFORE INSERT OR UPDATE ON "vendor_conversations"
FOR EACH ROW
EXECUTE FUNCTION fn_check_conversation_branch_tenant();

-- -------------------------------------------------------------------------
-- ROW LEVEL SECURITY (RLS)
-- -------------------------------------------------------------------------

ALTER TABLE "social_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "post_media" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "post_listing_tags" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_follows" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "post_reactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "post_comments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "hashtags" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "post_hashtags" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "content_reports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "moderation_actions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "verified_reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "review_responses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vendor_conversations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conversation_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conversation_participants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notification_preferences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transactional_outbox_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "discovery_trending_snapshots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ai_interaction_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ai_interaction_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ai_tool_executions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ai_search_query_logs" ENABLE ROW LEVEL SECURITY;

