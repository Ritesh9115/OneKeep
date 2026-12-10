-- =========================================================================
-- WYNKIE Admin Phase 3 — Commission Policies, Category Proposals,
-- Platform Config Policies & Employee Performance Reviews
-- Additive, forward-only migration
-- =========================================================================

CREATE TABLE IF NOT EXISTS "commission_policies" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "policy_code" VARCHAR(80) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "scope_type" VARCHAR(30) NOT NULL DEFAULT 'GLOBAL',
  "vertical_type" VARCHAR(40),
  "order_type" VARCHAR(40),
  "vendor_id" UUID,
  "region_id" UUID,
  "district_id" UUID,
  "commission_rate" DECIMAL(5, 2) NOT NULL,
  "min_fee_amount" DECIMAL(12, 2),
  "max_fee_amount" DECIMAL(12, 2),
  "status" VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
  "effective_from" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effective_to" TIMESTAMPTZ(6),
  "notes" TEXT,
  "created_by_user_id" UUID,
  "approved_by_user_id" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "commission_policies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "commission_policies_policy_code_version_key" UNIQUE ("policy_code", "version"),
  CONSTRAINT "commission_policies_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "commission_policies_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "platform_regions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "commission_policies_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "platform_districts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "commission_policies_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "commission_policies_approved_by_user_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "commission_policies_status_effective_from_idx" ON "commission_policies"("status", "effective_from");
CREATE INDEX IF NOT EXISTS "commission_policies_vertical_type_order_type_idx" ON "commission_policies"("vertical_type", "order_type");
CREATE INDEX IF NOT EXISTS "commission_policies_region_id_district_id_idx" ON "commission_policies"("region_id", "district_id");
CREATE INDEX IF NOT EXISTS "commission_policies_vendor_id_idx" ON "commission_policies"("vendor_id");

CREATE TABLE IF NOT EXISTS "category_proposals" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "proposal_number" VARCHAR(50) NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "slug" VARCHAR(120) NOT NULL,
  "parent_category_id" UUID,
  "vertical_type" VARCHAR(30) NOT NULL DEFAULT 'PRODUCT',
  "scope_level" VARCHAR(20) NOT NULL,
  "region_id" UUID,
  "district_id" UUID,
  "required_approver" VARCHAR(40) NOT NULL,
  "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL',
  "rationale" TEXT,
  "rejection_reason" TEXT,
  "created_category_id" UUID,
  "proposed_by_user_id" UUID,
  "reviewed_by_user_id" UUID,
  "reviewed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "category_proposals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "category_proposals_proposal_number_key" UNIQUE ("proposal_number"),
  CONSTRAINT "category_proposals_parent_category_id_fkey" FOREIGN KEY ("parent_category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "category_proposals_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "platform_regions"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "category_proposals_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "platform_districts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "category_proposals_proposed_by_user_id_fkey" FOREIGN KEY ("proposed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "category_proposals_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "category_proposals_status_required_approver_idx" ON "category_proposals"("status", "required_approver");
CREATE INDEX IF NOT EXISTS "category_proposals_region_id_district_id_idx" ON "category_proposals"("region_id", "district_id");

CREATE TABLE IF NOT EXISTS "platform_config_policies" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "config_key" VARCHAR(80) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "scope_type" VARCHAR(20) NOT NULL DEFAULT 'GLOBAL',
  "region_id" UUID,
  "district_id" UUID,
  "value_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "status" VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
  "effective_from" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "notes" TEXT,
  "created_by_user_id" UUID,
  "approved_by_user_id" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "platform_config_policies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "platform_config_policies_config_key_scope_type_version_key" UNIQUE ("config_key", "scope_type", "version"),
  CONSTRAINT "platform_config_policies_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "platform_regions"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "platform_config_policies_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "platform_districts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "platform_config_policies_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "platform_config_policies_approved_by_user_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "platform_config_policies_config_key_status_idx" ON "platform_config_policies"("config_key", "status");
CREATE INDEX IF NOT EXISTS "platform_config_policies_region_id_district_id_idx" ON "platform_config_policies"("region_id", "district_id");

CREATE TABLE IF NOT EXISTS "employee_performance_reviews" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "employee_id" UUID NOT NULL,
  "reviewer_employee_id" UUID,
  "role_at_review" VARCHAR(50) NOT NULL,
  "period_start" TIMESTAMPTZ(6) NOT NULL,
  "period_end" TIMESTAMPTZ(6) NOT NULL,
  "manager_score" DECIMAL(4, 2),
  "metrics_snapshot_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "scoring_formula_note" TEXT,
  "manager_comments" TEXT,
  "employee_comment" TEXT,
  "dispute_status" VARCHAR(30) NOT NULL DEFAULT 'NONE',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "employee_performance_reviews_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "employee_performance_reviews_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "employee_performance_reviews_reviewer_employee_id_fkey" FOREIGN KEY ("reviewer_employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "employee_performance_reviews_employee_id_period_end_idx" ON "employee_performance_reviews"("employee_id", "period_end");
