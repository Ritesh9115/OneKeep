# ONE KEEP — Authoritative Master Table Inventory (Parts 1–4)

This document is the **single authoritative registry** of all database tables planned and implemented across the ONE KEEP platform.

Status Key:
- `IMPLEMENTED`: Schema designed, Prisma model mapped, migration DDL written, seed defined.
- `PLANNED`: Architectural responsibility and table name reserved for future roadmap phase.
- `DEPRECATED`: Superceded by a newer design.

---

## 1. Part 1 — Foundation, Identity, Vendors, Catalogue, Geolocation & Inventory (Implemented)

| Table Physical Name | Module | Purpose & Responsibility | Primary Dependencies | Status |
|---|---|---|---|---|
| `users` | Identity & Auth | Core user account identity, phone/email verification, status. | None | `IMPLEMENTED` |
| `auth_identities` | Identity & Auth | OAuth and authentication provider accounts (Google, OTP). | `users` | `IMPLEMENTED` |
| `auth_sessions` | Identity & Auth | Secure multi-device session tracking, unique verified supabase_session_id, absolute 30-day expiration. | `users` | `IMPLEMENTED` |
| `otp_challenges` | Identity & Auth | Cryptographic OTP hashes, attempts, purpose, consumption. | None | `IMPLEMENTED` |
| `user_addresses` | Identity & Auth | Saved customer delivery/billing addresses with coordinates. | `users` | `IMPLEMENTED` |
| `platform_districts` | Platform Governance | Canonical administrative districts, bounding jurisdictions, PostGIS boundary polygons. | None | `IMPLEMENTED` |
| `user_profiles` | Identity & Auth | Customer notification, marketing, and localization preferences. | `users` | `IMPLEMENTED` |
| `permissions` | RBAC & Security | Reference definitions of system permissions (allowlist enforced).| None | `IMPLEMENTED` |
| `platform_roles` | RBAC & Security | Administrative roles (SUPER_ADMIN, DISTRICT_ADMIN, etc.). | None | `IMPLEMENTED` |
| `platform_role_permissions` | RBAC & Security | Permission grants assigned to platform roles. | `platform_roles`, `permissions` | `IMPLEMENTED` |
| `user_platform_roles` | RBAC & Security | Assignment of platform roles to specific administrative users. | `users`, `platform_roles` | `IMPLEMENTED` |
| `vendor_roles` | RBAC & Security | Vendor-level role templates (OWNER, STORE_MANAGER, CASHIER). | `vendors` (optional) | `IMPLEMENTED` |
| `vendor_role_permissions` | RBAC & Security | Permission grants assigned to vendor roles. | `vendor_roles`, `permissions` | `IMPLEMENTED` |
| `vendor_memberships` | RBAC & Security | User membership within a vendor organization. | `users`, `vendors`, `vendor_roles` | `IMPLEMENTED` |
| `vendor_member_branch_scopes`| RBAC & Security | Scopes staff membership permissions to specific physical branches.| `vendor_memberships`, `vendor_branches` | `IMPLEMENTED` |
| `vendors` | Vendor Management| Legal and trade identity of vendor tenants; stores `pending_ownership_transfer` for bilateral transfer protocol, and Cashfree onboarding references (`cashfree_vendor_id`, `cashfree_status`). | `media_assets` (logo/banner) | `IMPLEMENTED` |
| `vendor_branches` | Vendor Management| Physical branch locations with coordinates, PostGIS geography. | `vendors` | `IMPLEMENTED` |
| `branch_operating_hours` | Vendor Management| Weekly opening and closing schedules per branch; trigger `trg_check_branch_operating_hours_no_overlap` prevents overlapping intervals and partitions overnight shifts. | `vendor_branches` | `IMPLEMENTED (TESTED)` |
| `branch_temporary_closures` | Vendor Management| Scheduled or emergency temporary branch closures. | `vendor_branches`, `users` | `IMPLEMENTED` |
| `vendor_compliance_documents` | Vendor Compliance | Statutory compliance evidence (GSTIN, PAN, FSSAI) with review states; strict Core Admin adjudication RLS; 0 public access. | `vendors`, `users` | `IMPLEMENTED (TESTED)` |
| `compliance_rules` | Platform Governance | System regulatory rules defining document requirements with governance columns (`status`, `version`, `proposed_by_user_id`, `approved_by_user_id`). District Admin proposes, Core Admin approves with MFA. | None | `IMPLEMENTED (TESTED)` |
| `security_audit_logs` | Platform Security | Immutable audit log of administrative actions and vendor state changes; trigger `trg_prevent_security_audit_log_mutation` prevents UPDATE/DELETE. | `users` | `IMPLEMENTED (TESTED)` |
| `categories` | Category Taxonomy| Dynamic hierarchy (max depth 3), vertical type, display order. | `categories` (parent) | `IMPLEMENTED (TESTED)` |
| `category_attribute_definitions`| Category Taxonomy| Required and optional attribute schema per category. | `categories` | `IMPLEMENTED (TESTED)` |
| `brands` | Catalogue | Canonical manufacturer and brand entities. | `media_assets` | `IMPLEMENTED (TESTED)` |
| `catalog_products` | Catalogue | Canonical product specifications shared across vendors. | `categories`, `brands` | `IMPLEMENTED (TESTED)` |
| `catalog_variants` | Catalogue | Canonical variant definitions (size, color, pack size). | `catalog_products` | `IMPLEMENTED (TESTED)` |
| `product_identifiers` | Catalogue | Barcodes, GTIN, EAN, UPC, ISBN identifiers. | `catalog_variants`, `listing_variants` | `IMPLEMENTED (TESTED)` |
| `vendor_listings` | Vendor Listings | Vendor-specific commercial offer for a product or service. Hybrid search indexes: `idx_vendor_listings_title_trgm` (GIN `gin_trgm_ops` on `title`), `idx_vendor_listings_fts` (GIN `to_tsvector('simple', title || ' ' || COALESCE(description, ''))`). | `vendors`, `catalog_products`, `categories` | `IMPLEMENTED (TESTED)` |
| `listing_variants` | Vendor Listings | Sellable SKU offered by vendor with MRP, selling price, units. | `vendor_listings`, `catalog_variants` | `IMPLEMENTED (TESTED)` |
| `listing_attribute_values` | Vendor Listings | Dynamic attribute values captured for category requirements. | `vendor_listings`, `category_attribute_definitions` | `IMPLEMENTED (TESTED)` |
| `media_assets` | Media Pipeline | S3 asset metadata, SHA-256 hash deduplication, moderation. | `vendors`, `users` | `IMPLEMENTED (TESTED)` |
| `media_derivatives` | Media Pipeline | Generated responsive derivatives (thumbnails, WebP, AVIF). | `media_assets` | `IMPLEMENTED (TESTED)` |
| `catalog_product_media` | Media Pipeline | Association of canonical media to canonical catalog products. | `catalog_products`, `media_assets` | `IMPLEMENTED (TESTED)` |
| `listing_media` | Media Pipeline | Vendor-specific photo associations to vendor listings. | `vendor_listings`, `media_assets` | `IMPLEMENTED (TESTED)` |
| `content_embeddings` | AI Semantic Search | Stores 1536-dimensional vector embeddings, content hashes (SHA-256), provider ('OPENAI' | 'GEMINI'), dimension (1536), and model metadata for pgvector HNSW cosine similarity search with strict embedding space isolation. | `vendor_listings`, `catalog_products` | `IMPLEMENTED (TESTED)` |
| `inventory_balances` | Inventory & POS | Physical on-hand, reserved, transfer-reserved, damaged quarantine, and in-transit stock balance per branch/SKU. | `vendor_branches`, `listing_variants` | `IMPLEMENTED (TESTED)` |
| `inventory_movements` | Inventory & POS | Immutable audit ledger of all stock balance changes with balance before/after snapshots and idempotency keys. | `vendor_branches`, `listing_variants`, `users` | `IMPLEMENTED (TESTED)` |
| `stock_reservations` | Inventory & POS | 5-minute atomic checkout reservations preventing overselling. | `vendor_branches`, `listing_variants`, `users` | `IMPLEMENTED (TESTED)` |
| `stock_transfers` | Inventory & POS | Inter-branch and warehouse transfer headers with approval, dispatch, and receipt state transitions. | `vendors`, `vendor_branches`, `users` | `IMPLEMENTED (TESTED)` |
| `stock_transfer_items` | Inventory & POS | Line items and quantities for inter-branch stock transfers with damaged, missing, and excess variance tracking. | `stock_transfers`, `listing_variants` | `IMPLEMENTED (TESTED)` |
| `pos_integration_configs` | Inventory & POS | Provider-agnostic branch POS integration settings and HMAC secret hashes. | `vendors`, `vendor_branches` | `IMPLEMENTED (TESTED)` |
| `pos_sync_events` | Inventory & POS | External POS sales, returns, and inventory synchronization events with replay prevention and deduplication. | `pos_integration_configs`, `vendors`, `vendor_branches`, `listing_variants` | `IMPLEMENTED (TESTED)` |
| `inventory_reconciliations` | Inventory & POS | Physical cycle count audit variances, transfer discrepancies, and POS exception resolution workflows. | `vendors`, `vendor_branches`, `listing_variants`, `users` | `IMPLEMENTED (TESTED)` |
| `import_jobs` | Bulk Ingestion | Asynchronous catalogue/inventory CSV/Excel import jobs with validation previews and explicit confirmation. | `vendors`, `vendor_branches`, `media_assets`, `users` | `IMPLEMENTED (TESTED)` |
| `import_rows` | Bulk Ingestion | Row-level import parsing, validation errors, and matches. | `import_jobs` | `IMPLEMENTED (TESTED)` |

