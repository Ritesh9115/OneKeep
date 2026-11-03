# ADR 0019: Carts, Checkout & Multi-Vendor Orders

## Status
Approved

## Context
Following the completion of Parts 1 through 5 (Backend foundation, security, authentication, catalog & taxonomy, search, and multi-branch inventory engine), Part 6 establishes the commerce core of WYNKIE:

1. **Multi-Vendor & Multi-Branch Personal Cart**: Real-time personal cart allowing customers to assemble products across multiple vendors and physical vendor branches with granular line options (`selected_options`) and branch assignment (`branch_id`).
2. **Cryptographically Secure Guest Cart**: Unauthenticated guest carts powered by 256-bit high-entropy random tokens transmitted via secure `HttpOnly` cookie (`wynkie_guest_cart`) or `X-Guest-Cart-Token` header, stored as SHA-256 hashes in PostgreSQL to prevent database token leakage.
3. **Dual-Expiry Lifecycle & Automatic Rotation**: Enforcing a 7-day inactivity expiration and 30-day absolute expiration on guest carts, automatically rotating expired sessions without losing customer context.
4. **Login Cart Merge & Conflict Resolution**: Post-login merge preview and confirmation supporting three explicit strategies: `MERGE_COMBINE` (summing line quantities), `KEEP_AUTHENTICATED` (discarding guest cart), and `OVERWRITE_WITH_GUEST` (replacing account cart). Converted guest carts transition to terminal state `CONVERTED`.
5. **Server-Authoritative Checkout Quotes**: Authoritative price calculation locking live catalog prices, evaluating PostGIS direct delivery radiuses (`SpatialRepository.verifyDeliveryCoverage`), and projecting vendor suborder breakdowns.
6. **Zero-Overselling Concurrency Protection & 5-Minute TTL**: Atomic stock reservations in PostgreSQL (`InventoryRepository.atomicReserveStock`) guaranteeing zero overselling under high concurrency (verified under 100 concurrent checkout requests for 10 units), expiring after a strict 5-minute TTL.
7. **Parent Customer Order & Child Vendor Order Decomposition**: Converting checkout sessions into a master `CustomerOrder` and decomposed `VendorOrder` suborders grouped by `(vendorId, branchId)`.
8. **Minor-Unit Delivery Fee Apportionment**: Apportioning delivery fees across vendor suborders in integer minor units (paise) with remainder distribution, guaranteeing the sum of suborders strictly equals the master customer order.
9. **Payment Webhook Idempotency & Late-Payment Refund Reconciliation**: Ingesting gateway webhooks (Razorpay / Stripe) idempotently. If a customer payment succeeds but the 5-minute stock hold has already expired, transitions the master order to `EXPIRED_RESERVATION_REFUND_PENDING` and triggers an automated refund workflow.
10. **Balanced Double-Entry Marketplace Ledger**: Recording balanced journal batches for every captured vendor order: Debit to `ASSET_GATEWAY_CLEARING`, Credit to `LIABILITY_VENDOR_PAYABLE`, Credit to `REVENUE_PLATFORM_COMMISSION`, and Credit to `LIABILITY_DELIVERY_PAYABLE`.
11. **Digital Pay on Delivery (DIGITAL_POD)**: Authorizing payment at order placement (`AUTHORIZED_PENDING_POD_DELIVERY`), maintaining stock reservations until delivery confirmation.
12. **Grocery Variable-Weight Item Substitutions**: Supporting fresh produce / grocery substitutions via `grocery_substitutions`, calculating price variances and auto-approving if equal to or less than original unit price.
13. **Fulfillment Privacy Minimization**: Restricting vendor fulfillment views strictly to shipping destination snapshots and vendor-owned items, fully redacting customer billing addresses, payment tokens, and cross-vendor order totals.

---

## Architectural Decisions

### 1. Cart Data Model & Branch Context
- **Schema Updates**:
  - `carts`: Added `last_activity_at timestamptz(6)` with index for inactivity expiration sweeps.
  - `cart_items`: Added `branch_id uuid` (referencing `vendor_branches(id)`) and `selected_options jsonb` for variant customizations (e.g. grind size, packaging options, spice level).
- **Physical Invariants**: Adding an item to a cart NEVER reserves physical inventory. Stock reservations occur strictly at checkout creation.

### 2. Guest Cart Security & Hashing
- **Entropy**: Guest tokens are generated using Node.js `crypto.randomBytes(32).toString('hex')` (256 bits of entropy).
- **One-Way Hashing**: The database column `carts.cart_token` stores only `SHA-256(rawToken)`. Plaintext tokens are never stored in the database.
- **Transport**:
  - Web: `Set-Cookie: wynkie_guest_cart=<token>; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000` (plus `Secure` in production).
  - Mobile / API: Header `X-Guest-Cart-Token: <token>`.
