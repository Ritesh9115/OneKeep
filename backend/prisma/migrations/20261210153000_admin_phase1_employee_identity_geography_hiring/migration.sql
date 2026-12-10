-- =========================================================================
-- WYNKIE Admin Phase 1: Employee Identity, Geography Hierarchy & Hiring
-- Forward-only, additive migration (zero destructive DDL).
-- =========================================================================

-- 1. Track password credential establishment on canonical users (Google signup password setup)
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "password_set_at" TIMESTAMPTZ(6);

-- 2. Platform Regions (Country -> Region -> District)
CREATE TABLE IF NOT EXISTS "platform_regions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "region_code" VARCHAR(50) NOT NULL,
  "name" VARCHAR(150) NOT NULL,
  "country_code" CHAR(2) NOT NULL DEFAULT 'IN',
  "description" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_regions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "platform_regions_region_code_key" ON "platform_regions"("region_code");
CREATE INDEX IF NOT EXISTS "platform_regions_country_code_idx" ON "platform_regions"("country_code");
CREATE INDEX IF NOT EXISTS "platform_regions_is_active_idx" ON "platform_regions"("is_active");

-- 3. Link existing platform_districts to platform_regions (additive nullable FK)
ALTER TABLE "platform_districts"
  ADD COLUMN IF NOT EXISTS "region_id" UUID;

CREATE INDEX IF NOT EXISTS "platform_districts_region_id_idx" ON "platform_districts"("region_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'platform_districts_region_id_fkey'
  ) THEN
    ALTER TABLE "platform_districts"
      ADD CONSTRAINT "platform_districts_region_id_fkey"
      FOREIGN KEY ("region_id") REFERENCES "platform_regions"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 4. Atomic Employee ID Sequence Table (distinct ranges for CORE_ADMIN and WORKFORCE)
CREATE TABLE IF NOT EXISTS "employee_id_sequences" (
  "sequence_key" VARCHAR(40) NOT NULL,
  "next_value" INTEGER NOT NULL DEFAULT 1,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "employee_id_sequences_pkey" PRIMARY KEY ("sequence_key")
);

INSERT INTO "employee_id_sequences" ("sequence_key", "next_value")
VALUES ('CORE_ADMIN', 1), ('WORKFORCE', 1)
ON CONFLICT ("sequence_key") DO NOTHING;

-- 5. Central Employee Registry
CREATE TABLE IF NOT EXISTS "employees" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "employee_id" VARCHAR(16) NOT NULL,
  "id_range" VARCHAR(20) NOT NULL,
  "user_id" UUID NOT NULL,
  "full_name" VARCHAR(150) NOT NULL,
  "private_email" VARCHAR(255) NOT NULL,
  "avatar_media_id" UUID,
  "primary_role" VARCHAR(50) NOT NULL,
  "department" VARCHAR(60) NOT NULL DEFAULT 'OPERATIONS',
  "reporting_manager_id" UUID,
  "status" VARCHAR(30) NOT NULL DEFAULT 'INVITED',
  "invitation_status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
  "mfa_required" BOOLEAN NOT NULL DEFAULT true,
  "mfa_enrolled" BOOLEAN NOT NULL DEFAULT false,
  "hired_by_user_id" UUID,
  "joined_at" TIMESTAMPTZ(6),
  "activated_at" TIMESTAMPTZ(6),
  "suspended_at" TIMESTAMPTZ(6),
  "terminated_at" TIMESTAMPTZ(6),
  "status_reason" TEXT,
  "last_login_at" TIMESTAMPTZ(6),
  "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "employees_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "employees_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "employees_reporting_manager_id_fkey" FOREIGN KEY ("reporting_manager_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "employees_employee_id_key" ON "employees"("employee_id");
CREATE UNIQUE INDEX IF NOT EXISTS "employees_user_id_key" ON "employees"("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "employees_private_email_key" ON "employees"("private_email");
CREATE INDEX IF NOT EXISTS "employees_primary_role_idx" ON "employees"("primary_role");
CREATE INDEX IF NOT EXISTS "employees_status_idx" ON "employees"("status");
CREATE INDEX IF NOT EXISTS "employees_department_idx" ON "employees"("department");

-- 6. Employee Geographic & Role Assignments (immutable history via effective_from/effective_to)
CREATE TABLE IF NOT EXISTS "employee_assignments" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "employee_id" UUID NOT NULL,
  "role_code" VARCHAR(50) NOT NULL,
  "scope_level" VARCHAR(20) NOT NULL,
  "region_id" UUID,
  "district_id" UUID,
  "is_primary" BOOLEAN NOT NULL DEFAULT true,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "assigned_by_user_id" UUID,
  "effective_from" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effective_to" TIMESTAMPTZ(6),
  "transfer_reason" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "employee_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "employee_assignments_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "employee_assignments_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "platform_regions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "employee_assignments_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "platform_districts"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "employee_assignments_employee_id_is_active_idx" ON "employee_assignments"("employee_id", "is_active");
CREATE INDEX IF NOT EXISTS "employee_assignments_region_id_idx" ON "employee_assignments"("region_id");
CREATE INDEX IF NOT EXISTS "employee_assignments_district_id_idx" ON "employee_assignments"("district_id");
CREATE INDEX IF NOT EXISTS "employee_assignments_role_code_idx" ON "employee_assignments"("role_code");

-- 7. Hiring Requests & Approval Workflow
CREATE TABLE IF NOT EXISTS "hiring_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "request_number" VARCHAR(50) NOT NULL,
  "requested_by_employee_id" UUID,
  "requested_by_user_id" UUID NOT NULL,
  "target_role" VARCHAR(50) NOT NULL,
  "department" VARCHAR(60) NOT NULL DEFAULT 'OPERATIONS',
  "candidate_name" VARCHAR(150) NOT NULL,
  "candidate_email" VARCHAR(255) NOT NULL,
  "scope_level" VARCHAR(20) NOT NULL,
  "region_id" UUID,
  "district_id" UUID,
  "reporting_manager_id" UUID,
  "justification" TEXT,
  "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL',
  "required_approver_role" VARCHAR(50) NOT NULL,
  "reviewed_by_user_id" UUID,
  "reviewed_at" TIMESTAMPTZ(6),
  "review_notes" TEXT,
  "created_employee_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "hiring_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "hiring_requests_request_number_key" UNIQUE ("request_number"),
  CONSTRAINT "hiring_requests_requested_by_employee_id_fkey" FOREIGN KEY ("requested_by_employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "hiring_requests_requested_by_user_id_fkey" FOREIGN KEY ("requested_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "hiring_requests_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "hiring_requests_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "platform_regions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "hiring_requests_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "platform_districts"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "hiring_requests_status_required_approver_role_idx" ON "hiring_requests"("status", "required_approver_role");
CREATE INDEX IF NOT EXISTS "hiring_requests_region_id_idx" ON "hiring_requests"("region_id");
CREATE INDEX IF NOT EXISTS "hiring_requests_district_id_idx" ON "hiring_requests"("district_id");
