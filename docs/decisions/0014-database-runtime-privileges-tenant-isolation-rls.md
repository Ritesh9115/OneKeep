# 0014. Database Runtime Least-Privilege Role, Transaction-Local Tenant Context & Row-Level Security Architecture

- **Status**: Accepted
- **Date**: 2026-11-01
- **Domain**: Database Security, Multi-Tenancy, Role Privileges, RLS, Trigger Invariants

---

## 1. Context & Security Audit Findings

A critical security audit of Database Parts 1–4 runtime privileges identified significant risks in the original database connection and authorization topology:

1. **Unrestricted Service Connection (`postgres`)**:
   - The application originally connected as role `postgres`.
   - `postgres` possessed `rolbypassrls = true`, owned all 108 application tables, and held DDL capabilities.
   - While all 108 application tables had `relrowsecurity = true` (RLS enabled), zero RLS policies existed. Because the backend connected as `postgres`, all RLS checks were completely bypassed.
2. **Supabase PostgREST Direct-Client Exposure**:
   - Supabase default configurations granted `ALL` table privileges on `public` schema to `anon` and `authenticated`.
   - Direct client access was default-denied solely because RLS was enabled with zero policies. If any table had a misconfigured or permissive policy added, direct client API requests via PostgREST could access or mutate table data directly.
3. **Trigger Bypass Clarification**:
   - Previous documentation claimed that database triggers are "impossible to bypass under any circumstances".
   - In PostgreSQL, superusers and table owners *can* bypass or disable triggers using `ALTER TABLE ... DISABLE TRIGGER` or `SET session_replication_role = 'replica'`.
   - To make triggers truly tamper-proof during runtime, the application must connect using a non-owner, non-superuser role that lacks table alteration permissions.

---

## 2. Architectural Decisions

### A. Dedicated Least-Privilege Application Role (`onekeep_app`)
A dedicated PostgreSQL role `onekeep_app` is established with the following attributes:
- `NOSUPERUSER`: Cannot execute administrative superuser commands or set `session_replication_role`.
- `NOBYPASSRLS`: Subject to Row-Level Security on every query without exception.
- `NOCREATEDB`, `NOCREATEROLE`, `NOINHERIT`.
- `LOGIN`: Authenticates using dedicated runtime database credentials.
- **Table Ownership**: `onekeep_app` does NOT own any application tables (all tables remain owned by `postgres` / migration admin).
- **Granted Permissions**:
  - `USAGE ON SCHEMA public`
  - `SELECT, INSERT, UPDATE, DELETE` on all application tables in `public`.
  - `USAGE, SELECT` on all sequences in `public`.
  - `EXECUTE` on all public functions/procedures.
- **Explicit Denials**:
  - `REVOKE CREATE ON SCHEMA public`: Cannot create new tables or objects.
  - `REVOKE ALL ON TABLE _prisma_migrations`: Cannot tamper with or inspect migration audit ledgers.
  - Cannot execute `ALTER TABLE`, `DROP TABLE`, `TRUNCATE TABLE`.
  - Cannot execute `ALTER TABLE ... DISABLE TRIGGER` (PostgreSQL requires table ownership: throws `42501: must be owner of relation`).

### B. Dual-Role Connection Topology
- **Migration & Admin Role (`postgres` / `DATABASE_MIGRATION_URL`)**:
  - Reserved strictly for CI/CD pipelines and manual database schema migrations (`prisma migrate deploy`).
  - Never used by live web/mobile application runtime worker pools.
- **Application Runtime Role (`onekeep_app` / `DATABASE_URL` / `DATABASE_RUNTIME_URL`)**:
  - Used exclusively by Express API processes and background workers.
  - Bound to least-privilege DML and enforced by RLS.

### C. Transaction-Local Multi-Tenant Context & Helper Function Security
Tenant isolation is enforced via parameterized transaction-local configuration parameters (`set_config` with `is_local = true`):

```sql
SELECT 
  set_config('app.current_user_id', COALESCE($1, ''), true),
  set_config('app.current_vendor_id', COALESCE($2, ''), true),
  set_config('app.current_branch_id', COALESCE($3, ''), true),
  set_config('app.current_user_role', COALESCE($4, ''), true),
  set_config('app.current_district_code', COALESCE($5, ''), true);
```

