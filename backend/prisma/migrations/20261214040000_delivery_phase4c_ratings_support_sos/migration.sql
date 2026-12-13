-- =========================================================================
-- WYNKIE Smart Delivery — Phase 4C: Three-Way Ratings, Support Tickets & SOS
-- =========================================================================

CREATE TABLE "delivery_ratings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "delivery_task_id" UUID NOT NULL,
    "rater_user_id" UUID NOT NULL,
    "ratee_user_id" UUID,
    "vendor_id" UUID,
    "rating_direction" VARCHAR(30) NOT NULL,
    "score" INTEGER NOT NULL,
    "categories" JSONB,
    "feedback" TEXT,
    "moderation_status" VARCHAR(20) NOT NULL DEFAULT 'PUBLISHED',
    "moderation_reason" TEXT,
    "moderated_by_user_id" UUID,
    "moderated_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_ratings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_dr_score" CHECK ("score" >= 1 AND "score" <= 5),
    CONSTRAINT "chk_dr_direction" CHECK ("rating_direction" IN ('CUSTOMER_TO_PARTNER', 'VENDOR_TO_PARTNER', 'PARTNER_TO_CUSTOMER', 'PARTNER_TO_VENDOR')),
    CONSTRAINT "chk_dr_mod_status" CHECK ("moderation_status" IN ('PUBLISHED', 'HIDDEN', 'FLAGGED'))
);

CREATE TABLE "delivery_support_tickets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ticket_number" VARCHAR(50) NOT NULL,
    "reporter_user_id" UUID NOT NULL,
    "reporter_role" VARCHAR(30) NOT NULL,
    "vendor_id" UUID,
    "delivery_task_id" UUID,
    "batch_id" UUID,
    "district_id" UUID,
    "category" VARCHAR(40) NOT NULL,
    "priority" VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    "status" VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    "assigned_to_user_id" UUID,
    "subject" VARCHAR(200) NOT NULL,
    "description" TEXT NOT NULL,
    "attachment_media_ids" JSONB,
    "resolution_summary" TEXT,
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_support_tickets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_dst_status" CHECK ("status" IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'REOPENED')),
    CONSTRAINT "chk_dst_priority" CHECK ("priority" IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT'))
);

CREATE TABLE "delivery_support_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ticket_id" UUID NOT NULL,
    "sender_user_id" UUID NOT NULL,
    "sender_role" VARCHAR(30) NOT NULL,
    "body" TEXT NOT NULL,
    "is_internal_note" BOOLEAN NOT NULL DEFAULT false,
    "attachment_media_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_support_messages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "delivery_safety_incidents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "incident_number" VARCHAR(50) NOT NULL,
    "reporter_user_id" UUID NOT NULL,
    "reporter_role" VARCHAR(30) NOT NULL,
    "incident_type" VARCHAR(40) NOT NULL,
    "severity" VARCHAR(20) NOT NULL DEFAULT 'HIGH',
    "status" VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    "delivery_task_id" UUID,
    "batch_id" UUID,
    "district_id" UUID,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "description" TEXT NOT NULL,
    "idempotency_key" VARCHAR(120) NOT NULL,
    "acknowledged_by_user_id" UUID,
    "acknowledged_at" TIMESTAMPTZ(6),
    "resolved_by_user_id" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "resolution_notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_safety_incidents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_dsi_status" CHECK ("status" IN ('OPEN', 'ACKNOWLEDGED', 'ESCALATED', 'RESOLVED', 'CLOSED')),
    CONSTRAINT "chk_dsi_severity" CHECK ("severity" IN ('HIGH', 'CRITICAL'))
);

CREATE UNIQUE INDEX "delivery_ratings_delivery_task_id_rater_user_id_rating_direction_key" ON "delivery_ratings"("delivery_task_id", "rater_user_id", "rating_direction");
CREATE UNIQUE INDEX "delivery_support_tickets_ticket_number_key" ON "delivery_support_tickets"("ticket_number");
CREATE UNIQUE INDEX "delivery_safety_incidents_incident_number_key" ON "delivery_safety_incidents"("incident_number");
CREATE UNIQUE INDEX "delivery_safety_incidents_idempotency_key_key" ON "delivery_safety_incidents"("idempotency_key");

