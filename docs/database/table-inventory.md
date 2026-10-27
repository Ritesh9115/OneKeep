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
| `auth_sessions` | Identity & Auth | Secure session tracking, refresh token hashes, expiration. | `users` | `IMPLEMENTED` |
| `otp_challenges` | Identity & Auth | Cryptographic OTP hashes, attempts, purpose, consumption. | None | `IMPLEMENTED` |
| `user_addresses` | Identity & Auth | Saved customer delivery/billing addresses with coordinates. | `users` | `IMPLEMENTED` |
| `user_profiles` | Identity & Auth | Customer notification, marketing, and localization preferences. | `users` | `IMPLEMENTED` |
| `permissions` | RBAC & Security | Reference definitions of system permissions (allowlist enforced).| None | `IMPLEMENTED` |
| `platform_roles` | RBAC & Security | Administrative roles (SUPER_ADMIN, DISTRICT_ADMIN, etc.). | None | `IMPLEMENTED` |
| `platform_role_permissions` | RBAC & Security | Permission grants assigned to platform roles. | `platform_roles`, `permissions` | `IMPLEMENTED` |
| `user_platform_roles` | RBAC & Security | Assignment of platform roles to specific administrative users. | `users`, `platform_roles` | `IMPLEMENTED` |
| `vendor_roles` | RBAC & Security | Vendor-level role templates (OWNER, STORE_MANAGER, CASHIER). | `vendors` (optional) | `IMPLEMENTED` |
| `vendor_role_permissions` | RBAC & Security | Permission grants assigned to vendor roles. | `vendor_roles`, `permissions` | `IMPLEMENTED` |
| `vendor_memberships` | RBAC & Security | User membership within a vendor organization. | `users`, `vendors`, `vendor_roles` | `IMPLEMENTED` |
| `vendor_member_branch_scopes`| RBAC & Security | Scopes staff membership permissions to specific physical branches.| `vendor_memberships`, `vendor_branches` | `IMPLEMENTED` |
| `vendors` | Vendor Management| Legal and trade identity of vendor tenants. | `media_assets` (logo/banner) | `IMPLEMENTED` |
| `vendor_branches` | Vendor Management| Physical branch locations with coordinates, PostGIS geography. | `vendors` | `IMPLEMENTED` |
| `branch_operating_hours` | Vendor Management| Weekly regular opening and closing schedules per branch. | `vendor_branches` | `IMPLEMENTED` |
| `branch_temporary_closures` | Vendor Management| Scheduled or emergency temporary branch closures. | `vendor_branches`, `users` | `IMPLEMENTED` |
| `categories` | Category Taxonomy| Dynamic hierarchy (max depth 3), vertical type, display order. | `categories` (parent) | `IMPLEMENTED` |
| `category_attribute_definitions`| Category Taxonomy| Required and optional attribute schema per category. | `categories` | `IMPLEMENTED` |
| `brands` | Catalogue | Canonical manufacturer and brand entities. | `media_assets` | `IMPLEMENTED` |
| `catalog_products` | Catalogue | Canonical product specifications shared across vendors. | `categories`, `brands` | `IMPLEMENTED` |
| `catalog_variants` | Catalogue | Canonical variant definitions (size, color, pack size). | `catalog_products` | `IMPLEMENTED` |
| `product_identifiers` | Catalogue | Barcodes, GTIN, EAN, UPC, ISBN identifiers. | `catalog_variants`, `listing_variants` | `IMPLEMENTED` |
| `vendor_listings` | Vendor Listings | Vendor-specific commercial offer for a product or service. | `vendors`, `catalog_products`, `categories` | `IMPLEMENTED` |
| `listing_variants` | Vendor Listings | Sellable SKU offered by vendor with MRP, selling price, units. | `vendor_listings`, `catalog_variants` | `IMPLEMENTED` |
| `listing_attribute_values` | Vendor Listings | Dynamic attribute values captured for category requirements. | `vendor_listings`, `category_attribute_definitions` | `IMPLEMENTED` |
| `media_assets` | Media Pipeline | S3 asset metadata, SHA-256 hash deduplication, moderation. | `vendors`, `users` | `IMPLEMENTED` |
| `media_derivatives` | Media Pipeline | Generated responsive derivatives (thumbnails, WebP, AVIF). | `media_assets` | `IMPLEMENTED` |
| `catalog_product_media` | Media Pipeline | Association of canonical media to canonical catalog products. | `catalog_products`, `media_assets` | `IMPLEMENTED` |
| `listing_media` | Media Pipeline | Vendor-specific photo associations to vendor listings. | `vendor_listings`, `media_assets` | `IMPLEMENTED` |
| `inventory_balances` | Inventory & POS | Physical on-hand and reserved stock balance per branch/SKU. | `vendor_branches`, `listing_variants` | `IMPLEMENTED` |
| `inventory_movements` | Inventory & POS | Immutable audit ledger of all stock balance changes. | `vendor_branches`, `listing_variants`, `users` | `IMPLEMENTED` |
| `stock_reservations` | Inventory & POS | 5-minute atomic checkout reservations preventing overselling. | `vendor_branches`, `listing_variants`, `users` | `IMPLEMENTED` |
| `stock_transfers` | Inventory & POS | Inter-branch and warehouse transfer headers. | `vendors`, `vendor_branches`, `users` | `IMPLEMENTED` |
| `stock_transfer_items` | Inventory & POS | Line items and quantities for inter-branch stock transfers. | `stock_transfers`, `listing_variants` | `IMPLEMENTED` |
| `import_jobs` | Bulk Ingestion | Asynchronous catalogue/inventory CSV/Excel import jobs. | `vendors`, `vendor_branches`, `media_assets`, `users` | `IMPLEMENTED` |
| `import_rows` | Bulk Ingestion | Row-level import parsing, validation errors, and matches. | `import_jobs` | `IMPLEMENTED` |

