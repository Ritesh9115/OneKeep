# ONE KEEP — Database Implementation Roadmap

This document outlines the four-part implementation roadmap for the ONE KEEP database, detailing dependencies, scope boundaries, and progression criteria.

---

## 1. Roadmap Phasing Overview

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│ PART 1: FOUNDATION, IDENTITY, VENDORS, CATALOGUE, GEOLOCATION & INVENTORY       │
│ Status: IMPLEMENTED (Detailed Schema, Migrations, Seeds, and Data Dictionary)   │
│ - Identity, Google OAuth, Phone OTP hashing, Sessions, Addresses                │
│ - Platform & Vendor RBAC with Branch-Scoped Staff Access                        │
│ - Multi-Branch Vendors, Operating Hours, Temporary Closures, PostGIS Geolocation│
│ - Dynamic Category Hierarchy (Max Depth 3) & Category Attribute Rules          │
│ - Brands, Canonical Products, Canonical Variants, Barcode Identifiers           │
│ - Vendor Listings, Sellable SKUs, Dynamic Attribute Values                      │
│ - S3 Media Assets, SHA-256 Deduplication, Derivatives, Provenance Links         │
│ - Branch Inventory Balances, Immutable Movement Ledger, 5-Min Reservations      │
│ - Bulk Catalogue & Inventory Import Jobs with Row-Level Auditing                │
└────────────────────────────────────────┬────────────────────────────────────────┘
                                         │
                                         ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│ PART 2: COMMERCE, FULFILMENT & FINANCIAL LEDGER                                 │
│ Status: PLANNED (Table Inventory & Dependency Contracts Defined)                │
│ - Shopping Carts & Multi-Vendor Cart Items                                      │
│ - Checkout Sessions & Line Item Price Snapshots                                 │
│ - Customer Master Orders, Vendor Sub-Orders, Order Line Items                   │
│ - Payment Intents, Webhook Inbox, Multi-Vendor Financial Allocation             │
│ - Partial Fulfilment, Returns, Exchanges & Snapshotted Policies                 │
│ - 3rd-Party Delivery Dispatch, Tracking Events & Delivery Fee Rules             │
│ - Invoices, Line Item Tax Snapshots (GST pending legal confirmation)            │
│ - Double-Entry Vendor Financial Ledger, Settlement Batches & Payout Requests    │
└────────────────────────────────────────┬────────────────────────────────────────┘
                                         │
                                         ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│ PART 3: VERTICAL WORKFLOWS & MONETIZATION                                       │
│ Status: PLANNED (Table Inventory & Extension Points Defined)                    │
│ - Restaurant Menu Items, Modifiers, Kitchen Orders & Dining Options             │
│ - Service Offerings, Availability Slots, Bookings & Quotes                      │
│ - Equipment/Vehicle Rentals, Serialized/Pooled Assets, Inspection Reports       │
│ - Rental Security Deposit Escrow & Damage Claims                                │
│ - Vendor Subscription Tiers, Recurring Invoices & Entitlements                  │
│ - Verified Lead Monetization (Direct-Pay Services) & Dispute Resolution         │
│ - Advertising Campaigns, Prepaid Budgets & Impression/Click Ledgers             │
└────────────────────────────────────────┬────────────────────────────────────────┘
                                         │
                                         ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│ PART 4: COMMUNITY, AI, SUPPORT, MODERATION & ANALYTICS                          │
│ Status: PLANNED (Table Inventory & Aggregation Contracts Defined)               │
│ - Social Posts, Video Reels, Product Tags & Stories                             │
│ - Customer-to-Vendor Direct Messaging & Media Attachments (No P2P DMs)          │
│ - Verified Purchase Reviews, Ratings & Vendor Responses                         │
│ - Group Shopping Rooms, Aggregated Shared Carts & Delivery Splitting            │
│ - Support Tickets, Messages, Attachments & Dispute Workflows                    │
│ - AI Discovery Conversations, Context Sessions & Product Recommendation Logs   │
│ - Granular Notification Preferences, Push Device Registrations & Outbox Queue   │
│ - Real Sales-Backed Trending & Area Analytics (Views/Clicks as Secondary)      │
│ - Platform Admin Audit Logs, User Consent & Data Privacy Records                │
└─────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Cross-Part Dependencies & Interfaces

### 2.1 Part 1 ➔ Part 2 Handshake (Inventory & Commerce)
- **Stock Reservation Contract**: Part 1 defines `stock_reservations` with `checkout_session_id VARCHAR(100)` and `expires_at TIMESTAMPTZ`. When Part 2 introduces `checkout_sessions`, a foreign key constraint or correlation index will tie checkout sessions directly to stock reservations.
- **Order Line Price Snapshot**: When a checkout session converts to an order in Part 2, the current `listing_variants.selling_price` is frozen into `order_items.unit_price`. Mutations to listing prices never retroactively modify past orders.
- **Inventory Consumption**: When payment succeeds in Part 2, `stock_reservations` transitions to `CONSUMED`, and an `inventory_movements` record of type `ONLINE_SALE_CONSUME` is written atomically.

### 2.2 Part 1 ➔ Part 3 Handshake (Listings & Verticals)
- **Base Listing Polymorphism**: Part 1 establishes `vendor_listings` and `listing_variants` with common metadata (vendor, status, slug, pricing, images).
- Part 3 extends listings via 1-to-1 or 1-to-many child tables (`restaurant_menu_items`, `service_offerings`, `rental_offerings`) referencing `listing_id` instead of polluting the core listing table with dozens of nullable vertical-specific columns.

### 2.3 Part 1 ➔ Part 4 Handshake (Identity & Community)
- Community features in Part 4 reference `users.id` for authorship and `vendors.id` for business profiles.
- Verified reviews in Part 4 enforce a relationship verifying that the reviewer completed an order containing that specific `listing_id`.

---

## 3. Transition Criteria to Part 2
Part 1 is considered complete and production-ready when:
1. All 38 Part 1 tables are defined in Prisma schema with physical mapping.
2. Custom DDL migration script executes cleanly with PostGIS extensions, GiST indexes, and check constraints.
3. Reference seeds (roles, permissions, foundational categories) execute idempotently.
4. Comprehensive 3-pass review confirms zero schema vulnerabilities.
5. All documentation artifacts are updated and synchronized.
