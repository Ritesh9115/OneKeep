# ADR 0009: Part 2 — Orders, Payments, Financial Ledger & Fulfilment Architecture

## Status
Accepted

## Context
Part 2 of ONE KEEP introduces the core commercial, financial, and fulfilment capabilities of the platform:
1. Multi-vendor checkout sessions and order decomposition.
2. Payment intent lifecycle, provider webhooks, and concurrency races.
3. Concurrency-safe inventory reservation consumption and auto-release.
4. Balanced double-entry financial accounting for vendor payables, commissions, and refunds.
5. Returns, cancellations, and policy snapshots.
6. Grocery substitutions adhering to Rule DEC-08.
7. Third-party logistics (3PL) delivery tasks and tracking event deduplication.

## Decisions

### 1. Multi-Vendor Order Decomposition
- A single customer checkout session (`checkout_sessions`) decomposes into:
  - 1 master customer order (`customer_orders`), which tracks overall payment status, customer snapshot, and total billed amount.
  - N independent vendor sub-orders (`vendor_orders`), partitioned by `(vendor_id, branch_id)`.
- Line items (`order_items`) link to their respective vendor sub-orders with immutable snapshots of purchase-time titles, SKUs, and unit prices.
- Each vendor sub-order tracks its own fulfillment lifecycle (`PENDING_ACCEPTANCE`, `ACCEPTED`, `PREPARING`, `READY_FOR_PICKUP`, `IN_TRANSIT`, `DELIVERED`, `REJECTED`, `CANCELLED`).
- Policy rules (return window days, cancellation window minutes) are frozen at purchase time into `order_policy_snapshots`.

### 2. Double-Entry Financial Ledger
- To prevent financial discrepancy and ensure auditability, ONE KEEP strictly forbids treating mutable vendor balances as the sole source of truth.
- Every financial event (order payment, refund, payout) produces balanced journal entries in `vendor_ledger_entries` grouped by `journal_batch_id`.
- Mathematical invariant:
  $$\sum \text{Debits} \equiv \sum \text{Credits} \quad \text{within the exact same currency}$$
- **Order Payment Equation**:
  - Debit: `ASSET_GATEWAY_CLEARING` (gross customer charge)
  - Credit: `LIABILITY_VENDOR_PAYABLE` (net vendor earnings = subtotal - commission + tax)
  - Credit: `REVENUE_PLATFORM_COMMISSION` (platform commission, e.g. 10%)
  - Credit: `LIABILITY_DELIVERY_PAYABLE` (delivery fee owed to 3PL partner)
- **Refund Deduction Equation**:
  - Debit: `LIABILITY_VENDOR_PAYABLE` (net deduction from vendor)
  - Debit: `EXPENSE_COMMISSION_CLAWBACK` (platform returns its commission share)
  - Credit: `ASSET_GATEWAY_CLEARING` (amount disbursed to customer via gateway)
- Vendor payable balances are computed dynamically as:
  $$\text{Net Payable} = \sum \text{Credits}(\text{LIABILITY\_VENDOR\_PAYABLE}) - \sum \text{Debits}(\text{LIABILITY\_VENDOR\_PAYABLE})$$

### 3. Payment Processing & Reservation Expiry Race Protection
- Gateways post webhooks asynchronously. All incoming webhook events are recorded in `webhook_events` with unique constraint `(gateway_provider, event_id)` to ensure strict idempotency.
- **Race Condition Prevention**: When `payment_intent.succeeded` arrives, the system verifies that associated `stock_reservations` are still in `ACTIVE` state before calling `consumeReservation`. If a reservation expired before payment arrival (`RELEASED_EXPIRED`), stock consumption is rejected, preventing overselling.
- When payment fails (`payment_intent.failed`), held reservations are cancelled immediately via `cancelReservation`, releasing reserved stock for other shoppers.

### 4. Grocery Substitution Invariants (DEC-08)
- Substitutions are logged in `grocery_substitutions`.
- **Auto-Approval**: Automatic replacement occurs ONLY when:
  $$\text{isSameBrand} \land \text{isSameSpecification} \land (\text{proposedUnitPrice} \le \text{originalUnitPrice})$$
- **Customer Approval**: Any change in brand, specification, or increase in price defaults to `PENDING_APPROVAL`, requiring explicit in-app customer decision before dispatch.

### 5. Third-Party Fulfilment (3PL) Decoupling
- Delivery tasks (`delivery_tasks`) and shipments (`shipments`) are separated from core order records to allow swapping 3PL logistics providers (Dunzo, Shadowfax, etc.) without altering order schemas.
- Provider tracking event webhooks are deduplicated via `(delivery_task_id, provider_event_id)`.

## Consequences & Verification
- High financial accuracy and zero risk of silent ledger drift.
- Atomic stock safety: no phantom overselling during payment webhook latency.
- Verified via automated Node.js test suites across 37 comprehensive test cases. Live database validation pending disposable PostgreSQL/PostGIS instance.
