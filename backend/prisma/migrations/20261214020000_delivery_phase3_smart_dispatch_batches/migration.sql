-- =========================================================================
-- WYNKIE Smart Delivery — Phase 3: Smart Dispatch, Batches & Route Optimization
-- Forward-only additive migration. Does NOT alter previous migrations or
-- existing delivery_tasks statuses/constraints.
-- =========================================================================

CREATE TABLE "delivery_batches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "batch_number" VARCHAR(50) NOT NULL,
    "branch_id" UUID NOT NULL,
    "district_id" UUID,
    "assigned_partner_id" UUID,
    "created_by_user_id" UUID,
    "status" VARCHAR(30) NOT NULL DEFAULT 'ASSIGNED',
    "delivery_type" VARCHAR(20) NOT NULL DEFAULT 'STANDARD',
    "provider_name" VARCHAR(50) NOT NULL DEFAULT 'WYNKIE_FLEET',
    "routing_provider" VARCHAR(50) NOT NULL,
    "routing_profile" VARCHAR(50) NOT NULL DEFAULT 'driving',
    "routing_version" VARCHAR(40) NOT NULL DEFAULT 'v1',
    "h3_resolution" INTEGER NOT NULL DEFAULT 8,
    "total_distance_meters" INTEGER NOT NULL,
    "total_duration_seconds" INTEGER NOT NULL,
    "individual_distance_meters" INTEGER,
    "individual_duration_seconds" INTEGER,
    "savings_distance_meters" INTEGER,
    "savings_duration_seconds" INTEGER,
    "route_geometry" JSONB,
    "plan_snapshot" JSONB NOT NULL,
    "idempotency_key" VARCHAR(120) NOT NULL,
    "cancellation_reason" TEXT,
    "assigned_at" TIMESTAMPTZ(6),
    "accepted_at" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_batches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_db_status" CHECK ("status" IN ('ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
    CONSTRAINT "chk_db_delivery_type" CHECK ("delivery_type" IN ('STANDARD', 'EXPRESS')),
    CONSTRAINT "chk_db_distance_nonneg" CHECK ("total_distance_meters" >= 0 AND "total_duration_seconds" >= 0)
);

CREATE TABLE "delivery_batch_tasks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "batch_id" UUID NOT NULL,
    "delivery_task_id" UUID NOT NULL,
    "stop_sequence" INTEGER NOT NULL,
    "leg_distance_meters" INTEGER NOT NULL,
    "leg_duration_seconds" INTEGER NOT NULL,
    "estimated_arrival_at" TIMESTAMPTZ(6),
    "membership_status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "h3_cell" VARCHAR(20),
    "added_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "delivery_batch_tasks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_dbt_stop_sequence" CHECK ("stop_sequence" >= 1 AND "stop_sequence" <= 5),
    CONSTRAINT "chk_dbt_membership_status" CHECK ("membership_status" IN ('ACTIVE', 'COMPLETED', 'REMOVED', 'CANCELLED')),
    CONSTRAINT "chk_dbt_leg_nonneg" CHECK ("leg_distance_meters" >= 0 AND "leg_duration_seconds" >= 0)
);

-- Unique constraints
CREATE UNIQUE INDEX "delivery_batches_batch_number_key" ON "delivery_batches"("batch_number");
CREATE UNIQUE INDEX "delivery_batches_idempotency_key_key" ON "delivery_batches"("idempotency_key");
CREATE UNIQUE INDEX "delivery_batch_tasks_batch_id_delivery_task_id_key" ON "delivery_batch_tasks"("batch_id", "delivery_task_id");
CREATE UNIQUE INDEX "delivery_batch_tasks_batch_id_stop_sequence_key" ON "delivery_batch_tasks"("batch_id", "stop_sequence");

-- Critical DB-level invariant: a delivery task can belong to AT MOST ONE active batch at a time
CREATE UNIQUE INDEX "uq_dbt_active_task" ON "delivery_batch_tasks"("delivery_task_id") WHERE "is_active" = true;

-- Lookup indexes
CREATE INDEX "delivery_batches_branch_id_status_idx" ON "delivery_batches"("branch_id", "status");
CREATE INDEX "delivery_batches_district_id_status_idx" ON "delivery_batches"("district_id", "status");
CREATE INDEX "delivery_batches_assigned_partner_id_status_idx" ON "delivery_batches"("assigned_partner_id", "status");
CREATE INDEX "delivery_batches_status_idx" ON "delivery_batches"("status");
CREATE INDEX "delivery_batch_tasks_delivery_task_id_is_active_idx" ON "delivery_batch_tasks"("delivery_task_id", "is_active");
CREATE INDEX "delivery_batch_tasks_batch_id_is_active_idx" ON "delivery_batch_tasks"("batch_id", "is_active");

-- Foreign keys
ALTER TABLE "delivery_batches"
    ADD CONSTRAINT "delivery_batches_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "delivery_batches"
    ADD CONSTRAINT "delivery_batches_district_id_fkey"
    FOREIGN KEY ("district_id") REFERENCES "platform_districts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "delivery_batches"
    ADD CONSTRAINT "delivery_batches_assigned_partner_id_fkey"
    FOREIGN KEY ("assigned_partner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "delivery_batches"
    ADD CONSTRAINT "delivery_batches_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "delivery_batch_tasks"
    ADD CONSTRAINT "delivery_batch_tasks_batch_id_fkey"
    FOREIGN KEY ("batch_id") REFERENCES "delivery_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "delivery_batch_tasks"
    ADD CONSTRAINT "delivery_batch_tasks_delivery_task_id_fkey"
    FOREIGN KEY ("delivery_task_id") REFERENCES "delivery_tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
