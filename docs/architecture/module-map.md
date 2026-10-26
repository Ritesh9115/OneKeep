# ONE KEEP — Architectural Module Map & Boundaries

This document maps the modular monolith subsystems, defining domain ownership, responsibilities, public interface contracts, and inter-module dependencies across all 4 roadmap parts.

---

## 1. Module Overview Matrix

| Module Name | Phase | Primary Responsibility | Primary Tables Owned | Key Inbound Dependencies |
|---|---|---|---|---|
| **Identity & Auth** | Part 1 | User accounts, Google OAuth, Phone OTP hashing, sessions, addresses, profile preferences. | `users`, `auth_identities`, `auth_sessions`, `otp_challenges`, `user_addresses`, `user_profiles` | None (Foundation) |
| **RBAC & Authorization** | Part 1 | Platform roles, vendor roles, permissions allowlist, branch access scopes. | `permissions`, `platform_roles`, `platform_role_permissions`, `user_platform_roles`, `vendor_roles`, `vendor_role_permissions`, `vendor_memberships`, `vendor_member_branch_scopes` | Identity & Auth, Vendor Management |
| **Vendor & Branch Management** | Part 1 | Vendor business profiles, multi-branch operations, operating hours, closures, spatial locations. | `vendors`, `vendor_branches`, `branch_operating_hours`, `branch_temporary_closures` | Identity & Auth |
| **Category & Catalogue** | Part 1 | Category taxonomy (max depth 3), category attributes, brands, canonical products/variants, barcodes. | `categories`, `category_attribute_definitions`, `brands`, `catalog_products`, `catalog_variants`, `product_identifiers` | Media |
| **Vendor Listings** | Part 1 | Vendor commercial offers, pricing (MRP/selling), seller SKUs, dynamic attribute values. | `vendor_listings`, `listing_variants`, `listing_attribute_values` | Vendor Management, Category & Catalogue, Media |
| **Media & Deduplication** | Part 1 | S3 asset metadata, SHA-256 deduplication, derivatives, catalog & listing media associations. | `media_assets`, `media_derivatives`, `catalog_product_media`, `listing_media` | Vendor Management |
| **Inventory & POS Stock** | Part 1 | Branch-level physical balances, immutable movement ledger, 5-min checkout reservations, branch transfers. | `inventory_balances`, `inventory_movements`, `stock_reservations`, `stock_transfers`, `stock_transfer_items` | Vendor Management, Vendor Listings, Identity & Auth |
| **Bulk Import Engine** | Part 1 | Asynchronous CSV/Excel catalog & stock ingestion, row-level validation, matching, error logging. | `import_jobs`, `import_rows` | Vendor Listings, Category & Catalogue, Inventory, Media |
| **Cart & Checkout** | Part 2 (Planned) | Shopping carts, multi-vendor cart items, checkout sessions, pricing snapshots. | `carts`, `cart_items`, `checkout_sessions`, `checkout_items` | Vendor Listings, Inventory (Reservations) |
| **Orders & Fulfilment** | Part 2 (Planned) | Customer orders, vendor orders, line items, state history, third-party delivery dispatch. | `customer_orders`, `vendor_orders`, `order_items`, `order_status_history`, `shipments`, `delivery_tasks` | Cart & Checkout, Vendor & Branch, Inventory |
| **Payments & Invoicing** | Part 2 (Planned) | Payment gateway intents, webhook inbox, multi-vendor allocation, partial refunds, tax invoices. | `payment_intents`, `webhook_events`, `refunds`, `invoices`, `invoice_lines` | Orders & Fulfilment, Identity |
| **Financial Ledger & Settlement** | Part 2 (Planned) | Double-entry vendor earnings, platform commissions, holdbacks, payout batches. | `vendor_ledger_entries`, `settlement_batches`, `payout_requests` | Payments & Invoicing, Vendor Management |
| **Restaurant Vertical** | Part 3 (Planned) | Menu categories, food items, modifiers, kitchen tickets, dining/takeaway options. | `restaurant_menus`, `menu_items`, `item_modifiers`, `modifier_options` | Vendor Listings, Vendor & Branch |
| **Service Vertical** | Part 3 (Planned) | Service listings, availability slots, appointment bookings, direct-lead tracking. | `service_offerings`, `service_slots`, `service_bookings`, `verified_leads` | Vendor Listings, Identity |
| **Rental Vertical** | Part 3 (Planned) | Rental equipment/vehicles, serialized assets, booking calendar, security deposits, inspections. | `rental_offerings`, `rental_assets`, `rental_bookings`, `security_deposits`, `inspection_reports` | Vendor Listings, Payments & Invoicing |
| **Subscriptions & Monetization**| Part 3 (Planned) | Vendor subscription tiers, advertising campaigns, ad spend ledgers, sponsored listings. | `subscription_plans`, `vendor_subscriptions`, `ad_campaigns`, `ad_spend_ledger` | Vendor Management, Financial Ledger |
| **Community & Social** | Part 4 (Planned) | Social posts, short videos/reels, product tags, customer-to-vendor messaging, reviews. | `social_posts`, `post_media`, `post_listing_tags`, `vendor_conversations`, `messages`, `product_reviews` | Vendor Listings, Identity |
| **Group Shopping** | Part 4 (Planned) | Shared shopping rooms, shared cart aggregation, creator-pays delivery routing. | `group_shopping_rooms`, `group_members`, `group_cart_items` | Cart & Checkout, Identity |
| **AI Discovery & Assistant** | Part 4 (Planned) | Semantic search history, conversational shopping sessions, action suggestions. | `ai_sessions`, `ai_query_logs`, `ai_recommendations` | Category & Catalogue, Vendor Listings |
| **Support, Moderation & Audit**| Part 4 (Planned) | Customer support tickets, vendor moderation disputes, platform administrative audit logs. | `support_tickets`, `ticket_messages`, `moderation_flags`, `admin_audit_logs` | Identity, Vendor Management, Orders |
| **Trending & Area Analytics** | Part 4 (Planned) | Real transaction aggregates, geographic popularity snapshots, verified sales rank. | `trending_snapshots`, `category_area_metrics` | Orders & Fulfilment, Geolocation |

