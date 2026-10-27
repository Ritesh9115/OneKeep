# ADR 0010: Part 2 Critical Remediation — Financial Integrity, Refund Accounting & Concurrency

## Status
Accepted (Remediation Complete)

## Context
Following the implementation of Part 2 (Checkout, Orders, Payments, Financial Ledger, Fulfilment, Returns), an independent audit identified critical financial and data integrity vulnerabilities:
1. Client-supplied payment amounts and currencies were trusted by the intent creation endpoint, allowing price tampering.
2. Webhook processing depended on client/gateway-supplied internal `reservationIds`, which real payment gateways never provide.
3. If stock reservations expired before a late payment captured at the gateway, the system threw an unhandled error, leaving customer funds captured without fulfillment or automated refund.
4. Refund double-entry accounting did not separate delivery fee liabilities from merchandise, debiting vendor payables for delivery fees and leaving `LIABILITY_DELIVERY_PAYABLE` unreversed.
5. Refund idempotency keys in cancellation workflows appended `Date.now()`, defeating retry deduplication.
6. Grocery substitutions accepted unverified client booleans (`isSameBrand`, `isSameSpecification`) and prices instead of deriving them from the persisted catalog.
7. Delivery tasks lacked state transition protection against out-of-order tracking events regressing `DELIVERED` status.
8. Multi-vendor checkout delivery fee splits suffered from floating-point/repeating decimal allocation discrepancies.
9. Historical order items were configured with cascade deletion on orders.

## Decisions

### 1. Payment Amount Integrity & Currency Derivation (DEC-10)
- The payment amount and currency are derived strictly from the server-persisted `CustomerOrder`.
- Any client-submitted amount or currency that conflicts with `CustomerOrder.totalAmount` or `CustomerOrder.currency` is rejected with `PAYMENT_AMOUNT_MISMATCH` or `PAYMENT_CURRENCY_MISMATCH`.
- Gateway webhook payloads are validated against the expected intent amount and currency before transitioning orders to `PAID` or posting ledger entries.

### 2. Separation of Merchandise and Delivery Liabilities in Refund Accounting (DEC-11)
- The refund double-entry ledger separates merchandise refunds from delivery fee refunds:
  - **Merchandise Refund**: Debits `LIABILITY_VENDOR_PAYABLE` for vendor net deduction and `EXPENSE_COMMISSION_CLAWBACK` for platform commission clawback.
  - **Delivery Fee Refund**: Debits `LIABILITY_DELIVERY_PAYABLE` directly, ensuring vendor earnings are never penalized for delivery fee returns.
  - **Gateway Disbursement**: Credits `ASSET_GATEWAY_CLEARING` for the total refund amount.
- Balanced double-entry equation: $\sum \text{Debits} \equiv \sum \text{Credits}$ is enforced for full cancellation, merchandise-only, delivery-only, and partial refunds.

### 3. Database Reservation Lookup & Late-Payment Expiry Recovery (DEC-12)
- Webhooks resolve stock reservations from the persisted order relationship (`CustomerOrder.checkoutSessionId -> StockReservation.checkoutSessionId`), eliminating dependence on external provider payloads.
- If a captured payment webhook arrives after stock reservations have expired (`RELEASED_EXPIRED`), the system executes an idempotent recovery workflow:
  1. Marks `PaymentIntent` as `SUCCEEDED`.
  2. Sets `CustomerOrder.orderStatus = 'EXPIRED_RESERVATION_REFUND_PENDING'` and `paymentStatus = 'REFUND_PENDING'`.
  3. Cancels child vendor orders to prevent fulfillment without valid stock.
  4. Enqueues an automated full refund with stable idempotency key `expired_reservation_refund_{vendorOrderId}`.
  5. Acknowledges webhook processing to the gateway without crash loops or orphaned funds.

### 4. Stable Idempotency and Concurrent Refund Protection (DEC-13)
- Dynamic timestamps (`Date.now()`) are strictly forbidden in idempotency keys. Cancellation refunds use deterministic keys: `cancel_refund_{vendorOrderId}`.
- Concurrency protection is enforced via `SELECT ... FOR UPDATE` row-level locks on `vendor_orders` inside the refund transaction, preventing concurrent requests from exceeding the captured refundable balance.

### 5. Catalog-Derived Grocery Substitutions & Price Adjustments (DEC-14)
- Equivalence checks (brand, quantity units, specifications) and unit prices are derived strictly from persisted `ListingVariant`, `VendorListing`, and `CatalogProduct` catalog records.
- When a customer accepts a lower-priced substitution variant, an automated partial refund for the price difference $(P_{\text{orig}} - P_{\text{prop}}) \times Q$ is enqueued idempotently.
- When a customer rejects a proposed substitution, the item is marked `CANCELLED` and an automated refund for the full item amount is enqueued.

### 6. Delivery State Transition Invariance & Deduplication (DEC-15)
- Terminal states (`DELIVERED`, `CANCELLED`) are protected against status regression. Delayed out-of-order provider tracking events (e.g. `IN_TRANSIT`) are appended to `delivery_tracking_events` for audit history but do not overwrite terminal task status.
- Provider event deduplication is enforced by a composite unique constraint `@@unique([deliveryTaskId, providerEventId])`.

### 7. Integer Minor Unit Delivery Fee Apportionment (DEC-16)
- Delivery fee allocation across $N$ vendors in a multi-vendor checkout is computed in integer minor units (paise/cents):
  $$\text{basePaise} = \lfloor \text{totalPaise} / N \rfloor, \quad \text{remainderPaise} = \text{totalPaise} \pmod N$$
- The remainder paise are distributed to the first vendor(s), guaranteeing that $\sum \text{vendorDeliveryFee} \equiv \text{orderDeliveryFee}$ exactly down to the penny.

### 8. Restrictive Deletion of Order History (DEC-17)
- `OrderItem` relation to `VendorOrder` is updated from `onDelete: Cascade` to `onDelete: Restrict` in `schema.prisma` and database migrations to preserve immutable historical purchase records.

## Consequences & Safety Invariants
- All 56 automated tests pass across 16 test suites.
- Financial balance invariants and ledger immutability are guaranteed.
- Production and remote databases were not touched.