Helper functions are configured with `STABLE SECURITY INVOKER SET search_path = pg_catalog, public`:
- `public.current_app_user_id() RETURNS uuid`
- `public.current_app_vendor_id() RETURNS uuid`
- `public.current_app_branch_id() RETURNS uuid`
- `public.current_app_user_role() RETURNS text`
- `public.current_app_district_code() RETURNS text`

**Security Invoker & Search Path Pinning**:
- Because `current_setting('app.var', true)` does not require elevated database privileges, `SECURITY INVOKER` eliminates privilege escalation vectors.
- `search_path` is explicitly pinned to `pg_catalog, public` to eliminate search path injection attacks.
- Execution grants are revoked from `PUBLIC`, `anon`, and `authenticated`; granted exclusively to `onekeep_app` and `postgres`.

**Connection Pool Safety**:
- `is_local = true` ensures parameters automatically revert to `NULL` upon transaction `COMMIT` or `ROLLBACK`.
- Parameters NEVER persist across queries or leak to subsequent pooled connections in PgBouncer.

**Middleware Verification**:
- Express authentication middleware derives user identity, permitted vendor IDs, and branch scopes from verified JWTs and database memberships.
- Clients CANNOT select an arbitrary vendor context: submitting `X-Tenant-Vendor-ID` without an active membership in `vendor_memberships` results in an immediate HTTP 403 Forbidden.

### D. Comprehensive Table Categorization & Row-Level Security Policies
All 108 application tables have `relrowsecurity = true`. They are partitioned into 97 active workflow tables with fine-grained RLS policies and 11 truly deferred tables with strict fail-closed default-deny:

1. **Public Catalog & Marketplace Discovery**:
   - `categories`, `brands`, `catalog_products`, `catalog_variants`, `category_attribute_definitions`, `catalog_product_media`, `product_identifiers`, `subscription_plans`, `discovery_trending_snapshots`:
     - Public `SELECT` allowed. Mutations restricted to `CORE_ADMIN` / `SYSTEM_WORKER`.
   - `vendor_listings`:
     - `SELECT`: Allowed if `listing_status = 'PUBLISHED'`, `is_available_online = true`, and vendor is `ACTIVE`; OR if `vendor_id = current_app_vendor_id()` (owning vendor, including drafts); OR if `CORE_ADMIN`.
     - `INSERT, UPDATE, DELETE`: Scoped strictly to `vendor_id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN'`.
   - `listing_variants`:
     - `SELECT`: Allowed if `is_active = true` and parent listing is `PUBLISHED` & online; OR if parent listing belongs to `current_app_vendor_id()`; OR if `CORE_ADMIN`.
     - `INSERT, UPDATE, DELETE`: Scoped to parent listing owned by `current_app_vendor_id()` or `CORE_ADMIN`.
     - *Field Security*: `cost_price` contains proprietary vendor margin data. The Express `ListingRepository` serializer strictly omits `cost_price` from all customer/public DTO projections.
   - `listing_media`, `listing_attribute_values`:
     - `SELECT`: Allowed if parent listing is visible under `vendor_listings` policy.
     - Mutations: Scoped to owning vendor or `CORE_ADMIN`.
   - `vendor_branches`:
     - `SELECT`: Allowed if `is_active = true` and vendor is `ACTIVE`; OR if `vendor_id = current_app_vendor_id()`; OR if `DISTRICT_ADMIN` with exact matching jurisdiction (`district_jurisdiction_code IS NOT NULL AND district_jurisdiction_code = current_app_district_code()`); OR if `CORE_ADMIN`.
     - *Branch Address & Coordinate Privacy*: In public discovery (`SpatialRepository.findNearbyBranches` and `toPublicBranchDto`), exact street address (`addressLine1`) and exact GPS coordinates are exposed ONLY when `isPickupEnabled = true`. For private facilities (`isPickupEnabled = false`), exact street address is nullified and coordinates rounded to 2 decimal places.
     - Mutations: Scoped to owning vendor (and assigned branch staff if branch-scoped) or `CORE_ADMIN`.