- **Expiry Rules**:
  - Inactive if `now() - last_activity_at > 7 days`.
  - Absolute expired if `now() - created_at > 30 days`.
  - Expired guest carts transition to `ABANDONED` and a fresh token is returned.

### 3. Server-Authoritative Checkout & Order Decomposition
- **Quote Calculation**:
  - Grouping items by `(vendor_id, branch_id)`.
  - PostGIS Ellipsoidal Distance check: Evaluates customer coordinates against branch delivery radius using `ST_DWithin` and `ST_Distance`.
- **Atomic 5-Minute Reservation**:
  - Executes inside an interactive PostgreSQL transaction with row-level locks on `inventory_balances`.
  - If any item in the checkout has insufficient available stock, the entire checkout transaction aborts with HTTP 409 `INSUFFICIENT_STOCK`.
- **Decomposition**:
  - Creates 1 parent `CustomerOrder` (representing the customer's total charge, delivery fee, and destination address snapshot).
  - Creates $N$ child `VendorOrder` suborders for each `(vendor_id, branch_id)` combination with independent fulfillment status (`PENDING_ACCEPTANCE`), vendor commission (10% standard), and net vendor payout calculation.

### 4. Minor-Unit (Paise) Delivery Fee Allocation
To prevent rounding leakage where split vendor orders fail to sum to the parent order total, delivery fees are converted to integer paise:
$$\text{basePaisePerVendor} = \lfloor \text{totalDeliveryPaise} / N \rfloor$$
$$\text{remainderPaise} = \text{totalDeliveryPaise} \pmod N$$
The remainder paise are distributed 1 paisa at a time across the first suborders.
$$\sum_{i=1}^N \text{vendorOrder.deliveryFeeAmount} \equiv \text{customerOrder.deliveryFeeAmount}$$

### 5. Webhook Idempotency & Expired Reservation Reconciliation
- **Webhook Deduplication**: Webhooks are recorded in `webhook_events` with unique constraint `(gateway_provider, event_id)`. Duplicate webhook requests return `ALREADY_PROCESSED` immediately.
- **Expired Hold Reconciliation**:
  When a payment capture event arrives:
  1. The payment service checks whether any associated `stock_reservations` have expired (`now() > expiresAt` or status outside `PENDING`/`ACTIVE`).
  2. If expired, physical stock was already released to the public pool and may have been purchased by another customer.
  3. Rather than dropping or corrupting the payment, the intent transitions to `SUCCEEDED`, but the master order is marked `EXPIRED_RESERVATION_REFUND_PENDING` with payment status `REFUND_PENDING`, and an automated refund record is queued in `refunds`.

### 6. Double-Entry Marketplace Ledger
Captured payments trigger balanced double-entry postings in `vendor_ledger_entries`:
- Debit: `ASSET_GATEWAY_CLEARING` (gross order total)
- Credit: `LIABILITY_VENDOR_PAYABLE` (net vendor payout: subtotal $-$ commission $+$ tax)
- Credit: `REVENUE_PLATFORM_COMMISSION` (platform commission amount)
- Credit: `LIABILITY_DELIVERY_PAYABLE` (delivery fee allocated to logistics liability)
Zero mathematical discrepancy is permitted; total debits must equal total credits.

### 7. Digital Pay on Delivery (Option B: Dynamic UPI QR at Doorstep) — Founder Decision Implemented
Following founder review, **Option B (Dynamic UPI QR at Doorstep)** is approved and fully implemented:

1. **100% Digital UPI Doorstep Collection**: Cash collection is strictly prohibited across the platform. Digital POD is strictly digital collection via UPI at the actual delivery doorstep.
2. **Suborder-Level Dynamic Single-Use QR**: Because delivery jobs, dispatch times, and arrival windows across vendor branches are independent, a unique, fixed-amount, single-use dynamic QR (`DoorstepPodQr`) is generated for each specific vendor suborder.
3. **Exact Mapping & NPCI UPI Standards**: Each dynamic QR is mapped to its exact `vendor_order_id`, `customer_order_id`, `payment_intent_id`, and `amount` with NPCI URI format (`upi://pay?pa=...&pn=...&am=...&cu=INR&tr=...&tn=...`).
4. **Authoritative Webhook / Server Verification Only**: Payment is considered successful only after the gateway provider's authenticated webhook (`qr_code.credited` / `payment.captured`) or direct server-to-server gateway status verification. Screenshots, frontend callbacks, and delivery-agent assertions are strictly rejected.
5. **Idempotent QR-Credit Processing**: Webhooks are ingested into `webhook_events` with unique constraint `(gateway_provider, event_id)` and processed idempotently.
6. **Safe QR Invalidation & Replacement**: Active QR codes carry a 15-minute doorstep TTL. If expired or unpaid, the service verifies the previous payment state with the gateway and closes/invalidates the previous QR before issuing a replacement.
7. **Partial Payment Across Suborders**: Parent orders support partial collection. When Suborder 1 is collected, parent `CustomerOrder.paymentStatus` transitions to `PARTIALLY_PAID`. The parent order remains partially unpaid until all payable suborders are settled (whereupon it transitions to `PAID` and `orderStatus = 'COMPLETED'`).
8. **Explicit Fulfillment State**: Digital POD orders proceed through preparation and transit under explicit `orderStatus = 'CONFIRMED_PENDING_POD_PAYMENT'` and `paymentStatus = 'COLLECTION_DUE'`. Unpaid orders are never marked `PAID`.
9. **No Premature Payouts or Ledger Postings**: Double-entry financial journal postings and vendor payout liabilities are created strictly upon verified collection for that specific suborder.
10. **Persistent Stock Allocations (Inventory Policy)**:
    - The 5-minute checkout reservation policy applies strictly to temporary checkout locks.
    - Upon Digital POD order commitment, reservations transition from `PENDING` to `ORDER_COMMITTED`.
    - The 5-minute background reaper worker (`reservationReaper.js`) strictly queries `reservation_status = 'PENDING'` and will **never** release `ORDER_COMMITTED` stock allocations.
    - Committed allocations are released only through valid doorstep fulfillment (`CONSUMED`), order cancellation, vendor rejection, or approved exception transitions (`RELEASED_CANCELLED`).

---

## Provider Verification Blocker Audit

An exhaustive audit of Indian payment gateway provider adapters was conducted regarding the Digital POD doorstep dynamic QR channel:

1. **Razorpay**:
   - *Dynamic UPI QR API* (`/v1/payments/qr_codes`): Fully available for creating single-use, closed (fixed-amount) dynamic UPI QR codes with custom notes (`vendor_order_id`), customer ID, and `close_by` timestamp.
   - *Webhooks*: `qr_code.credited` and `payment.captured` deliver the required payload and transaction ID.
   - **Marketplace / Route Blocker**: Razorpay Route natively supports split transfers on standard online checkouts (Cards, Netbanking, UPI intent/collect). However, for Dynamic UPI QRs (`qr_codes`), automated split transfers at the QR generation API level are restricted or require dedicated Razorpay Route Marketplace / Escrow agreements. Platforms are prohibited under RBI PA guidelines from manually pooling funds into a current account for offline seller payout.
2. **Cashfree**:
   - *AutoCollect / Dynamic QR*: Supports dynamic UPI QR creation with webhook reconciliation. Split settlement requires pre-configured vendor split parameters under Easy Split.
3. **Production Blocker & Recommendation**:
   - The WYNKIE backend architecture is completely **provider-neutral**: `PaymentRepository` and `PaymentService` handle dynamic QR creation, webhook ingestion, suborder decomposition, and ledger posting independently of the downstream gateway.
   - **Production Prerequisite**: Before initiating live doorstep QR transactions, the business must execute the formal **Marketplace / Route Split Addendum** with the chosen provider (Razorpay or Cashfree) confirming that QR-credited payments support automated marketplace split transfers to vendor nodal accounts.

---

## Verification Evidence
1. **Schema Validation & Remote Migrations**:
   - `20261103020000_part6_carts_checkout_and_orders`: Applied and verified on live Supabase PostgreSQL.
   - `20261103030000_part6_digital_pod_dynamic_qr`: Applied and verified on live Supabase PostgreSQL (Table `doorstep_pod_qrs`, `payment_status` on `vendor_orders`, `vendor_order_id` on `payment_intents`).
2. **Concurrency Stress Test**: 100 concurrent requests competing for 10 units in `tests/part6-carts-checkout-orders.test.js` verified zero overselling (exactly 10 succeeded, 90 failed).
3. **Digital POD Suite**: 7 comprehensive test scenarios in `tests/part6-carts-checkout-orders.test.js` verified:
   - Persistent `ORDER_COMMITTED` allocation immunity from 5-minute reaper sweeps.
   - Unique, single-use, fixed-amount dynamic QR per suborder.
   - Safe invalidation of previous QR codes before replacement.
   - Rejection of agent assertions / screenshot claims without gateway verification.
   - Webhook idempotency and balanced suborder ledger postings upon capture.
   - Partial payment state machine (`PARTIALLY_PAID` $\rightarrow$ `PAID`).
   - Stock release upon suborder rejection or customer cancellation.
4. **Full Regression Suite**: 193 unit and integration tests passing across all 15 test suites with 100% green execution.