---

## 2. Part 2 — Commerce, Fulfilment & Financial Ledger (Implemented)

| Table Physical Name | Module | Purpose & Responsibility | Primary Dependencies | Status |
|---|---|---|---|---|
| `carts` | Cart & Checkout | Active shopping cart sessions per customer. | `users` | `IMPLEMENTED (TESTED)` |
| `cart_items` | Cart & Checkout | Items placed into customer shopping carts. | `carts`, `listing_variants` | `IMPLEMENTED (TESTED)` |
| `checkout_sessions` | Cart & Checkout | Active checkout session with locked prices and addresses. | `users`, `carts` | `IMPLEMENTED (TESTED)` |
| `checkout_items` | Cart & Checkout | Frozen item price and quantity snapshots during checkout. | `checkout_sessions`, `listing_variants` | `IMPLEMENTED (TESTED)` |
| `customer_orders` | Orders | Customer master order spanning potentially multiple vendors. | `users`, `checkout_sessions`, `user_addresses` | `IMPLEMENTED (TESTED)` |
| `vendor_orders` | Orders | Independent vendor sub-orders with separate fulfillment states. | `customer_orders`, `vendors`, `vendor_branches` | `IMPLEMENTED (TESTED)` |
| `order_items` | Orders | Individual order line items with snapshotted prices and taxes. | `vendor_orders`, `listing_variants` | `IMPLEMENTED (TESTED)` |
| `order_status_history` | Orders | Immutable audit log of state transitions per vendor order. | `vendor_orders`, `users` | `IMPLEMENTED (TESTED)` |
| `payment_intents` | Payments | Gateway payment authorization attempts and transactions. | `customer_orders` | `IMPLEMENTED (TESTED)` |
| `webhook_events` | Payments | Idempotent inbox for incoming payment gateway webhook events. | None | `IMPLEMENTED (TESTED)` |
| `payment_allocations` | Payments | Apportionment of master customer payment across vendor orders. | `payment_intents`, `vendor_orders` | `IMPLEMENTED (TESTED)` |
| `refunds` | Payments | Customer refunds (full or partial line-item cancellations). | `vendor_orders`, `payment_intents` | `IMPLEMENTED (TESTED)` |
| `refund_items` | Payments | Individual line items and amounts included in a refund. | `refunds`, `order_items` | `IMPLEMENTED (TESTED)` |
| `return_requests` | Fulfilment | Customer post-delivery return and exchange requests. | `vendor_orders`, `users` | `IMPLEMENTED (TESTED)` |
| `return_items` | Fulfilment | Line items requested for return/exchange with reason codes. | `return_requests`, `order_items` | `IMPLEMENTED (TESTED)` |
| `order_policy_snapshots`| Orders | Preserved return/cancellation policy applicable to the order. | `vendor_orders` | `IMPLEMENTED (TESTED)` |
| `grocery_substitutions` | Fulfilment | Substitution request log, DEC-08 auto-approval / customer decision. | `order_items`, `listing_variants` | `IMPLEMENTED (TESTED)` |
| `shipments` | Fulfilment | Shipment packages prepared by vendor for dispatch. | `vendor_orders` | `IMPLEMENTED (TESTED)` |
| `delivery_tasks` | Fulfilment | 3rd-party logistics dispatch jobs, pickups, and drop-offs. | `shipments`, `vendor_branches` | `IMPLEMENTED (TESTED)` |
| `delivery_tracking_events`| Fulfilment | Real-time GPS and status pings from 3rd-party delivery API. | `delivery_tasks` | `IMPLEMENTED (TESTED)` |
| `delivery_fee_rules` | Fulfilment | Branch and platform delivery fee distance calculation matrix. | `vendors` (optional) | `IMPLEMENTED (TESTED)` |
| `invoices` | Finance | Tax invoices generated per vendor order. | `vendor_orders`, `vendors` | `IMPLEMENTED (TESTED)` |
| `invoice_lines` | Finance | Snapshotted tax breakdown (CGST, SGST, IGST) per invoice line. | `invoices`, `order_items` | `IMPLEMENTED (TESTED)` |
| `vendor_ledger_entries`| Finance | Double-entry financial journal (earnings, fees, holdbacks). | `vendors`, `vendor_orders` | `IMPLEMENTED (TESTED)` |
| `vendor_payout_accounts`| Finance | Verified bank accounts and UPI IDs for vendor settlement payouts. | `vendors` | `SCHEMA IMPLEMENTED (SERVICE PLANNED)` |
| `settlement_batches` | Finance | Periodic settlement runs aggregating vendor net earnings. | None | `SCHEMA IMPLEMENTED (SERVICE PLANNED)` |
| `payout_requests` | Finance | Bank transfers and payouts executed to vendor bank accounts. | `vendors`, `settlement_batches`, `vendor_payout_accounts` | `SCHEMA IMPLEMENTED (SERVICE PLANNED)` |

