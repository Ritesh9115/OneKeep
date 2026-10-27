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
- **Status**: CONFIRMED DESIGN INVARIANT.
- **Chosen Design**: Direct-pay services monetize via verified lead fees (`verified_leads`, `lead_charge_events`), charging a fixed fee per qualified inquiry. Platform-booked scheduled services (e.g. fixed-fee salon appointments) use standard percentage commission.

### DEC-12: Rental Security Deposit Escrow & Separation (Part 3)
- **Context**: Equipment and vehicle rentals require security deposits to protect against damage or late returns.
- **Status**: CONFIRMED DESIGN INVARIANT.
- **Chosen Design**: Security deposits (`rental_deposits`) are tracked in a dedicated escrow ledger distinct from rental revenue and vendor sales earnings. Deposit funds cannot be recognized as vendor income or settled prior to post-rental handover inspection.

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


