# ADR 0011: Part 3 Verticals, Concurrency-Safe Rentals & Monetization Architecture

- **Status**: ACCEPTED
- **Date**: 2026-10-28
- **Authors**: Senior Database Architect & Engineering Team
- **Deciders**: ONE KEEP Architectural Review Board
- **Applies to**: Part 3 Database Schema, Migrations, Repositories, and Vertical Workflows

---

## 1. Context & Business Drivers

ONE KEEP is an omnichannel local commerce platform that supports not only physical retail products (Parts 1 & 2), but diverse vertical commerce models:
1. **Restaurants**: Menu schedules, dietary flags, modifier groups, and packaging fees.
2. **Services**: Fixed-price and quote-required appointments, capacity slots, home vs branch service locations.
3. **Rentals**: Equipment, tool, and vehicle hire, serialized assets, overlapping booking prevention, and damage escrow deposits.
4. **Vendor Subscriptions**: Recurring platform access tiers, listing caps, and commission discounts.
5. **Verified Leads**: Inquiry-based monetization for direct-pay service vendors.
6. **Advertising**: Sponsored listings and banners with budget controls and daily aggregated performance tracking.

The challenge is extending the foundational schema without duplicating core entities (vendors, branches, users, addresses, listings, orders, ledger) or polluting the core tables with dozens of nullable columns.

---

## 2. Architectural Decisions

### 2.1 Listing Extension via Polymorphic Child Tables
- **Problem**: Adding columns for restaurant food specs, service durations, and rental cycles to `vendor_listings` would create a sparse, brittle table.
- **Decision**: Extend `vendor_listings` via dedicated child tables (`restaurant_menu_items`, `service_offerings`, `rental_offerings`) referencing `listing_id` with foreign key cascade.
- **Benefit**: Retains common catalogue, media, pricing, and category structures while isolating domain-specific attributes cleanly.

### 2.2 Concurrency-Safe Rental Overlap Prevention (`btree_gist` Exclusion)
- **Problem**: In equipment and vehicle rentals, two customers reserving the same physical asset over overlapping date ranges leads to double-booking and operational failure.
- **Decision**: Enable the PostgreSQL `btree_gist` extension and add a range exclusion constraint:
  ```sql
  ALTER TABLE "rental_bookings" ADD CONSTRAINT "ex_rental_bookings_no_overlap"
  EXCLUDE USING gist (
      "asset_id" WITH =,
      tstzrange("rental_start_time", "rental_end_time", '[)') WITH &&
  )
  WHERE ("booking_status" IN ('RESERVED', 'HANDED_OVER') AND "asset_id" IS NOT NULL);
  ```
- **Benefit**: Guarantees at the database engine level that no two active bookings can ever overlap for an exclusive serialized asset, completely preventing race conditions under high concurrency.

### 2.3 Rental Security Deposit Escrow Separation
- **Problem**: Security deposits are not vendor revenue. Commingling deposits with vendor payout balances creates legal liability and tax reporting errors.
- **Decision**: Escrow deposits in `rental_deposits` separate from sales earnings. Funds remain in `HELD` status until post-return inspection. Deductions and refunds strictly enforce `deducted_amount + refunded_amount <= held_amount` via CHECK constraint `chk_rd_escrow_amounts`.

### 2.4 Multi-Tenant Cross-Tenant Integrity Triggers
- **Problem**: Multi-tenant systems with tenant bypass roles risk cross-tenant data corruption if an API caller specifies Vendor A's booking with Vendor B's branch.
- **Decision**: Install PostgreSQL database triggers:
  - `trg_check_service_booking_branch_tenant`
  - `trg_check_rental_booking_branch_tenant`
  - `trg_check_rental_asset_branch_tenant`
  - `trg_check_service_slot_branch_tenant`
  - `trg_check_verified_lead_branch_tenant`
  - `trg_check_ad_campaign_branch_tenant`
- **Benefit**: Database-enforced tenant boundaries that cannot be bypassed even if application-level validation fails.

### 2.5 User Address Ownership Verification
- **Problem**: Service bookings at customer locations (`location_type = 'AT_CUSTOMER_HOME'`) require saved address references.
- **Decision**: Reuse `user_addresses`. In `ServiceBookingRepository.requestServiceBooking`, enforce that `customerAddressId.userId === customerId`. A customer cannot access or book using another customer's saved address.

### 2.6 Verified Lead Single-Charge Idempotency
- **Problem**: Direct-pay service leads must be charged exactly once to the vendor.
- **Decision**: Enforce a 1-to-1 unique foreign key constraint `lead_id` on `lead_charge_events` and an atomic boolean flag `verified_leads.is_charged = true`. Any duplicate charge attempt is rejected atomically.

### 2.7 Advertising Daily Spend Aggregation
- **Problem**: High-velocity impression and click tracking could overwhelm the database if stored as un-aggregated individual rows.
- **Decision**: Store aggregated daily metrics in `ad_spend_ledger` with composite unique constraint `(campaign_id, event_date)`. Campaign spend is updated with budget cap checks (`chk_ac_budgets_and_dates`), transitioning to `BUDGET_EXHAUSTED` when `spent_amount >= total_budget`.

---

## 3. Review Passes Summary

### Pass A: Completeness
- All 6 vertical modules (Restaurants, Services, Rentals, Subscriptions, Leads, Advertising) are fully mapped.
- Exactly 20 tables implemented in Prisma schema and DDL migration.
- Existing core tables (`users`, `user_addresses`, `vendors`, `vendor_branches`, `vendor_listings`, `vendor_orders`, `vendor_ledger_entries`) reused without duplication.

### Pass B: Integrity and Security
- Cross-tenant triggers prevent cross-vendor contamination on branches, assets, slots, leads, and ad campaigns.
- Exclusion constraint guarantees zero overlapping bookings for exclusive rental units.
- Escrow checks ensure deposit deductions/refunds never exceed held funds.
- All 20 tables have Row Level Security (RLS) enabled.
- Customer address ownership strictly guarded.

### Pass C: Operations & Evolution
- Indexes added for all foreign keys, date ranges, and status query filters.
- Forward-only additive migration script with idempotent extension creation.
- Seamless integration with Part 2 orders (`vendor_orders`) and double-entry financial ledger (`vendor_ledger_entries`).

---

## 4. Consequences
- **Positive**: Clean separation of concerns; complete prevention of concurrency conflicts in rentals; airtight multi-tenancy.
- **Risks & Follow-ups**:
  - Live PostgreSQL integration suite requires database connectivity with bypass sandbox permissions to verify live DDL execution.
  - Final subscription, lead, and advertising pricing policies remain configurable data rows pending commercial launch decisions.

