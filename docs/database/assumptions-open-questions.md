# ONE KEEP — Architectural Assumptions & Open Decisions Log

This document tracks active assumptions, non-blocking open decisions, their architectural impacts, recommended defaults, and the resolution plan.

---

## 1. Active Assumptions & Decisions Log

### DEC-01: Seller-of-Record & Tax Compliance Structure
- **Context**: In local Indian e-commerce, platforms may operate as marketplace facilitators (collecting 1% TCS under GST Section 52) or as e-commerce operators directly liable for tax under Section 9(5) for specific services (e.g. restaurant dining/delivery).
- **Status**: UNRESOLVED (Pending formal Legal & Chartered Accountant validation).
- **Current Working Assumption**: Treat the vendor as the legal seller-of-record by default. Store the vendor's GSTIN/tax identifier in `vendors.tax_identifier`. The schema in Part 1 models prices inclusive/exclusive of tax and allows line-item tax attribution, avoiding any architectural lock-in until Part 2 invoice schema finalization.
- **Impact on Part 1**: Zero blocker. `listing_variants` stores `mrp` and `selling_price` as standard decimal currencies.

### DEC-02: Phone OTP Hashing Algorithm
- **Context**: Plaintext OTP codes must never be stored. Because OTPs have low entropy (6 digits = 1,000,000 possibilities), a simple un-salted hash (e.g. SHA-256) is vulnerable to rainbow table precomputation.
- **Status**: CONFIRMED ARCHITECTURAL STANDARD.
- **Chosen Design**: Use HMAC-SHA256 with an application-level secret salt or Bcrypt (cost factor 8 for fast sub-50ms verification). Store the resulting hash in `otp_challenges.otp_code_hash`. Enforce a maximum of 5 attempts and a strict 5-minute expiration timestamp to neutralize brute-force sweeps.

### DEC-03: Media Deduplication Boundary (Global vs Tenant-Scoped)
- **Context**: Exact identical images (e.g. standard manufacturer photos of Coca-Cola or Nike sneakers) can be uploaded by multiple different vendors.
- **Status**: CONFIRMED ARCHITECTURAL STANDARD.
- **Chosen Design**: `media_assets` operates as a shared, deduplicated catalog storage layer using `content_sha256`. If Vendor B uploads the exact same file as Vendor A, the platform reuses the existing `media_assets.id` and S3 object, reducing AWS S3 storage and CloudFront cache duplication. However, the association in `listing_media` records Vendor B's specific ownership and display order.

### DEC-04: Geospatial Strategy & Distance Calculation
- **Context**: Nearby discovery requires sub-10ms distance calculation and spatial bounding radius searches. Straight-line ellipsoidal distance differs from real-world road travel distance.
- **Status**: CONFIRMED ARCHITECTURAL STANDARD.
- **Chosen Design**:
  - Store branch coordinates in WGS 84 (`EPSG:4326`) as `geography(Point, 4326)`.
  - Use PostGIS GiST index for spatial filtering (`ST_DWithin`).
  - Calculate straight-line ellipsoidal distance via `ST_Distance(location_geog, user_point)` for instant nearby branch discovery and ranking.
  - Road travel distance and turn-by-turn routing are deferred to Part 2 via integration with third-party logistics routing APIs (Google Distance Matrix / Mapbox / OpenRouteService).

### DEC-05: Inventory Reservation Expiration & Reaper Mechanism
- **Context**: A 5-minute stock reservation prevents overselling during checkout. If an order is abandoned, the stock must be returned to available inventory without racing against concurrent payment callbacks.
- **Status**: IMPLEMENTED & TESTED (Remediated).
- **Chosen Design**:
  1. **Atomic Conditional State Transitions**: State transitions (`PENDING` -> `CONSUMED`, `RELEASED_EXPIRED`, `RELEASED_CANCELLED`) execute conditionally using `WHERE id = :id AND reservation_status = 'PENDING'`. Only the single winning transaction receives `updatedRows === 1`, strictly preventing double-consumption or race conditions with the background reaper.
  2. **Active Reaper Worker**: Implemented in `src/workers/reservationReaper.js`. Periodically runs `releaseExpiredReservations()` to sweep expired pending reservations, decrement `reserved_qty`, and write `RESERVATION_RELEASE_EXPIRED` movements.
  3. **Cancellation & Movement Ledger**: `cancelReservation()` provides explicit customer/session cancellation with `RESERVATION_RELEASE_CANCELLED` audit logging. Reservation creation logs `RESERVATION_HOLD` with `quantity_delta = 0` and accurate `balance_after_reserved`.

### DEC-06: Barcode & Product Identifier Uniqueness
- **Context**: Manufacturers provide global standard barcodes (EAN-13, UPC-A, ISBN), but local unbranded vendors often generate internal custom SKUs that could collide across different vendors.
- **Status**: IMPLEMENTED & TESTED (Remediated).
- **Chosen Design**:
  - Global standard identifiers (`EAN_13`, `UPC_A`, `GTIN_14`, `ISBN`) enforce a partial unique index on `(id_type, id_value)` where `id_type IN ('EAN_13', 'UPC_A', 'GTIN_14', 'ISBN')`.
  - Vendor-specific custom SKUs enforce a partial unique index on `(listing_variant_id, id_type, id_value)` where `listing_variant_id IS NOT NULL`, allowing multiple vendors to use the same internal SKU without collision.

### DEC-07: Unit of Measure & Weighted Item Precision
- **Context**: Grocery items (fruits, vegetables, meat, spices) are sold by weight (e.g. 0.250 kg), whereas physical retail goods (electronics, apparel) are sold in discrete integer units.
- **Status**: CONFIRMED ARCHITECTURAL STANDARD.
- **Chosen Design**: All inventory quantities (`on_hand_qty`, `reserved_qty`, `quantity_delta` in movements, and `dispatched_qty` in transfers) are standardized to PostgreSQL `numeric(12, 3)` (Prisma `Decimal(12, 3)`). This provides exact milligram/milliliter precision while comfortably accommodating discrete counts up to 999,999,999 units without rounding distortion.

