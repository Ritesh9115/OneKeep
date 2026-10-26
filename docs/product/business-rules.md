# ONE KEEP — Confirmed Business Rules & Domain Policies

This document serves as the authoritative, version-controlled source of business rules, operational constraints, and domain policies for the ONE KEEP platform.

---

## 1. Confirmed Business Rules (Fixed Baseline)

### 1.1 Multi-Tenancy, Vendors & Branch Hierarchy
- **Vendor Identity**: A vendor is a distinct legal/business tenant on the platform. Vendors must undergo verification before public activation.
- **Multi-Branch Operations**: A vendor can operate one or more physical branches (locations).
- **Branch Independence**:
  - Each branch possesses its own physical street address, geographical coordinates (latitude, longitude, PostGIS geography point), contact details, and independent operating hours.
  - Temporary closures (holidays, emergencies, maintenance) can be declared per branch without disabling the vendor tenant.
  - Branch delivery radius defines the maximum direct-fulfillment zone from that location.
- **Staff Access & Branch Scoping**:
  - Vendor owners hold top-level administrative authority over their tenant.
  - Vendor staff members can be assigned roles with either global vendor scope (`is_all_branches = true`) or restricted to specific branches via `vendor_member_branch_scopes`.
  - Backend authorization must explicitly verify that a user possesses the required permission key AND that their branch scope permits operations on the target location.

### 1.2 Authentication & User Profiles
- **Authentication Providers**: Primary authentication paths are Google OAuth and Phone OTP.
- **OTP Security Standard**:
  - Plaintext OTP codes must NEVER be stored in the database.
  - OTPs must be stored as salted cryptographic hashes (`otp_code_hash`), accompanied by:
    - Expiration timestamp (`expires_at`, strictly 5–10 minutes).
    - Attempt counter (`attempt_count`) and maximum allowable attempts (`max_attempts`, max 3–5).
    - Purpose tag (`LOGIN`, `REGISTRATION`, `PHONE_VERIFICATION`).
    - Consumption status (`consumed_at`).
- **Profile Separation**:
  - User authentication credentials, sessions, and identities are decoupled from profile preferences.
  - Customer saved addresses are distinct from temporary/current GPS coordinates provided during search/checkout.

### 1.3 Roles & Permissions (RBAC)
- **Role Hierarchy**:
  - **Platform Roles**: `SUPER_ADMIN`, `DISTRICT_ADMIN` (scoped to geographic jurisdictions), `CUSTOMER_CARE`, `FINANCE_ADMIN`.
  - **Vendor Roles**: `OWNER`, `STORE_MANAGER`, `INVENTORY_STAFF`, `CASHIER_POS`.
- **Permission Allowlist**: While role and permission assignments are stored dynamically in the database, the backend authorization engine enforces a strict compile-time allowlist of recognized permission keys to prevent privilege escalation via database tampering.

### 1.4 Category Hierarchy & Catalogue Separation
- **Category Tree**:
  - Dynamic, self-referencing category tree with a strict maximum depth of 3 (`1 = Root/Vertical`, `2 = Subcategory`, `3 = Leaf`).
  - Enforced via database CHECK constraint (`CHECK (depth BETWEEN 1 AND 3)`).
  - Categories can be enabled or disabled; disabling cascades down to hide dependent listings.
- **The Three-Layer Product Model**:
  1. **Canonical Product (`catalog_products`)**: Platform-level product identity, specifications, and barcode associations. Multiple vendors can offer the same canonical product.
  2. **Vendor Listing (`vendor_listings`)**: A vendor's specific commercial offer for a canonical product (or unique local product where canonical matching is unavailable), carrying title, status, and dynamic category attributes.
  3. **Listing Variant (`listing_variants`)**: The sellable unit/SKU offered by the vendor with specific MRP, selling price, and unit of measure.
  4. **Branch Inventory (`inventory_balances`)**: The actual physical stock held at a specific branch for that listing variant.

### 1.5 Listing Publication Requirements
A vendor listing cannot transition to `PUBLISHED` status unless:
- It has an active vendor and at least one active branch.
- It is linked to an enabled leaf category.
- All mandatory category attributes defined in `category_attribute_definitions` are satisfied.
- At least one sellable listing variant exists with a valid selling price (`selling_price > 0` and `selling_price <= mrp`).
- At least one approved media asset is linked.
- Physical availability or stock configuration is valid.

### 1.6 Media Management & Deduplication
- **Storage**: Media binaries are stored in AWS S3 object storage; PostgreSQL stores metadata, dimensions, hashes, and S3 keys.
- **Deduplication**:
  - Files are hashed via SHA-256 upon upload (`content_sha256`).
  - If an identical file exists, the existing `media_assets` record is reused to eliminate redundant storage.
