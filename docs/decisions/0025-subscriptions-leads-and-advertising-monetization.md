# 0025. Subscriptions, Verified Leads & Advertising Monetization (Part 11 / MOD-11)

Date: 2026-11-04  
Status: Accepted  
Context: WYNKIE Part 11 Subscriptions, Verified Leads & Advertising Monetization (MOD-11)

---

## 1. Context & Business Need

Following Part 10 (Service Appointments & Equipment Rentals), WYNKIE implements Part 11 of the 13-part backend roadmap: **MOD-11 — Subscriptions, Leads & Monetization**.

Part 11 introduces platform revenue streams and vendor enablement models across three specialized subdomains:
1. **Vendor Subscriptions & Entitlements**: Tiered SaaS subscription plans (`subscription_plans`, `vendor_subscriptions`) that unlock platform features, adjust listing/branch caps, and provide commission discount rates.
2. **Verified Customer Leads**: High-intent direct inquiry generation (`verified_leads`, `lead_charge_events`) for high-ticket services and custom orders with statutory privacy consent, pipeline stage tracking, and single-charge monetization.
3. **Advertising & Sponsored Placements**: Self-serve advertising campaigns (`ad_campaigns`, `ad_spend_ledger`) for sponsored listings, category banners, and featured branches with concurrency-safe budget pacing, Media Rating Council (MRC) viewability qualification, and frequency capping.

---

## 2. Decision Log & Architectural Invariants

### Decision 1: Vendor Subscription Entitlements & Launch Free Promotion (DEC-11-01)
- **Launch Pricing Rule**: While standard monthly list prices are defined (e.g. Starter tier at ₹999.00/month), the platform launch phase mandates a 100% launch promotion discount, making the effective price ₹0.00.
- **Payment Gateway Bypass**: When effective subscription price is ₹0.00, external payment gateway APIs (Cashfree Recurring / Subscriptions) are **NOT** invoked. Subscriptions activate immediately in `ACTIVE` status without dummy transactions.
- **Entitlement Enforcement**: Vendor capabilities are dynamically checked against active subscription limits:
  - `maxListings`: Maximum active catalogue listings permitted.
  - `maxBranches`: Maximum operational physical branches permitted.
  - `commissionDiscountRate`: Subtracted from standard category commission upon order settlement.
- **Graceful Downgrade & Upgrade**: Subscribing to a new plan automatically expires the previous subscription record, recording start and end timestamps in PostgreSQL `timestamptz(6)`.

### Decision 2: Verified Leads & Explicit Statutory Consent (DEC-11-02)
- **Mandatory Customer Consent**: In compliance with DPDP statutory privacy rules, inquiry transmission strictly requires explicit, recorded customer consent (`consentGiven: true`). Inquiries without affirmative consent are rejected with HTTP 400.
- **Sequential Lead Numbering**: Leads receive immutable sequential identifiers in the format `LED-YYYYMMDD-XXXX`.
- **Tenant & Branch Alignment**: If a lead references an optional branch or service offering, database validation verifies that both entities belong to the targeted `vendor_id`, strictly preventing cross-tenant routing.

### Decision 3: Lead Single-Charge Idempotency & Balanced Ledger Accounting (DEC-11-03)
- **1-to-1 Single-Charge Invariant**: A verified lead may only be billed to a vendor once. This is enforced structurally via PostgreSQL unique constraint `uq_lce_lead_id` (`UNIQUE ("lead_id")` on `lead_charge_events`).
- **Idempotent Replay**: Repetitive or concurrent charge requests targeting an already charged lead safely return the existing `lead_charge_events` record with `isIdempotentReplay: true` rather than double-debiting.
- **Spam Protection**: Leads marked with disposition status `SPAM` are strictly ineligible for billing.
- **Double-Entry Financial Integration**: Lead monetization posts a balanced double-entry transaction to `vendor_ledger_entries`:
  - **DEBIT**: `account_type = 'VENDOR_PAYABLE'` (reduces platform liability to vendor).
  - **CREDIT**: `account_type = 'PLATFORM_REVENUE'` (recognizes platform lead generation income).
  - `total_debits == total_credits` invariant strictly preserved.

### Decision 4: Advertising Campaigns & Strict Budget Capping (DEC-11-04)
- **Budget Pacing Invariants**:
  - `daily_budget > 0.00`
  - `total_budget >= daily_budget`
  - `spent_amount <= total_budget`
  - `end_date >= start_date`
  - Enforced via database check constraint `chk_ac_budgets_and_dates`.
- **Concurrency-Safe Budget Protection**: Under parallel traffic spikes, ad spend deductions are executed inside serializable transactions with row-level locks on `ad_campaigns`. If incoming spend would breach `total_budget` or `daily_budget`, the spend is safely rejected.
- **Automatic Budget Exhaustion**: When `spent_amount` reaches `total_budget`, the campaign automatically transitions to `BUDGET_EXHAUSTED` status, stopping ad serving across search and category feeds.
- **Budget Protection on Edits**: Vendors cannot decrease `total_budget` below the amount already spent (`spent_amount`).

