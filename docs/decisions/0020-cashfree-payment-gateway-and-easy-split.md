# 0020. Cashfree Payment Gateway & Easy Split Integration

Date: 2026-11-03  
Status: Accepted  
Context: WYNKIE Part 6.1 Payment Infrastructure & Multi-Vendor Marketplace Settlement  

---

## 1. Context & Business Need

WYNKIE is a multi-vendor local marketplace operating with:
1. Multi-vendor cart checkout with server-authoritative suborder decomposition.
2. Doorstep Digital Pay on Delivery (Digital POD) via single-use dynamic UPI QR codes.
3. Automated marketplace split settlement and merchant payouts with platform commission retention.

Part 6 established a provider-neutral payment architecture (`PaymentIntent`, `PaymentAllocation`, `WebhookEvent`, `DoorstepPodQr`, and double-entry financial ledger). Part 6.1 implements **Cashfree Payments** as the primary Indian payment gateway provider for both standard online prepaid checkout, doorstep dynamic UPI QR generation, and Easy Split multi-vendor payouts.

---

## 2. Decision Log & Invariants

### Decision 1: Dedicated Provider Adapter Architecture
- Implemented `CashfreeAdapter` adhering to `PaymentProvider` interface in `src/infrastructure/payments/`.
- Target API version: `2023-08-01` (Cashfree's standard stable API version with string IDs).
- The rest of WYNKIE core business logic, order state machines, and double-entry ledger remain strictly provider-neutral.

### Decision 2: Currency & Integer Unit Invariant
- Internal checkout and pricing calculations strictly use integer minor units (paise).
- Conversion to Cashfree API contracts uses decimal INR with 2 decimal places (`(amountPaise / 100).toFixed(2)`).
- Webhook verification handles both minor units and major decimal units gracefully.

### Decision 3: Authenticated S2S Webhook Invariants
- Frontend SDK and client redirects are never accepted as proof of payment.
- Cashfree webhooks must be verified using HMAC-SHA256 Base64:
  `expected = Base64(HMAC-SHA256(timestamp + rawBody, CASHFREE_SECRET_KEY))`
- Verification requires constant-time string equality check (`crypto.timingSafeEqual`).
- Strict 5-minute replay attack defense (`Math.abs(Date.now() - timestampMs) <= 300000`).
- Persistent deduplication via PostgreSQL unique index on `(gateway_provider, event_id)` guarantees idempotency under network retries.

### Decision 4: Digital POD Dynamic QR Device-to-Customer Flow
- Dynamic UPI QR is generated via Cashfree PG S2S flow:
  1. `POST /orders` (creates order session with suborder amount)
  2. `POST /orders/sessions` with `payment_method: { upi: { channel: "qrcode" } }`
- Returns `data.payload` (NPCI UPI URI string) and `data.url` (PNG QR image).
- Enables the delivery agent's handheld app to display either the QR image or render the raw URI on-screen for customer UPI app scanning.
- Static printable Auto Collect QRs are strictly prohibited as substitutes for transaction-specific dynamic order QRs.

### Decision 5: Easy Split Marketplace Settlement Rules
- Vendors onboarded to Cashfree Easy Split map deterministically: `wynkie_v_${vendorId.replace(/-/g, '')}`.
- Branch-level suborders remain separate accounting entities even if branches share legal vendor ownership.
- Split After Payment is triggered only after order payment capture confirmation.
- Deferred Settlement Invariant: Vendor payouts remain in `UNSETTLED` status until delivery confirmation and expiration of the customer return eligibility window.
- Refunds with vendor apportioning (`POST /orders/{order_id}/refunds` with `split` array) debit the merchant's payable balance and maintain equilibrium in the double-entry financial ledger.

### Decision 6: QR + Easy Split Compatibility Protocol
- While Cashfree ties dynamic QR sessions to underlying `order_id` in the PG system allowing `splitAfterPayment`, marketplace split settlement on UPI QR channels requires specific provider nodal account permissions under RBI guidelines.
- In sandbox and pre-production, this flow is verified via simulated contract execution and marked `PROVIDER_CONFIRMATION_PENDING` until written confirmation is obtained from Cashfree support.

---

## 3. Database Schema Changes

Applied migration `20261103040000_part6_1_cashfree_easy_split`:
- `vendors`: Added `cashfree_vendor_id VARCHAR(100) UNIQUE`, `cashfree_status VARCHAR(30) DEFAULT 'NOT_ONBOARDED'`.
- `payment_intents`: Added `cashfree_order_id VARCHAR(100)`, `cashfree_payment_id VARCHAR(100)`, `cashfree_payment_session_id VARCHAR(255)`.
- `payment_allocations`: Added `split_status VARCHAR(30) DEFAULT 'PENDING'`, `cashfree_split_id VARCHAR(100)`, `settlement_status VARCHAR(30) DEFAULT 'UNSETTLED'`, `settled_at TIMESTAMPTZ(6)`.
- `refunds`: Added `cashfree_refund_id VARCHAR(100)`.
- `doorstep_pod_qrs`: Added `cashfree_order_id VARCHAR(100)`.

---

## 4. Consequences & Operational Rules

1. **Sandbox-First Safe Operation**:
   All tests run in sandbox simulation mode without network flakiness or live money movement.
2. **Double-Entry Financial Equilibrium**:
   Every payment capture, refund, or settlement adjustment produces an immutable balanced entry in `vendor_ledger_entries`.
3. **No Direct Ordinary Bank Payouts**:
   Seller funds are never transferred through ordinary WYNKIE bank accounts; all transfers are routed through Cashfree nodal accounts via Easy Split.

