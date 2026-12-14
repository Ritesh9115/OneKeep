-- =========================================================================
-- WYNKIE — Synchronize vendors.status & vendor_memberships.status CHECK constraints
-- Forward-only additive migration adding CHANGES_REQUESTED, REJECTED,
-- PAUSED, OFFBOARDING, CLOSED to chk_vendors_status (matching VendorRepository).
-- =========================================================================

ALTER TABLE "vendors" DROP CONSTRAINT IF EXISTS "chk_vendors_status";
ALTER TABLE "vendors" ADD CONSTRAINT "chk_vendors_status"
  CHECK ("status" IN (
    'DRAFT',
    'PENDING_VERIFICATION',
    'CHANGES_REQUESTED',
    'ACTIVE',
    'REJECTED',
    'PAUSED',
    'SUSPENDED',
    'OFFBOARDING',
    'CLOSED',
    'TERMINATED'
  ));

ALTER TABLE "vendor_memberships" DROP CONSTRAINT IF EXISTS "chk_vm_status";
ALTER TABLE "vendor_memberships" ADD CONSTRAINT "chk_vm_status"
  CHECK ("status" IN (
    'PENDING',
    'INVITED',
    'ACTIVE',
    'SUSPENDED',
    'REVOKED',
    'TERMINATED'
  ));
