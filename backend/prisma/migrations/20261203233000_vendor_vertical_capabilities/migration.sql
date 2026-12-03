-- WYNKIE Phase 3B: Multi-Vertical Vendor Capabilities (Local / Unapplied)
-- Enables vendors to operate across multiple verticals with admin approval and optional branch scoping,
-- while preserving backward compatibility with legacy vendors.business_type.
--
-- PREFLIGHT CHECK QUERY (run read-only before applying in production):
-- SELECT id, business_name, business_type, status
-- FROM vendors
-- WHERE business_type IS NULL OR business_type = '';

CREATE TABLE IF NOT EXISTS "vendor_vertical_capabilities" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "vendor_id" UUID NOT NULL,
  "vertical" VARCHAR(50) NOT NULL,
  "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING_REVIEW',
  "branch_ids_json" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "approved_by_user_id" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "rejection_reason" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

  CONSTRAINT "vendor_vertical_capabilities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "vendor_vertical_capabilities_vendor_id_fkey"
    FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "vendor_vertical_capabilities_vendor_id_vertical_key"
  ON "vendor_vertical_capabilities" ("vendor_id", "vertical");

CREATE INDEX IF NOT EXISTS "vendor_vertical_capabilities_vendor_id_status_idx"
  ON "vendor_vertical_capabilities" ("vendor_id", "status");

CREATE INDEX IF NOT EXISTS "vendor_vertical_capabilities_vertical_status_idx"
  ON "vendor_vertical_capabilities" ("vertical", "status");

-- Backfill ACTIVE capability rows for existing approved/active vendors from their legacy business_type
INSERT INTO "vendor_vertical_capabilities" ("vendor_id", "vertical", "status", "approved_at")
SELECT
  v."id",
  CASE UPPER(COALESCE(v."business_type", 'RETAIL'))
    WHEN 'GROCERY' THEN 'GROCERY'
    WHEN 'GROCERIES' THEN 'GROCERY'
    WHEN 'PHARMACY' THEN 'PHARMACY'
    WHEN 'PHARMACIES' THEN 'PHARMACY'
    WHEN 'HEALTHCARE' THEN 'PHARMACY'
    WHEN 'MEDICAL' THEN 'PHARMACY'
    WHEN 'FOOD_BEVERAGE' THEN 'FOOD_BEVERAGE'
    WHEN 'FOOD_AND_BEVERAGE' THEN 'FOOD_BEVERAGE'
    WHEN 'FOOD' THEN 'FOOD_BEVERAGE'
    WHEN 'RESTAURANT' THEN 'FOOD_BEVERAGE'
    WHEN 'RESTAURANTS' THEN 'FOOD_BEVERAGE'
    WHEN 'SERVICE' THEN 'SERVICE'
    WHEN 'SERVICES' THEN 'SERVICE'
    WHEN 'RENTAL' THEN 'RENTAL'
    WHEN 'RENTALS' THEN 'RENTAL'
    ELSE 'RETAIL'
  END,
  'ACTIVE',
  now()
FROM "vendors" v
WHERE UPPER(COALESCE(v."status", '')) IN ('ACTIVE', 'APPROVED', 'ACTIVE_APPROVED')
ON CONFLICT ("vendor_id", "vertical") DO NOTHING;