---

## 3. Part 3 — Vertical Workflows & Monetization (Planned)

| Table Physical Name | Module | Planned Purpose & Responsibility | Primary Dependencies | Status |
|---|---|---|---|---|
| `restaurant_menus` | Restaurants | Menu schedules (breakfast, lunch, dinner) per branch. | `vendor_branches` | `PLANNED` |
| `restaurant_menu_items` | Restaurants | Food items linked to listings with dietary flags. | `vendor_listings` | `PLANNED` |
| `menu_item_modifiers` | Restaurants | Modifier groups (e.g. Size, Crust, Spice Level). | `restaurant_menu_items` | `PLANNED` |
| `modifier_options` | Restaurants | Individual modifier choices with price adjustments. | `menu_item_modifiers` | `PLANNED` |
| `service_offerings` | Services | Service listing extensions (duration, location type). | `vendor_listings` | `PLANNED` |
| `service_availability_slots`| Services | Available staff and calendar slots for booking. | `service_offerings`, `vendor_branches` | `PLANNED` |
| `service_bookings` | Services | Confirmed appointments, customer notes, status. | `service_offerings`, `users`, `vendor_branches` | `PLANNED` |
| `rental_offerings` | Rentals | Rental listing extensions (deposit amount, billing cycle). | `vendor_listings` | `PLANNED` |
| `rental_assets` | Rentals | Individual serialized or pooled assets available for rent. | `rental_offerings`, `vendor_branches` | `PLANNED` |
| `rental_bookings` | Rentals | Date-range rental reservations and active handovers. | `rental_offerings`, `rental_assets`, `users` | `PLANNED` |
| `rental_inspections` | Rentals | Pre-handover and post-return damage inspection reports. | `rental_bookings`, `media_assets` | `PLANNED` |
| `rental_deposits` | Rentals | Escrowed security deposits, deductions, and refunds. | `rental_bookings` | `PLANNED` |
| `subscription_plans` | Subscriptions | Vendor and customer recurring subscription plan definitions. | None | `PLANNED` |
| `vendor_subscriptions` | Subscriptions | Active vendor subscriptions to platform tiers. | `vendors`, `subscription_plans` | `PLANNED` |
| `verified_leads` | Lead Gen | Inquiries generated for direct-pay service vendors. | `service_offerings`, `users`, `vendors` | `PLANNED` |
| `lead_charge_events` | Lead Gen | Monetization charges assessed for verified leads. | `verified_leads`, `vendor_ledger_entries` | `PLANNED` |
| `ad_campaigns` | Advertising | Vendor advertising campaigns with budgets and dates. | `vendors` | `PLANNED` |
| `ad_spend_ledger` | Advertising | Impressions, clicks, and daily spend debits. | `ad_campaigns` | `PLANNED` |