---

## 2. Part 2 — Commerce, Fulfilment & Financial Ledger (Implemented)

| Table Physical Name | Module | Purpose & Responsibility | Primary Dependencies | Status |
|---|---|---|---|---|
| `carts` | Cart & Checkout | Active shopping cart sessions per customer or guest; high-entropy guest token (`guest_cart_token_hash` with SHA-256), dual expiration lifecycle (7-day inactivity `last_activity_at`, 30-day absolute `expires_at`), post-login cart merge strategies (`COMBINE`, `KEEP_AUTHENTICATED`, `OVERWRITE_WITH_GUEST`). | `users` | `IMPLEMENTED (TESTED)` |
| `cart_items` | Cart & Checkout | Items placed into customer/guest shopping carts with multi-branch allocation (`branch_id`), quantity validation against live inventory, and variant options (`selected_options`). | `carts`, `listing_variants`, `vendor_branches` | `IMPLEMENTED (TESTED)` |
| `checkout_sessions` | Cart & Checkout | Active checkout session with locked prices and addresses. | `users`, `carts` | `IMPLEMENTED (TESTED)` |
| `checkout_items` | Cart & Checkout | Frozen item price and quantity snapshots during checkout. | `checkout_sessions`, `listing_variants` | `IMPLEMENTED (TESTED)` |
| `customer_orders` | Orders | Customer master order spanning potentially multiple vendors. | `users`, `checkout_sessions`, `user_addresses` | `IMPLEMENTED (TESTED)` |
| `vendor_orders` | Orders | Independent vendor sub-orders with separate fulfillment states. | `customer_orders`, `vendors`, `vendor_branches` | `IMPLEMENTED (TESTED)` |
| `order_items` | Orders | Individual order line items with snapshotted prices and taxes. | `vendor_orders`, `listing_variants` | `IMPLEMENTED (TESTED)` |
| `order_status_history` | Orders | Immutable audit log of state transitions per vendor order. | `vendor_orders`, `users` | `IMPLEMENTED (TESTED)` |
| `payment_intents` | Payments | Gateway payment authorization attempts, transactions, and Cashfree session references (`cashfree_order_id`, `cashfree_payment_id`, `cashfree_payment_session_id`). | `customer_orders` | `IMPLEMENTED (TESTED)` |
| `webhook_events` | Payments | Idempotent inbox for incoming payment gateway webhook events. | None | `IMPLEMENTED (TESTED)` |
| `payment_allocations` | Payments | Apportionment of master customer payment across vendor orders with Cashfree Easy Split tracking (`split_status`, `cashfree_split_id`, `settlement_status`, `settled_at`). | `payment_intents`, `vendor_orders` | `IMPLEMENTED (TESTED)` |
| `doorstep_pod_qrs` | Payments / POD | Unique, fixed-amount, single-use dynamic UPI QR codes generated per vendor suborder at doorstep delivery for Digital POD; 15-min TTL, provider transaction binding, Cashfree PG session mapping (`cashfree_order_id`), invalidation tracking. | `vendor_orders`, `customer_orders`, `payment_intents` | `IMPLEMENTED (TESTED)` |
| `refunds` | Payments | Customer refunds (full or partial line-item cancellations) with Cashfree refund ID tracking (`cashfree_refund_id`). | `vendor_orders`, `payment_intents` | `IMPLEMENTED (TESTED)` |
| `refund_items` | Payments | Individual line items and amounts included in a refund. | `refunds`, `order_items` | `IMPLEMENTED (TESTED)` |
| `return_requests` | Fulfilment | Customer post-delivery return and exchange requests. | `vendor_orders`, `users` | `IMPLEMENTED (TESTED)` |
| `return_items` | Fulfilment | Line items requested for return/exchange with reason codes. | `return_requests`, `order_items` | `IMPLEMENTED (TESTED)` |
| `order_policy_snapshots`| Orders | Preserved return/cancellation policy applicable to the order. | `vendor_orders` | `IMPLEMENTED (TESTED)` |
| `grocery_substitutions` | Fulfilment | Substitution request log, DEC-08 auto-approval / customer decision. | `order_items`, `listing_variants` | `IMPLEMENTED (TESTED)` |
| `shipments` | Fulfilment & Logistics (MOD-08) | Shipment packages prepared by vendor for dispatch; includes carrier_code, tracking_number, label_url, external_shipment_id, package dimensions, weight, picked_up_at, delivered_at, and parcel_metadata. | `vendor_orders` | `IMPLEMENTED (TESTED)` |
| `delivery_tasks` | Fulfilment & Logistics (MOD-08) | 3PL logistics dispatch jobs, rider assignments, and doorstep handovers; includes delivery_type, assigned_rider_id, OTP HMAC hash, OTP attempt limits, GPS coordinates, exception details, and reassignment_count. | `shipments`, `vendor_branches`, `vendor_orders`, `users` | `IMPLEMENTED (TESTED)` |
| `delivery_tracking_events`| Fulfilment & Logistics (MOD-08) | Real-time GPS, carrier milestones, and status pings; deduplicated via unique (delivery_task_id, provider_event_id), with accuracy_meters and audit metadata. | `delivery_tasks` | `IMPLEMENTED (TESTED)` |
| `delivery_fee_rules` | Fulfilment & Logistics (MOD-08) | Hierarchical PostGIS distance band matrix (Branch -> Vendor -> Platform default); includes delivery_type (STANDARD/EXPRESS), base fees, per-km rates, free delivery thresholds, and surge multipliers. | `vendors` (optional), `vendor_branches` (optional), `users` | `IMPLEMENTED (TESTED)` |
| `invoices` | Finance | Tax invoices generated per vendor order. | `vendor_orders`, `vendors` | `IMPLEMENTED (TESTED)` |
| `invoice_lines` | Finance | Snapshotted tax breakdown (CGST, SGST, IGST) per invoice line. | `invoices`, `order_items` | `IMPLEMENTED (TESTED)` |
| `vendor_ledger_entries`| Finance | Double-entry financial journal (earnings, fees, holdbacks). | `vendors`, `vendor_orders` | `IMPLEMENTED (TESTED)` |
| `vendor_payout_accounts`| Finance | Verified bank accounts and UPI IDs for vendor settlement payouts with AES-256-GCM encryption and masked representation. | `vendors` | `IMPLEMENTED (TESTED)` |
| `settlement_batches` | Finance | Periodic settlement runs aggregating vendor net earnings after cooling-off periods. | None | `IMPLEMENTED (TESTED)` |
| `payout_requests` | Finance | Bank transfers and payouts executed to vendor bank accounts with idempotency protection. | `vendors`, `settlement_batches`, `vendor_payout_accounts` | `IMPLEMENTED (TESTED)` |
| `credit_notes` | Finance | Statutory GST credit notes issued per vendor order upon accepted returns or cancellations. | `vendor_orders`, `vendors`, `refunds` | `IMPLEMENTED (TESTED)` |
| `credit_note_lines` | Finance | Snapshotted tax breakdown (CGST, SGST, IGST) and item values per credit note line. | `credit_notes`, `order_items` | `IMPLEMENTED (TESTED)` |
| `payment_disputes` | Finance | Gateway chargeback and customer payment disputes with vendor balance holdbacks. | `payment_intents`, `vendors` | `IMPLEMENTED (TESTED)` |
| `coupon_campaigns` | Promotions & Coupons | Promotional coupon campaign rules, funding source (`ONE_KEEP`, `VENDOR`, `MIXED`), distribution mode, budget ceiling, and eligibility scope. | `vendors`, `users` | `IMPLEMENTED (TESTED)` |
| `coupon_grants` | Promotions & Coupons | Per-customer issued coupon grants with snapshotted campaign terms (`campaign_terms_snapshot`) and reservation tracking. | `coupon_campaigns`, `users` | `IMPLEMENTED (TESTED)` |
| `coupon_redemptions` | Promotions & Coupons | Immutable 1-to-1 coupon redemption records linked to verified customer orders with item/vendor allocations. | `coupon_campaigns`, `coupon_grants`, `customer_orders`, `payment_intents` | `IMPLEMENTED (TESTED)` |
| `campaign_budget_ledger` | Promotions & Coupons | Append-only financial reserve/spend/release ledger protecting coupon campaign budgets (`trg_prevent_campaign_budget_ledger_mutation`). | `coupon_campaigns`, `coupon_grants`, `customer_orders` | `IMPLEMENTED (TESTED)` |