2. **Tenant-Isolated Vendor Data & Branch Operations**:
   - `vendor_orders`, `inventory_balances`, `vendor_member_branch_scopes`, `vendor_memberships`, `vendor_roles`, `vendor_role_permissions`, `branch_operating_hours`, `branch_temporary_closures`, `vendor_subscriptions`:
     - Scoped strictly by `vendor_id = current_app_vendor_id()`.
     - Branch filtering enforced when `current_app_branch_id() IS NOT NULL`.
     - Core Admin override permitted for cross-tenant administrative oversight.
     - `inventory_balances` strictly default-denies customer access (returns 0 rows when `current_app_vendor_id()` is unset).

3. **Customer-Owned Data, Address Privacy & Order Data Minimization**:
   - `user_addresses`:
     - Customer access restricted to `user_id = current_app_user_id()`.
     - Core Admin access is strictly purpose-bound (`NULLIF(current_setting('app.address_access_purpose', true), '') IS NOT NULL`). Without an authorized purpose, Core Admin queries return **0 rows**.
     - Vendors querying `user_addresses` receive **0 rows** under all circumstances.
   - `customer_orders`:
     - `SELECT`: Allowed if `user_id = current_app_user_id()`; OR if `id IN (SELECT customer_order_id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())` (owning vendor accesses delivery snapshot for fulfillment); OR if `CORE_ADMIN`.
     - `INSERT, UPDATE`: Restricted to customer owner (`user_id = current_app_user_id()`) or `CORE_ADMIN`.
     - `DELETE`: Restricted to `CORE_ADMIN`.
     - *Vendor Order Projection*: Implemented in `OrderRepository.toVendorOrderDto()` to project only `shippingAddressSnapshot` and vendor-owned lines, strictly omitting `billingAddressSnapshot`, `billingAddressId`, `shippingAddressId`, `checkoutSessionId`, and multi-vendor totals.
   - `carts`, `cart_items`:
     - Scoped to `user_id = current_app_user_id()`, guest session token, or `CORE_ADMIN`.
   - `checkout_sessions`, `checkout_items`:
     - Session owner (`user_id = current_app_user_id()`), line vendor (`vendor_id = current_app_vendor_id()`), or `CORE_ADMIN`.
   - `stock_reservations`:
     - Customer owner (`user_id = current_app_user_id()`), branch vendor, or `CORE_ADMIN` / `SYSTEM_WORKER` (reaper).

4. **Vertical Modules (Restaurants, Services, Rentals)**:
   - `restaurant_menus`, `restaurant_menu_items`, `menu_item_modifiers`, `modifier_options`:
     - Public read for active menus of active branches; vendor write for own branches; Core Admin.
   - `service_offerings`, `service_availability_slots`, `service_bookings`, `service_quotations`, `quotation_line_items`:
     - Public read for active published service listings/slots; vendor and customer access for bookings/quotations; Core Admin.
   - `rental_offerings`, `rental_assets`, `rental_bookings`, `rental_deposits`, `rental_inspections`:
     - Public read for active published rental offerings; vendor branch management for assets; customer and vendor access for bookings/deposits/inspections; Core Admin.

5. **Community, Social, Reviews, Messaging, Notifications & AI**:
   - `social_posts`, `post_media`, `post_listing_tags`, `user_follows`, `post_reactions`, `post_comments`, `hashtags`, `post_hashtags`:
     - Public read for published/approved posts; author access for editing/deletion; Core Admin moderation.
   - `content_reports`, `moderation_actions`:
     - Reporter access for report creation; Core Admin for moderation actions.
   - `verified_reviews`, `review_responses`:
     - Public read for published verified reviews; customer owner for review creation; vendor for responses; Core Admin.
   - `vendor_conversations`, `conversation_messages`, `conversation_participants`:
     - Participant isolation (customer and vendor participants only); Core Admin.
   - `user_notifications`, `notification_preferences`, `transactional_outbox_events`:
     - Recipient isolation for notifications/preferences; System Worker / Core Admin for outbox and delivery.
   - `ai_interaction_sessions`, `ai_interaction_messages`, `ai_tool_executions`, `ai_search_query_logs`:
     - User/vendor session isolation; Core Admin.