### DEC-08: Grocery Substitution Rules & Approval Workflows (Part 2)
- **Context**: During grocery order fulfillment, an item may become out of stock prior to packing.
- **Status**: IMPLEMENTED & TESTED.
- **Chosen Design**: Automatic substitution is permitted ONLY for the identical product brand/specification at the exact same or lower selling price. Any different brand, spec change, or price increase requires customer approval via the app prior to order dispatch. If unapproved, the line is cancelled and refunded. Implemented in `FulfilmentRepository.createGrocerySubstitution` and tested in `tests/part2-fulfilment-returns.test.js`.

### DEC-09: Order Return/Exchange Policy Snapshotting (Part 2)
- **Context**: Vendors may update their return or cancellation policies over time (e.g. shortening a return window from 7 days to 2 days).
- **Status**: IMPLEMENTED & TESTED.
- **Chosen Design**: Every checkout conversion snapshots the active return/exchange policy version into `order_policy_snapshots` (`return_window_days`, `cancellation_window_minutes`, `policy_text_snapshot`, `policy_version`). Future policy edits by the vendor will never retroactively modify past order commitments. Implemented in `OrderRepository.createSplitOrdersFromCheckout` and tested in `tests/part2-checkout-orders.test.js`.

### DEC-10: Commission Calculation Net of Returns & Cancellations (Part 2)
- **Context**: Platform commission applies to fulfilled online sales. If an order line is cancelled or refunded, the commission calculation must adjust accordingly.
- **Status**: IMPLEMENTED & TESTED.
- **Chosen Design**: The platform financial ledger (`vendor_ledger_entries`) records commission debits and credits on a strict double-entry basis tied to specific fulfillment milestones and approved refund items:
  - Payment capture credits `REVENUE_PLATFORM_COMMISSION` and `LIABILITY_VENDOR_PAYABLE`.
  - Refund debits `LIABILITY_VENDOR_PAYABLE` and debits `EXPENSE_COMMISSION_CLAWBACK`, crediting `ASSET_GATEWAY_CLEARING`.
  Implemented in `LedgerRepository.postOrderPaymentLedger` and `postRefundLedger` and tested in `tests/part2-ledger-double-entry.test.js`.

### DEC-11: Service Monetization: Direct-Pay Verified Leads vs Platform Commission (Part 3)
- **Context**: Local services (e.g. plumbers, electricians, wedding photographers) often negotiate customized contracts directly with clients offline.
- **Status**: IMPLEMENTED & TESTED.
- **Chosen Design**: Direct-pay services monetize via verified lead fees (`verified_leads`, `lead_charge_events`), charging a fixed fee per qualified inquiry. Platform-booked scheduled services (e.g. fixed-fee salon appointments) use standard percentage commission. Implemented in `MonetizationRepository` and `ServiceBookingRepository`.

### DEC-12: Rental Security Deposit Escrow & Separation (Part 3)
- **Context**: Equipment and vehicle rentals require security deposits to protect against damage or late returns.
- **Status**: IMPLEMENTED & TESTED.
- **Chosen Design**: Security deposits (`rental_deposits`) are tracked in a dedicated escrow ledger distinct from rental revenue and vendor sales earnings. Deposit funds cannot be recognized as vendor income or settled prior to post-rental handover inspection. Escrow amounts strictly enforce `deducted_amount + refunded_amount <= held_amount`. Implemented in `RentalRepository`.

### DEC-13: Restaurant Booking & Item Cancellation Policy
- **Context**: On-demand food preparation involves perishable ingredients. Cancelling an order after kitchen prep begins causes waste.
- **Status**: UNRESOLVED (Pending Restaurant Operations Working Group).
- **Current Working Assumption**: Once a food order item transitions to `IN_PREPARATION`, order cancellation is blocked without manager intervention. Packaging fees (`restaurant_menu_items.packaging_fee`) are snapshotted at checkout and non-refundable once packed.
- **Impact on Schema**: Fully supported via status flags and snapshotted packaging fees.

### DEC-14: Rental Damage Claim Arbitration & Escrow Dispute Workflow
- **Context**: When post-return inspections report damage (`rental_inspections.has_damage_reported = true`), the customer and vendor may disagree on repair costs.
- **Status**: UNRESOLVED (Pending Legal & Operations Review).
- **Current Working Assumption**: When damage is flagged, booking transitions to `DISPUTED` and deposit remains in `HELD` status. Platform mediation allows partial deduction up to the held deposit amount with photo proof stored in `rental_inspections.photo_media_ids`. Amounts exceeding the held deposit are treated as offline insurance claims.
- **Impact on Schema**: Handled via `DISPUTED` status in `rental_bookings` and `chk_rd_escrow_amounts` constraint.

### DEC-15: Subscription Pricing Tiers, Launch Offers & Entitlement Caps
- **Context**: Platform monetization includes recurring monthly/annual subscriptions (`subscription_plans`, `vendor_subscriptions`).
- **Status**: UNRESOLVED (Pending Commercial Strategy & GTM Launch Plan).
- **Current Working Assumption**: Free tier allows 1 branch, 20 listings, and 0% commission discount. Paid tiers are defined as configurable data records rather than hardcoded enums, allowing flexible commercial adjustments without DDL migrations.
- **Impact on Schema**: Configurable via `subscription_plans` (`max_listings`, `max_branches`, `commission_discount_rate`, `features_json`).

### DEC-16: Verified Lead Pricing Tiers & Spam/Invalid Inquiry Refund SLA
- **Context**: Vendors paying per lead (`lead_charge_events`) may receive fraudulent inquiries or unresponsive phone numbers.
- **Status**: UNRESOLVED (Pending Vendor Commercial Policy Approval).
- **Current Working Assumption**: Leads with customer consent are charged a standard nominal fee (configurable per category). If a lead is marked `SPAM` or customer phone is unverified within 48 hours, the charge event transitions to `DISPUTED` / `REFUNDED`.
- **Impact on Schema**: Supported via `chk_lce_status` (`CHARGED`, `DISPUTED`, `REFUNDED`, `WAIVED`).