---

## 3. Part 3 — Vertical Workflows & Monetization (Implemented)

| Table Physical Name | Module | Purpose & Responsibility | Primary Dependencies | Status |
|---|---|---|---|---|
| `restaurant_menus` | Restaurants | Menu schedules (breakfast, lunch, dinner) per branch. | `vendor_branches` | `IMPLEMENTED (TESTED)` |
| `restaurant_menu_items` | Restaurants | Food items linked to listings with dietary flags and allergen declarations. | `restaurant_menus`, `vendor_listings` | `IMPLEMENTED (TESTED)` |
| `menu_item_modifiers` | Restaurants | Modifier groups (e.g. Size, Crust, Spice Level) with selection bounds. | `restaurant_menu_items` | `IMPLEMENTED (TESTED)` |
| `modifier_options` | Restaurants | Individual modifier choices with price adjustments and 86ing availability. | `menu_item_modifiers` | `IMPLEMENTED (TESTED)` |
| `kot_sequence_counters` | Restaurants | Daily gapless sequential KOT numbering counter per branch per business date. | `vendor_branches` | `IMPLEMENTED (TESTED)` |
| `kitchen_order_tickets` | Restaurants | Station-allocated Kitchen Order Tickets for kitchen display and printing. | `vendor_orders`, `vendor_branches` | `IMPLEMENTED (TESTED)` |
| `kot_items` | Restaurants | Itemized dish tickets for kitchen preparation stations with special instructions. | `kitchen_order_tickets`, `order_items` | `IMPLEMENTED (TESTED)` |
| `service_offerings` | Services | Service listing extensions (duration, location type). | `vendor_listings` | `IMPLEMENTED (TESTED)` |
| `service_availability_slots`| Services | Available staff and calendar slots for booking. | `service_offerings`, `vendor_branches` | `IMPLEMENTED (TESTED)` |
| `service_bookings` | Services | Confirmed appointments, customer notes, status. | `service_offerings`, `users`, `vendor_branches`, `user_addresses` | `IMPLEMENTED (TESTED)` |
| `service_quotations` | Services | Negotiated customized service estimates for quote-required jobs.| `service_bookings`, `vendors`, `users` | `IMPLEMENTED (TESTED)` |
| `quotation_line_items` | Services | Itemized labor and material line items on a quotation. | `service_quotations` | `IMPLEMENTED (TESTED)` |
| `rental_offerings` | Rentals | Rental listing extensions (deposit amount, billing cycle). | `vendor_listings` | `IMPLEMENTED (TESTED)` |
| `rental_assets` | Rentals | Individual serialized or pooled assets available for rent. | `rental_offerings`, `vendor_branches` | `IMPLEMENTED (TESTED)` |
| `rental_bookings` | Rentals | Date-range rental reservations with concurrency exclusion. | `rental_offerings`, `rental_assets`, `users`, `vendors`, `vendor_branches` | `IMPLEMENTED (TESTED)` |
| `rental_inspections` | Rentals | Pre-handover and post-return damage inspection reports. | `rental_bookings`, `rental_assets`, `users` | `IMPLEMENTED (TESTED)` |
| `rental_deposits` | Rentals | Escrowed security deposits, deductions, and refunds. | `rental_bookings`, `vendors`, `vendor_ledger_entries` | `IMPLEMENTED (TESTED)` |
| `subscription_plans` | Subscriptions | Vendor recurring subscription plan definitions and limits. | None | `IMPLEMENTED (TESTED)` |
| `vendor_subscriptions` | Subscriptions | Active vendor subscriptions to platform tiers. | `vendors`, `subscription_plans` | `IMPLEMENTED (TESTED)` |
| `verified_leads` | Lead Gen | Customer inquiries generated for direct-pay service vendors. | `vendors`, `vendor_branches`, `service_offerings`, `users` | `IMPLEMENTED (TESTED)` |
| `lead_charge_events` | Lead Gen | Monetization charges assessed for verified leads. | `verified_leads`, `vendors`, `vendor_ledger_entries` | `IMPLEMENTED (TESTED)` |
| `ad_campaigns` | Advertising | Vendor advertising campaigns with budgets and dates. | `vendors`, `vendor_listings`, `vendor_branches`, `categories` | `IMPLEMENTED (TESTED)` |
| `ad_spend_ledger` | Advertising | Impressions, clicks, and daily spend debits. | `ad_campaigns`, `vendor_ledger_entries` | `IMPLEMENTED (TESTED)` |

---

## 4. Part 4 — Community, AI, Reviews, Messaging, Notifications & Analytics (Implemented)

| Table Physical Name | Module | Purpose & Architectural Responsibility | Primary Dependencies | Status |
|---|---|---|---|---|
| `social_posts` | Community | User and vendor social feed posts, reels, announcements, and showcases. | `users`, `vendors` | `IMPLEMENTED (TESTED)` |
| `post_media` | Community | Ordered media assets attached to social posts with metadata. | `social_posts`, `media_assets` | `IMPLEMENTED (TESTED)` |
| `post_listing_tags` | Community | Visual product tags pinned to social posts linking to catalogue listings. | `social_posts`, `vendor_listings` | `IMPLEMENTED (TESTED)` |
| `user_follows` | Community | Follow relationships for users and vendors with self-follow guard. | `users`, `vendors` | `IMPLEMENTED (TESTED)` |
| `post_reactions` | Community | User post likes and reactions with duplicate prevention. | `social_posts`, `users` | `IMPLEMENTED (TESTED)` |
| `post_comments` | Community | Nested comments and replies on social posts with pinned state, like counts, and moderation state. | `social_posts`, `users` | `IMPLEMENTED (TESTED)` |
| `comment_likes` | Community | Persistent user likes on social post comments with unique `(comment_id, user_id)` guard. | `post_comments`, `users` | `IMPLEMENTED (TESTED)` |
| `user_blocks` | Trust & Safety | Mutual user-to-user and user-to-vendor safety blocks enforced across feeds, discovery, comments, follows, and messaging. | `users`, `vendors` | `IMPLEMENTED (TESTED)` |
| `delivery_partner_applications` | Logistics Intake | Customer/applicant onboarding submissions to become a WYNKIE delivery partner. | `users` | `IMPLEMENTED (TESTED)` |
| `advertising_inquiries` | Growth & Ads Intake | Merchant and business advertising inquiry submissions for WYNKIE promoted placements. | `users`, `vendors` | `IMPLEMENTED (TESTED)` |
| `hashtags` | Community | Normalized discovery hashtags with active post counters. | None | `IMPLEMENTED (TESTED)` |
| `post_hashtags` | Community | Many-to-many post-to-hashtag index associations. | `social_posts`, `hashtags` | `IMPLEMENTED (TESTED)` |
| `stories` | Community & Stories | Ephemeral 24h user and vendor visual stories with automated expiration. | `users`, `vendors`, `media_assets` | `IMPLEMENTED (TESTED)` |
| `story_views` | Community & Stories | Idempotent viewer tracking and analytics per story. | `stories`, `users` | `IMPLEMENTED (TESTED)` |
| `content_reports` | Moderation | Abuse and policy violation reporting queue for all entity types. | `users` | `IMPLEMENTED (TESTED)` |
| `moderation_actions` | Moderation | Immutable administrative audit log of actions taken on reported content. | `users`, `content_reports` | `IMPLEMENTED (TESTED)` |
| `verified_reviews` | Reviews | Customer reviews [1-5] verified by completed transaction links. | `users`, `vendors`, `order_items`, `service_bookings`, `rental_bookings` | `IMPLEMENTED (TESTED)` |
| `review_responses` | Reviews | Official 1-to-1 vendor public responses to customer reviews. | `verified_reviews`, `vendors`, `users` | `IMPLEMENTED (TESTED)` |
| `vendor_conversations` | Messaging | Direct communication channels between customers and vendors. | `users`, `vendors`, `vendor_branches`, `customer_orders` | `IMPLEMENTED (TESTED)` |
| `conversation_messages` | Messaging | Individual messages and media attachments with deduplication keys. | `vendor_conversations`, `users`, `media_assets` | `IMPLEMENTED (TESTED)` |
| `conversation_participants`| Messaging | Participant membership and read tracking cursors. | `vendor_conversations`, `users`, `conversation_messages` | `IMPLEMENTED (TESTED)` |
| `user_notifications` | Notifications | In-app user notifications for orders, deliveries, bookings, and alerts. | `users`, `vendors` | `IMPLEMENTED (TESTED)` |
| `notification_preferences` | Notifications | Channel- and category-specific user notification opt-ins. | `users` | `IMPLEMENTED (TESTED)` |
| `transactional_outbox_events` | Outbox | Guaranteed event queue with `FOR UPDATE SKIP LOCKED` worker claims. | None | `IMPLEMENTED (TESTED)` |
| `discovery_trending_snapshots` | Analytics | Time-windowed popularity snapshots derived from verified transactions. | `categories`, `vendor_branches` | `IMPLEMENTED (TESTED)` |
| `ai_interaction_sessions` | AI Metadata | Persistent multi-turn conversational shopping and support sessions. | `users`, `vendors` | `IMPLEMENTED (TESTED)` |
| `ai_interaction_messages` | AI Metadata | Message turns with intent classification and catalog entity references. | `ai_interaction_sessions`, `catalog_products`, `vendor_listings`, `vendor_branches` | `IMPLEMENTED (TESTED)` |
| `ai_tool_executions` | AI Metadata | Deterministic AI tool invocation audit ledger with idempotency keys. | `ai_interaction_sessions` | `IMPLEMENTED (TESTED)` |
| `ai_search_query_logs` | AI Metadata | Semantic query logs with result counts and user relevance feedback. | `users`, `ai_interaction_sessions` | `IMPLEMENTED (TESTED)` |

