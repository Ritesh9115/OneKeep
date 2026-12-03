-- WYNKIE Phase 2 Final Remediation: Vendor-Scoped Barcode Uniqueness for ProductIdentifier
-- Allows multiple vendors to sell the same canonical GTIN/EAN while preventing
-- the SAME vendor from registering the same barcode across multiple variants (even concurrently).
--
-- PREFLIGHT DUPLICATE REPORT QUERY (run read-only before applying index in production):
-- SELECT vl.vendor_id, pi.id_type, pi.id_value, COUNT(*) AS duplicate_count
-- FROM product_identifiers pi
-- JOIN listing_variants lv ON lv.id = pi.listing_variant_id
-- JOIN vendor_listings vl ON vl.id = lv.listing_id
-- GROUP BY vl.vendor_id, pi.id_type, pi.id_value
-- HAVING COUNT(*) > 1;

ALTER TABLE "product_identifiers"
  ADD COLUMN IF NOT EXISTS "vendor_id" UUID;

UPDATE "product_identifiers" pi
SET "vendor_id" = vl."vendor_id"
FROM "listing_variants" lv
JOIN "vendor_listings" vl ON vl."id" = lv."listing_id"
WHERE pi."listing_variant_id" = lv."id"
  AND pi."vendor_id" IS NULL;

CREATE INDEX IF NOT EXISTS "product_identifiers_vendor_id_idx"
  ON "product_identifiers" ("vendor_id");

CREATE UNIQUE INDEX IF NOT EXISTS "uq_product_identifiers_vendor_type_val"
  ON "product_identifiers" ("vendor_id", "id_type", "id_value")
  WHERE "vendor_id" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_product_identifiers_listing_variant_type_val"
  ON "product_identifiers" ("listing_variant_id", "id_type", "id_value")
  WHERE "listing_variant_id" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_product_identifiers_catalog_variant_type_val"
  ON "product_identifiers" ("catalog_variant_id", "id_type", "id_value")
  WHERE "catalog_variant_id" IS NOT NULL;
