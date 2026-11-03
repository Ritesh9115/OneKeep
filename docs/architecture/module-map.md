# ONE KEEP — Architectural Module Map & Boundaries

This document maps the modular monolith subsystems, defining domain ownership, responsibilities, public interface contracts, and inter-module dependencies across all 4 roadmap parts.

---

## 1. Module Overview Matrix

| Module Name | Phase | Primary Responsibility | Primary Tables Owned | Key Inbound Dependencies |
|---|---|---|---|---|
| **Identity & Auth** | Part 1 & Part 2 | Supabase Auth identity integration, canonical user identity, Google OAuth, Phone OTP hashing, device session registry, immediate revocation, addresses, profile preferences, canonical districts. | `users`, `auth_identities`, `auth_sessions`, `otp_challenges`, `user_addresses`, `user_profiles`, `platform_districts` | None (Foundation) |
| **RBAC & Authorization** | Part 1 & Part 2 | Platform roles, vendor roles, permissions allowlist, branch access scopes, privileged TOTP MFA (`aal2`), transaction-local RLS context. | `permissions`, `platform_roles`, `platform_role_permissions`, `user_platform_roles`, `vendor_roles`, `vendor_role_permissions`, `vendor_memberships`, `vendor_member_branch_scopes` | Identity & Auth, Vendor Management |
| **Vendor & Branch Management** | Part 1 & Part 3 | Progressive onboarding (`DRAFT` -> `PENDING_VERIFICATION` -> `ACTION_REQUIRED` / `ACTIVE`), transaction gating, ownership transfer with MFA, expiring single-use staff invitations (`invitation_token_hash`), multi-branch operations, IANA timezone validation, operating hours overlap validation, closures, statutory compliance evidence (GSTIN, PAN, FSSAI), and immutable security audit logging. | `vendors`, `vendor_branches`, `branch_operating_hours`, `branch_temporary_closures`, `vendor_compliance_documents`, `compliance_rules`, `security_audit_logs` | Identity & Auth, RBAC & Authorization |
| **Category & Catalogue** | Part 1 | Category taxonomy (max depth 3), category attributes, brands, canonical products/variants, barcodes. | `categories`, `category_attribute_definitions`, `brands`, `catalog_products`, `catalog_variants`, `product_identifiers` | Media |
| **Vendor Listings** | Part 1 | Vendor commercial offers, pricing (MRP/selling), seller SKUs, dynamic attribute values. | `vendor_listings`, `listing_variants`, `listing_attribute_values` | Vendor Management, Category & Catalogue, Media |
| **Media & Deduplication** | Part 1 | S3 asset metadata, SHA-256 deduplication, derivatives, catalog & listing media associations. | `media_assets`, `media_derivatives`, `catalog_product_media`, `listing_media` | Vendor Management |
| **Inventory & POS Stock** | Part 1 | Branch-level physical balances, immutable movement ledger, 5-min checkout reservations, branch transfers. | `inventory_balances`, `inventory_movements`, `stock_reservations`, `stock_transfers`, `stock_transfer_items` | Vendor Management, Vendor Listings, Identity & Auth |
| **Bulk Import Engine** | Part 1 | Asynchronous CSV/Excel catalog & stock ingestion, row-level validation, matching, error logging. | `import_jobs`, `import_rows` | Vendor Listings, Category & Catalogue, Inventory, Media |
| **Cart & Checkout** | Part 2 (Implemented) | Shopping carts, multi-vendor cart items, checkout sessions, pricing snapshots. | `carts`, `cart_items`, `checkout_sessions`, `checkout_items` | Vendor Listings, Inventory (Reservations) |
| **Orders & Fulfilment** | Part 2 (Implemented) | Customer orders, vendor orders, line items, state history, third-party delivery dispatch. | `customer_orders`, `vendor_orders`, `order_items`, `order_status_history`, `shipments`, `delivery_tasks`, `delivery_tracking_events`, `delivery_fee_rules`, `grocery_substitutions`, `order_policy_snapshots`, `return_requests`, `return_items` | Cart & Checkout, Vendor & Branch, Inventory |
| **Payments & Invoicing** | Part 2 (Implemented) | Payment gateway intents, webhook inbox, multi-vendor allocation, partial refunds, tax invoices. | `payment_intents`, `webhook_events`, `payment_allocations`, `refunds`, `refund_items`, `invoices`, `invoice_lines` | Orders & Fulfilment, Identity |
| **Financial Ledger & Settlement** | Part 2 (Implemented) | Double-entry vendor earnings, platform commissions, holdbacks, payout batches. | `vendor_ledger_entries`, `vendor_payout_accounts`, `settlement_batches`, `payout_requests` | Payments & Invoicing, Vendor Management |
| **Restaurant Vertical** | Part 3 (Implemented) | Menu categories, food items, modifiers, dietary flags, packaging fees. | `restaurant_menus`, `restaurant_menu_items`, `menu_item_modifiers`, `modifier_options` | Vendor Listings, Vendor & Branch |
| **Service Vertical** | Part 3 (Implemented) | Service listings, availability slots, appointment bookings, quotations. | `service_offerings`, `service_availability_slots`, `service_bookings`, `service_quotations`, `quotation_line_items` | Vendor Listings, Identity, User Addresses |
| **Rental Vertical** | Part 3 (Implemented) | Rental equipment/vehicles, serialized assets, booking calendar, exclusion constraints, security deposits, inspections. | `rental_offerings`, `rental_assets`, `rental_bookings`, `rental_inspections`, `rental_deposits` | Vendor Listings, Payments, Financial Ledger |
| **Subscriptions & Monetization**| Part 3 (Implemented) | Vendor subscription tiers, verified leads, lead charge events, advertising campaigns, ad spend ledgers. | `subscription_plans`, `vendor_subscriptions`, `verified_leads`, `lead_charge_events`, `ad_campaigns`, `ad_spend_ledger` | Vendor Management, Financial Ledger, Category & Catalogue |
| **Community & Social** | Part 4 (Implemented) | Social feed posts, reels, media attachments, listing tags, follows, reactions, nested comments. | `social_posts`, `post_media`, `post_listing_tags`, `user_follows`, `post_reactions`, `post_comments`, `hashtags`, `post_hashtags` | Vendor Listings, Identity, Media |
| **Verified Reviews & Ratings** | Part 4 (Implemented) | Verified reviews [1-5] linked to order items, services, rentals; merchant response threads. | `verified_reviews`, `review_responses` | Orders & Fulfilment, Service Vertical, Rental Vertical, Identity |
| **Customer-Vendor Messaging** | Part 4 (Implemented) | Direct messaging channels between customers and merchants, order/booking contexts, unread counts. | `vendor_conversations`, `conversation_messages`, `conversation_participants` | Identity, Vendor Management, Orders & Fulfilment |
| **Notifications & Outbox** | Part 4 / Part 13 (Implemented & Operational) | User in-app notifications, preferences, multi-channel Resend email dispatch, reliable transactional outbox queue with `FOR UPDATE SKIP LOCKED`, exponential backoff retry, dead-letter queue, and system ops diagnostics. | `user_notifications`, `notification_preferences`, `transactional_outbox_events` | Identity, Vendor Management, Orders & Fulfilment, Payments, Services, Delivery |
| **Trending & Discovery** | Part 4 (Implemented) | Time-windowed popularity snapshots derived from verified non-cancelled sales and bookings. | `discovery_trending_snapshots` | Orders & Fulfilment, Category & Catalogue, Vendor & Branch |
| **AI Metadata & Search** | Part 4 (Implemented) | Conversational assistant sessions, message turns, tool execution audits, semantic query logs. | `ai_interaction_sessions`, `ai_interaction_messages`, `ai_tool_executions`, `ai_search_query_logs` | Identity, Category & Catalogue, Vendor Listings |
| **Content Moderation & Trust**| Part 4 (Implemented) | Content abuse reports, moderator audit actions, soft deletion and tombstones. | `content_reports`, `moderation_actions` | Identity, Community & Social, Reviews |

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