CREATE INDEX "delivery_ratings_ratee_user_id_moderation_status_idx" ON "delivery_ratings"("ratee_user_id", "moderation_status");
CREATE INDEX "delivery_ratings_vendor_id_moderation_status_idx" ON "delivery_ratings"("vendor_id", "moderation_status");
CREATE INDEX "delivery_support_tickets_reporter_user_id_status_idx" ON "delivery_support_tickets"("reporter_user_id", "status");
CREATE INDEX "delivery_support_tickets_district_id_status_idx" ON "delivery_support_tickets"("district_id", "status");
CREATE INDEX "delivery_support_tickets_vendor_id_status_idx" ON "delivery_support_tickets"("vendor_id", "status");
CREATE INDEX "delivery_support_messages_ticket_id_created_at_idx" ON "delivery_support_messages"("ticket_id", "created_at");
CREATE INDEX "delivery_safety_incidents_district_id_status_idx" ON "delivery_safety_incidents"("district_id", "status");
CREATE INDEX "delivery_safety_incidents_reporter_user_id_status_idx" ON "delivery_safety_incidents"("reporter_user_id", "status");
CREATE INDEX "delivery_safety_incidents_status_severity_idx" ON "delivery_safety_incidents"("status", "severity");

ALTER TABLE "delivery_ratings" ADD CONSTRAINT "delivery_ratings_delivery_task_id_fkey" FOREIGN KEY ("delivery_task_id") REFERENCES "delivery_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "delivery_ratings" ADD CONSTRAINT "delivery_ratings_rater_user_id_fkey" FOREIGN KEY ("rater_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "delivery_ratings" ADD CONSTRAINT "delivery_ratings_ratee_user_id_fkey" FOREIGN KEY ("ratee_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "delivery_ratings" ADD CONSTRAINT "delivery_ratings_moderated_by_user_id_fkey" FOREIGN KEY ("moderated_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "delivery_support_tickets" ADD CONSTRAINT "delivery_support_tickets_reporter_user_id_fkey" FOREIGN KEY ("reporter_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "delivery_support_tickets" ADD CONSTRAINT "delivery_support_tickets_assigned_to_user_id_fkey" FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "delivery_support_tickets" ADD CONSTRAINT "delivery_support_tickets_delivery_task_id_fkey" FOREIGN KEY ("delivery_task_id") REFERENCES "delivery_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "delivery_support_tickets" ADD CONSTRAINT "delivery_support_tickets_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "delivery_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "delivery_support_tickets" ADD CONSTRAINT "delivery_support_tickets_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "platform_districts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "delivery_support_messages" ADD CONSTRAINT "delivery_support_messages_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "delivery_support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "delivery_support_messages" ADD CONSTRAINT "delivery_support_messages_sender_user_id_fkey" FOREIGN KEY ("sender_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "delivery_safety_incidents" ADD CONSTRAINT "delivery_safety_incidents_reporter_user_id_fkey" FOREIGN KEY ("reporter_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "delivery_safety_incidents" ADD CONSTRAINT "delivery_safety_incidents_acknowledged_by_user_id_fkey" FOREIGN KEY ("acknowledged_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "delivery_safety_incidents" ADD CONSTRAINT "delivery_safety_incidents_resolved_by_user_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "delivery_safety_incidents" ADD CONSTRAINT "delivery_safety_incidents_delivery_task_id_fkey" FOREIGN KEY ("delivery_task_id") REFERENCES "delivery_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "delivery_safety_incidents" ADD CONSTRAINT "delivery_safety_incidents_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "delivery_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "delivery_safety_incidents" ADD CONSTRAINT "delivery_safety_incidents_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "platform_districts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