### DEC-17: Advertising Pricing Model & Impression/Click Billing
- **Context**: Ad campaigns (`ad_campaigns`, `ad_spend_ledger`) support sponsored listings and banners with daily and total budget caps.
- **Status**: UNRESOLVED (Pending Marketing & Ad Engine Team).
- **Current Working Assumption**: Advertisers operate on prepaid or daily capped budgets (`daily_budget`, `total_budget`). Ingestion jobs aggregate daily performance into `ad_spend_ledger`, capping debits once `spent_amount >= total_budget` (`BUDGET_EXHAUSTED`).
- **Impact on Schema**: Supported via `ad_spend_ledger` with unique `(campaign_id, event_date)` idempotency.

### DEC-18: Service Cancellation Policy & Late Cancellation Penalties
- **Context**: Customers booking in-home or clinic services may cancel with short notice, leaving staff idle.
- **Status**: UNRESOLVED (Pending Service Category Benchmarking).
- **Current Working Assumption**: Service offerings define a configurable `cancellation_window_hours` (default 24h). Cancellations inside the window are flagged as `LATE_CANCELLATION` in `service_bookings.cancellation_reason` for discretionary fee assessment.
- **Impact on Schema**: Supported via `service_offerings.cancellation_window_hours` and `service_bookings` cancellation audit columns.

---

## 4. Part 2 Remediation Architectural Invariants & Blocker Log

### 1. Payment Amount Integrity & Currency Derivation (DEC-10 Update)
- Payment amounts and currencies are strictly derived from the persisted `CustomerOrder` record on the server. Client-submitted figures are rejected if they mismatch server state. Gateway webhooks must match persisted intent amounts before orders transition to `PAID`.

### 2. Refund Double-Entry Allocation & Delivery Liability Reversal (DEC-10 Update)
- Refund accounting separates merchandise and delivery components. Delivery fee refunds reverse `LIABILITY_DELIVERY_PAYABLE` without deducting vendor earnings or platform commission.

### 3. Webhook Database Reservation Lookup & Late-Payment Recovery
- Webhook handlers resolve reservations from the persisted order/checkout relationship (`StockReservation.checkoutSessionId`). If a payment captures late after stock hold expiry, fulfillment is prevented without valid stock, the order transitions to `EXPIRED_RESERVATION_REFUND_PENDING`, and an automated refund is enqueued with a stable idempotency key.

### 4. Integer Minor Unit Delivery Apportionment
- Multi-vendor delivery fee splits use integer minor units (paise) with remainder distribution to ensure the sum of child order delivery fees and totals strictly equals the customer master order total.

### 5. Blocker for Exposing Controller HTTP Endpoints
- **CRITICAL STATUS**: BLOCKED FOR EXPOSING PUBLIC APIS.
- **Root Cause**: The controllers under `src/controllers/` are currently class modules with request-handling methods, but are NOT yet mounted in a running Express application or protected by authentication middleware, session verification, or vendor/branch authorization guards.
- **Resolution Path**: In Part 3, before any HTTP endpoint is exposed to clients, the Express router and authentication/RBAC middleware layer must be implemented to enforce user identity and vendor branch scope permissions.

---

## 5. Pre-Part-4 Targeted Remediation Findings & Architecture Decisions

### DEC-19: Service Booking Concurrency & Pessimistic Slot-Capacity Reservation
- **Context**: Under high concurrent appointment requests, standard read-then-write booking creation could count slot capacity simultaneously and overbook the slot beyond `slot_capacity`.
- **Status**: IMPLEMENTED & TESTED (Targeted Remediation).
- **Chosen Design**:
  - `ServiceBookingRepository.requestServiceBooking()` acquires an exclusive row-level lock (`SELECT ... FOR UPDATE`) on `service_availability_slots WHERE id = $slotId` inside an interactive Prisma transaction.
  - Concurrent requests targeting the same slot serialize on the slot row lock.
  - Once the lock is acquired, the active bookings count (`REQUESTED`, `CONFIRMED`, `IN_PROGRESS`) is re-queried within the current transaction snapshot against `slot_capacity`.
  - If capacity is exceeded, the transaction throws an immediate error and rolls back without persisting an overbooked appointment.
  - Verified with real PostgreSQL concurrency test in `tests/supabase-real-integration.test.js` where two concurrent requests against `slot_capacity = 1` result in exactly 1 fulfillment and 1 rejection with `/Slot capacity exceeded/i`.

### DEC-20: Database Roles, Supabase Permissions & Least-Privilege RLS Policy Roadmap
- **Context**: Audit of live Supabase PostgreSQL roles revealed that all 85 application tables have `rowsecurity = true`, but `pg_policies` has 0 rows. The backend Node.js connection connects via the `postgres` role, which has `rolbypassrls = true`.
- **Status**: AUDITED & DOCUMENTED.
- **Verified Access Architecture**:
  1. **Current Backend Protection**: Because the backend runs with `BYPASSRLS`, multi-tenancy and data isolation are enforced at the application layer via repository query scoping (`where: { vendorId }`) and verified PostgreSQL triggers (`trg_check_service_booking_branch_tenant`, `trg_check_rental_booking_branch_tenant`, `trg_prevent_ledger_entry_mutation`, etc.).
  2. **Fail-Closed Direct Access**: Because RLS is enabled with 0 policies, any unauthenticated or authenticated client attempting direct PostgREST access via the Supabase client SDK is rejected by default (DENY ALL).
  3. **Least-Privilege Backend Role Plan**:
     - Create a dedicated application role (e.g. `onekeep_app`) without `rolbypassrls`, granted `SELECT, INSERT, UPDATE, DELETE` on application tables.
     - For pooled connections, set session/transaction tenant context (`SET LOCAL app.current_vendor_id = :vendor_id;`) prior to executing repository queries.
  4. **Required RLS Policies Before Direct PostgREST Access**:
     - `users`: `auth.uid() = id` (read/update own profile).
     - `user_addresses`: `auth.uid() = user_id` (CRUD own addresses).
     - `customer_orders`, `order_items`, `service_bookings`, `rental_bookings`: `auth.uid() = customer_id`.
     - `vendor_*`: Authenticated staff matching `vendor_members.vendor_id` and `vendor_member_branch_scopes.branch_id`.
     - Public read: Active `categories`, `catalog_products`, `vendor_listings`, `vendor_branches`.
     - **Strictly Prohibited on PostgREST**: `vendor_ledger_entries`, `inventory_movements`, `settlement_batches`, `payout_requests`, `refunds` must NEVER have PostgREST policies (accessible only via backend API).