### Decision 5: MRC Viewability Qualification & Frequency Capping (DEC-11-05)
- **MRC Standard Viewability**: Ad impressions are only billable if they meet Media Rating Council industry standards:
  - **Display Impressions**: At least 50% of the ad creative's pixels must be visible in the user's viewport for at least 1 continuous second.
  - **Video Impressions**: At least 50% pixels visible for at least 2 continuous seconds.
  - Sub-threshold impressions (e.g. quick scroll past) are recorded as unbillable events (`qualified: false`, reason: `VIEWABILITY_THRESHOLD_NOT_MET`).
- **Frequency Capping**: Maximum 3 impressions per unique user per 24 hours per campaign are billable. Subsequent impressions return `FREQUENCY_CAP_EXCEEDED` and incur ₹0 charge.
- **Daily Spend Aggregation**: To prevent micro-transaction fragmentation, daily metrics are aggregated into `ad_spend_ledger` keyed on `(campaign_id, event_date)` using PostgreSQL `UNIQUE ("campaign_id", "event_date")`.

### Decision 6: Financial Precision & Multi-Tenancy (DEC-11-06)
- **Precision Standard**: All monetary values (`price`, `daily_budget`, `total_budget`, `spent_amount`, `charge_amount`, `spend_amount`) use `Decimal(12, 2)` / `numeric(12, 2)`. Commission discounts use `Decimal(5, 4)`. Floating point `Number` operations are strictly forbidden.
- **RLS & Scoping**: Vendor access is strictly filtered by `vendor_id` and permitted branch scopes.

---

## 3. Physical Database Tables Reused & Managed

| Domain | Table Name | Key Constraints | Primary Purpose |
| :--- | :--- | :--- | :--- |
| **Domain 19** | `subscription_plans` | `uq_subscription_plans_code`, `chk_sp_interval`, `chk_sp_price_and_discount` | Master catalog of subscription plans and entitlements |
| **Domain 19** | `vendor_subscriptions` | `uq_vs_external_id`, `chk_vs_status`, `fk_vs_vendor`, `fk_vs_plan` | Vendor subscription lifecycle and period timestamps |
| **Domain 20** | `verified_leads` | `uq_verified_leads_number`, `chk_vlead_status`, `fk_vlead_vendor` | Customer inquiry records with explicit consent |
| **Domain 20** | `lead_charge_events` | `uq_lce_lead_id`, `chk_lce_status`, `chk_lce_charge_amount` | Immutable 1-to-1 lead monetization charge events |
| **Domain 21** | `ad_campaigns` | `uq_ad_campaigns_number`, `chk_ac_budgets_and_dates`, `chk_ac_type` | Self-serve vendor advertising campaigns |
| **Domain 21** | `ad_spend_ledger` | `uq_asl_campaign_date`, `chk_asl_metrics_and_spend` | Aggregated daily ad impressions, clicks, and spend |

---

## 4. API Endpoints Summary (12 Operations)

| API ID | Method | Endpoint | Description |
| :--- | :--- | :--- | :--- |
| **API-SUB-01** | `GET` | `/api/v1/subscriptions/plans` | List available subscription plans and entitlements |
| **API-SUB-02** | `GET` | `/api/v1/subscriptions/plans/:id` | Get subscription plan details |
| **API-SUB-03** | `POST` | `/api/v1/subscriptions/vendor-subscriptions` | Subscribe vendor to plan (Launch ₹0 promotion) |
| **API-SUB-04** | `PATCH` | `/api/v1/subscriptions/vendor-subscriptions/:id` | Update subscription auto-renew or cancel |
| **API-LED-01** | `POST` | `/api/v1/leads` | Customer submits verified inquiry with consent |
| **API-LED-02** | `GET` | `/api/v1/leads` | Vendor queries received inquiries with tenant isolation |
| **API-LED-03** | `PATCH` | `/api/v1/leads/:id/status` | Update lead sales pipeline disposition |
| **API-LED-04** | `POST` | `/api/v1/leads/:id/charge` | Charge vendor for qualified lead (1-to-1 idempotency) |
| **API-ADV-01** | `POST` | `/api/v1/advertising/campaigns` | Create sponsored listing / banner campaign |
| **API-ADV-02** | `GET` | `/api/v1/advertising/campaigns` | List campaigns with spend and performance metrics |
| **API-ADV-03** | `PATCH` | `/api/v1/advertising/campaigns/:id` | Manage campaign status, flight dates, and budget |
| **API-ADV-04** | `POST` | `/api/v1/advertising/campaigns/:id/spend` | Record qualified ad spend event (MRC viewability) |