---

## 2. Cross-Module Public Boundaries & Contracts

```
[Identity & Auth] ──Provides user verification──► [RBAC & Authorization]
                                                           │
                                             Enforces branch-scoped access
                                                           ▼
[Vendor & Branch Management] ◄────────────────── [Vendor Listings]
            │                                              │
      Branch stock binding                           Sellable SKU
            ▼                                              ▼
[Inventory & POS Stock] ◄──5-min stock reserve─── [Cart & Checkout (Part 2)]
            │                                              │
     Consumes inventory                             Generates orders
            ▼                                              ▼
[Orders & Fulfilment (Part 2)] ◄──Allocates money── [Payments & Ledger (Part 2)]
```

### Key Contract Rules:
1. **Inventory Reservation Handshake**:
   - The Cart/Checkout module communicates with the Inventory module solely via `reserveStock(branchId, listingVariantId, qty, checkoutSessionId, ttl)`.
   - The Inventory module does not know about payment providers or payment IDs; it locks stock by `checkout_session_id`.
   - When payment succeeds, Orders calls `consumeReservation(reservationId, orderId)`. If checkout expires, a background reaper calls `releaseReservation(reservationId)`.
2. **Canonical Catalogue Independence**:
   - The Catalog module does not know about vendors, prices, or branches. It strictly maintains product specifications, brands, categories, and barcode identifiers.
   - The Vendor Listing module references `catalog_products.id` as an optional foreign key, allowing vendors to sell canonical products or standalone local offerings.
3. **Media Deduplication Interface**:
   - Any module accepting file uploads calls `MediaService.registerUpload(fileBuffer, metadata)`.
   - The service calculates `SHA-256`. If already indexed in `media_assets`, the existing record is returned without re-uploading to S3.