### DEC-21: Financial Ledger Immutability, Balanced Equation & Deferred Balancing Assessment
- **Context**: Double-entry ledger entries must be immutable, idempotent, and balanced ($\sum \text{debits} = \sum \text{credits}$).
- **Status**: AUDITED & VERIFIED.
- **Verified Ledger Invariants**:
  1. **Immutability**: Physical trigger `trg_prevent_ledger_entry_mutation` blocks any `UPDATE` or `DELETE` on `vendor_ledger_entries`.
  2. **Amount Positivity**: CHECK constraint `chk_vle_amount` enforces `amount > 0`.
  3. **Idempotency**: Unique constraint `uq_vle_vendor_ref_account_entry` prevents double posting of identical entry types for the same reference document.
  4. **Single Application Write Path**: Verified that all ledger writes in the codebase strictly route through `LedgerRepository.postBalancedJournalBatch()`. Direct Prisma writes from controllers or other services do not exist.
  5. **Balanced Equation**: `LedgerRepository` mathematically verifies debit/credit equilibrium prior to emitting the batch SQL insert within an atomic transaction.
  6. **Assessment of Database-Level Deferred Balancing**:
     - In PostgreSQL, enforcing batch balance at the engine level requires a `CONSTRAINT TRIGGER ... AFTER INSERT ... DEFERRABLE INITIALLY DEFERRED` that calculates $\sum \text{debits} - \sum \text{credits} = 0$ at transaction commit.
     - For the current modular monolith where all database access is mediated through `LedgerRepository`, application-level batch verification inside the transaction boundary is fully reliable and avoids trigger overhead on high-throughput ledger batches.
     - If direct database writes from external microservices are introduced in future parts, a deferred constraint trigger can be added without modifying the schema or existing ledger history.

### Follow-Up Implementation Roadmap: Settlement & Payout Repository Methods
- **Context**: The physical tables `vendor_payout_accounts`, `settlement_batches`, and `payout_requests` are created, indexed, and constraint-verified in PostgreSQL, but corresponding domain repositories and automated workflows are not yet written.
- **Implemented in Database**:
  - `vendor_payout_accounts` with `chk_vpa_type` (`BANK_ACCOUNT`, `UPI_VPA`).
  - `settlement_batches` with `chk_sb_status` (`OPEN`, `PROCESSING`, `CLOSED`, `RECONCILED`).
  - `payout_requests` with `chk_pr_status` (`PENDING`, `SUBMITTED`, `SUCCESS`, `FAILED`, `REVERSED`).
- **Follow-up Repository Methods & Tests Required**:
  1. `registerVendorPayoutAccount`: Onboarding, account masking, and verification lifecycle.
  2. `createSettlementBatch`: Aggregation of fulfilled orders and fee calculations for a billing cycle.
  3. `closeSettlementBatch`: Transitioning batch status and locking ledger reference records.
  4. `generatePayoutRequest`: Calculation of net vendor payable and payout instruction creation.
  5. `disbursePayoutLedger`: Balanced double-entry posting (`Debit: LIABILITY_VENDOR_PAYABLE`, `Credit: ASSET_BANK_ACCOUNT`).
  6. `handlePayoutFailureReversal`: Reversing failed payouts and restoring vendor payable balance.

---

## 6. Part 4 Architectural Decisions & Open Assumptions Log

### DEC-22: Social Content Lifecycle & Soft Deletion / Tombstone Strategy
- **Context**: Community posts and comments can be reported, moderated, or deleted by users. Hard deletion would orphan nested replies and destroy moderation audit trails.
- **Status**: IMPLEMENTED & TESTED (Part 4).
- **Chosen Design**: `social_posts` and `post_comments` use soft deletion (`deleted_at TIMESTAMPTZ`) and moderation state (`moderation_status IN ('PENDING_REVIEW', 'APPROVED', 'FLAGGED', 'REMOVED')`). Child comments maintain parent foreign keys with `ON DELETE CASCADE` in PostgreSQL, while application queries filter out removed content unless viewing moderation queues.

### DEC-23: Verified Reviews Eligibility Linking & Explicit Foreign Key Strategy
- **Context**: Reviews must be restricted to genuine verified transactions without using ambiguous polymorphic IDs that lack foreign-key integrity.
- **Status**: IMPLEMENTED & TESTED (Part 4).
- **Chosen Design**: `verified_reviews` defines explicit foreign keys to `order_items(id)`, `service_bookings(id)`, and `rental_bookings(id)` with `ON DELETE RESTRICT`. Partial unique indexes enforce exactly one review per transaction item per reviewer. Server-side service logic verifies that the reviewer matches the transaction customer and that the transaction is completed before review insertion.

### DEC-24: Customer-to-Vendor Scoped Messaging (No P2P Direct Messaging)
- **Context**: Direct peer-to-peer customer chat introduces safety, spam, and liability risks. Messaging is intended strictly for commercial inquiries and order support.
- **Status**: IMPLEMENTED & TESTED (Part 4).
- **Chosen Design**: `vendor_conversations` connects `customer_user_id` to `vendor_id` with optional order, booking, and listing context links. Customer P2P messaging is blocked by schema design. Messages deduplicate using `client_message_id`.

