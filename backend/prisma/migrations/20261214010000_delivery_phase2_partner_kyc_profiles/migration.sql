-- =========================================================================
-- WYNKIE SMART DELIVERY — PHASE 2
-- Forward-only additive migration:
-- 1. Extend delivery_partner_applications with personal, address, vehicle,
--    emergency contact, masked PAN/bank metadata, agreement, training, and
--    background verification fields + district index.
-- 2. Create delivery_partner_profiles (1:1 operational eligibility profile).
-- 3. Create delivery_partner_documents (private MediaAsset KYC documents).
-- =========================================================================

-- 1. Extend delivery_partner_applications
ALTER TABLE "delivery_partner_applications"
  ADD COLUMN IF NOT EXISTS "date_of_birth" DATE,
  ADD COLUMN IF NOT EXISTS "address_line1" VARCHAR(255),
  ADD COLUMN IF NOT EXISTS "postal_code" VARCHAR(20),
  ADD COLUMN IF NOT EXISTS "district_id" UUID,
  ADD COLUMN IF NOT EXISTS "vehicle_category" VARCHAR(30),
  ADD COLUMN IF NOT EXISTS "vehicle_registration_number" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "emergency_contact_name" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "emergency_contact_phone" VARCHAR(20),
  ADD COLUMN IF NOT EXISTS "pan_last4" CHAR(4),
  ADD COLUMN IF NOT EXISTS "bank_account_last4" CHAR(4),
  ADD COLUMN IF NOT EXISTS "ifsc_code" VARCHAR(20),
  ADD COLUMN IF NOT EXISTS "account_holder_name" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "bank_verification_status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "agreement_accepted_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "agreement_version" VARCHAR(30),
  ADD COLUMN IF NOT EXISTS "training_completed_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "assessment_score" INTEGER,
  ADD COLUMN IF NOT EXISTS "assessment_passed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "background_check_status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "background_check_ref" VARCHAR(100),
  ADD COLUMN IF NOT EXISTS "submitted_at" TIMESTAMPTZ(6);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'delivery_partner_applications_district_id_fkey'
  ) THEN
    ALTER TABLE "delivery_partner_applications"
      ADD CONSTRAINT "delivery_partner_applications_district_id_fkey"
      FOREIGN KEY ("district_id") REFERENCES "platform_districts"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "delivery_partner_applications_district_id_status_idx"
  ON "delivery_partner_applications"("district_id", "status");

-- Backfill vehicle_category from existing vehicle_type where null
UPDATE "delivery_partner_applications"
SET "vehicle_category" = "vehicle_type"
WHERE "vehicle_category" IS NULL AND "vehicle_type" IS NOT NULL;

ALTER TABLE "delivery_partner_applications" DROP CONSTRAINT IF EXISTS "chk_dpa_status";
ALTER TABLE "delivery_partner_applications" ADD CONSTRAINT "chk_dpa_status"
  CHECK ("status" IN (
    'DRAFT',
    'PENDING',
    'SUBMITTED',
    'UNDER_REVIEW',
    'CHANGES_REQUESTED',
    'APPROVED',
    'REJECTED'
  ));

ALTER TABLE "delivery_partner_applications" DROP CONSTRAINT IF EXISTS "chk_dpa_bank_verification_status";
ALTER TABLE "delivery_partner_applications" ADD CONSTRAINT "chk_dpa_bank_verification_status"
  CHECK ("bank_verification_status" IN ('PENDING', 'VERIFIED', 'REJECTED', 'CHANGES_REQUESTED'));

ALTER TABLE "delivery_partner_applications" DROP CONSTRAINT IF EXISTS "chk_dpa_background_check_status";
ALTER TABLE "delivery_partner_applications" ADD CONSTRAINT "chk_dpa_background_check_status"
  CHECK ("background_check_status" IN ('PENDING', 'IN_PROGRESS', 'PASSED', 'VERIFIED', 'FAILED', 'REJECTED'));