---

## 4. Part 4 — Community, AI, Support, Moderation & Analytics (Planned)

| Table Physical Name | Module | Planned Purpose & Responsibility | Primary Dependencies | Status |
|---|---|---|---|---|
| `social_posts` | Community | User and vendor social feed posts and short video reels. | `users`, `vendors` | `PLANNED` |
| `post_media` | Community | Media items attached to social posts. | `social_posts`, `media_assets` | `PLANNED` |
| `post_listing_tags` | Community | Product and listing tags embedded within social media posts. | `social_posts`, `vendor_listings` | `PLANNED` |
| `vendor_conversations` | Community | Direct messaging channels between customers and vendors. | `users`, `vendors` | `PLANNED` |
| `conversation_messages` | Community | Individual chat messages and attachments (No customer P2P). | `vendor_conversations`, `users` | `PLANNED` |
| `product_reviews` | Community | Ratings and reviews linked to verified purchases. | `vendor_listings`, `users`, `order_items` | `PLANNED` |
| `review_responses` | Community | Vendor public responses to customer reviews. | `product_reviews`, `vendors` | `PLANNED` |
| `group_shopping_rooms` | Group Shopping | Collaborative shopping rooms with shared cart capabilities. | `users` (host) | `PLANNED` |
| `group_room_members` | Group Shopping | Participants active in a group shopping room. | `group_shopping_rooms`, `users` | `PLANNED` |
| `group_cart_items` | Group Shopping | Items added by participants with individual delivery addresses.| `group_shopping_rooms`, `listing_variants`, `users` | `PLANNED` |
| `support_tickets` | Support | Customer and vendor support tickets and escalation queues. | `users`, `vendors` (optional) | `PLANNED` |
| `ticket_messages` | Support | Chronological communication thread within a support ticket. | `support_tickets`, `users` | `PLANNED` |
| `ai_conversations` | AI Discovery | Persistent sessions for customer conversational shopping. | `users` | `PLANNED` |
| `ai_query_events` | AI Discovery | Semantic search intents, filters extracted, and action logs. | `ai_conversations` | `PLANNED` |
| `notification_preferences`| Notifications | Channel-specific opt-ins (email, SMS, push, WhatsApp). | `users` | `PLANNED` |
| `user_devices` | Notifications | Mobile push notification device tokens (FCM/APNS). | `users` | `PLANNED` |
| `notification_outbox` | Notifications | Reliable transactional outbox queue for notification dispatches.| `users` | `PLANNED` |
| `trending_daily_snapshots`| Analytics | Category and area-specific sales rankings (genuine orders only).| `categories`, `vendor_branches` | `PLANNED` |
| `admin_audit_logs` | Security & Audit| Administrative action audit trail for security and compliance. | `users` (admin) | `PLANNED` |