### DEC-25: Transactional Outbox Pattern with `FOR UPDATE SKIP LOCKED`
- **Context**: Reliable asynchronous processing (push notifications, SMS, emails, external webhooks) must not lose events or suffer from distributed two-phase commit failures.
- **Status**: IMPLEMENTED & TESTED (Part 4).
- **Chosen Design**: `transactional_outbox_events` is written in the same PostgreSQL transaction as the business operation. Background workers claim batches concurrently using `SELECT ... FOR UPDATE SKIP LOCKED` where `status = 'PENDING' AND next_retry_at <= now()`, eliminating worker contention and deadlocks.

### DEC-26: Trending Snapshot Calculation Windows & Non-Cancelled Sales Guarantee
- **Context**: Trending rankings must reflect genuine consumer demand and prevent gaming or inclusion of fraudulent/cancelled orders.
- **Status**: IMPLEMENTED & TESTED (Part 4).
- **Chosen Design**: `discovery_trending_snapshots` stores derived popularity metrics across standard windows (`DAILY_24H`, `WEEKLY_7D`, `MONTHLY_30D`). Source calculations strictly exclude `CANCELLED` and `REJECTED` vendor orders.

### DEC-27: Provider-Neutral AI Interaction Metadata (No Credentials/Embeddings in DB)
- **Context**: AI assistant interactions need conversational memory, tool auditability, and search feedback without coupling to specific LLM providers or storing proprietary embeddings prematurely.
- **Status**: IMPLEMENTED & TESTED (Part 4).
- **Chosen Design**: Store structured conversation sessions (`ai_interaction_sessions`), message turns (`ai_interaction_messages`), tool invocation logs (`ai_tool_executions`), and query logs (`ai_search_query_logs`). Never store API keys, tokens, or hidden reasoning. `vector` columns are deferred until a dedicated semantic vector pipeline is required.

### DEC-28: Moderation Queue Lifecycle & Action Audit Trail
- **Context**: Reported content across all verticals requires structured review, escalation, and accountability.
- **Status**: IMPLEMENTED & TESTED (Part 4).
- **Chosen Design**: `content_reports` accepts reports for posts, comments, reviews, profiles, and messages with duplicate report prevention per user. `moderation_actions` maintains an immutable audit log of moderator actions, notes, and timestamps.

---

## 7. Part 1 Backend Foundation & Security Audit Decisions

### DEC-29: Database Connection Role, Dedicated Least-Privilege Runtime Role & Multi-Tenant RLS Strategy
- **Context**: The backend originally connected using the administrative role `postgres`, which possesses `rolbypassrls = true` and owns all 108 application tables. In Supabase, default permissions granted `ALL` table privileges on `public` to `anon` and `authenticated`. A dedicated least-privilege runtime role and database-level RLS policies were evaluated and verified to ensure defense-in-depth against credential leaks, SQL injection, and unauthorized direct client access.
- **Status**: IMPLEMENTED & EMPIRICALLY VERIFIED (Part 1 Final Security Review).
- **Implemented Architecture**:
  1. **Dedicated Unprivileged Application Runtime Role (`onekeep_app`)**:
     - Configured with `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOINHERIT`, and `NOBYPASSRLS`.
     - Does NOT own any application tables (owned by `postgres` / migration admin).
     - Granted only DML (`SELECT, INSERT, UPDATE, DELETE`) on `public` tables, sequence usage, and routine execution.
     - Denied DDL (`REVOKE CREATE ON SCHEMA public`) and denied access to `_prisma_migrations`.
     - Strictly blocked by PostgreSQL from running `ALTER TABLE`, `DROP TABLE`, or disabling triggers (`ALTER TABLE ... DISABLE TRIGGER` requires table ownership or superuser status).
  2. **Dual-Role Connection Topology**:
     - `DATABASE_MIGRATION_URL`: Role `postgres`, table owner with DDL privileges, strictly reserved for CI/CD and manual `prisma migrate deploy`.
     - `DATABASE_URL` / `DATABASE_RUNTIME_URL`: Role `onekeep_app`, unprivileged runtime role, used by Express application workers and API servers.
  3. **Transaction-Local Multi-Tenant Context (`SET LOCAL` / `set_config`)**:
     - Uses `set_config('app.current_user_id', ..., true)`, `set_config('app.current_vendor_id', ..., true)`, `set_config('app.current_branch_id', ..., true)`, `set_config('app.current_user_role', ..., true)`, and `set_config('app.current_district_code', ..., true)`.
     - Third argument `is_local = true` ensures parameters are strictly bound to the active transaction and automatically reset upon `COMMIT` or `ROLLBACK`. Zero tenant context leaks across connection poolers (PgBouncer).
     - Express authentication middleware derives user identity, permitted vendor IDs, and branch scopes from verified JWTs and database memberships. Clients cannot spoof an arbitrary tenant context: submitting `X-Tenant-Vendor-ID` without an active membership in `vendor_memberships` results in an immediate HTTP 403 Forbidden.
  4. **Active Row-Level Security Policies**:
     - 24 active policies enforced in PostgreSQL for role `onekeep_app`.
     - Vendor orders, inventory balances, branches, and member scopes are strictly isolated by `vendor_id` and permitted `branch_id`.
     - Customer orders, addresses, and service/rental bookings are isolated by `user_id`.
     - Public catalog tables allow public reads, with modifications restricted to Core Admin.
     - Immutable ledgers (`vendor_ledger_entries`, `inventory_movements`, `ad_spend_ledger`) have SELECT and INSERT policies only; zero UPDATE or DELETE policies exist.
  5. **PostgREST Direct Client API Lockdown**:
     - Revoked all table, sequence, and function privileges and `USAGE ON SCHEMA public` from `anon` and `authenticated`.
     - Direct client PostgREST access to `public` schema is completely disabled.
     - Supabase Auth operates in the `auth` schema via `supabase_admin` and remains 100% functional.
  6. **Empirical Verification**:
     - Verified across 12 live integration tests in `tests/runtime-security-rls.test.js` covering cross-vendor reads, inventory tampering, unassigned branch access, customer privacy, district admin boundaries, connection pooling leak prevention, default-deny on missing context, trigger tampering denial, and DDL denial.