-- 2. Create delivery_partner_profiles
CREATE TABLE IF NOT EXISTS "delivery_partner_profiles" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "application_id" UUID,
  "employee_id" UUID,
  "primary_district_id" UUID,
  "vehicle_category" VARCHAR(30) NOT NULL,
  "identity_kyc_verified" BOOLEAN NOT NULL DEFAULT false,
  "vehicle_kyc_verified" BOOLEAN NOT NULL DEFAULT false,
  "bank_kyc_verified" BOOLEAN NOT NULL DEFAULT false,
  "documents_verified" BOOLEAN NOT NULL DEFAULT false,
  "background_verified" BOOLEAN NOT NULL DEFAULT false,
  "training_completed" BOOLEAN NOT NULL DEFAULT false,
  "agreement_signed" BOOLEAN NOT NULL DEFAULT false,
  "activation_status" VARCHAR(30) NOT NULL DEFAULT 'PENDING_ACTIVATION',
  "is_available" BOOLEAN NOT NULL DEFAULT false,
  "activated_by_user_id" UUID,
  "activated_at" TIMESTAMPTZ(6),
  "suspended_reason" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "delivery_partner_profiles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "delivery_partner_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "delivery_partner_profiles_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "delivery_partner_applications"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "delivery_partner_profiles_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "delivery_partner_profiles_primary_district_id_fkey" FOREIGN KEY ("primary_district_id") REFERENCES "platform_districts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "delivery_partner_profiles_activated_by_user_id_fkey" FOREIGN KEY ("activated_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "chk_dpp_activation_status" CHECK ("activation_status" IN ('PENDING_ACTIVATION', 'ACTIVE', 'PAUSED', 'SUSPENDED', 'TERMINATED')),
  CONSTRAINT "chk_dpp_vehicle_category" CHECK ("vehicle_category" IN ('BICYCLE', 'NONE', 'EV_TWO_WHEELER', 'SCOOTER', 'MOTORCYCLE', 'VAN'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "delivery_partner_profiles_user_id_key" ON "delivery_partner_profiles"("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "delivery_partner_profiles_application_id_key" ON "delivery_partner_profiles"("application_id");
CREATE UNIQUE INDEX IF NOT EXISTS "delivery_partner_profiles_employee_id_key" ON "delivery_partner_profiles"("employee_id");
CREATE INDEX IF NOT EXISTS "delivery_partner_profiles_activation_status_idx" ON "delivery_partner_profiles"("activation_status");
CREATE INDEX IF NOT EXISTS "delivery_partner_profiles_primary_district_id_activation_st_idx" ON "delivery_partner_profiles"("primary_district_id", "activation_status");

-- 3. Create delivery_partner_documents
CREATE TABLE IF NOT EXISTS "delivery_partner_documents" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "application_id" UUID NOT NULL,
  "partner_profile_id" UUID,
  "media_asset_id" UUID NOT NULL,
  "document_type" VARCHAR(40) NOT NULL,
  "review_status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
  "expires_at" TIMESTAMPTZ(6),
  "reviewed_by_user_id" UUID,
  "reviewed_at" TIMESTAMPTZ(6),
  "review_notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "delivery_partner_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "delivery_partner_documents_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "delivery_partner_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "delivery_partner_documents_partner_profile_id_fkey" FOREIGN KEY ("partner_profile_id") REFERENCES "delivery_partner_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "delivery_partner_documents_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "delivery_partner_documents_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "chk_dpd_document_type" CHECK ("document_type" IN ('PROFILE_PHOTO', 'IDENTITY_PROOF', 'ADDRESS_PROOF', 'PAN_CARD', 'BANK_PROOF', 'DRIVING_LICENSE', 'VEHICLE_RC', 'VEHICLE_INSURANCE', 'VEHICLE_PUC', 'RENTAL_AUTHORIZATION')),
  CONSTRAINT "chk_dpd_review_status" CHECK ("review_status" IN ('PENDING', 'VERIFIED', 'REJECTED', 'CHANGES_REQUESTED'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "delivery_partner_documents_application_id_document_type_key" ON "delivery_partner_documents"("application_id", "document_type");
CREATE INDEX IF NOT EXISTS "delivery_partner_documents_partner_profile_id_review_status_idx" ON "delivery_partner_documents"("partner_profile_id", "review_status");
CREATE INDEX IF NOT EXISTS "delivery_partner_documents_media_asset_id_idx" ON "delivery_partner_documents"("media_asset_id");