- **Visual Similarity vs Auto-Merge**:
  - Visually similar images may be flagged via perceptual hashing (`perceptual_hash`) for human review, but MUST NEVER be automatically merged without explicit vendor/admin confirmation.
- **Image Provenance**: Canonical catalog images (`catalog_product_media`) are strictly distinguished from vendor-provided listing photos (`listing_media`).

### 1.7 Bulk Import Lifecycle
- Vendors can import large catalogues and stock sheets via CSV/Excel.
- Every bulk import executes as an auditable `import_jobs` record with child `import_rows`.
- Row-level validation captures syntax errors, barcode lookup matches, and creation outcomes.
- Failed rows do not abort successful rows; retry workflows can reprocess only failed rows.

### 1.8 Inventory, POS & Stock Reservation Concurrency
- **Unified Inventory**: Online eCommerce orders and offline POS sales draw from the exact same branch inventory balances.
- **Overselling Prevention**:
  - During checkout, an atomic reservation (`stock_reservations`) locks inventory.
  - Balance equation: `available_qty = on_hand_qty - reserved_qty`.
  - Checkout reservations have a strict 5-minute TTL (`expires_at = created_at + interval '5 minutes'`).
  - Expired, unpaid reservations are released automatically or upon next allocation attempt.
- **Complete Audit Trail**:
  - Every modification to on-hand or reserved stock creates an immutable `inventory_movements` ledger record.
  - Types include: `PURCHASE_RECEIPT`, `ONLINE_SALE_CONSUME`, `OFFLINE_POS_SALE`, `CUSTOMER_RETURN`, `TRANSFER_IN`, `TRANSFER_OUT`, `MANUAL_ADJUSTMENT`, `DAMAGE_WRITE_OFF`, `EXPIRY_DISPOSAL`.

---

## 2. Tentative Rules & Future Commerce Invariants (Roadmap Context)

### 2.1 Multi-Vendor Checkout & Order Splitting (Part 2)
- A customer can add items from multiple vendors to a single cart and execute a single checkout payment.
- The platform decomposes the master order into independent `vendor_orders` with separate fulfillment lifecycles, delivery dispatches, and acceptance states.
- Payment authorization is separated from vendor order acceptance.

### 2.2 Fulfilment, Delivery & Returns (Part 2)
- **Delivery Fleet**: ONE KEEP will integrate third-party on-demand delivery providers (e.g. Dunzo, Shadowfax, Porter, Uber Direct); ONE KEEP will not operate an in-house delivery fleet.
- **Partial Fulfilment**: Vendors can accept or decline partial lines of an order. Partial refunds are issued automatically for declined lines.
- **Grocery Substitution**:
  - Automatic substitution is permitted ONLY for identical product brand/specification at the exact same or lower price.
  - Any product change or price increase requires explicit customer in-app approval before dispatch.
- **Policy Snapshots**: Return and exchange rules applicable to an order are snapshotted at checkout time so future policy revisions do not retroactively alter past commitments.

### 2.3 Financial Ledger & Commission (Part 2)
- **Commission Model**: Platform commission applies strictly to fulfilled order value net of discounts and approved refunds.
- **Double-Entry Style Ledger**: Vendor earnings, pending holds, platform commissions, GST, and payouts must be tracked via an immutable financial ledger, never a single mutable account balance.

### 2.4 Vertical Specifics (Part 3)
- **Restaurants**: Support custom modifiers, add-ons, spice levels, and real-time kitchen preparation statuses.
- **Services**: Direct-pay services use verified-lead monetization (pay-per-lead / pay-per-quote); platform-booked services use standard commission.
- **Rentals**: Security deposits are kept in a separate escrow account and tracked distinctly from rental revenue. Assets can be tracked by individual serial number or pooled quantity.

---

## 3. Unresolved Questions & Assumptions Log

| ID | Domain | Unresolved Question | Current Working Assumption | Impact / Next Step |
|---|---|---|---|---|
| UQ-01 | Legal / Tax | Seller-of-Record & GST compliance status (Does ONE KEEP act as marketplace facilitator or e-commerce operator under Section 9(5) CGST Act?) | Modeled flexibly: vendor holds GSTIN, invoices snapshot tax breakdown per vendor order. | Legal/CA confirmation required before finalizing Part 2 invoice schema. |
| UQ-02 | Payments | Customer wallet feature | DEFERRED by design. No wallet tables in Part 1 or Part 2. | Re-evaluate post-launch based on regulatory licensing (RBI PPI). |
| UQ-03 | Delivery | Delivery fee calculation (Fixed radius vs dynamic kilometer-based slab vs third-party quote API) | Branch defines `delivery_radius_km`. Part 2 will implement delivery fee calculation rules table. | Third-party logistics API contract selection. |
| UQ-04 | Rental Asset | Asset serialization threshold | High-value rentals track serialized asset IDs; bulk items (chairs, utensils) track pooled quantities. | Schema in Part 3 will support both variants. |