### DEC-30: Custom Tenant-Isolation Trigger Scope, Reconciliation & Bypassability Truth
- **Context**: Previous documentation referenced 13 triggers, while empirical PostgreSQL system inspection (`information_schema.triggers`, `pg_trigger`) confirms exactly 12 active custom triggers. We reconcile this discrepancy, document their source migrations, and accurately clarify trigger bypassability.
- **Status**: AUDITED, RECONCILED & VERIFIED (Part 1 Final Security Review).
- **Trigger Reconciliation & Origin Migration Analysis**:
  - Across the 5 Prisma migrations, exactly 12 `CREATE TRIGGER` statements were executed against application tables:
    1. `0_init`: `trg_sync_vendor_branch_location_geog` on `vendor_branches` (syncs coordinates to PostGIS geography Point).
    2. `0_init`: `trg_check_branch_scope_tenant` on `vendor_member_branch_scopes` (blocks assigning staff to other vendors' branches).
    3. `20261027160000_part2_remediation_integrity_and_ledger`: `trg_check_vendor_order_branch_tenant` on `vendor_orders` (enforces vendor-branch alignment).
    4. `20261027160000_part2_remediation_integrity_and_ledger`: `trg_prevent_ledger_entry_mutation` on `vendor_ledger_entries` (strictly rejects UPDATE and DELETE on financial ledgers).
    5. `20261028120000_part3_verticals_monetization`: `trg_check_service_booking_branch_tenant` on `service_bookings` (enforces booking-branch alignment).
    6. `20261028120000_part3_verticals_monetization`: `trg_check_rental_booking_branch_tenant` on `rental_bookings` (enforces rental booking-branch alignment).
    7. `20261028120000_part3_verticals_monetization`: `trg_check_rental_asset_branch_tenant` on `rental_assets` (enforces asset-branch alignment).
    8. `20261028120000_part3_verticals_monetization`: `trg_check_service_slot_branch_tenant` on `service_availability_slots` (enforces slot-branch alignment).
    9. `20261028120000_part3_verticals_monetization`: `trg_check_verified_lead_branch_tenant` on `verified_leads` (enforces lead-branch alignment).
    10. `20261028120000_part3_verticals_monetization`: `trg_check_ad_campaign_branch_tenant` on `ad_campaigns` (enforces ad campaign-branch alignment).
    11. `20261028160000_part4_community_social_reviews_messaging_ai`: `trg_check_verified_review_vendor_match` on `verified_reviews` (enforces review-listing vendor alignment).
    12. `20261028160000_part4_community_social_reviews_messaging_ai`: `trg_check_conversation_branch_tenant` on `vendor_conversations` (enforces conversation-branch alignment).
  - *Origin of the "13th" Trigger*: Draft documentation notes listed `trg_enforce_restaurant_branch_tenant` for `restaurants`. However, in the physical schema, restaurant profiles map directly to branches via foreign keys (`restaurant_menus.branch_id REFERENCES vendor_branches(id)`), and no 13th trigger was ever deployed. The true active custom trigger count in PostgreSQL is **exactly 12**.
- **Accurate PostgreSQL Bypassability Clarification**:
  - *Correction of Prior Claims*: Any documentation claiming triggers are "impossible to bypass regardless of role" is incorrect. In PostgreSQL, a superuser or the table owner CAN disable triggers using `ALTER TABLE <tab> DISABLE TRIGGER <trg>` or bypass user triggers by setting `SET session_replication_role = 'replica'`.
  - *Runtime Protection Guarantee*: Because the application runtime role `onekeep_app` is `NOSUPERUSER` and does NOT own the application tables, PostgreSQL natively and strictly prevents `onekeep_app` from executing `ALTER TABLE ... DISABLE TRIGGER` (throws `42501: must be owner of relation`) and prevents setting `session_replication_role` (throws `42501: permission denied to set parameter`).
  - *Dual Defense*:
    1. **RLS Layer**: Unauthorized updates or deletes affect 0 rows or throw policy violations.
    2. **Trigger Layer**: Even if RLS were bypassed, triggers strictly reject cross-tenant writes and financial ledger mutations.

### DEC-31: Health Endpoint Security & Information Sanitization Policy
- **Context**: Public health endpoints must not leak internal process diagnostics, hostnames, database connection strings, or stack traces.
- **Status**: IMPLEMENTED & TESTED (Part 1).
- **Chosen Design**:
  - `GET /health` and `GET /api/v1/health`: Returns `{ status: "UP", timestamp }` for unauthenticated callers. Detailed metrics (`pid`, `memory`, `uptimeSeconds`) are returned only when `X-Monitoring-Secret` matches the server environment configuration.
  - `GET /api/v1/health/readiness`: Performs live database `SELECT 1` ping. When healthy, returns `{ status: "READY", timestamp }` (200 OK). When downstream DB is down, returns generic `{ error: { code: "SERVICE_UNAVAILABLE", message: "Service is currently not ready to handle traffic" } }` (503 Service Unavailable). Detailed latency and sanitized error diagnostics are restricted to internal monitoring.

### DEC-32: Public Customer Discovery & Field-Level Security under Row-Level Security
- **Context**: Customers and anonymous public browsers must discover published listings and branches, while vendors must manage their own listings (including drafts) and private fields must remain protected.
- **Status**: IMPLEMENTED & TESTED (Part 1).
- **Chosen Design**:
  - `vendor_listings`:
    - `SELECT`: Allowed if listing is `PUBLISHED`, `is_available_online = true`, and vendor has `status = 'ACTIVE'`; OR if `vendor_id = current_app_vendor_id()` (owning vendor viewing their own listings, including drafts); OR if `current_app_user_role() = 'CORE_ADMIN'`.
    - `INSERT, UPDATE, DELETE`: Scoped strictly to `vendor_id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN'`.
  - `listing_variants`:
    - `SELECT`: Allowed if `is_active = true` and parent listing is `PUBLISHED` & online; OR if parent listing belongs to `current_app_vendor_id()`; OR if `CORE_ADMIN`.
    - `INSERT, UPDATE, DELETE`: Scoped to parent listing owned by `current_app_vendor_id()` or `CORE_ADMIN`.
  - `listing_media` & `listing_attribute_values`:
    - `SELECT`: Visible if parent listing is visible under `vendor_listings` RLS.
    - Mutations: Restricted to owning vendor or `CORE_ADMIN`.
  - `vendor_branches`:
    - `SELECT`: Allowed if `is_active = true` and vendor is `ACTIVE`; OR if `vendor_id = current_app_vendor_id()`; OR if `DISTRICT_ADMIN` with exact matching jurisdiction; OR if `CORE_ADMIN`.
    - Mutations: Restricted to owning vendor (and assigned branch staff if branch-scoped) or `CORE_ADMIN`.
  - **Field-Level Security (Sensitive Columns)**:
    - `listing_variants.cost_price`: Contains vendor internal acquisition costs. Row-Level Security filters rows, not columns. At the application layer, repository serializers (`ListingRepository.toPublicListingDto()`) strictly omit `cost_price` from all customer-facing and public marketplace responses. A vendor querying their own catalog receives full cost metadata.

### DEC-33: Customer Address Privacy and Vendor Order Snapshot Access (Batch 66 Invariant)
- **Context**: Customer addresses must remain strictly private. Vendors must never have access to a customer's address book (`user_addresses`).
- **Status**: IMPLEMENTED & TESTED (Part 1).
- **Chosen Design**:
  - `user_addresses`:
    - `FOR ALL TO onekeep_app USING (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN')`.
    - Vendors querying `user_addresses` receive **0 rows**.
  - **Order Fulfillment Delivery Snapshot**:
    - Fulfills the invariant established in Batch 66: When an order is placed, the selected delivery address is frozen as an immutable JSONB document in `customer_orders.shipping_address_snapshot`.
    - `customer_orders` RLS allows vendors to `SELECT` only the specific `customer_orders` record corresponding to their own `vendor_orders` (`id IN (SELECT customer_order_id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())`).
    - The vendor accesses the delivery recipient details solely from this frozen snapshot on the authorized order, never touching the customer's live address book.

### DEC-34: Explicit District Jurisdiction Code on Vendor Branches & Canonical Platform Districts Model
- **Context**: District administrators manage platform operations within designated administrative districts. Previously, RLS used loose city/state string matching (`city = current_app_district_code()`), which proved brittle and prone to cross-jurisdiction leakage.
- **Status**: IMPLEMENTED & TESTED (Part 1 Remediation).
- **Chosen Design**:
  - **Explicit Column**: Added `district_jurisdiction_code VARCHAR(50)` and index `idx_vb_district_jurisdiction` to `vendor_branches` (and mirrored in Prisma model `VendorBranch`).
  - **Strict Equality & Default-Deny on Unmapped Branches**: The `vendor_branches_select` RLS policy enforces:
    `current_app_user_role() = 'DISTRICT_ADMIN' AND district_jurisdiction_code IS NOT NULL AND district_jurisdiction_code = current_app_district_code()`.
    Any branch where `district_jurisdiction_code IS NULL` (unmapped branch) is strictly inaccessible to District Admins (returns 0 rows).
  - **Canonical `platform_districts` Model Proposal**:
    ```prisma
    model PlatformDistrict {
      id               String                                  @id @default(dbgenerated("gen_random_uuid()")) @map("id") @db.Uuid
      districtCode     String                                  @unique @map("district_code") @db.VarChar(50)
      name             String                                  @map("name") @db.VarChar(150)
      state            String                                  @map("state") @db.VarChar(100)
      countryCode      String                                  @default("IN") @map("country_code") @db.Char(2)
      boundaryPolygon  Unsupported("geography(Polygon, 4326)")? @map("boundary_polygon")
      isActive         Boolean                                 @default(true) @map("is_active")
      createdAt        DateTime                                @default(now()) @map("created_at") @db.Timestamptz(6)
      updatedAt        DateTime                                @default(now()) @updatedAt @map("updated_at") @db.Timestamptz(6)

      // Relations
      branches         VendorBranch[]
      userRoles        UserPlatformRole[]

      @@index([state])
      @@index([isActive])
      @@map("platform_districts")
    }
    ```
  - **Backfill Strategy for Unmapped Branches**:
    1. *Stage 1 (Completed)*: Add additive `district_jurisdiction_code VARCHAR(50)` column to `vendor_branches`.
    2. *Stage 2 (District Catalog Seeding)*: Seed canonical Indian district codes and boundaries in `platform_districts`.
    3. *Stage 3 (Spatial Backfill)*: Run automated PostGIS spatial containment query matching branch GPS coordinates against district boundary polygons:
       `UPDATE vendor_branches vb SET district_jurisdiction_code = pd.district_code FROM platform_districts pd WHERE vb.district_jurisdiction_code IS NULL AND ST_Contains(pd.boundary_polygon::geometry, vb.location_geog::geometry);`
    4. *Stage 4 (Postal Code / City Fallback)*: For branches outside polygons, match on verified pin-code/city crosswalk tables.
    5. *Stage 5 (Strict Constraint Activation)*: Add foreign key constraint `vendor_branches.district_jurisdiction_code REFERENCES platform_districts(district_code)` and require district selection during vendor branch onboarding.

### DEC-35: Security-Invoker Context Helpers & PostgREST Surface Elimination
- **Context**: Transaction-local session helpers were originally declared as `SECURITY DEFINER` with execution permissions granted to `PUBLIC`.
- **Status**: IMPLEMENTED & TESTED (Part 1).
- **Chosen Design**:
  - Because `current_setting('app.var', true)` does not require elevated database privileges, all 5 context helper functions (`current_app_user_id()`, `current_app_vendor_id()`, `current_app_branch_id()`, `current_app_user_role()`, `current_app_district_code()`) are converted to `SECURITY INVOKER`.
  - `search_path` is explicitly pinned to `'pg_catalog', 'public'` on each function to prevent search path hijacking.
  - Execution privileges are revoked from `PUBLIC`, `anon`, and `authenticated`. Only `onekeep_app` and `postgres` are granted `EXECUTE`.
  - `USAGE ON SCHEMA public` is revoked from `PUBLIC`, `anon`, and `authenticated`. Direct client requests via PostgREST are blocked at the schema resolution boundary (`permission denied for schema public`).

### DEC-36: Authentication Bootstrap Lifecycle under Row-Level Security
- **Context**: Unauthenticated visitors must be able to request OTPs and create user accounts during login/registration without exposing customer tables to unauthenticated data scraping.
- **Status**: IMPLEMENTED & TESTED (Part 1).
- **Chosen Design**:
  - When an unauthenticated visitor accesses the public API, transaction context has `app.current_user_id = NULL` and `app.current_user_role = NULL`. In this anonymous context, `SELECT * FROM users` returns **0 rows** (fail-closed default deny).
  - When the Express Authentication Service processes registration/login (`/api/v1/auth/*`), it executes within an authorized bootstrap context: `set_config('app.current_user_role', 'AUTH_SERVICE', true)`.
  - `users`:
    - `SELECT`: `id = current_app_user_id() OR current_app_user_role() IN ('AUTH_SERVICE', 'CORE_ADMIN')`.
    - `INSERT`: `current_app_user_id() IS NULL OR current_app_user_role() IN ('AUTH_SERVICE', 'CORE_ADMIN')`.
    - `UPDATE`: `id = current_app_user_id() OR current_app_user_role() IN ('AUTH_SERVICE', 'CORE_ADMIN')`.
  - `otp_challenges`, `auth_identities`, `auth_sessions`:
    - Governed by `current_app_user_role() IN ('AUTH_SERVICE', 'CORE_ADMIN')` (and `user_id = current_app_user_id()` for authenticated session checks).
  - This ensures seamless onboarding and OTP verification while strictly preventing unauthorized users from querying customer profiles or sessions.

### DEC-37: Purpose-Bound Core Admin Customer Address Book Access (`app.address_access_purpose`)
- **Context**: Core Administrators originally had blanket, unrestricted read and write access to all customer address books (`user_addresses`) without any justification or audit trail.
- **Status**: IMPLEMENTED & TESTED (Part 1 Remediation).
- **Chosen Design**:
  - Blanket administrative access is removed.
  - Core Admin access to `user_addresses` requires an explicit, audited purpose parameter passed via session context: `NULLIF(current_setting('app.address_access_purpose', true), '') IS NOT NULL`.
  - If a Core Admin attempts to query or mutate customer saved addresses without setting this parameter (e.g. general browsing), the query returns **0 rows**.
  - Authorized operational workflows (e.g. customer dispute escalation, fraud investigations) must supply a documented justification (e.g. `'DISPUTE_RESOLUTION_TICKET_104'`) which is logged for compliance audits.
  - Vendors continue to have **0 access** to `user_addresses` under all circumstances (vendors access delivery addresses solely via `customer_orders.shipping_address_snapshot`).

### DEC-38: Branch Address & Coordinate Privacy (Storefront vs Private Facility)
- **Context**: Vendor branches include walk-in retail storefronts as well as private facilities (home bakers, cloud kitchens, repair technicians operating from residence, equipment storage depots). Exposing exact street addresses and high-precision GPS coordinates for non-pickup branches poses privacy and security risks.
- **Status**: IMPLEMENTED & TESTED (Part 1 Remediation).
- **Chosen Design**:
  - In `SpatialRepository.findNearbyBranches` and public branch DTO serializers:
    - If `isPickupEnabled = true` (walk-in storefront): Exact `addressLine1` and full 7-decimal-place GPS coordinates are returned to the public.
    - If `isPickupEnabled = false` (private / delivery-only facility): Exact `addressLine1` is **nullified** (`NULL`), and GPS coordinates are rounded to 2 decimal places (~1.1 km approximation) to show the general service neighborhood without revealing private residential pins.
  - Implemented in SQL via conditional projections and in JavaScript via `SpatialRepository.toPublicBranchDto()`.

### DEC-39: Customer Order Field Minimisation for Vendor Fulfillment Projections
- **Context**: Multi-vendor checkout sessions generate a master customer order decomposed into child vendor orders. If a vendor receives the complete master order, private customer details (billing addresses, customer address IDs, session tokens, total order amounts across other vendors) would leak to the vendor.
- **Status**: IMPLEMENTED & TESTED (Part 1 Remediation).
- **Chosen Design**:
  - Database RLS restricts vendor visibility of `customer_orders` strictly to orders containing their items: `id IN (SELECT customer_order_id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())`.
  - Application-level projection in `OrderRepository.toVendorOrderDto()` and `OrderRepository.getVendorOrderForFulfillment()` projects only:
    - Vendor order lines, subtotal, delivery fee, tax, and vendor payout.
    - `shipping_address_snapshot` (for package delivery).
  - The projection strictly **omits**:
    - `billing_address_snapshot`
    - `billing_address_id`
    - `shipping_address_id`
    - `checkout_session_id`
    - Multi-vendor master order totals and items belonging to other vendors.

### DEC-40: Comprehensive 97-Table Active Workflow RLS Coverage & 11-Table Fail-Closed Default-Deny
- **Context**: Previous audits left many active application tables (carts, checkout sessions, inventory movements, restaurant menus, service slots, community feeds, notifications) with RLS enabled but 0 policies, creating a gap between repository usage and runtime security enforcement.
- **Status**: IMPLEMENTED & TESTED (Part 1 Remediation).
- **Chosen Design**:
  - All 108 application tables have `relrowsecurity = true` in PostgreSQL.
  - Exactly **97 active workflow tables** are equipped with fine-grained RLS policies (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) tailored to customer, vendor, and administrative actors with strict `WITH CHECK` clauses preventing cross-tenant spoofing.
  - Exactly **11 truly deferred tables** (`delivery_fee_rules`, `import_jobs`, `import_rows`, `invoice_lines`, `invoices`, `payment_allocations`, `payout_requests`, `settlement_batches`, `stock_transfer_items`, `stock_transfers`, `vendor_payout_accounts`) have no active Express workflow code and remain with **0 policies**, providing true fail-closed default-deny security.