6. **Monetization & Payments**:
   - `verified_leads`, `lead_charge_events`, `ad_campaigns`, `ad_spend_ledger`:
     - Vendor isolation for leads and campaigns; System Worker / Core Admin for charge events and spend ledger.
   - `payment_intents`, `webhook_events`, `user_profiles`:
     - Order customer for payment intents; System Worker / Core Admin for webhooks; User for profile.

7. **Immutable Audit Ledgers**:
   - `vendor_ledger_entries`, `inventory_movements`, `lead_charge_events`, `ad_spend_ledger`, `order_status_history`:
     - Only `SELECT` and `INSERT` policies exist for `onekeep_app`.
     - Zero `UPDATE` or `DELETE` policies exist. Enforced at Layer 1 by RLS and Layer 2 by database triggers.

8. **Fail-Closed Default-Deny on Truly Deferred Tables (11 Tables)**:
   - Exactly 11 tables have no active Express backend workflows and remain with **0 RLS policies**:
     1. `delivery_fee_rules` (Advanced distance-matrix delivery fee calculator)
     2. `import_jobs` (Bulk catalog CSV/Excel batch ingestion)
     3. `import_rows` (Bulk catalog line items)
     4. `invoice_lines` (GST B2B/B2C invoice tax breakdowns)
     5. `invoices` (Automated GST invoice generation)
     6. `payment_allocations` (Automated multi-split settlement reconciliation)
     7. `payout_requests` (Vendor on-demand / scheduled payouts)
     8. `settlement_batches` (Bank clearing batches)
     9. `stock_transfer_items` (Inter-branch transfer line items)
     10. `stock_transfers` (Inter-branch stock transfers)
     11. `vendor_payout_accounts` (Vendor bank account / UPI VPA penny-drop)
   - Any query or mutation attempted by `onekeep_app` on these tables returns **0 rows** or fails closed immediately.

### E. PostgREST & Supabase Data API Lockdown
To maintain Express as the sole business API gateway:
- Revoked `ALL` table, sequence, and routine privileges in `public` from `PUBLIC`, `anon`, and `authenticated`.
- Revoked `USAGE ON SCHEMA public` from `PUBLIC`, `anon`, and `authenticated`.
- Direct client PostgREST access to `public` schema is completely disabled at the PostgreSQL schema boundary.
- Supabase Auth operates in the `auth` schema via `supabase_admin` and remains 100% functional.

### F. Trigger Defense Invariants & Reconciliation
Dual-layer defense:
1. **Layer 1 (RLS)**: Unauthorized writes, updates to immutable ledgers, or cross-tenant mutations affect 0 rows or throw policy violations.
2. **Layer 2 (Database Triggers)**: Exactly 12 custom database triggers (e.g. `trg_prevent_ledger_entry_mutation`, `trg_check_branch_scope_tenant`, `trg_check_service_booking_branch_tenant`) are owned by `postgres`. Because `onekeep_app` does not own the tables, it cannot alter, disable, or drop these triggers. Even if RLS were bypassed, triggers strictly reject invalid mutations.
- *Reconciliation*: Exactly 12 triggers exist in PostgreSQL across the 5 migrations. The 13th trigger referenced in draft notes (`trg_enforce_restaurant_branch_tenant`) was an unapplied draft in documentation notes; restaurant profiles map to branches via foreign keys.

---

## 3. Verification & Test Evidence

All 25 runtime security, tenant isolation, public discovery, purpose-bound address privacy, storefront protection, vendor minimization, cart/checkout, stock reservation, and auth bootstrap scenarios were implemented in `tests/runtime-security-rls.test.js` and verified against live Supabase PostgreSQL:

| Test ID | Security Scenario | Verified Mechanism | Result |
| :--- | :--- | :--- | :--- |
| **TEST-01** | Vendor A cannot read Vendor B orders | RLS `vendor_orders_tenant_isolation` | **PASS** |
| **TEST-02** | Vendor A cannot read Vendor B listings or private vendor data | RLS `vendor_listings_select`, `vendors_mutate_policy` | **PASS** |
| **TEST-03** | Vendor A cannot change Vendor B inventory | RLS `inventory_balances_tenant_isolation` WITH CHECK | **PASS** |
| **TEST-04** | Vendor staff cannot access unassigned branches | RLS branch-level context filtering | **PASS** |
| **TEST-05** | Customer cannot access another customer private records | RLS `customer_orders_select`, `user_addresses_isolation` | **PASS** |
| **TEST-06** | District Admin is restricted to assigned districts | RLS `user_platform_roles_select`, branch district filter | **PASS** |
| **TEST-07** | Core Admin permissions work only through authorized paths | RLS `platform_roles_isolation`, role claim verification | **PASS** |
| **TEST-08** | Tenant context cannot leak across pooled database connections | Transaction-local `is_local = true` parameter lifecycle | **PASS** |
| **TEST-09** | Missing tenant context denies restricted access (default deny) | Unset context evaluates to NULL; restricted queries return 0 | **PASS** |
| **TEST-10** | Runtime role cannot disable or modify database triggers | PostgreSQL non-owner restriction blocks `ALTER TABLE ... DISABLE` | **PASS** |
| **TEST-11** | Runtime role cannot alter schema or migrations | Non-owner DDL denial, table grant revocation on `_prisma_migrations` | **PASS** |
| **TEST-12** | Immutable vendor ledger entries cannot be updated or deleted | RLS default-deny (0 rows) + `trg_prevent_ledger_entry_mutation` (exception) | **PASS** |
| **TEST-13** | Anonymous/public browsing discovers published listings & branches | Public RLS on `vendor_listings`, `listing_variants`, `vendor_branches` | **PASS** |
| **TEST-14** | Authenticated customer manages own addresses & views published catalog | Customer RLS on `user_addresses`, default-deny on `inventory_balances` | **PASS** |
| **TEST-15** | Vendor manages own catalog, accesses order snapshot, blocked from address book | Order snapshot access on `customer_orders`, 0 rows on `user_addresses` | **PASS** |
| **TEST-16** | District Admin exact jurisdiction authorization without loose matching | Exact code equality check on `vendor_branches` and `user_platform_roles` | **PASS** |
| **TEST-17** | Security functions are SECURITY INVOKER and unprivileged execution blocked | `prosecdef = false`, pinned search_path, execute denied to `anon`/`authenticated` | **PASS** |
| **TEST-18** | Authentication bootstrap lifecycle allows OTP and user onboarding | `AUTH_SERVICE` role enables OTP/user creation while blocking table dumping | **PASS** |
| **TEST-19** | Core Admin address access is purpose-bound; vendors strictly blocked | `user_addresses_isolation` requires `app.address_access_purpose IS NOT NULL`; vendors get 0 rows | **PASS** |
| **TEST-20** | Branch address and coordinates masked when pickup disabled | `SpatialRepository.findNearbyBranches` nulls `addressLine1` & rounds coordinates to 2 decimals | **PASS** |
| **TEST-21** | Vendor order fulfillment projection minimizes customer private fields | `OrderRepository.toVendorOrderDto` projects shipping snapshot & vendor items, omits billing & internal IDs | **PASS** |
| **TEST-22** | Cart and Checkout RLS isolates customer data | `carts_select`, `cart_items_select`, `checkout_sessions_select` customer-scoped | **PASS** |
| **TEST-23** | Stock reservations and reaper worker function securely under onekeep_app | `stock_reservations_isolation` permits checkout-scoped inserts and reaper queries | **PASS** |
| **TEST-24** | Policy WITH CHECK prevents cross-tenant spoofing and mutations | `vendor_listings_update` WITH CHECK rejects altering row to foreign vendor | **PASS** |
| **TEST-25** | All 11 truly deferred tables remain strictly inaccessible (default deny) | 0 policies on deferred tables; `onekeep_app` receives 0 rows fail-closed | **PASS** |

Suite summary:
- 25/25 runtime security tests passing (`tests/runtime-security-rls.test.js`).
- 30/30 live PostgreSQL integration tests passing (`tests/supabase-real-integration.test.js`).
- 112/112 offline unit and mock tests passing (`npm test`).
- Total passing tests: **167 tests** (0 failures, 0 skipped, 100% green).

