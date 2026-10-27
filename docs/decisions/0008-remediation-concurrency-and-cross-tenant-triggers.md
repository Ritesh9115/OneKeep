# ADR 0008: Remediation Concurrency Guarantees, Cross-Tenant Triggers, and Partial Uniqueness

## Status
Accepted

## Context
Following the completion of the initial Part 1 schema foundation, an exhaustive architectural audit uncovered several critical operational vulnerabilities:
1. **Reservation Consumption & Expiry Race Condition**: Naive read-then-write logic allowed concurrent payment callbacks or an overlapping background reaper execution to double-decrement inventory balances or overwrite `CONSUMED` reservations.
2. **Audit Ledger Incompleteness**: `inventory_movements` required `quantity_delta <> 0`, preventing the audit ledger from recording reservation holds, expirations, and cancellations where physical on-hand quantity remains unchanged while reserved balance shifts.
3. **Cross-Tenant Branch Scope Authorization**: Foreign key constraints on `vendor_member_branch_scopes` verified that `membership_id` and `branch_id` existed, but did not enforce that both entities belonged to the same `vendor_id`.
4. **PostGIS & Prisma Schema Drift**: `VendorBranch` in Prisma lacked mapping for `location_geog`, and spatial queries lacked strict input validation and did not account for scheduled temporary branch closure windows (`branch_temporary_closures`).
5. **Role & Address Uniqueness**: SQL `NULL != NULL` semantics allowed duplicate global role templates, duplicate global platform roles, and conflicting active default addresses. Universal catalog barcodes and vendor-specific SKUs were not appropriately partitioned.

## Decision
1. **Atomic Conditional State Transitions**:
   - `consumeReservation`, `cancelReservation`, and `releaseExpiredReservations` must use atomic conditional SQL updates:
     ```sql
     UPDATE stock_reservations
     SET reservation_status = :target_status, ...
     WHERE id = :reservation_id AND reservation_status = 'PENDING';
     ```
   - Inventory balances and audit ledger rows are only updated if `updatedRows === 1`. Concurrent contenders receive 0 affected rows and fail cleanly without corrupting balances.
2. **Reservation Lifecycle Movements**:
   - Updated `chk_im_delta` constraint to allow `quantity_delta = 0` specifically for movement types `RESERVATION_HOLD`, `RESERVATION_RELEASE_EXPIRED`, and `RESERVATION_RELEASE_CANCELLED`.
   - Every reservation creation, cancellation, and expiration records an immutable audit ledger entry capturing the exact `balance_after_reserved` and `balance_after_on_hand`.
3. **Cross-Tenant Database Trigger & Repository Enforcement**:
   - Implemented PostgreSQL trigger `trg_check_branch_scope_tenant` on `vendor_member_branch_scopes` that validates `vendor_memberships.vendor_id == vendor_branches.vendor_id` on INSERT or UPDATE.
   - Dual-enforced via `VendorRepository.assignBranchScope()` in the application data access layer.
4. **Background Expiry Worker (`src/workers/reservationReaper.js`)**:
   - Created safe, idempotent background worker process that sweeps expired pending reservations, releases stock holds, and records audit trails without blocking API threads.
5. **Geospatial Parameter Validation & Closure Subqueries**:
   - Enforced strict coordinate validation in `SpatialRepository` (latitude: -90 to 90, longitude: -180 to 180, clamped radius and pagination limits).
   - Augmented `findNearbyBranches` with a subquery filtering out branches with active scheduled windows in `branch_temporary_closures`.
6. **Partial Unique Indexes & Barcode Partitioning**:
   - Added partial unique indexes for `user_addresses` (single active default delivery/billing per user), `user_platform_roles` (single global role where jurisdiction is NULL), and `vendor_roles` (unique global template role_code where vendor_id is NULL).
   - Replaced global uniqueness on `product_identifiers(id_type, id_value)` with standard global barcodes (`EAN_13`, `UPC_A`, `GTIN_14`, `ISBN`) while scoping `CUSTOM_SKU` to `listing_variant_id`.

## Consequences
- **Positive**: Complete multi-tenant boundary isolation, elimination of checkout race conditions, guaranteed stock reservation idempotency, and robust PostGIS spatial search.
- **Negative**: Adds a database-level trigger on branch scope assignments; trigger overhead is negligible for low-frequency staff assignment operations.