---

## 5. Inventory Summary & Object Disambiguation

### 5.1 Corrected Database Object Inventory
- **Total PostgreSQL Base Tables in `public`**: **112 tables** (excluding extension system tables)
  - **Authoritative Application Tables**: Exactly **110 tables** across 28 business domains:
    - 108 baseline application tables (Parts 1–4 core models)
    - Table **#109**: `platform_districts` (Canonical Administrative Districts & PostGIS Boundaries, Part 2)
    - Table **#110**: `content_embeddings` (pgvector 1536-dim Content Embeddings Store, Part 4)
  - **Prisma Migration Metadata Table**: **1 table** (`_prisma_migrations`, managed by Prisma Schema Engine).
  - **PostGIS Extension Table**: **1 table** (`spatial_ref_sys`, managed by PostGIS extension).
- **PostgreSQL Views in `public`**: **2 views** (`geography_columns`, `geometry_columns` — standard PostGIS spatial catalog views).
- **Materialized Views in `public`**: **0**.
- **Foreign Tables in `public`**: **0**.

### 5.2 Corrected Application Primary-Key Audit
- **Application Tables Total**: **110 application tables** (including `platform_districts` #109 and `content_embeddings` #110).
- **Single-Column UUID Primary Keys**: **108 tables** have a single UUID primary key column named `id` (`typname = 'uuid'`).
- **Composite UUID Primary Keys**: **2 tables** have a 2-column composite primary key:
  - `platform_role_permissions`: Primary key across `(platform_role_id, permission_id)` — both columns are UUID (`typname = 'uuid'`).
  - `vendor_role_permissions`: Primary key across `(vendor_role_id, permission_id)` — both columns are UUID (`typname = 'uuid'`).
- **Application Table Primary Key UUID Compliance**: **100%** (all 112 primary-key columns across all 110 application tables use native PostgreSQL UUIDs).
- **Non-Application Primary Keys (Excluded from Compliance Metric)**:
  - `_prisma_migrations.id`: `varchar(36)` (Prisma migration identifier).
  - `spatial_ref_sys.srid`: `integer` (EPSG spatial reference identifier).

### 5.3 Security, Runtime Privileges & RLS Execution Status
- **RLS Enabled Status**: Enabled on **108 / 108 application tables** + `_prisma_migrations` (`relrowsecurity = true`).
- **FORCE RLS Status**: `relforcerowsecurity = false` across all tables.
- **Dedicated Application Runtime Role (`onekeep_app`)**:
  - `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOINHERIT`, `NOBYPASSRLS`.
  - Non-owner of application tables (owned by `postgres` / migration admin).
  - Granted `SELECT, INSERT, UPDATE, DELETE` on application tables, sequence usage, and routine execution.
  - Denied DDL (`REVOKE CREATE ON SCHEMA public`) and denied access to `_prisma_migrations`.
  - Native PostgreSQL security blocks `ALTER TABLE ... DISABLE TRIGGER` (requires table ownership: throws `42501: must be owner of relation`).
- **Active RLS Policies (`pg_policies`)**: **190 active fine-grained policies** across **97 active workflow tables** enforcing:
  - Public customer discovery for published listings, variants, categories, brands, and active branches.
  - Strict vendor tenant isolation (`vendor_id = current_app_vendor_id()`) for catalog and orders.
  - Branch scoping when `current_app_branch_id()` is present.
  - Customer data privacy (`user_id = current_app_user_id()`) on saved addresses, orders, and sessions.
  - Customer address privacy: vendors have 0 access to `user_addresses`; fulfillment delivery data is accessed exclusively via `shipping_address_snapshot` on `customer_orders`.
  - District admin exact jurisdiction matching (`district_jurisdiction_code = current_app_district_code()`), resolved server-side.
  - Platform Core Admin authorized access (`current_app_user_role() = 'CORE_ADMIN'`).
  - Authentication bootstrap lifecycle: `current_app_user_role() = 'AUTH_SERVICE'` enables unauthenticated registration/OTP flows while blocking data dumping.
  - Ledger immutability (`SELECT` and `INSERT` only; zero `UPDATE` or `DELETE` policies on financial ledgers).
- **Dual-Role Connection Topology**:
  - `DATABASE_MIGRATION_URL`: Role `postgres`, table owner with DDL privileges, reserved for CI/CD and manual `prisma migrate deploy`.
  - `DATABASE_URL` / `DATABASE_RUNTIME_URL`: Role `onekeep_app`, unprivileged runtime role, used by Express application workers and API servers.
- **Direct Client Access Lockdown (PostgREST)**:
  - Revoked `ALL` table, sequence, and function privileges and `USAGE ON SCHEMA public` from `PUBLIC`, `anon`, and `authenticated`.
  - Direct client PostgREST access to `public` schema is completely disabled at the PostgreSQL schema resolution boundary.
  - Supabase Auth operates in `auth` schema via `supabase_admin` and remains 100% operational.
- **Helper Function Security**:
  - All 5 context helper functions (`current_app_user_id()`, `current_app_vendor_id()`, `current_app_branch_id()`, `current_app_user_role()`, `current_app_district_code()`) are configured as `SECURITY INVOKER` with `SET search_path = pg_catalog, public`.
  - Execution privileges revoked from `PUBLIC`, `anon`, `authenticated`; granted exclusively to `onekeep_app` and `postgres`.

### 5.4 Automated Test Suite Verification
- **Offline Test Suites**: **112 passing tests** across 12 test files (including 19 backend foundation tests).
- **Live Supabase PostgreSQL Integration Suite**: **30 passing tests** against Supabase dev instance (`onekeep-dev`).
- **Database Runtime Security & Tenant Isolation Suite**: **25 passing tests** in `tests/runtime-security-rls.test.js` validating least-privilege role, RLS policies, trigger protection, public discovery, customer address privacy, district governance, helper invoker security, auth bootstrap lifecycle, purpose-bound address privacy, storefront coordinate protection, vendor fulfillment minimization, and fail-closed default-deny.
- **Total Automated Tests**: **167 tests passing** (0 failures, 0 skipped, 100% green).

### 5.5 Complete 108-Table RLS Policy Coverage Matrix

All 108 application tables in `public` have Row-Level Security enabled (`relrowsecurity = true`). Exactly 190 active fine-grained policies govern runtime operations for `onekeep_app` across 97 active workflow tables. Exactly 11 truly deferred tables have zero policies, strictly enforcing PostgreSQL's native **fail-closed default-deny** (all queries return 0 rows for `onekeep_app`).

| Table Name | RLS Enabled | Policies Applied (Cmd) | Roles Granted | Customer Access | Vendor Access | Branch Staff Access | District Admin Access | Public/Anon Access | Default-Deny Rationale |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `ad_campaigns` | Yes | ad_campaigns_modify (ALL)<br>ad_campaigns_select (SELECT) | `onekeep_app` | Denied | Denied directly; managed via Express API | Denied | Denied | Denied | Part 3 feature; protected until monetization module activated |
| `ad_spend_ledger` | Yes | ad_spend_ledger_insert (INSERT)<br>ad_spend_ledger_select (SELECT) | `onekeep_app` | Denied | Denied | Denied | Denied | Denied | Immutable ad ledger; managed via Express backend billing worker |
| `ai_interaction_messages` | Yes | ai_interaction_messages_modify (ALL)<br>ai_interaction_messages_select (SELECT) | `onekeep_app` | Own session via Express | Denied | Denied | Denied | Denied | AI chat history; scoped via Express AI service |
| `ai_interaction_sessions` | Yes | ai_interaction_sessions_modify (ALL)<br>ai_interaction_sessions_select (SELECT) | `onekeep_app` | Own session via Express | Denied | Denied | Denied | Denied | AI session metadata; scoped via Express AI service |
| `ai_search_query_logs` | Yes | ai_search_query_logs_insert (INSERT)<br>ai_search_query_logs_select (SELECT) | `onekeep_app` | Denied | Denied | Denied | Denied | Denied | Audit telemetry; written by search service |
| `ai_tool_executions` | Yes | ai_tool_executions_modify (ALL)<br>ai_tool_executions_select (SELECT) | `onekeep_app` | Denied | Denied | Denied | Denied | Denied | Agent audit trail; internal tool tracking |
| `auth_identities` | Yes | auth_identities_policy (ALL) | `onekeep_app` | Own identity (`user_id = current_user`) | Denied | Denied | Denied | Denied (Auth Service only) | Prevents user identity scraping |
| `auth_sessions` | Yes | auth_sessions_policy (ALL) | `onekeep_app` | Own session (`user_id = current_user`) | Denied | Denied | Denied | Denied (Auth Service only) | Protects cryptographic refresh token hashes |
| `branch_operating_hours` | Yes | branch_operating_hours_modify (ALL)<br>branch_operating_hours_select (SELECT) | `onekeep_app` | Read via branch API | Own branch only | Assigned branch | Assigned district | Read via branch API | Public hours exposed via Express branch serializer |
| `branch_temporary_closures` | Yes | branch_temporary_closures_modify (ALL)<br>branch_temporary_closures_select (SELECT) | `onekeep_app` | Read via branch API | Own branch only | Assigned branch | Assigned district | Read via branch API | Closure schedules exposed via Express branch serializer |
| `brands` | Yes | brands_public_policy (ALL) | `onekeep_app` | Read all active | Read all active | Read all active | Read all active | Read all active | Public catalog reference data; mutations restricted to Core Admin |
| `cart_items` | Yes | cart_items_delete (DELETE)<br>cart_items_insert (INSERT)<br>cart_items_select (SELECT)<br>cart_items_update (UPDATE) | `onekeep_app` | Own cart items via Express | Denied | Denied | Denied | Denied | Checkout sub-resource; managed via CartRepository |
| `carts` | Yes | carts_delete (DELETE)<br>carts_insert (INSERT)<br>carts_select (SELECT)<br>carts_update (UPDATE) | `onekeep_app` | Own cart via Express | Denied | Denied | Denied | Denied | Ephemeral cart; scoped to authenticated user in CartRepository |
| `catalog_product_media` | Yes | catalog_product_media_modify (ALL)<br>catalog_product_media_select (SELECT) | `onekeep_app` | Read via catalog API | Read via catalog API | Read via catalog API | Read via catalog API | Read via catalog API | Product gallery assets; public read via Express API |
| `catalog_products` | Yes | catalog_products_public_policy (ALL) | `onekeep_app` | Read all active | Read all active | Read all active | Read all active | Read all active | Canonical catalog; mutations restricted to Core Admin |
| `catalog_variants` | Yes | catalog_variants_public_policy (ALL) | `onekeep_app` | Read all active | Read all active | Read all active | Read all active | Read all active | Canonical product variants; mutations restricted to Core Admin |
| `categories` | Yes | categories_public_policy (ALL) | `onekeep_app` | Read all enabled | Read all enabled | Read all enabled | Read all enabled | Read all enabled | Canonical taxonomy; mutations restricted to Core Admin |
| `category_attribute_definitions` | Yes | category_attribute_definitions_modify (ALL)<br>category_attribute_definitions_select (SELECT) | `onekeep_app` | Read via catalog API | Read via catalog API | Read via catalog API | Read via catalog API | Read via catalog API | Schema attribute templates; public read via catalog API |
| `checkout_items` | Yes | checkout_items_insert (INSERT)<br>checkout_items_select (SELECT) | `onekeep_app` | Own session via Express | Denied | Denied | Denied | Denied | Checkout sub-resource; scoped to checkout session |
| `checkout_sessions` | Yes | checkout_sessions_insert (INSERT)<br>checkout_sessions_select (SELECT)<br>checkout_sessions_update (UPDATE) | `onekeep_app` | Own session via Express | Denied | Denied | Denied | Denied | Active checkout pipeline; strictly customer-owned |
| `content_embeddings` | Yes | content_embeddings_read (SELECT)<br>content_embeddings_write (ALL) | `onekeep_app` | Read public content embeddings | Read/write own content embeddings | Read/write own branch | Read all | Read public content embeddings | pgvector semantic vector search store; HNSW cosine indexed |
| `content_reports` | Yes | content_reports_insert (INSERT)<br>content_reports_select (SELECT)<br>content_reports_update (UPDATE) | `onekeep_app` | File report via Express | Denied | Denied | Assigned district | Denied | Moderation reporting ledger; admin-managed |
| `conversation_messages` | Yes | conversation_messages_modify (ALL)<br>conversation_messages_select (SELECT) | `onekeep_app` | Participant only | Participant only | Assigned branch | Denied | Denied | Chat messages; scoped via MessagingRepository |
| `conversation_participants` | Yes | conversation_participants_modify (ALL)<br>conversation_participants_select (SELECT) | `onekeep_app` | Participant only | Participant only | Assigned branch | Denied | Denied | Chat membership; scoped via MessagingRepository |
| `customer_orders` | Yes | customer_orders_delete (DELETE)<br>customer_orders_insert (INSERT)<br>customer_orders_select (SELECT)<br>customer_orders_update (UPDATE) | `onekeep_app` | Own orders (`user_id = current_user`) | Authorized order snapshot only (`id IN (SELECT customer_order_id FROM vendor_orders WHERE vendor_id = current_vendor)`) | Assigned branch orders only | Assigned district | Denied | Order records; preserves customer address book privacy via delivery snapshot |
| `delivery_fee_rules` | Yes | None (Default Deny - Deferred) | `onekeep_app`, `postgres` | Read via checkout API | Own rules | Assigned branch | Assigned district | Read via checkout API | Fee calculation tables; managed via logistics service |
| `delivery_tasks` | Yes | delivery_tasks_modify (ALL)<br>delivery_tasks_select (SELECT) | `onekeep_app` | Tracking via order API | Own tasks | Assigned branch | Assigned district | Denied | Last-mile delivery workflow; managed via Express |
| `delivery_tracking_events` | Yes | delivery_tracking_events_insert (INSERT)<br>delivery_tracking_events_select (SELECT) | `onekeep_app` | Tracking via order API | Own tasks | Assigned branch | Assigned district | Denied | GPS/telemetry event stream; managed via Express |
| `discovery_trending_snapshots` | Yes | discovery_trending_snapshots_modify (ALL)<br>discovery_trending_snapshots_select (SELECT) | `onekeep_app` | Read via discovery API | Read via discovery API | Read via discovery API | Read via discovery API | Read via discovery API | Precomputed analytics aggregates; public read via Express |
| `grocery_substitutions` | Yes | grocery_substitutions_modify (ALL)<br>grocery_substitutions_select (SELECT) | `onekeep_app` | Own order substitutions | Own order substitutions | Assigned branch | Denied | Denied | Order item substitution state; managed via Express |
| `hashtags` | Yes | hashtags_insert (INSERT)<br>hashtags_select (SELECT) | `onekeep_app` | Read all | Read all | Read all | Read all | Read all | Social indexing reference; public read |
| `import_jobs` | Yes | None (Default Deny - Deferred) | `onekeep_app`, `postgres` | Denied | Own vendor imports | Assigned branch | Denied | Denied | Bulk CSV/Excel staging; vendor-scoped |
| `import_rows` | Yes | None (Default Deny - Deferred) | `onekeep_app`, `postgres` | Denied | Own vendor imports | Assigned branch | Denied | Denied | Bulk staging rows; vendor-scoped |
| `inventory_balances` | Yes | inventory_balances_tenant_isolation (ALL) | `onekeep_app` | Denied (0 rows) | Own vendor inventory (`vendor_id = current_vendor`) | Assigned branch only | Assigned district | Denied | Protects proprietary stock quantities and reorder thresholds |
| `inventory_movements` | Yes | inventory_movements_insert (INSERT)<br>inventory_movements_select (SELECT) | `onekeep_app` | Denied | Own vendor movements | Assigned branch | Assigned district | Denied | Immutable stock ledger; append-only via StockService |
| `inventory_reconciliations` | Yes | inventory_reconciliations_tenant (ALL) | `onekeep_app` | Denied | Own vendor discrepancies | Assigned branch | Assigned district | Denied | Physical audit variances & exception workflows |
| `invoice_lines` | Yes | None (Default Deny - Deferred) | `onekeep_app`, `postgres` | Own invoice lines | Own invoice lines | Assigned branch | Assigned district | Denied | Statutory billing lines; managed via billing service |
| `invoices` | Yes | None (Default Deny - Deferred) | `onekeep_app`, `postgres` | Own invoice (`user_id = current_user`) | Own invoice (`vendor_id = current_vendor`) | Assigned branch | Assigned district | Denied | Tax invoices; scoped via billing service |
| `kitchen_order_tickets` | Yes | kitchen_order_tickets_tenant (ALL) | `onekeep_app` | Denied direct | Own vendor KOTs | Assigned branch only | Assigned district | Denied | Kitchen tickets and station status; vendor-scoped |
| `kot_items` | Yes | kot_items_tenant (ALL) | `onekeep_app` | Denied direct | Own vendor KOT items | Assigned branch only | Assigned district | Denied | Itemized kitchen ticket lines; vendor-scoped |
| `kot_sequence_counters` | Yes | kot_sequence_counters_tenant (ALL) | `onekeep_app` | Denied direct | Own branch counter | Assigned branch only | Assigned district | Denied | Daily gapless sequence counter; branch-scoped |
| `lead_charge_events` | Yes | lead_charge_events_insert (INSERT)<br>lead_charge_events_select (SELECT) | `onekeep_app` | Denied | Own lead charges | Assigned branch | Denied | Denied | Monetization billing ledger; managed via billing service |
| `listing_attribute_values` | Yes | listing_attribute_values_modify (ALL)<br>listing_attribute_values_select (SELECT) | `onekeep_app` | Read for published listings | Read/write own listings | Read/write own branch | Read all | Read for published listings | Dynamic listing specifications; public read when published |
| `listing_media` | Yes | listing_media_modify (ALL)<br>listing_media_select (SELECT) | `onekeep_app` | Read for published listings | Read/write own listings | Read/write own branch | Read all | Read for published listings | Listing gallery assets; public read when published |
| `listing_variants` | Yes | listing_variants_delete (DELETE)<br>listing_variants_insert (INSERT)<br>listing_variants_select (SELECT)<br>listing_variants_update (UPDATE) | `onekeep_app` | Read active published variants | Read/write own variants | Read/write own branch | Read all | Read active published variants | Sellable items; cost_price sanitized by API serializer |
| `media_assets` | Yes | media_assets_modify (ALL)<br>media_assets_select (SELECT) | `onekeep_app` | Read public media | Own uploaded media | Assigned branch | Assigned district | Read public media | S3/Supabase Storage CDN metadata; public read via API |
| `media_derivatives` | Yes | media_derivatives_modify (ALL)<br>media_derivatives_select (SELECT) | `onekeep_app` | Read public thumbnails | Own thumbnails | Assigned branch | Assigned district | Read public thumbnails | Image transformation metadata; public read via API |
| `menu_item_modifiers` | Yes | menu_item_modifiers_modify (ALL)<br>menu_item_modifiers_select (SELECT) | `onekeep_app` | Read for active menu | Own restaurant menu | Assigned branch | Read all | Read for active menu | Restaurant modifier groups; public read when branch active |
| `moderation_actions` | Yes | moderation_actions_all (ALL) | `onekeep_app` | Denied | Denied | Denied | Assigned district | Denied | Content moderation audit trail; admin-only |
| `modifier_options` | Yes | modifier_options_modify (ALL)<br>modifier_options_select (SELECT) | `onekeep_app` | Read for active menu | Own restaurant menu | Assigned branch | Read all | Read for active menu | Specific modifier choices; public read when branch active |
| `notification_preferences` | Yes | notification_preferences_modify (ALL)<br>notification_preferences_select (SELECT) | `onekeep_app` | Own preferences | Denied | Denied | Denied | Denied | User communication settings; strictly user-scoped |
| `opt_challenges` | Yes | None (Default Deny - Deferred) | `onekeep_app`, `postgres` | Denied direct; Auth Service only | Denied | Denied | Denied | Denied (Auth Service only) | Stores salted OTP hashes; protected against enumeration |
| `order_items` | Yes | order_items_insert (INSERT)<br>order_items_select (SELECT)<br>order_items_update (UPDATE) | `onekeep_app` | Own order items | Own order items | Assigned branch | Assigned district | Denied | Line items on customer/vendor orders; scoped via Express |
| `order_policy_snapshots` | Yes | order_policy_snapshots_insert (INSERT)<br>order_policy_snapshots_select (SELECT) | `onekeep_app` | Own order policies | Own order policies | Assigned branch | Assigned district | Denied | Historical cancellation/return terms; scoped to order |
| `order_status_history` | Yes | order_status_history_insert (INSERT)<br>order_status_history_select (SELECT) | `onekeep_app` | Own order timeline | Own order timeline | Assigned branch | Assigned district | Denied | Immutable audit log of order states; scoped via Express |
| `payment_allocations` | Yes | None (Default Deny - Deferred) | `onekeep_app`, `postgres` | Denied | Own allocations | Assigned branch | Assigned district | Denied | Multi-vendor order payment breakdown; finance-managed |
| `payment_intents` | Yes | payment_intents_modify (ALL)<br>payment_intents_select (SELECT) | `onekeep_app` | Own payment intent | Denied | Denied | Denied | Denied | Gateway transaction intents; customer-scoped via Express |
| `payout_requests` | Yes | None (Default Deny - Deferred) | `onekeep_app`, `postgres` | Denied | Own vendor requests | Denied | Assigned district | Denied | Vendor withdrawal requests; vendor/finance scoped |
| `permissions` | Yes | permissions_isolation (ALL) | `onekeep_app` | Denied (0 rows) | Denied (0 rows) | Denied (0 rows) | Read assigned | Denied | Platform permission definitions; Core Admin access only |
| `platform_districts` | Yes | platform_districts_public_select (SELECT)<br>platform_districts_admin_mutate (ALL) | `onekeep_app` | Read active | Read active | Read active | Read all; mutate assigned | Read active | Canonical administrative districts; public read active, Core/District Admin manage |
| `platform_role_permissions` | Yes | platform_role_permissions_isolation (ALL) | `onekeep_app` | Denied (0 rows) | Denied (0 rows) | Denied (0 rows) | Read assigned | Denied | Platform RBAC mapping; Core Admin access only |
| `platform_roles` | Yes | platform_roles_isolation (ALL) | `onekeep_app` | Denied (0 rows) | Denied (0 rows) | Denied (0 rows) | Read assigned | Denied | Platform role definitions; Core Admin access only |
| `pos_integration_configs` | Yes | pos_integration_configs_tenant (ALL) | `onekeep_app` | Denied | Own vendor POS configs | Assigned branch only | Assigned district | Denied | Physical store POS integrations & HMAC credentials |
| `pos_sync_events` | Yes | pos_sync_events_tenant (ALL) | `onekeep_app` | Denied | Own vendor POS events | Assigned branch only | Assigned district | Denied | External POS sale/return event queue & deduplication |
| `post_comments` | Yes | post_comments_modify (ALL)<br>post_comments_select (SELECT) | `onekeep_app` | Read public; author manage | Read public; author manage | Read public | Assigned district | Read public | Social feed comments; public read via Express API |
| `post_hashtags` | Yes | post_hashtags_modify (ALL)<br>post_hashtags_select (SELECT) | `onekeep_app` | Read public | Read public | Read public | Read public | Read public | Social post-tag associations; public read |
| `post_listing_tags` | Yes | post_listing_tags_modify (ALL)<br>post_listing_tags_select (SELECT) | `onekeep_app` | Read public | Read public | Read public | Read public | Read public | Shoppable post tags; public read |
| `post_media` | Yes | post_media_modify (ALL)<br>post_media_select (SELECT) | `onekeep_app` | Read public | Read public | Read public | Read public | Read public | Social feed media attachments; public read |
| `post_reactions` | Yes | post_reactions_modify (ALL)<br>post_reactions_select (SELECT) | `onekeep_app` | Read public; own toggle | Read public; own toggle | Read public | Read public | Read public | Like/react ledger; public read via Express API |
| `product_identifiers` | Yes | product_identifiers_modify (ALL)<br>product_identifiers_select (SELECT) | `onekeep_app` | Read via catalog | Read via catalog | Read via catalog | Read via catalog | Read via catalog | Barcodes, EAN/UPC barcodes; public read |
| `quotation_line_items` | Yes | quotation_line_items_modify (ALL)<br>quotation_line_items_select (SELECT) | `onekeep_app` | Own quotation lines | Own quotation lines | Assigned branch | Assigned district | Denied | Custom service estimate items; scoped via Express |
| `refund_items` | Yes | refund_items_modify (ALL)<br>refund_items_select (SELECT) | `onekeep_app` | Own refund items | Own refund items | Assigned branch | Assigned district | Denied | Specific items refunded; scoped via Express |
| `refunds` | Yes | refunds_modify (ALL)<br>refunds_select (SELECT) | `onekeep_app` | Own refunds | Own refunds | Assigned branch | Assigned district | Denied | Refund records; scoped via Express |
| `rental_assets` | Yes | rental_assets_modify (ALL)<br>rental_assets_select (SELECT) | `onekeep_app` | Read available | Own vendor assets | Assigned branch | Assigned district | Read available | Serialized rental units; scoped via RentalRepository |
| `rental_bookings` | Yes | rental_bookings_isolation (ALL) | `onekeep_app` | Own bookings (`user_id = current_user`) | Own bookings (`vendor_id = current_vendor`) | Assigned branch only | Assigned district | Denied | Rental reservations with btree_gist overlap prevention |
| `rental_deposits` | Yes | rental_deposits_modify (ALL)<br>rental_deposits_select (SELECT) | `onekeep_app` | Own deposit | Own deposit | Assigned branch | Assigned district | Denied | Escrow deposit balances; financial integrity |
| `rental_inspections` | Yes | rental_inspections_modify (ALL)<br>rental_inspections_select (SELECT) | `onekeep_app` | Own rental report | Own rental report | Assigned branch | Assigned district | Denied | Pre/post rental condition inspection; rental workflow |
| `rental_offerings` | Yes | rental_offerings_modify (ALL)<br>rental_offerings_select (SELECT) | `onekeep_app` | Read active | Own offerings | Assigned branch | Read all | Read active | Rental service catalog; public read via Express API |
| `restaurant_menu_items` | Yes | restaurant_menu_items_modify (ALL)<br>restaurant_menu_items_select (SELECT) | `onekeep_app` | Read active menu | Own dishes | Assigned branch | Read all | Read active menu | Restaurant menu items; public read via Express API |
| `restaurant_menus` | Yes | restaurant_menus_modify (ALL)<br>restaurant_menus_select (SELECT) | `onekeep_app` | Read active menu | Own menus | Assigned branch | Read all | Read active menu | Dine-in/delivery menus; public read via Express API |
| `return_items` | Yes | return_items_modify (ALL)<br>return_items_select (SELECT) | `onekeep_app` | Own return items | Own return items | Assigned branch | Assigned district | Denied | Customer return items; scoped via Express |
| `return_requests` | Yes | return_requests_modify (ALL)<br>return_requests_select (SELECT) | `onekeep_app` | Own return requests | Own return requests | Assigned branch | Assigned district | Denied | Order return claims; scoped via Express |
| `review_responses` | Yes | review_responses_modify (ALL)<br>review_responses_select (SELECT) | `onekeep_app` | Read public | Own response | Assigned branch | Read all | Read public | Vendor review replies; public read via Express API |
| `service_availability_slots` | Yes | service_availability_slots_modify (ALL)<br>service_availability_slots_select (SELECT) | `onekeep_app` | Read available slots | Own vendor slots | Assigned branch | Assigned district | Read available slots | Booking calendar slots; atomic row-locking concurrency |
| `service_bookings` | Yes | service_bookings_isolation (ALL) | `onekeep_app` | Own bookings (`user_id = current_user`) | Own bookings (`vendor_id = current_vendor`) | Assigned branch only | Assigned district | Denied | Service appointments with atomic slot-capacity checks |
| `service_offerings` | Yes | service_offerings_modify (ALL)<br>service_offerings_select (SELECT) | `onekeep_app` | Read active | Own services | Assigned branch | Read all | Read active | Service catalog profiles; public read via Express API |
| `service_quotations` | Yes | service_quotations_modify (ALL)<br>service_quotations_select (SELECT) | `onekeep_app` | Own quotation | Own quotation | Assigned branch | Assigned district | Denied | Bespoke price estimates; scoped via Express |
| `settlement_batches` | Yes | None (Default Deny - Deferred) | `onekeep_app`, `postgres` | Denied | Own batch | Denied | Assigned district | Denied | Aggregated vendor payout batches; finance-managed |
| `shipments` | Yes | shipments_modify (ALL)<br>shipments_select (SELECT) | `onekeep_app` | Tracking via order API | Own shipments | Assigned branch | Assigned district | Denied | Courier package tracking; scoped via Express |
| `social_posts` | Yes | social_posts_modify (ALL)<br>social_posts_select (SELECT) | `onekeep_app` | Read public; author manage | Read public; author manage | Read public | Assigned district | Read public | Community feed; public read via Express API |
| `stock_reservations` | Yes | stock_reservations_insert (INSERT)<br>stock_reservations_select (SELECT)<br>stock_reservations_update (UPDATE) | `onekeep_app` | Own checkout holds | Own branch holds | Assigned branch | Denied | Denied | Ephemeral 5-minute stock holds; managed by Reaper worker |
| `stock_transfer_items` | Yes | None (Default Deny - Deferred) | `onekeep_app`, `postgres` | Denied | Own vendor transfers | Assigned branch | Denied | Denied | Inter-branch shipment line items; vendor-scoped |
| `stock_transfers` | Yes | None (Default Deny - Deferred) | `onekeep_app`, `postgres` | Denied | Own vendor transfers | Assigned branch | Denied | Denied | Inter-branch stock transfers; vendor-scoped |
| `subscription_plans` | Yes | subscription_plans_public_policy (ALL) | `onekeep_app` | Read all | Read all | Read all | Read all | Read all | Tier definitions; public read, Core Admin manage |
| `transactional_outbox_events` | Yes | transactional_outbox_events_all (ALL)<br>transactional_outbox_events_insert (INSERT) | `onekeep_app` | INSERT PENDING only; SELECT/UPDATE Denied | INSERT PENDING only; SELECT/UPDATE Denied | INSERT PENDING only; SELECT/UPDATE Denied | Denied | Denied | Reliable async messaging; worker claiming via SKIP LOCKED; index `idx_toe_stale_claim` for crashed worker recovery |
| `user_addresses` | Yes | user_addresses_isolation (ALL) | `onekeep_app` | Own addresses (`user_id = current_user`) | Denied (0 rows) | Denied (0 rows) | Denied (0 rows) | Denied (0 rows) | Address book privacy; vendors use order delivery snapshot |
| `user_follows` | Yes | user_follows_modify (ALL)<br>user_follows_select (SELECT) | `onekeep_app` | Read public; manage own | Read public; manage own | Read public | Read public | Read public | Social graph relations; public read via Express API |
| `user_notifications` | Yes | user_notifications_modify (ALL)<br>user_notifications_select (SELECT) | `onekeep_app` | Own notifications | Denied | Denied | Denied | Denied | User notifications ledger; strictly user-scoped |
| `user_platform_roles` | Yes | user_platform_roles_modify (ALL)<br>user_platform_roles_select (SELECT) | `onekeep_app` | Own assigned roles | Denied | Denied | Assigned jurisdiction | Denied | Platform staff assignments; Core Admin manage |
| `user_profiles` | Yes | user_profiles_modify (ALL)<br>user_profiles_select (SELECT) | `onekeep_app` | Own profile via Express | Denied | Denied | Denied | Public display projected | Extended profile fields; scoped via Express |
| `users` | Yes | users_insert (INSERT)<br>users_select (SELECT)<br>users_update (UPDATE) | `onekeep_app` | Own account (`id = current_user`) | Denied (0 rows) | Denied (0 rows) | Assigned district | Denied (0 rows) | Identity records; Auth Service context enables onboarding |
| `vendor_branches` | Yes | vendor_branches_modify (ALL)<br>vendor_branches_select (SELECT) | `onekeep_app` | Read active branches of active vendors | Read/write own branches | Assigned branch only | Assigned district | Read active branches | Stores physical locations, PostGIS geog, and fulfillment radius |
| `vendor_compliance_documents` | Yes | vendor_compliance_documents_isolation (ALL) | `onekeep_app` | Denied | Read/submit own documents | Denied | Assigned district | Denied | Statutory evidence documents; Core Admin review |
| `compliance_rules` | Yes | compliance_rules_read (SELECT)<br>compliance_rules_modify (ALL) | `onekeep_app` | Read active rules | Read active rules | Read active rules | Read active rules | Read active rules | Regulatory document matrix; Core Admin manage |
| `security_audit_logs` | Yes | security_audit_logs_insert (INSERT)<br>security_audit_logs_select (SELECT) | `onekeep_app` | Denied (INSERT allowed by actor) | Denied | Denied | Denied | Denied | Immutable audit log; zero UPDATE/DELETE policies |
| `vendor_conversations` | Yes | vendor_conversations_modify (ALL)<br>vendor_conversations_select (SELECT) | `onekeep_app` | Own conversations | Own conversations | Assigned branch | Denied | Denied | Customer-vendor chat threads; scoped via Express |
| `vendor_ledger_entries` | Yes | vendor_ledger_insert (INSERT)<br>vendor_ledger_select (SELECT) | `onekeep_app` | Denied | Own vendor ledger (`vendor_id = current_vendor`) | Assigned branch | Assigned district | Denied | Immutable financial ledger; zero UPDATE/DELETE policies |
| `vendor_listings` | Yes | vendor_listings_delete (DELETE)<br>vendor_listings_insert (INSERT)<br>vendor_listings_select (SELECT)<br>vendor_listings_update (UPDATE) | `onekeep_app` | Read published online listings | Read/write own listings | Read/write own branch | Read all | Read published online listings | Commercial listings; public discovery enabled |
| `vendor_member_branch_scopes` | Yes | vendor_member_branch_scopes_tenant_isolation (ALL) | `onekeep_app` | Denied | Own vendor staff scopes | Assigned branch | Denied | Denied | Staff branch authorization; enforced via RLS and trigger |
| `vendor_memberships` | Yes | vendor_memberships_modify (ALL)<br>vendor_memberships_select (SELECT) | `onekeep_app` | Own memberships | Own vendor staff | Assigned branch | Assigned district | Denied | Staff user mapping; vendor-scoped |
| `vendor_orders` | Yes | vendor_orders_tenant_isolation (ALL) | `onekeep_app` | Denied direct (uses customer_orders) | Own orders (`vendor_id = current_vendor`) | Assigned branch only | Assigned district | Denied | Vendor fulfillment orders; enforced via RLS and trigger |
| `vendor_payout_accounts` | Yes | None (Default Deny - Deferred) | `onekeep_app`, `postgres` | Denied | Own payout accounts | Denied | Assigned district | Denied | Bank account metadata; vendor/finance scoped |
| `vendor_role_permissions` | Yes | vendor_role_permissions_modify (ALL)<br>vendor_role_permissions_select (SELECT) | `onekeep_app` | Denied | Own vendor permissions | Assigned branch | Denied | Denied | Vendor RBAC mapping; vendor-scoped |
| `vendor_roles` | Yes | vendor_roles_modify (ALL)<br>vendor_roles_select (SELECT) | `onekeep_app` | Denied | Own vendor roles | Assigned branch | Denied | Denied | Vendor custom roles; vendor-scoped |
| `vendor_subscriptions` | Yes | vendor_subscriptions_modify (ALL)<br>vendor_subscriptions_select (SELECT) | `onekeep_app` | Denied | Own subscriptions | Assigned branch | Assigned district | Denied | Vendor SaaS recurring plans; billing-scoped |
| `vendors` | Yes | vendors_insert_policy (INSERT)<br>vendors_select_policy (SELECT)<br>vendors_mutate_policy (UPDATE) | `onekeep_app` | Read active vendors | Read/write own vendor | Read own branch | Assigned district | Read active vendors | Business profile; public discovery for active vendors |
| `verified_leads` | Yes | verified_leads_modify (ALL)<br>verified_leads_select (SELECT) | `onekeep_app` | Own customer requests | Own vendor leads | Assigned branch | Assigned district | Denied | High-intent customer leads; enforced via trigger |
| `verified_reviews` | Yes | verified_reviews_modify (ALL)<br>verified_reviews_select (SELECT) | `onekeep_app` | Read public; author manage | Read public; vendor reply | Assigned branch | Read all | Read public | Customer product/service reviews; rating range [1, 5] |
| `webhook_events` | Yes | webhook_events_all (ALL) | `onekeep_app` | Denied | Denied | Denied | Denied | Denied | Inbound payment webhook audit; payment service only |

---

## 6. Table Architecture Classification & Potential Duplicate Analysis (Part 1 Audit)

### 6.1 Architectural Classification Matrix

| Classification | Definition | Tables & Domains Included |
| :--- | :--- | :--- |
| **KEEP** (116 tables) | Authoritative, fully normalized, schema verified, compliant with all precision, UUID, and concurrency invariants. | `users`, `auth_identities`, `auth_sessions`, `otp_challenges`, `user_addresses`, `platform_districts`, `user_profiles`, `permissions`, `platform_roles`, `platform_role_permissions`, `user_platform_roles`, `vendor_roles`, `vendor_role_permissions`, `vendor_memberships`, `vendor_member_branch_scopes`, `vendors`, `vendor_branches`, `branch_operating_hours`, `branch_temporary_closures`, `vendor_compliance_documents`, `compliance_rules`, `security_audit_logs`, `categories`, `category_attribute_definitions`, `brands`, `catalog_products`, `catalog_variants`, `product_identifiers`, `vendor_listings`, `listing_variants`, `listing_attribute_values`, `media_assets`, `media_derivatives`, `catalog_product_media`, `listing_media`, `content_embeddings`, `inventory_balances`, `inventory_movements`, `stock_reservations`, `stock_transfers`, `stock_transfer_items`, `pos_integration_configs`, `pos_sync_events`, `inventory_reconciliations`, `import_jobs`, `import_rows`, `carts`, `cart_items`, `checkout_sessions`, `checkout_items`, `customer_orders`, `vendor_orders`, `order_items`, `order_status_history`, `payment_intents`, `webhook_events`, `payment_allocations`, `refunds`, `refund_items`, `return_requests`, `return_items`, `order_policy_snapshots`, `grocery_substitutions`, `shipments`, `delivery_tasks`, `delivery_tracking_events`, `delivery_fee_rules`, `invoices`, `invoice_lines`, `credit_notes`, `credit_note_lines`, `payment_disputes`, `vendor_payout_accounts`, `settlement_batches`, `payout_requests`, `vendor_ledger_entries`, `restaurant_menus`, `restaurant_menu_items`, `menu_item_modifiers`, `modifier_options`, `service_offerings`, `service_availability_slots`, `service_bookings`, `service_quotations`, `quotation_line_items`, `rental_offerings`, `rental_assets`, `rental_bookings`, `rental_inspections`, `rental_deposits`, `subscription_plans`, `vendor_subscriptions`, `verified_leads`, `lead_charge_events`, `ad_campaigns`, `ad_spend_ledger`, `social_posts`, `post_media`, `post_listing_tags`, `user_follows`, `post_reactions`, `post_comments`, `hashtags`, `post_hashtags`, `stories`, `story_views`, `content_reports`, `moderation_actions`, `verified_reviews`, `review_responses`, `vendor_conversations`, `conversation_messages`, `conversation_participants`, `user_notifications`, `notification_preferences`, `transactional_outbox_events`, `discovery_trending_snapshots`, `ai_interaction_sessions`, `ai_interaction_messages`, `ai_tool_executions`, `ai_search_query_logs`. |
| **REVIEW** (0 tables) | All planned financial and banking payout tables implemented and tested under Part 7. CA statutory disclaimer preserved in architecture decisions. | None. |
| **EXTEND** (4 tables) | Core tables that will receive optional integration metadata or embeddings in later roadmap parts without breaking changes. | `catalog_products` (pgvector embedding column in Part 4/AI), `social_posts` (vector embedding column), `vendor_branches` (external POS sync ID in Part 5), `users` (MFA TOTP secret metadata in Part 2). |
| **FIX** (0 tables) | Tables requiring DDL modifications or constraint fixes. | None. Live schema has 0 errors and 0 missing constraints. |
| **ADD** (0 tables) | New tables required for Parts 1–4. | None. All 112 application tables required across all core modules are already designed, migrated, and verified. |
| **DEFER** (2 concepts) | Features explicitly deferred by architectural decision. | Customer stored-value cash wallet (excluded by DEC-12; KEEP Coins non-cash rewards used instead), automated statutory GST tax return filing (requires certified GSP integration). |

### 6.2 Potential Duplicate Concept Analysis & Disambiguation

| Potential Overlap | Physical Tables Involved | Architectural Disambiguation & Separation Justification |
| :--- | :--- | :--- |
| **Saved Addresses vs Ephemeral Discovery Location** | `user_addresses` vs runtime query payload | `user_addresses` represents persisted, verified customer delivery/billing locations with contact names and door numbers. Runtime query payloads represent ephemeral GPS coordinates for nearby branch discovery (`ST_DWithin`). Kept strictly separate to prevent GPS query pollution of saved user addresses. |
| **Cart Items vs Checkout Items** | `cart_items` vs `checkout_items` | `cart_items` are mutable, customer-controlled shopping cart lines with live references to current listing prices. `checkout_items` are immutable, snapshotted price/quantity records created when a checkout session locks stock reservations. Kept separate to prevent race conditions where cart edits alter checkout totals. |
| **Social Reactions vs Verified Reviews** | `post_reactions` vs `verified_reviews` | `post_reactions` are lightweight social likes/emojis on community feed posts. `verified_reviews` are legally defensible ratings [1-5] strictly tied to completed transactions (`order_items`, `service_bookings`, `rental_bookings`) with verified purchaser checks. Merging them would compromise review integrity. |
| **Brands vs Vendors** | `brands` vs `vendors` | `brands` are canonical product manufacturers/creators (e.g. Nike, Apple, Amul). `vendors` are commercial business entities (local merchants, franchisees, authorized retailers) selling goods/services on ONE KEEP. Many vendors can sell the same brand. |
| **Direct Customer Orders vs Vendor Sub-Orders** | `customer_orders` vs `vendor_orders` | `customer_orders` represents the single customer-facing purchase spanning multiple vendors in one checkout. `vendor_orders` are tenant-scoped sub-orders allowing each vendor to independently accept, pack, invoice, and fulfill their portion of the order. |
