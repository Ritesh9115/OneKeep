# WYNKIE — Master Context & Project Handoff

**Purpose:** This is the single-file handoff for continuing the WYNKIE / ONE KEEP marketplace work in a fresh ChatGPT conversation. Upload this file as the first message and ask the assistant to read it fully before proposing or implementing anything.

**Context snapshot:** 3 November 2026 (Asia/Kolkata)

**Important scope instruction:** This handoff deliberately does not specify or select a named payment gateway/provider. Do not infer one, add one, or prepare provider-specific integration until the founder explicitly asks. Existing provider-neutral payment/order abstractions and Part 6 payment state logic remain relevant.

---

## 0. Instructions for the next assistant

1. Read this entire file, including the appendices. Do not ask the user to repeat facts already recorded here.
2. Be direct and candid. The user prefers honest pushback, practical advice and evidence-backed recommendations over agreement or motivational fluff. Hinglish in Latin script is comfortable; technical prompts may be in English.
3. Distinguish **implemented**, **reported implemented**, **locally tested**, **live database tested**, **live provider tested**, **pending credentials**, **pending dashboard/DNS setup**, and **pending founder decision**. Never call a report independently verified unless repository/log evidence was actually inspected.
4. Do not invent the original scopes/titles for Parts 7–13. The current confirmed implementation sequence is Parts 1–6; Part 7 scope has not been recovered/confirmed.
5. Preserve completed Parts 1–6. Inspect the real repository, `prisma/schema.prisma`, migrations, routes, services, ADRs and tests before changing anything. Reuse existing components; do not create duplicate tables, services, middleware or APIs without evidence that they are needed.
6. Never run destructive database reset/drop commands. Do not delete the old Supabase project until the fresh project is fully tested and explicitly approved for retirement.
7. Never ask the user to paste actual secrets into chat. Never print `.env` values or provider secrets in logs, reports, screenshots, or documentation.
8. Keep `.env` private and local. Update `.env.example` incrementally with variable names and safe placeholders only. Make sure `.env` is in `.gitignore`.
9. Do not deploy or change live production settings without explicit authorization.
10. For external/provider/legal facts that may have changed, verify current official documentation. Do not assume a provider feature, commercial eligibility, pricing, or contract capability from an API reference alone.
11. The user wants a single master context file. When meaningful project decisions or statuses change later, update this handoff rather than letting the next chat use stale information.

## 1. Product identity, naming and purpose

### 1.1 Product

WYNKIE is a local-commerce discovery and transaction platform for products, shops, services, rentals, bookings, grocery, delivery, local discovery, vendor operations, inventory/POS, community and AI-assisted search.

The earlier engineering/repository/database documents use **ONE KEEP** as a project/internal architecture name. The user has explicitly corrected customer-facing brand naming: **the customer-facing brand is WYNKIE, not ONE KEEP**. Use WYNKIE in customer-facing email templates, sender display names, notifications and product-facing copy. Do not blindly rename internal schema/table/package identifiers or historical ADRs; only change them when a real compatibility/product requirement is approved.

### 1.2 Product roles

- Consumers/customers.
- Vendors, with one vendor able to operate multiple branches/locations and potentially multiple business capabilities.
- Delivery partners/riders.
- Core Admin.
- District Admin.
- Customer Care.
- Other narrowly scoped internal roles such as finance/analyst/campaign manager where required.

A single internal user identity can act as a customer and, after approval, as a vendor. Being a user does not automatically grant vendor/admin privileges. Roles, vendor membership, branch scope, district scope and platform privileges are separate authorization concepts.

### 1.3 Main product capabilities

- Product, service and rental listings.
- Local shop/vendor discovery and map-based discovery.
- Category/subcategory management.
- Vendor onboarding, multiple branches, compliance and operations.
- Catalog ingestion and media management.
- Multi-vendor and multi-branch carts, checkout and orders.
- Inventory, transfers, POS/webhooks and reconciliation.
- Delivery jobs, rider assignments, tracking and fulfilment.
- Payment/refund/ledger/payout architecture (provider details intentionally not specified in this handoff).
- Bookings, appointments and rental reservations.
- Group shopping/shared carts and messaging.
- Reviews, favourites, notifications and customer support.
- AI query understanding, hybrid search, grocery-list extraction and catalog assistance.
- Coupons/promotions and a future Promotions & Ads Manager.

## 2. Communication and collaboration preferences

- The user prefers straightforward, honest feedback. Challenge unrealistic assumptions and explain risks instead of agreeing by default.
- Keep explanations understandable and step-by-step when the user is configuring dashboards, DNS, hosting or credentials.
- Do not overwhelm the user with unexplained technical jargon. Explain what each variable, mailbox, domain, secret, service or provider does.
- If only one key fact is missing, ask one direct question. Do not ask questions already answered in this handoff.
- For Antigravity implementation tasks, provide a complete, carefully scoped prompt that requires code inspection first, preservation of prior work, incremental `.env.example` updates, tests, exact result counts, documentation, and a final implementation report.
- Do not represent Antigravity's report as independently audited fact. It is an implementation claim until source code, logs or live tests are inspected.

## 3. Technology architecture and decisions

### 3.1 Current intended stack

| Layer | Selected direction | Notes |
|---|---|---|
| Frontend | React / React Native | React Native planned for app; website also part of platform direction. |
| Backend | Node.js + Express | Modular monolith API; worker/background processing as required. |
| Database | PostgreSQL on Supabase | Main transactional source of truth. |
| ORM/migrations | Prisma | Existing schema and migration history must be preserved. |
| Authentication | Supabase Auth | Server-side session/RBAC checks remain mandatory. |
| Geospatial | PostGIS | Location/radius/branch coverage. |
| Semantic search | pgvector | 1536-dimensional vector schema currently reported. |
| Lexical search | PostgreSQL FTS + trigram | Exact, structured and lexical retrieval. |
| Cache/rate limiting | Redis | Cache and ephemeral counters only; not authoritative financial/inventory data. |
| Media | Cloudinary | AWS S3 was not in use and has been removed per implementation report. |
| Email | Resend | Shared API key with multiple sender identities; Zoho receives incoming mail. |
| AI | Gemini primary; OpenAI optional | Live model/API compatibility must be checked before production. |
| Initial hosting direction | Render + Supabase | Backend has **not yet been deployed** as of the latest user statement. |

### 3.2 Database architecture principles

- PostgreSQL is the source of truth for users, authorization data, vendors, catalog, inventory, reservations, orders, payments, refunds, ledgers, bookings and audit records.
- Use a least-privilege runtime PostgreSQL role; do not use a database superuser as the regular API runtime role.
- Prisma runtime database credentials are distinct from Supabase API keys. `SUPABASE_URL` is not a PostgreSQL connection string. `DATABASE_URL` and possibly `DIRECT_URL`/pooler configuration must be inspected and configured correctly.
- RLS, database grants, tenant context, application authorization and audit trails must work together. Do not disable RLS merely to make a test pass.
- A service-role/secret API key is not a Prisma connection string and must never be sent to React or React Native.
- Money should use integer paise or exact decimal representations; do not use binary floating-point arithmetic for financial calculations.
- Use append-only ledgers and compensating entries instead of editing financial history.
- Inventory correctness must be enforced by PostgreSQL atomic operations and immutable movement history, not Redis locks/counters.

### 3.3 Initial database/product modeling direction

The original Database Blueprint and Complete ERD are included in the appendices. Main modeling decisions:

- A canonical `users` identity plus separate role assignments.
- A vendor profile can have multiple vendor locations/branches and capabilities.
- Shared listing/catalog model with subtype details and offers (sale, rental, appointment/service).
- Shopping orders and bookings are separate workflows.
- Customer-level parent order decomposes into independent vendor/branch fulfilment suborders.
- Payments, attempts, allocations, refunds, commissions, vendor ledger and payouts are separate linked financial concepts.
- Media metadata is stored in PostgreSQL; media bytes are stored by Cloudinary.
- Social/community, group shopping, ads, coupons and AI search are distinct modules that share identity/catalog/finance foundations.

## 4. Infrastructure migration status (fresh Supabase + Cloudinary + Resend + Redis + Gemini)

**Status:** Antigravity has reported implementation and tests. This is not an independent source-code audit. Do not rebuild it wholesale; inspect evidence and close gaps only.

### 4.1 Fresh Supabase PostgreSQL

Reported in the infrastructure migration summary:

- Extensions bootstrapped: `uuid-ossp`, `pgcrypto`, `postgis`, `vector` (1536 dimension), `pg_trgm`.
- Restricted PostgreSQL runtime role: `onekeep_app`.
- Session context helper functions:
  - `current_app_user_id()`
  - `current_app_vendor_id()`
  - `current_app_district_code()`
  - `current_app_is_system()`
- 15 version-controlled Prisma migrations deployed through Part 5, from `0_init` through `20261102200000_part5_inventory_transfers_and_pos`.
- Part 6 migration reported applied: `20261103020000_part6_carts_checkout_and_orders`.
- Live RLS suite reported: 33 PASS, 0 FAIL under restricted `onekeep_app` runtime role.
- Earlier RLS report showed isolation of vendors, branches, customers, district admins, privileged paths, pooled DB context, public catalog, cart/checkout and protected tables.

Required next verification:
- Confirm the exact currently applied migration list (Part 6 adds another migration after the Part 5 set).
- Verify actual project URL/region, DB connection strings, grants, RLS, extensions, policies and role flags without exposing secrets.
- Confirm the fresh project—not the old project—is what local `.env` points to.
- Do not delete/modify the old Supabase project until the new project is fully accepted.

### 4.2 Cloudinary / AWS removal

Reported implementation:

- All `@aws-sdk` references and AWS configuration purged from the media pipeline.
- Official Cloudinary Node.js SDK used via a `CloudinaryClient`.
- Signed direct-client upload intents integrated with `MediaRepository` and `MediaController`.
- Responsive WebP variants.
- SHA-256 deduplication while preserving cross-tenant privacy boundaries.
- Tenant-scoped deletion.
- Test suite `tests/cloudinary-media.test.js`: 8 PASS, 0 FAIL.

Required verification:
- Check that no active S3 upload, deletion, signed URL or delivery path remains.
- Check whether Cloudinary live credentials are configured; mocked tests are not live upload proof.
- Confirm allowed formats/resource types, size limits, magic-byte checking, vendor ownership and deletion checks.
- Keep `CLOUDINARY_API_SECRET` backend-only.

### 4.3 Resend — final WYNKIE sender structure

The intended sender structure is now:

| Address | Purpose | Mailbox requirement |
|---|---|---|
| `no-reply@wynkie.in` | OTP, signup verification, magic link, reauthentication and password recovery | No Zoho mailbox required; sender identity under verified domain. |
| `welcome@wynkie.in` | Welcome message only, after successful server-verified email confirmation | No Zoho mailbox required. |
| `updates@wynkie.in` | All account/security and marketplace notifications: password/email/phone changes, identity/MFA changes, order/payment/delivery/booking/rental/refund/vendor application updates | No Zoho mailbox required. |
| `support@wynkie.in` | Support correspondence; Reply-To is also `support@wynkie.in` | Existing Zoho mailbox remains active to receive replies. |
| `partners@wynkie.in` | Vendor onboarding, partnership and business enquiries | Zoho mailbox/alias arrangement; see below. |

Other previously created Zoho addresses: `founder@wynkie.in`, `admin@wynkie.in`, `socials@wynkie.in`.

The user showed a Zoho setup where `partners@wynkie.in` was the primary mailbox and `hello@wynkie.in` was added as an alias. In that arrangement, mail sent to either address lands in the same Partners inbox. It is not two separate inboxes. Do not delete or disable the alias without explicit instruction. The user originally had `hello@wynkie.in` and later changed the intended public purpose to vendor/partnership enquiries using `partners@`; existing alias behaviour should be verified in Zoho.

**Important distinctions:**
- A mailbox/inbox (Zoho) is where incoming email is received and read.
- A sender identity (Resend) is the `From` address used to send emails.
- `no-reply@`, `welcome@` and `updates@` do not need Zoho mailboxes if they only send outbound mail.
- One shared `RESEND_API_KEY` can be used by one server-side `EmailService` with an allowlist of the different sender identities.
- Do not let the frontend choose arbitrary `From` addresses.

Reported implementation from the final sender-separation report:
- Shared Resend instance and strict sender allowlist.
- `sendAuthenticationEmail`, `sendWelcomeEmail`, `sendAccountSecurityNotification`, `sendSupportEmail`, transactional marketplace methods.
- Supabase Send Email Auth Hook endpoints reported:
  - `POST /webhooks/supabase/auth-email`
  - `POST /api/v1/webhooks/supabase/auth-email`
- Standard Webhooks verification using `webhook-id`, `webhook-timestamp`, `webhook-signature`, raw-body preservation, constant-time verification and 5-minute replay window.
- 13 GoTrue/Auth action types reportedly routed.
- Secure email-change dual token mapping reportedly handled.
- Welcome email sent only after server-confirmed `email_confirmed_at`, backed by PostgreSQL outbox key `welcome_email:${user.id}`.
- PostgreSQL `webhook_events` idempotency added after an earlier in-memory-LRU-only gap was identified. Report claims unique `(gatewayProvider,eventId)` and safe metadata only; OTP/token values are omitted from audit payload.
- Production guardrail reportedly returns controlled 503 when Resend is unconfigured; no fake-success email in production.
- Marketplace notification methods reportedly exist for orders, payments, deliveries, bookings, rentals, refunds and vendor applications.

Environment variables for `.env.example` (names/shape only; no values):

```env
# Shared Resend key
RESEND_API_KEY=""
RESEND_OTP_FROM_EMAIL="Wynkie <no-reply@wynkie.in>"
RESEND_WELCOME_FROM_EMAIL="Wynkie <welcome@wynkie.in>"
RESEND_UPDATES_FROM_EMAIL="Wynkie Updates <updates@wynkie.in>"
RESEND_SUPPORT_FROM_EMAIL="Wynkie Support <support@wynkie.in>"
RESEND_SUPPORT_REPLY_TO="support@wynkie.in"
SEND_EMAIL_HOOK_SECRET=""
```

Manual setup still required:
- Add/verify the root domain `wynkie.in` in Resend, not each sender address and not only `updates.wynkie.in`.
- Create a single Resend API key scoped to the verified domain and sending access.
- Configure DNS records from the actual Resend Dashboard. Preserve Zoho MX records. Do not blindly overwrite existing SPF; merge only after inspecting actual SPF records/hostnames, and avoid duplicate SPF TXT records at the same hostname.
- DNS provider/registrar for `wynkie.in` has not been confirmed in the latest context.
- Supabase Send Email Hook cannot be activated until the backend is publicly deployed and its endpoint reachable. User explicitly said backend has not yet been hosted.
- Intended future hook URL after hosting and custom-domain setup: `https://api.wynkie.in/webhooks/supabase/auth-email`.
- Do not put a made-up `api.wynkie.in` URL into Supabase before the backend is deployed, DNS points to it and TLS works.
- Generate the `whsec_...` hook signing secret in Supabase Dashboard, then add it securely to backend environment as `SEND_EMAIL_HOOK_SECRET`; never paste it into chat.
- Keep Supabase Email Provider enabled. Configure hook only after endpoint, secret and end-to-end tests are ready.

### 4.4 Redis

Reported implementation:
- `RedisClientManager` with reconnect backoff, TLS (`rediss://`) and offline resilience.
- `CacheService` with cache-aside and invalidation (`invalidateCategory`, `invalidateCatalogProduct`, `invalidateVendor`).
- Cache forbids keys matching transactional names such as inventory, balance, reservation, order, payment, ledger, wallet or transfer.
- `createDistributedRateLimiter` using Redis sorted sets.
- A later correction claims sensitive auth/OTP rate-limiters fail closed (HTTP 503) in production when Redis is unreachable. This was added because an earlier report mentioned automatic memory fallback; verify the production code path and tests to ensure there is no unrestricted fallback for OTP/auth abuse controls.
- Ordinary cache failure may bypass to PostgreSQL when safe. PostgreSQL remains authoritative for all inventory/orders/payments/ledger state.

Expected `.env.example` names:

```env
REDIS_URL=""
REDIS_KEY_PREFIX="onekeep:"
REDIS_DEFAULT_TTL_SECONDS="60"
REDIS_CONNECT_TIMEOUT_MS="5000"
```

Redis hosting/provider and actual `REDIS_URL` were not confirmed in the latest user context. Do not fabricate credentials or assume a provider. Support TLS URLs where applicable.

### 4.5 AI and hybrid search

Selected direction:
- Gemini primary for embeddings and query understanding.
- OpenAI optional provider, not mandatory.
- Embedding dimension: 1536 to match `vector(1536)`.
- PostgreSQL hybrid search: exact/structured, FTS, trigram, Hindi/Hinglish synonyms, pgvector semantic retrieval, PostGIS and Reciprocal Rank Fusion.
- Exact identifier match should outrank non-exact candidates.
- Query understanding via generative model is feature-flagged; keep `AI_GENERATIVE_UNDERSTANDING_ENABLED=false` until verified and deliberately enabled.

Reported model/config values in previous implementation reports:
- Embedding: `gemini-embedding-2`, 1536 dimensions.
- OpenAI optional embedding: `text-embedding-3-small`.
- Gemini query understanding primary: `gemini-3.5-flash-lite`.
- Gemini fallback: `gemini-3.8-flash`.

**Do not assume these model IDs are still current or live-accessible.** The prior report asked for model verification, but credentials were previously absent for some live tests. Verify current official Gemini model availability, endpoint request schema, dimension support and real API access before production. Do not silently substitute a model or regenerate catalog embeddings without explicit approval.

Part 4 search report claims:
- 205-query evaluation: Recall@10 97.35%, nDCG@10 95.29% (benchmark methodology and query dataset should be inspected).
- Local in-process timing after correction: p50 about 0.155ms; p95 about 0.210ms. These are local function timings, not network-to-provider end-to-end latency.
- Remote latency values in prior reports (fast 15/35ms, standard 125/245ms, deep 295/490ms) were architectural projections, not measured production latencies.
- Custom Hindi/Devanagari token estimator was implemented as an approximation; it is not Google's official tokenizer. Live long mixed-language tests remain important.

Environment variable names expected:

```env
EMBEDDING_PROVIDER="GEMINI"
EMBEDDING_DIMENSION="1536"
GEMINI_API_KEY=""
GEMINI_EMBEDDING_MODEL="gemini-embedding-2"
GEMINI_GENERATIVE_MODEL="gemini-3.5-flash-lite"
GEMINI_GENERATIVE_FALLBACK_MODEL="gemini-3.8-flash"
AI_GENERATIVE_UNDERSTANDING_ENABLED="false"
OPENAI_API_KEY=""
OPENAI_EMBEDDING_MODEL="text-embedding-3-small"
```

The model names above are historical implementation configuration claims, not a current compatibility guarantee. Keep OpenAI optional; an OpenAI placeholder key failure must not be confused with failure of the selected Gemini primary provider.

## 5. Security baseline

Reported existing controls include:
- Zod validation.
- Helmet.
- Strict CORS allowlist, with native clients potentially missing an Origin header handled intentionally.
- Rate limiters for general, search and auth endpoints.
- HPP protection where compatible with array query parameters.
- Request/body-size limits (previous report: 2 MB JSON limit).
- Trust-proxy configuration.
- Safe centralized error handling and redacted logs.
- File/magic-byte validation.
- Request correlation IDs.
- JWT/session/RBAC authorization, least-privilege DB runtime role and RLS.
- Immutable inventory/ledger protections.
- Internal worker/system key for protected internal maintenance routes.

Security configuration historically referenced:

```env
INTERNAL_SYSTEM_KEY=""
CORS_ALLOWED_ORIGINS="http://localhost:3000,http://localhost:5173"
RATE_LIMIT_WINDOW_MS="900000"
RATE_LIMIT_MAX_REQUESTS="300"
SEARCH_RATE_LIMIT_MAX_REQUESTS="60"
MAX_JSON_BODY_SIZE="2mb"
TRUST_PROXY="1"
```

Inspect current code and deployment topology before changing values. Do not copy local development origins to production CORS configuration. Do not blindly add middleware already present. CSRF is conditional on cookie-based auth; don't add it mechanically to bearer-token-only routes.

## 6. Authentication and session decisions

### 6.1 Identity and login methods

- Supabase Auth is the primary identity provider.
- Planned login methods: phone OTP, Google sign-in, email/password and numeric email OTP.
- One canonical internal user identity can be a customer and approved vendor.
- Vendor/admin access comes from trusted server-side membership and RBAC records, not client-supplied roles.
- Do not blindly auto-merge duplicate customer/vendor business history when identities are linked.
- Unverified email addresses must not be used for automatic account linking.
- The last verified login method should not be unlinkable without another verified sign-in method.

### 6.2 Session model / approved defaults

The later founder blanket approval dated 2 Nov 2026 approved concrete defaults previously marked pending in the discovery work. Use these defaults unless later modified:

- Customer/vendor: multiple concurrent device sessions; 30-day absolute app-session lifetime. Refresh/activity must not extend the absolute ceiling.
- Core Admin: 1 active device session; 8-hour absolute lifetime.
- District Admin: 2 sessions; 12-hour lifetime.
- Customer Care: 2 sessions; 12-hour lifetime.
- Privileged inactivity timeout: 30 minutes, with background polling/silent refresh not counted as genuine human activity.
- Privileged roles use TOTP MFA; sensitive operations require fresh MFA where configured.
- Customer/vendor concurrent sessions have visibility and logout controls.
- Core Admin session replacement requires explicit confirmation and fresh TOTP before replacing an existing session.
- Limits and timings should be configurable, not scattered as hard-coded literals.
- App-session revocation must immediately block ONE KEEP Express API access through the app-session gate. Do not claim that this necessarily revokes the underlying Supabase Auth refresh token/session on every device; provider-level revocation/expiry limitations must be documented.

### 6.3 OTP and abuse controls (approved product defaults)

- OTP lifetime: 5 minutes.
- Resend cooldown: 60 seconds.
- Maximum 3 sends per destination per 15 minutes.
- Maximum 5 incorrect verification attempts.
- Account-linking abuse proposed control: 5 failed attempts per account per 15 minutes; source protection 20 per 15 minutes.
- Rate limit on server/provider, not only frontend.
- Sensitive auth/OTP limits must fail closed or return controlled temporary unavailability if Redis is unavailable in production.

### 6.4 Supabase auth email routing

See Section 4.3 for final senders and Hook state. Supabase generates/verifies tokens; Resend delivers messages. Do not build a second independent OTP generator. Supabase Send Email Hook action types must be checked against actual GoTrue payload schema/version. Preserve secure email-change dual-token semantics and original redirect URLs.

## 7. Catalog, vendors, categories and ingestion decisions

### 7.1 Vendor and branch model

- One vendor can operate multiple branches.
- Inventory is branch-specific.
- Same vendor's items from multiple branches can coexist in one customer cart.
- Delivery jobs/ETAs are independent per vendor/branch suborder.
- Vendor staff are restricted to assigned branch/vendor scope.

### 7.2 Category governance

- Category Manager is UI-driven and controlled by Core Admin.
- District Admin may propose category changes; cannot finally approve them.
- Vendors choose from approved categories or request additions.
- Category hierarchy depth: 3.
- In-use categories must be soft-disabled or merged; never hard-delete in-use category records.
- High-risk category changes require review/approval.

### 7.3 Catalog ingestion

- Vendor catalog ingestion methods: manual, CSV/Excel, POS integration, images and PDF extraction with AI assistance.
- AI produces suggestions; vendor reviews/approves before publishing.
- Do not silently publish AI-generated product data.
- Listing activation requires valid identity, price, stock/availability, approved media and category.
- AI-generated illustrative media must be labelled as illustration, not actual product photograph.

### 7.4 Grocery list and variable-weight rules

- Grocery list inputs: typed text, images/photos and PDF.
- AI converts to editable item/quantity checklist; customer confirms before use.
- Match against selected store's actual active catalog, stock and price.
- Missing items must be visible; do not silently match across stores.
- Automatic substitution only for exact same product at the same price.
- Any other substitution needs explicit customer approval.
- Variable-weight product: customer approves a maximum quantity/amount; lower final total refunds difference; higher total requires approval.
- Grocery picking may start only after the branch/vendor suborder is confirmed and payment/funding is in the appropriate state.
- Partial grocery fulfilment is allowed.

## 8. Inventory, transfers and POS — Part 5

### 8.1 Reported completed features

- Fractional and discrete precision implemented with `NUMERIC(12,3)` on balances/movements.
- Sellable quantity formula:

  `available = on_hand_qty - (reserved_qty + transfer_reserved_qty + damaged_qty)`

- `in_transit_qty` is tracked at the receiving branch but is not sellable until inspected/received.
- Atomic conditional SQL reservation in `InventoryRepository.atomicReserveStock`.
- Five-minute temporary reservation TTL; background reaper releases expired reservations.
- Immutable inventory movement ledger protected against UPDATE/DELETE.
- Tenant-isolation triggers on balances/transfers.
- Intra-vendor branch transfer lifecycle: `REQUESTED -> APPROVED -> DISPATCHED -> RECEIVED / PARTIALLY_RECEIVED / EXCEPTION`.
- Transfer workflow tracks intact, damaged-in-transit, missing and overage discrepancies.
- POS webhook HMAC-SHA256 validation on raw body, constant-time comparison, replay timestamp window ±300 seconds and uniqueness `(pos_config_id, external_event_id)`.
- Unknown POS SKU events isolated rather than silently mapped.
- CSV/Excel import uses preview/validation then atomic commit; physical reconciliation supports `ADJUST_BALANCE` / `DISMISS_INVESTIGATED`.

### 8.2 Part 5 report tests

- `tests/part5-inventory-transfers-pos.test.js`: 20 PASS.
- RLS suite was reported as 33 PASS in later runs (prior version had 29); use current repo test inventory as source of truth.
- Total Part 5 report: 382 PASS, 0 FAIL, 7 SKIP (389 accounted) before later infrastructure and Part 6 test runs.

### 8.3 Part 5 acceptance follow-ups previously identified

- Part 5 report's concurrency stress test was 50 requests competing for 10 units. Original implementation prompt requested 100; Part 6 later reports that 100-vs-10 test.
- Verify UOM validation rejects fractional `piece/unit` quantities and supports appropriate fractions for kg/litre; do not silently round excessive decimal places.
- Verify expired reservation cannot be consumed if reaper is delayed; release/consume are idempotent; movement rows have idempotency/source references; reconcile counters against ledger.
- Test transfer cancellation/rejection before dispatch, unresolved in-transit quantity after partial receipt, stale/out-of-order POS events and branch source of truth.
- Test real CSV and Excel preview/commit and checkout reservation consumption/release integration.
- Report's phrase "two-phase commit" should be understood as two-stage preview+commit unless actual distributed database two-phase commit is proven.

## 9. Part 6 — Carts, Checkout & Multi-Vendor Orders

**Latest user-provided implementation report:** Part 6 reported designed, implemented, migrated and tested. Do not call it independently verified until its source report/code/test logs are examined.

### 9.1 Reported database/migration

- Migration: `20261103020000_part6_carts_checkout_and_orders`.
- Reported applied to live remote Supabase PostgreSQL.
- Part 6 documentation: ADR 0019, `table-inventory.md`, `schema-coverage-matrix.md` with REQ-89 through REQ-93, Part 2 data dictionary.

### 9.2 Carts and guest carts

- Personal customer cart supports multiple vendors and branches.
- Cart items support selected options and branch routing.
- Adding to cart does not reserve stock.
- Price and stock are revalidated at checkout.
- Guest cart tokens use at least 256-bit cryptographic entropy; only SHA-256 hash stored in PostgreSQL.
- 7-day sliding inactivity expiry (`last_activity_at`) and 30-day absolute expiry (`expires_at`).
- Guest-to-authenticated cart merge strategies reported: `COMBINE`, `KEEP_AUTHENTICATED`, `OVERWRITE_WITH_GUEST`.
- Guest checkout requires authentication before order confirmation/payment. Existing security model: preview merge; customer chooses; no stock reservation in guest cart.

### 9.3 Checkout and multi-vendor decomposition

- Server-authoritative checkout quotes.
- PostGIS delivery radius check via `SpatialRepository.verifyDeliveryCoverage`.
- One parent `CustomerOrder` and N `VendorOrder` suborders grouped by `(vendor_id, branch_id)`.
- Each suborder has independent vendor/branch fulfilment state, inventory, delivery and payment/refund effects.
- Delivery fee allocation uses integer paise with remainder apportionment; sum of suborder delivery fees must equal parent delivery fee exactly.

### 9.4 Concurrency and inventory

- 5-minute atomic stock reservation via existing `InventoryRepository.atomicReserveStock`.
- 100 concurrent requests competing for 10 units: exactly 10 succeeded; 90 failed with HTTP 409 `INSUFFICIENT_STOCK`.
- Zero overselling claimed by report.
- Critical acceptance nuance: a 5-minute temporary checkout reservation and an accepted/confirmed order's committed stock allocation are not the same thing. Verify the implementation does not let the five-minute reaper free stock committed to an order that is still being fulfilled. Part 6 report states Digital-POD stock reservations are held active until doorstep delivery; reconcile this with Part 5 five-minute checkout TTL through explicit states/allocations.

### 9.5 Payments, late success and ledger

- Duplicate payment webhooks return `ALREADY_PROCESSED`.
- If payment succeeds after the reservation TTL expires, order enters `EXPIRED_RESERVATION_REFUND_PENDING` and an automated refund is queued; do not consume stock that has been released.
- Double-entry marketplace ledger reported:
  - Debit `ASSET_GATEWAY_CLEARING`.
  - Credit `LIABILITY_VENDOR_PAYABLE`.
  - Credit `REVENUE_PLATFORM_COMMISSION`.
  - Credit `LIABILITY_DELIVERY_PAYABLE`.
  - Debits must equal credits.
- Do not mark payment paid from a client callback alone. Authenticated provider webhook + server-side verification is required.
- Seller-of-record, tax/commission/payout/legal details retain the caveats in Section 18.

### 9.6 Order lifecycle and privacy

- Vendor suborder lifecycle: `ACCEPTED -> PREPARING -> READY_FOR_PICKUP -> IN_TRANSIT -> DELIVERED`.
- Vendor rejection follows a refund workflow.
- DEC-08 grocery variable-weight/substitution flow referenced by report.
- Vendor B2B fulfilment projection redacts billing addresses, payment tokens and other vendors' financial totals.
- Each vendor/branch suborder must have separate delivery job, rider assignment and ETA; rider pickup instructions only after `READY_FOR_PICKUP`.
- Delivery job created after vendor acceptance; assignment/dispatch tied to preparation readiness.

### 9.7 Part 6 tests reported

- Unit/integration regression: 186/186 PASS, 0 FAIL, 14 suites.
- Live Supabase RLS/security: 33/33 PASS under restricted `onekeep_app`.
- These two figures are separate report scopes. Do not add them to prior all-suite totals blindly; check for overlapping tests and rerun exact command inventory.

### 9.8 Digital Pay on Delivery — unresolved business state

- Part 6 schema reportedly models `DIGITAL_POD` with `AUTHORIZED_PENDING_POD_DELIVERY` and stock held until doorstep collection.
- A separate founder decision was requested for doorstep collection protocol. Dynamic QR at doorstep was recommended in the conversation, but this handoff deliberately does not specify a named payment provider.
- Cash COD is not allowed. Digital-only collection at delivery was a prior business direction.
- There is a state-sequencing ambiguity: prior rule says orders are confirmed after payment, while doorstep digital collection necessarily means fulfilment may proceed before capture. Explicitly separate `CONFIRMED / COLLECTION_DUE` from `PAID`; never represent unpaid order as paid and never create vendor payout eligibility before verified collection.
- The exact Digital-POD customer order/suborder confirmation sequence, committed stock allocation lifecycle and payment failure/return-at-doorstep policy require explicit founder acceptance before enabling in production.

## 10. Delivery, booking, rental and fulfilment rules

- Standard delivery: batching by area/route.
- Express: dedicated rider.
- Delivery launch is chargeable; no free-delivery introductory offer was approved.
- Separate jobs, riders and ETAs per vendor/branch suborder.
- Create delivery job after vendor acceptance; assignment/dispatch based on preparation status.
- Pickup instructions only after vendor marks `READY_FOR_PICKUP`.
- Shop closed/unavailable: show availability and offer next available slot/queue only with customer consent; do not silently change branch/vendor.
- Customer can browse public products/shops/services without login. Map navigation/directions to a shop requires login; after login return to requested map/directions screen.
- Service booking and rental lifecycles should remain separate from product order lifecycle; reuse shared payments/notifications where appropriate, not one indiscriminate state machine.

## 11. Group shopping / shared carts

Group shopping is a collaborative shared cart, not collective buying for discounts.

Approved decisions:
- Group DM tied to one Group Cart.
- Group creator chooses one-time or reusable group lifetime.
- Invite-only membership; owner/admin invites and removes members.
- Full shared-cart visibility to current members.
- Members see history from when they joined; leaving/removal stops future access. Already-paid order history persists.
- Vendor is not automatically added to Group DM.
- AI group assistant only when explicitly invoked and visibly present.
- Split-payment deadline default: 15 minutes, configurable per group/checkout.
- UPI pending reconciliation grace: 5 minutes.
- Stock reservation remains 5 minutes; pending UPI reconciliation does not extend stock reservation indefinitely.
- Reconciliation continues until definitive provider result; escalate to operations after 30 minutes.
- Revised checkout re-confirmation rounds: 15 minutes each; default max 2 rounds, then cancel remaining affected checkout.
- Vendor-funded discounts reduce Group Checkout platform-fee calculation base; platform-funded discounts do not.

Six group-buying policy questions remained unanswered in earlier discovery context and should be closed before implementing those specific features:
1. Fraud prevention on participant: proposed verified account + successful payment, with account/device risk checks; do not blanket-ban shared IPs.
2. Vendor commitment at campaign publication: proposed stock/discount commitment at publication; after campaign close and acceptance it is binding, with exceptional failure escalation/refunds/reliability review.
3. Vendor minimum price: vendor sets floor per listing/variant; reject tiers below floor; do not demand vendor COGS.
4. Failed group-buy platform fee: reverse/refund allocated platform fee for failed/cancelled vendor suborder; unaffected vendor fees remain.
5. Quote validity: recommended 15 minutes.
6. Group DM reporting/blocking: report messages/members/groups; block prevents direct contact/mentions/new invites; local hide within shared group; owner/admin can remove; moderation review; no silent group-wide deletion.

The above six were recommendations/questions, not confirmed approvals in the available record. Do not silently turn them into locked requirements.

## 12. Coupon engine — discovery specification and rules

A separate `ONE_KEEP_Coupon_Engine_Spec_v1` draft is included verbatim in the appendices. It is marked pending final review; material blockers in that document must remain open until signed off.

Key rules recorded in that draft:
- Backend is source of truth for coupon eligibility, discount maths, campaign budget and payment success.
- Money in paise/exact decimals; no float.
- Campaign terms are versioned and snapshotted on grants.
- Campaign states include draft, pending approval, approved, scheduled, active, paused, ended, rejected and archived.
- Distribution: promo code, auto apply, claim to wallet.
- Launch discount types: fixed amount and percentage with mandatory maximum cap.
- Free-delivery coupons out of launch scope; no cash alternative; platform coupon does not discount delivery, platform fees or applicable tax on those fees.
- Minimum eligible cart is combined across all eligible vendors, not required separately per vendor; discount allocated only to eligible lines.
- Vendor-funded discounts apply first where stacking is allowed; then platform coupon discount allocation via deterministic largest-remainder method so line/vendor allocations sum exactly to discount in paise.
- Applying a coupon is not redemption; redemption only after verified successful payment.
- Append-only campaign budget ledger, atomic reservation and compensating entries.
- Replacement/restoration for qualifying vendor/platform failures only; customer-initiated cancellation and customer-preference returns do not automatically restore coupons.
- Replacement validity normally 168 hours, linked to same benefit chain; no multiple active replacement benefits.
- Issue/expiry reminders and customer-facing retention rules are in the source spec.
- Campaign funding and vendor/platform discount attribution must remain separate.
- Some tax/commission and refund restoration cases remain sign-off blockers.

## 13. Promotions & Ads Manager

The full `ONE_KEEP_Ads_Manager_Backend_Spec_v1.md` and discovery notes are included in appendices. Later founder blanket approval (2 Nov 2026) approved the concrete recommendations previously marked pending; the source doc's earlier status label must be read alongside this later approval.

High-level scope:
- Vendors promote existing posts/reels, products, services, rentals and storefronts; no duplicate catalog assets.
- Sponsored placement in feed, reels, stories, search and relevant recommendations; clear Sponsored label; do not silently alter organic ranking.
- One primary objective per campaign: reach, video views, store visits, listing views, messages, add to cart, bookings/purchases.
- Campaign approval and payment/budget reservation before delivery; material edits create a new version and require relevant approval.
- Campaign states: draft, pending approval, approved, scheduled, active, paused, completed; rejection/cancel/suspension/billing failure states also supported.
- No performance guarantee. Charge only validated billable delivery; unused reserved budget released after reconciliation.
- User-selected locality is default; precise GPS only with user permission. Radius based on straight-line geographic distance; locality/pincode include/exclude and service-coverage checks.
- Multiple regions use regional ad groups with regional caps plus one overall cap.
- Initial frequency caps: 3 impressions/user/day and 10 per rolling 7 days per campaign.
- Feed guardrail: max 1 sponsored item per 8 organic items, no consecutive same-advertiser placements (admin configurable).
- Feed/search impression: at least 50% visible for 1 continuous second.
- Video/Reels/Stories impression: at least 50% visible for 2 seconds in foreground.
- Raw vs billable events stored separately; CPC clicks must be genuine user actions and deduplicated.
- Suspicious traffic held from final billing; verified invalid charges credited.
- Pacing: even by default; no fixed volume guarantees.
- Unused reserved budget released after campaign end/pause/cancel and in-flight reconciliation.
- Billing dispute window 7 calendar days; independent review target 3 business days; escalate to senior finance after 1 business day if missed, then credit disputed amount if the later deadline is missed (as recorded in approved discovery recommendations).
- Role-scoped analytics: owner all; campaign manager assigned campaigns; finance wallets/invoices/billing; analyst aggregate performance only.
- Separate ad wallet, spend ledger, attribution and analytics; ad spend and organic engagement must not be conflated.
- Some objective billing models (video views/store visits/messages/add-to-cart/purchase) and legal/tax details remain explicit blockers in original spec; don't guess CPM/CPC mapping or legal tax treatment.

## 14. Vendor onboarding, categories, governance and compliance

- Core Admin has broad platform control.
- District Admin is scoped to assigned district; may propose category/policy changes but cannot override Core Admin approval.
- Customer Care handles queries and account support within assigned permissions; may block/unblock only with audited permission.
- Vendor has one canonical identity and can have multiple branches.
- Vendor listing ingestion can be manual/CSV/Excel/POS/image/PDF with AI suggestions reviewed by vendor.
- Category depth 3; in-use categories soft-disable/merge, not hard-delete.
- Vendor compliance documents and approval actions are scope-restricted.
- Seller-of-record and platform role in invoices/tax must be explicitly represented; prior architecture direction is seller-of-record/vendor supply with platform commission/fees separately accounted for, but legal/tax role must be verified against actual operations and contracts.

## 15. Legal, tax and regulatory context (prior research snapshot — reverify)

Prior research discussed Indian GST, e-commerce operator obligations, income-tax TDS/TCS, food/e-commerce licensing, consumer e-commerce rules and DPDP compliance. These are not legal opinions and must be rechecked against official current texts before launch.

Architecture guardrails preserved from prior research:
- Do not apply GST TCS universally; determine if/when the platform is an ECO and the supply is within the relevant statutory scope.
- Keep vendor GST liability, marketplace TCS, platform commission GST, customer platform fee GST, delivery GST and income-tax TDS as separate concepts.
- Do not treat a payment aggregator's settlement mechanics as permission for WYNKIE to pool seller money in its own account.
- Seller-of-record/invoice responsibility must remain clear.
- FSSAI/e-commerce food obligations require specific assessment if grocery/food marketplace is operated.
- Consumer-protection disclosure, sponsored-ad labelling/search ranking transparency, grievance workflows and dark-pattern obligations require launch review.
- DPDP phased commencement was discussed; implement privacy-by-design now rather than delaying all controls until formal dates.
- There is no CA/legal team currently; user wants detailed research/analysis support, but assistant should clearly distinguish architecture advice from legal advice and avoid pretending entity-specific facts have been checked.

## 16. Part-by-part implementation tracker

The backend roadmap Parts 1–13 and the older four-domain database engineering roadmap are distinct. Do not conflate them.

| Part | Scope | Latest status in available context |
|---|---|---|
| Part 1 | Database Audit, Backend Foundation & API Documentation Setup | Reported completed/verified. |
| Part 2 | Authentication, Sessions & Security | Implemented with security closure/patch reports; later 39-test suite reported passing. |
| Part 3 | Users, RBAC, Vendors, Branches & Regulatory Compliance | Implementation and final acceptance/patch reports exist; 42 tests reported passing. |
| Part 4 | Categories, Catalogue, Listings, Media, Geospatial & AI Search | Implementation plus extended hybrid retrieval/model/security hardening reported. |
| Part 4 Extended | Hybrid retrieval, AI provider verification and backend hardening | Reported implemented; some provider tests were skipped/failing due missing credentials/access. |
| Part 5 | Inventory, Transfers & POS | Reported implemented; 20 dedicated tests and wider suite reports. |
| Infrastructure migration | Fresh Supabase + Cloudinary + Resend + Redis + Gemini configuration | Reported implemented and tested; dashboard/DNS/deployment actions remain. |
| WYNKIE multi-sender patch | Auth hook, sender separation, welcome/outbox, notification routing, webhook idempotency, Redis fail-closed | Latest Antigravity report claims implemented; review live provider verification and exact code. |
| Part 6 | Carts, Checkout & Multi-Vendor Orders | Latest report claims implemented, migration applied and tests passing. Acceptance review still needed for payment/POD sequencing, stock allocation expiry and external-provider coverage. |
| Part 7–13 | Original scopes/titles not recovered | Do not invent. Audit repository/roadmap or request original prompt/report. |

Older 4-domain database roadmap (separate from Parts 1–13):
1. Identity/auth, vendors/branches, geospatial, categories/catalog/media/inventory.
2. Cart/checkout/orders/payments/refunds/delivery/invoices/commission/ledger/payout.
3. Restaurants/services/rentals/subscriptions/leads/ads.
4. Social/messaging/reviews/group shopping/AI support.

## 17. Test history and interpretation

Test counts are snapshots from different dates/suite inventories. Do not add them together as though they are one final total. Exact test commands and repository files must be inspected before making a single authoritative status statement.

### 17.1 Earlier Part 4 / Part 5 reports

- Part 4 extended report: initially 354 PASS / 0 FAIL / 7 SKIP; a later correction report listed 358 PASS / 0 FAIL / 7 SKIP.
- Part 5 report: 382 PASS / 0 FAIL / 7 SKIP (389 accounted); included 20 Part 5 tests, expanded RLS to 33 and other domain suites.
- Seven skips were previously explained as missing live provider credentials: 2 Gemini embedding live tests and 5 Supabase/Resend provider verification tests. They were SKIP, not PASS. The user had not supplied/uploaded all credentials at that point.

### 17.2 Infrastructure migration summary

One report claimed 267 PASS / 0 FAIL across a reduced seven-suite matrix. This was later superseded by more comprehensive test inventory; don't use 267 as the current total.

### 17.3 WYNKIE infrastructure audit / final email separation reports

Latest comprehensive audit report stated:
- 23 in-process suites, 367 PASS / 0 FAIL.
- 1 remote Supabase RLS suite, 33 PASS / 0 FAIL.
- Subtotal: 24 suites, 400 PASS / 0 FAIL.
- 3 additional live WAN/provider suites, 48 tests total: 11 PASS, 37 FAIL.
- Embedding-provider-live was shown as 10/12 PASS, with OpenAI failing due to placeholder key in the report. Exact split of the remaining 36 failures across Supabase provider verification and real integration was not provided in the summary.
- Thus 37 live WAN failures have not been root-caused in the available record. They may relate to placeholder/missing credentials, provider setup, network restrictions, API incompatibility or actual defects. Do not guess. Ask Antigravity for exact failing test names/messages and classify each as actual defect, missing credentials, external network limitation or unsupported config. Missing mandatory provider checks must remain blockers for production; optional OpenAI checks do not block using Gemini as primary.

A prior report's test-count table had arithmetic/coverage ambiguity (e.g., totals described as 24 suites while also listing 3 WAN suites). The latest report describes 24 verified suites plus 3 WAN suites; record exact suite counts from the actual repository rather than relying on text arithmetic.

### 17.4 Part 6 report

- 186/186 unit/integration tests passing across 14 suites.
- 33/33 live remote RLS tests passing.
- This is the Part 6 report's scope, not necessarily a rerun of every historical live WAN suite.

**Acceptance standard:**
- Report exact command, test file, pass/fail/skip and whether mock, local, remote DB or live provider.
- Never call a skipped test passed.
- Never label mocked Resend/Cloudinary/Gemini/payment-provider test as live-provider verified.
- Do not delete/weaken tests to make the matrix green.

## 18. Remaining work and known blockers

### 18.1 Hosting and deployment

- User explicitly said the backend has not been hosted anywhere yet.
- Initial direction is Render for backend deployment; `api.wynkie.in` is intended custom API domain later.
- Do not enter `https://api.wynkie.in/webhooks/supabase/auth-email` in Supabase until the backend is deployed, DNS points correctly, HTTPS/TLS works and the endpoint is reachable.
- Deploy the backend first, connect custom domain, configure env variables, test health/auth/media/database routes, then configure Supabase Send Email Hook.
- Do not enable Send Email Hook while endpoint is unavailable; keep it disabled until safe.

### 18.2 Credential/configuration checklist (names only)

Check the actual `.env` without printing values. Names below are expected/currently discussed, not proof that all values have been entered.

**Supabase / database:**
- `SUPABASE_URL`
- Legacy `SUPABASE_ANON_KEY` / newer publishable key as the code supports
- Legacy `SUPABASE_SERVICE_ROLE_KEY` / newer secret key as the code supports
- `SUPABASE_JWT_SECRET` only if legacy tests/config genuinely require it; don't assume it is needed in the modern key/JWKS architecture
- `DATABASE_URL`
- `DIRECT_URL` if required by Prisma/migration/runtime setup

**Gemini / optional OpenAI:**
- `EMBEDDING_PROVIDER`
- `EMBEDDING_DIMENSION`
- `GEMINI_API_KEY`
- `GEMINI_EMBEDDING_MODEL`
- `GEMINI_GENERATIVE_MODEL`
- `GEMINI_GENERATIVE_FALLBACK_MODEL`
- `AI_GENERATIVE_UNDERSTANDING_ENABLED`
- optional `OPENAI_API_KEY`, `OPENAI_EMBEDDING_MODEL`

**Cloudinary:**
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
- `CLOUDINARY_UPLOAD_FOLDER`
- `CLOUDINARY_SECURE`

**Resend/email:**
- `RESEND_API_KEY`
- `RESEND_OTP_FROM_EMAIL`
- `RESEND_WELCOME_FROM_EMAIL`
- `RESEND_UPDATES_FROM_EMAIL`
- `RESEND_SUPPORT_FROM_EMAIL`
- `RESEND_SUPPORT_REPLY_TO`
- `SEND_EMAIL_HOOK_SECRET`

**Redis:**
- `REDIS_URL`
- `REDIS_KEY_PREFIX`
- `REDIS_DEFAULT_TTL_SECONDS`
- `REDIS_CONNECT_TIMEOUT_MS`

**Backend security/operations:**
- `INTERNAL_SYSTEM_KEY`
- `CORS_ALLOWED_ORIGINS`
- `RATE_LIMIT_WINDOW_MS`
- `RATE_LIMIT_MAX_REQUESTS`
- `SEARCH_RATE_LIMIT_MAX_REQUESTS`
- `MAX_JSON_BODY_SIZE`
- `TRUST_PROXY`

**Status caveat:** User previously stated Supabase and AI credentials had already been entered in `.env`. Cloudinary, Resend, Redis and database connection details may still need configuration; inspect rather than assume. Actual values intentionally not recorded here.

### 18.3 Resend and Zoho setup

- Resend root domain to verify: `wynkie.in`.
- Sender identities are not separate domains.
- Keep Zoho MX records intact so incoming support/partner mail continues to work.
- Do not blindly copy an SPF string from an old report; inspect actual DNS records at each hostname and merge existing SPF only when required. Never create two SPF TXT records for the same hostname.
- Resend sender identities (`no-reply`, `welcome`, `updates`) do not require Zoho inboxes for outbound-only use.
- `support@` should remain an actual receiving Zoho mailbox.
- Zoho screenshot showed `partners@wynkie.in` as primary mailbox and `hello@wynkie.in` as an alias. Both addresses then deliver to the same Partners inbox; the alias is not a separate mailbox. The user may use `partners@` publicly for vendors/partnerships and retain `hello@` as an alias.
- `founder@`, `admin@`, `socials@` were previously stated as existing Zoho email addresses.
- The DNS registrar/provider is not confirmed in this context.

### 18.4 Email-hook production readiness

- Code reportedly exists, but backend is not deployed.
- Supabase dashboard hook setup and signing secret remain pending.
- Need root Resend domain verification and real test send.
- Test all actions: signup, invitation, magiclink, recovery, reauthentication, email change to old/new addresses, password changed, email changed, phone changed, identity linked/unlinked, MFA enrolled/unenrolled.
- Confirm exact current Supabase action payload fields and Standard Webhooks signatures.
- Confirm duplicate event idempotency in PostgreSQL across multiple instances, not only in-memory LRU.
- Welcome email only after server-verified email confirmation and persistent idempotency.

### 18.5 Part 6 acceptance issues

- Verify stock allocation after successful checkout persists correctly past the 5-minute temporary reservation expiration.
- Confirm late payment after released reservation creates refund pending and does not corrupt stock.
- Verify multi-vendor/multi-branch parent/suborder payment and fulfilment isolation.
- Verify double-entry ledger balance and idempotency.
- Resolve Digital POD order-confirmation/payment timing before production.
- Provider-specific payment integration and settlement details are intentionally not stated here; get user approval and current provider/contract verification before implementing.
- Verify refunds, partial fulfilment, cancellations and late webhooks.
- Confirm grocery variable-weight/substitution handling aligns with prior business rules.

### 18.6 Other open product decisions

- Six Group Buying questions in Section 11.
- Coupon engine source spec has material sign-off blockers; see original Appendix.
- Ads objectives beyond CPM/CPC have unresolved billing models; do not invent.
- Ads tax/legal treatment, ad-category policy, invalid-traffic evidence/retention, under-delivery remediation and withdrawal/refund policy may need more sign-off as specified in source doc.
- Part 7–13 original implementation titles/prompts are unknown. Find repository docs or previous prompts; do not invent them.

## 19. Recommended next actions (ordered)

1. **Part 6 acceptance audit:** inspect actual code/migration/test report, check stock allocation vs 5-minute expiry, payment/parent/suborder logic, ledgers, refunds and Digital POD state semantics.
2. **37 WAN failures diagnostic:** have Antigravity report exact failing test names, errors and root causes; separate missing credentials/network from genuine code defects. Do not block safe Part 7 discovery/development for optional provider tests, but do not claim production readiness.
3. **Complete manual Resend setup:** verify `wynkie.in`, generate a sending-only API key, preserve Zoho records, then configure hook only after backend deployment.
4. **Configure remaining infrastructure secrets:** Cloudinary, Redis, `DATABASE_URL`/`DIRECT_URL`, Resend and any deployment-specific values. Keep secrets private.
5. **Deploy backend to Render:** then connect `api.wynkie.in`, configure TLS, CORS/proxy and environment variables; run smoke/security tests.
6. **Enable Supabase Send Email Hook only after public endpoint verification.**
7. **Resolve provider-specific payment/settlement requirements only when user explicitly chooses/approves them.** This file intentionally does not preselect a gateway.
8. **Recover original Part 7 scope** from repository/roadmap/previous prompt; do not guess.
9. Update this master file with new outcomes, exact test logs and approved decisions.

## 20. Related source artifacts available in the previous working folder

The following were present in the prior working environment. Their text contents are embedded in the appendices below wherever practical, so the next conversation can use this one file:

- `ONE_KEEP_Auth_and_Cart_Discovery_Spec_Hinglish(3).md`
- `ONE_KEEP_Complete_ERD_v1(4).md`
- `ONE_KEEP_Database_Blueprint_v1(1).md`
- `ONE_KEEP_Coupon_Engine_Spec_v1(3).md`
- `ONE_KEEP_Ads_Manager_Backend_Spec_v1(2).md`
- `Pasted text(20261102-115513).txt`
- `Pasted text(20261102-120202).txt`
- `ONE_KEEP_Architecture_Map(2).mmd` (despite `.mmd` extension, this appears to be Excalidraw clipboard JSON rather than Mermaid source; included as raw content)
- `ONE_KEEP_Coupon_Engine_Spec_v1(1).pdf` (PDF mirror of coupon spec)
- `supabase-schema-wvsytgquphupjitscwoe.svg` (schema diagram)
- `ONE_KEEP_Wynkie_Review_Paper_ICACECT2027(1).pdf` (separate review-paper work; not part of backend Part 1–6 implementation)

The uploaded project artifacts are not proof that every proposed table/rule is implemented. Use the implementation tracker and exact migration/test reports to distinguish design docs from deployed code.

---

# APPENDICES — Original project source documents

The following appendices preserve the previous discovery/specification documents as-is for context. If any source document labels an item “pending final review” but a later decision in the main handoff explicitly approves it, the later decision in the main handoff takes precedence. Otherwise preserve the source document's approval labels; do not silently convert recommendations/open questions into approved requirements.



---

# Appendix A — Authentication and Cart Discovery Specification (source, verbatim)

# ONE KEEP / Wynkie — Authentication aur Cart Discovery Specification

**Document type:** Team handoff / discovery record  
**Status:** Broad architecture direction select ho chuki hai; detailed rules ki approval alag-alag stage par hai (Decision Register dekho).  
**Last updated:** 29 October 2026  
**Important:** Yeh document discovery ke dauran hui decisions aur preferences ko record karta hai. Yeh **implementation prompt**, migration plan, legal opinion, ya is baat ka proof nahi hai ki current code mein ye controls pehle se implemented hain.

---

## 0. Is document ko kaise padhein

Har item ko in labels mein se ek diya gaya hai:

- **LOCKED DIRECTION** — Team ne broad architecture/product direction select kar li hai.
- **PREFERENCE — PENDING FINAL REVIEW** — Founder ne is approach ko prefer kiya hai, lekin final approval abhi baaki hai.
- **RECOMMENDATION** — Suggested implementation/operating rule; explicit approval abhi chahiye.
- **NOT DECIDED** — Jaan-boojhkar abhi value ya behavior select nahi kiya gaya.
- **REJECTED / AVOID** — Is form mein approach use nahi karni; reason bhi diya gaya hai.
- **VERIFY BEFORE BUILDING** — Kuch change karne se pehle actual `prisma/schema.prisma`, migration history, Supabase project settings ya live schema ko read-only inspect karo.

Pending preference ko founder ki confirmation ke bina production requirement mat bana dena. Abhi koi implementation prompt approve ya generate nahi hua hai.

## 1. Product aur architecture ka summary

ONE KEEP ek local-commerce platform hai jahan log local products, shops, services aur rentals discover karenge. Platform mein checkout/booking, vendor operations, inventory/POS, community interactions aur maps bhi honge. Consumer-facing brand ke liye abhi **Wynkie** naam explore ho raha hai; branding/trademark ke questions is technical specification se alag hain.

### Shuruat ke liye selected stack

- **Identity provider:** Start mein Supabase Auth Free.
- **Backend:** Node.js + Express, initially Render par hosted.
- **Database access:** PostgreSQL through Prisma. Normal backend runtime ke liye dedicated least-privilege PostgreSQL role use karo; default `postgres`/superuser-type connection use mat karo.
- **Email delivery:** Resend API; jahan supported/configured ho, Supabase Auth ka Send Email Hook use karo. Templates ke liye React Email use kiya ja sakta hai.
- **Clients:** React Native app aur website.
- **Requested login methods:** Phone OTP, Google sign-in, email/password, aur numeric email OTP.
- **Privileged users ki MFA:** TOTP authenticator app recommended direction hai.
- **Data API:** Agar clients ko direct REST/GraphQL access nahi chahiye, Supabase ki auto-generated Data API disable karo. Isse Supabase Auth APIs disable nahi hoti, aur yeh PostgreSQL grants, RLS strategy ya backend authorization ka replacement bhi nahi hai.

### Start mein Supabase Auth + Resend kyun?

Isse requested login methods ek primary identity system mein aa jaate hain. Password hashing, Google OIDC, phone OTP verification, refresh-token rotation aur account recovery ko zero se build karne ki zaroorat kam hoti hai. Supabase ka Send Email Hook auth emails ko Resend ke through bhej sakta hai. Custom numeric email OTP aur magic link same cheez nahi hain; assume mat karo ki har email flow bilkul ek jaisa behave karega—actual OTP template aur flow configure karke test karo.

**Cost caveat:** Development mein real SMS bheje bina test phone numbers use ho sakte hain, lekin production phone OTP/SMS delivery ko free assume mat karo. India mein SMS delivery ke liye provider/telecom compliance setup bhi lag sakta hai. Resend ki currently listed Free tier 3,000 emails/month aur 100 emails/day hai; launch se pehle pricing aur limits dobara verify karna.

Official references:
- Supabase sessions: https://supabase.com/docs/guides/auth/sessions
- Supabase MFA: https://supabase.com/docs/guides/auth/auth-mfa
- Supabase TOTP: https://supabase.com/docs/guides/auth/auth-mfa/totp
- Supabase identity linking: https://supabase.com/docs/guides/auth/auth-identity-linking
- Supabase Send Email Hook: https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook
- Supabase Data API security: https://supabase.com/docs/guides/api/securing-your-api
- Resend pricing: https://resend.com/pricing

---

# PART A — AUTHENTICATION

## 2. Authentication decisions register

| Topic | Current status | Record |
|---|---|---|
| Primary identity provider | **LOCKED DIRECTION** | Shuruat mein Supabase Auth Free; final configuration ko technical review pass karna hoga. |
| Email delivery | **LOCKED DIRECTION** | Resend API; jahan suitable aur supported ho, Supabase Send Email Hook use karna. |
| Login methods | **LOCKED DIRECTION** | Phone OTP, Google login, email/password, numeric email OTP. |
| Ek person, ek internal account | **LOCKED DIRECTION** | Ek internal user customer ke roop mein bhi kaam kar sakta hai aur approval ke baad vendor bhi. Account banne se vendor/admin privileges automatically nahi milenge. |
| Roles aur permissions | **LOCKED DIRECTION** | Source of truth server-side hoga. Current role aur resource scope trusted backend/database records se resolve karo; client se bheje gaye role par bharosa mat karo. |
| Access/refresh token strategy | **PREFERENCE — PENDING FINAL REVIEW** | Default preference: Supabase JWTs aur refresh lifecycle + server-side ONE KEEP app-session gate. Bina zaroorat doosra custom JWT system issue nahi karna. Provider-session ki remaining limitations clearly document karni hain. |
| Customer/vendor devices | **PREFERENCE — PENDING FINAL REVIEW** | Multiple concurrent app sessions/devices, session list, current session logout, aur other/all sessions logout controls. |
| Customer/vendor absolute app-session lifetime | **APPROVED IN DISCOVERY** | Session creation se 30 din. Activity ya token refresh deadline ko extend nahi karega. Express mein Supabase token refresh se independently enforce karna. |
| Customer/vendor inactivity timeout | **PREFERENCE** | Shuruat mein inactivity timeout nahi; lekin absolute 30-day limit phir bhi rahegi. |
| Privileged role limits | **PREFERENCE — PENDING FINAL REVIEW** | Starting proposal: Core Admin 1 active app session; District Admin 2; Customer Care 2. Values configurable hon, hard-coded nahi. |
| Privileged absolute lifetime | **PREFERENCE — PENDING FINAL REVIEW** | Core Admin 8 hours; District Admin 12 hours; Customer Care 12 hours. |
| Privileged inactivity timeout | **PREFERENCE — PENDING FINAL REVIEW** | Proposed 30 minutes. Background polling aur silent token refresh ko human activity nahi maanna. |
| Privileged MFA | **RECOMMENDATION / PREFERENCE** | Core Admin, District Admin aur Customer Care ke liye TOTP MFA required rakhne ki recommendation. Backup factor aur emergency recovery plan banana hoga. Exact rollout/recovery policy ko final approval chahiye. |
| Core Admin session replacement | **PREFERENCE — PENDING FINAL REVIEW** | Agar pehle se session active ho, to purana app session revoke karne se pehle explicit replacement confirmation aur fresh TOTP chahiye. |
| District Admin/Customer Care limit handling | **PREFERENCE — PENDING FINAL REVIEW** | Limit cross hone par oldest eligible app session auto-revoke karne ka proposal; notification aur audit bhi. Atomic concurrency controls zaroori hain. |
| Global/provider revocation | **LIMITATION ACCEPTED FOR INITIAL DESIGN** | Har protected route app-session check kare to app session revoke hote hi ONE KEEP Express APIs access deny kar sakti hain. Underlying Supabase Auth session provider-level revocation ya token/session expiry tak usable reh sakta hai. Arbitrary per-device Supabase-session revocation ka claim mat karo. |
| Data API | **LOCKED DIRECTION** | Agar clients ko direct REST/GraphQL access ki zaroorat nahi, Supabase Data API disable karo. Grants, RLS, functions, Storage aur baaki enabled services ko separately review karna hoga. |
| Database role | **LOCKED DIRECTION** | Prisma/backend runtime ke liye least-privilege PostgreSQL role banao/use karo. Supabase `service_role` key ko PostgreSQL connection string mat samajhna—dono alag credentials hain. |
| OTP/linking rate control | **PREFERENCE — PENDING FINAL REVIEW** | Identity-linking abuse ke proposed starting thresholds: per account 15 min mein 5 failed attempts; per source 15 min mein 20 attempts. In par throttling/challenge ho, automatic compromise declaration ya global logout nahi. |

## 3. Account identity model

**Selected direction:** Ek internal ONE KEEP `user_id` ek person ko represent karega. User customer ke roop mein shop/browse kar sakta hai aur vendor onboarding/approval ke baad vendor operate bhi kar sakta hai. Iska matlab yeh nahi ki har user vendor ya admin hai.

- Customer capabilities, vendor membership, branch scope, district scope aur platform-admin permissions alag authorization concepts hain.
- Session authenticated identity/session ka proof hai; current role/permission ka akela source nahi.
- Har protected API ko Supabase JWT verify karna, app session validate karna, current user status aur role/permission scope check karna, aur resource ownership/tenant scope enforce karna hoga.
- User disable/suspend ho ya permission remove ho, to backend authorization layer par change effective hona chahiye—even agar purana JWT abhi expire nahi hua.

## 4. Login methods aur expected behavior

### 4.1 Phone OTP

1. User phone number enter karega.
2. Backend/provider requests ko rate-limit karega; phone number canonical format mein normalize hoga.
3. Supabase Auth configured SMS provider se OTP bhejega, ya development mein configured fixed test number use hoga.
4. User OTP submit karega; provider expiry, attempt rules aur code correctness verify karega.
5. Success par app ko Supabase session/JWT milega aur final session design ke hisaab se backend ONE KEEP app-session record create/associate karega.
6. Phone tabhi verified mark hoga jab provider verification confirm kare. Client ka `phoneVerified: true` jaisa boolean blindly trust mat karna.

**Cost:** Development mein fixed test numbers ke liye real SMS bhejna zaroori nahi. Production SMS free assume nahi karna. Launch se pehle India-specific SMS sender/telecom requirements selected provider ke saath verify karna.

### 4.2 Google login

1. User Google login select karega.
2. Google OAuth/OIDC flow complete karega.
3. Supabase provider flow validate karke Supabase session return karega.
4. Express supported Supabase verification strategy se JWT verify karega (signature/issuer/audience/expiry aur relevant claims), phir app session aur database permissions check karega.
5. Account linking Section 5 ki policy follow karega.

Google account ko sirf client se aayi email string ke basis par identify mat karna. Provider ka stable subject/identity aur verified-email claims important hain; actual Supabase settings/configuration ko test karna.

### 4.3 Email + password

- Passwords Supabase Auth handle karega. ONE KEEP plaintext password ya apni reversible encryption mein password store nahi karega.
- Hosted sign-up ke liye email verification enabled rakho; sirf onboarding easy karne ke liye production mein disable mat karna.
- Password reset short-lived, single-use, provider-supported flow hona chahiye. Response se yeh reveal nahi hona chahiye ki specific account exist karta hai ya nahi.
- Account enumeration reduce karne ke liye generic login/reset responses use karo.

### 4.4 Numeric email OTP

- Supabase Auth ka supported email OTP flow use karo aur supported Send Email Hook/custom delivery setup ke through Resend configure karo.
- Express mein alag se handwritten OTP system mat banao jab tak explicit requirement uske liye force na kare. Agar future mein custom OTP select hota hai, to hashed codes, expiry, single use, attempt limits, rate limits, abuse monitoring aur race-safe consumption chahiye.
- Email-link/magic-link aur numeric OTP interchangeable nahi hain. Confirm karo ki configured template aur API actual numeric OTP use kar rahe hain.

### 4.5 Ek canonical account, multiple login methods

Preferred internal model: ek `user_id`, aur us user ke saath multiple verified auth identities linked ho sakti hain. Existing database/auth identity tables inspect karne ke baad hi decide karo ki unhe extend karna hai ya nahi. Sirf draft ERD mein alag naam dikhne ki wajah se duplicate table mat banana.

## 5. Account linking aur duplicate accounts

### 5.1 Same verified email: Google identity + existing email account

**PREFERENCE — PENDING FINAL REVIEW:** Smooth sign-in ke liye matching verified emails par Supabase automatic linking allow karne ki preference hai.

Conditions:
- Is par depend karne se pehle test project mein Supabase ke actual hosted behavior aur email-verification settings verify karo.
- Unverified email identity ko existing account ke saath automatically kabhi link mat karo.
- Har provider/email domain ko bina evidence ke inherently trusted ya untrusted mat samjho; verified provider claims aur documented behavior use karo.
- Suitable security events log karo, lekin tokens, passwords ya OTPs log nahi karna.

### 5.2 Phone-only account + nayi Google/email identity

- Phone identity aur Google/email identity account control prove karne ke alag tareeke hain.
- Sirf user ke kehne par assume mat karo ki Google account aur phone-only account ek hi person ke hain.
- Phone identity ko kisi doosre account mein add karne ke liye existing phone account ka control prove karwana hoga aur verify karna hoga ki Supabase exact link operation support karta hai.
- OTP verify hone ka matlab yeh nahi ki do existing Supabase user IDs ko seedha merge kiya ja sakta hai.

### 5.3 Unverified email

**PREFERRED RULE:** Unverified/uncertain email par automatic account linking block karo. User ko pehle provider-supported email verification complete karne do.

Suggested UI copy (proposed):
> Apna email verify kar lo, phir is sign-in method ko link kar paoge. Hum aapke diye hue email par verification code bhejenge.

Public error messages se account-existence ki detailed information expose mat karo.

### 5.4 Do existing accounts / business-data merge

**PREFERENCE — PENDING FINAL REVIEW:** Default mein duplicate accounts ko separate rakho. Application data automatically merge mat karo.

Reason: Orders, payments, refunds, bookings, rental records, vendor ownership, payouts aur audit history ko simple profile fields ki tarah safely merge nahi kiya ja sakta. Future consolidation flow ke liye dono accounts ka control prove karna, canonical account select karna, har record ka ownership rule define karna, financial/audit history preserve karna, idempotency aur explicit approval chahiye.

**Rejected as written:** “OTP enter hua → saara data turant merge.” OTP ek channel ka control prove karta hai; yeh do accounts ki poori history ko bina checks merge karne ki authority nahi hai.

### 5.5 Identity unlink karna

**PREFERRED RULE:** Last usable verified sign-in method unlink karna block karo. Pehle doosra method add aur verify karwao; sensitive changes ke liye recent authentication chahiye, user ko notify karo aur event audit karo.

### 5.6 Suspicious identity-linking attempts

**PREFERENCE — PENDING FINAL REVIEW:** Risk-based response rakho; sirf IP ke basis par automatic global logout nahi.

Proposed configurable thresholds:
- Ek account par 15 minutes mein 5 failed identity-link attempts → linking flow throttle/challenge karo.
- Ek source se 15 minutes mein multiple accounts par 20 attempts → suspicious source/flow throttle/challenge karo.

Yeh proposed starting values hain—universal standards nahi aur compromise ka proof bhi nahi. Shared Wi-Fi, VPN aur mobile networks false positives de sakte hain; distributed attacks multiple IPs use kar sakte hain. Thresholds configurable hon aur false-positive/abuse telemetry ke basis par tune kiye jayen.

Threshold cross hote hi account compromise declare mat karo aur unrelated users ke sessions globally revoke mat karo. High-confidence compromise ke liye alag incident process hona chahiye: affected account contain karo, uske app sessions revoke karo, jahan appropriate ho provider-level revocation karo, protected audit event banao aur safe hone par verified contact channel par notify karo.

## 6. Session architecture aur rules

### 6.1 Preferred architecture boundary

**PREFERENCE — PENDING FINAL REVIEW:** Supabase-issued JWTs/refresh lifecycle aur server-side ONE KEEP app-session gate use karo. Default mein doosra custom JWT system issue mat karo.

Har protected ONE KEEP API par:
1. Supabase JWT verify karo.
2. Verified claims se `session_id` aur authenticated subject/user identity lo.
3. Mapped app-session record find karo; missing/revoked/expired ho to reject karo.
4. Trusted server/database records se current user status aur role/permission scope check karo.
5. Resource ownership, branch/vendor/district scope aur action permissions enforce karo.
6. Ensure karo ki sensitive Auth operations bhi app-session policy ko bypass na kar saken.

Current preference mein yeh limitation accept hai: app session revoke karke ONE KEEP APIs ko immediately block kiya ja sakta hai, lekin underlying Supabase Auth session provider-level revocation ya token/session expiry tak usable reh sakta hai. Arbitrary per-device Supabase session revoke karne ka claim mat karna.

### 6.2 Session limits aur lifetime (status mixed hai)

| Role | Maximum app sessions | Absolute lifetime | Inactivity timeout | Status |
|---|---:|---:|---:|---|
| Customer | Multiple | Creation se 30 days | Shuruat mein none | 30-day absolute lifetime discovery mein approved; multiple-device preference final review pending |
| Vendor | Multiple | Creation se 30 days | Shuruat mein none | Customer jaisa; privileged financial changes par extra checks chahiye |
| Core Admin | 1 | 8 hours | 30 minutes | Proposed / review pending |
| District Admin | 2 | 12 hours | 30 minutes | Proposed / review pending |
| Customer Care | 2 | 12 hours | 30 minutes | Proposed / review pending |

30-day lifetime app-session ki fixed deadline hai: activity, API calls aur Supabase token refresh isko extend nahi karenge. Expiry par Express app session reject karega aur client ko dobara authenticate karna hoga. Supabase ke built-in session timeout controls plan ke hisaab se alag ho sakte hain; hamare application rules separate custom controls hain.

Proposed 30-minute inactivity timer sirf meaningful, user-initiated activity count kare. Background polling, notification count checks aur silent token refresh admin session ko active nahi rakhein. Proposed 5-minute activity-write throttle tabhi safe hai jab expiry check timestamp ke delay ko account kare; exact tolerance aur implementation test karna hoga.

### 6.3 Session limit ka behavior

**PREFERENCE — PENDING FINAL REVIEW:**
- **Core Admin:** Agar session already active hai, to old app session revoke karne se pehle explicit replacement confirmation aur fresh TOTP challenge chahiye.
- **District Admin/Customer Care:** Limit cross hone par oldest eligible app session automatically revoke karo, phir naya session allow karo. Notification aur audit bhi ho.
- **Customers/vendors:** Multiple sessions allow hon.

Limits ko atomic aur concurrency-safe tareeke se enforce karna hoga. Sirf Prisma transaction serialization guarantee nahi karti: per-user locking/serializable logic use karo aur transaction ke andar limit dobara check karo. Simultaneous login requests configured limit se zyada sessions create nahi kar paani chahiye.

### 6.4 Device/session management

Target features (final review pending):
- Active ONE KEEP app sessions/devices ki list, last activity aur sanitized device metadata ke saath.
- Current device se logout.
- Baaki devices se logout.
- Sabhi devices se logout.
- Selected ONE KEEP app session revoke karna—jahan server app-session gate enforce kar sake.

Device name/user-agent sirf descriptive metadata hain; identity proof nahi, aur spoof bhi ho sakte hain.

### 6.5 Supabase token-revocation limitation

- App session revoke karne par Express next protected API request deny kar sakta hai, bas har route app-session state check kare.
- Supabase refresh token revoke karne se future refresh rukta hai; pehle issue hua access JWT apni `exp` expiry tak cryptographically valid reh sakta hai.
- Supabase sign-out scopes mein `local`, `others` aur `global` shamil hain. Broad scopes selected single app session se zyada sessions ko affect kar sakte hain. Har arbitrary device ke liye universal provider-revoke operation available hai, aisa pretend mat karo.
- Backend `401` aane par UI kuch der signed-in dikh sakti hai; client ko local app state clear karke zaroorat par re-authentication start karna hoga.

### 6.6 Core Admin session replacement flow

1. Naya device Supabase se first-factor sign-in complete karta hai.
2. Backend existing app session ko turant revoke nahi karta; naya session pending rehta hai.
3. UI clearly batati hai ki purana ONE KEEP session replace hoga.
4. Core Admin replacement confirm karta hai aur fresh TOTP challenge complete karta hai.
5. Backend JWT, identity, pending replacement intent, new session ID, target old session, MFA evidence/freshness, current admin role aur permissions validate karta hai.
6. Per-user serialization ke saath database transaction old app session ko recheck karke atomically old session revoke, new session activate aur audit event write karti hai.
7. Verified channel se admin ko notification bhejo; old session ki next protected API call deny honi chahiye.
8. Confirmation ya MFA fail/expire ho to old app session active rahe aur replacement active na bane.

### 6.7 Admin inactivity aur logout ki caveats

- “30-minute inactivity” ka matlab koi qualifying user action na hona hai—not ki kisi bhi type ki request na aayi ho.
- Background routes server-configured hon; client `is_background: true` bhejkar security policy khud select na kar sake.
- Database mein session flag badalne se Express ke bahar pehle se issued JWT automatically invalidate nahi hota. ONE KEEP ke saare sensitive routes ko same guard se pass hona hoga.
- Session record revoke hone se pehle shuru ho chuki in-flight request zaroori nahi ki cancel ho.

## 7. TOTP aur privileged-account security — simple explanation

**TOTP** ka full form *Time-based One-Time Password* hai. Authenticator app (jaise Google Authenticator ya Microsoft Authenticator) ek shared secret aur current time ke basis par short numeric code generate karti hai. User current code enter karta hai, jisse prove hota hai ki uske paas enrolled authenticator ka access hai. Code regular interval par change hota hai—commonly lagbhag har 30 seconds—aur server allowed time window mein usko verify karta hai.

TOTP, email OTP aur SMS OTP se alag hai:
- **Email/SMS OTP:** Code email ya phone channel ke through deliver hota hai.
- **TOTP:** Authenticator app enrolled secret se code locally generate karti hai; har challenge par SMS/email bhejna zaroori nahi.
- **Google login** ek sign-in method hai; **Google Authenticator** bas TOTP generate karne wali app ka example hai. Naam milta-julta hai, lekin features alag hain.

### 7.1 Privileged MFA enrollment

Recommended flow (final approval pending):
1. User normal sign-in method se login karta hai.
2. Privileged user security settings/onboarding mein MFA enrollment start karta hai.
3. Supabase authenticator register karne ke liye QR code/secret return karta hai.
4. User QR scan karta hai aur current TOTP code enter karta hai.
5. Backend/provider code verify karta hai; tabhi factor active hota hai.
6. Enrollment complete maanne se pehle backup-factor/emergency recovery plan confirm karo.
7. Privileged APIs ko server-side par suitable MFA assurance level (`aal2`) require karna chahiye; sirf UI par enforce karna enough nahi.

Sirf stale `aal2` claim se prove nahi hota ki sensitive action ke liye MFA sufficiently recent thi. High-risk operations par authentication-method/timestamp evidence check karo aur defined time window ke andar fresh challenge require karo.

### 7.2 Backup aur authenticator kho jaane par recovery

- Supabase documentation ke mutabik MFA recovery codes provide nahi hote; alag se accessible backup TOTP factor register karo.
- Agar saare enrolled factors lost ho jaayen, neeche diya controlled emergency recovery process use karo.
- Normal Customer Care ko directly privileged MFA reset karne ki permission mat do.

**PREFERENCE — PENDING FINAL REVIEW:**
- Jahan practical ho, dual approval required ho.
- Agar genuine verified emergency mein second approver available na ho, pre-authorized emergency operator tabhi proceed kare jab stronger independent identity evidence, restricted actions, immediate alerting aur mandatory independent post-incident review ho.
- Affected sessions revoke karo, safe hone par verified channels ko notify karo, MFA re-enrollment require karo aur recovery ke baad privileged actions review karo.
- Alag se secured, pehle se designated break-glass admin identity rakho—independent credentials/MFA, restricted use, alerts aur periodic recovery tests ke saath. Yeh shared everyday admin account nahi hoga aur authorization rules bypass nahi karega.

## 8. Account recovery policy

**PREFERENCE — PENDING FINAL REVIEW:** Hybrid recovery model.

| Case | Proposed behavior |
|---|---|
| Phone kho gaya; Google/email method available hai | Existing verified method se sign-in; re-authenticate karo, naya phone verify karke update karo. Lost-device app sessions revoke karne aur existing verified contacts ko notify karne par bhi vichaar karo. |
| Email access nahi; verified phone available hai | Phone se authenticate karo; naya email add aur verify karo; sensitive identity changes ke liye recent authentication require karo. |
| Phone aur email dono inaccessible hain | Audited Customer Care-assisted identity verification. Sirf naye number par OTP milna account ownership ka sufficient proof nahi. |
| Vendor account recovery | Customer recovery checks ke saath zaroorat ke hisaab se extra business/ownership checks; payout-bank changes ko fresh authentication aur notifications/restrictions se protect karo. |
| Admin ka ek TOTP device lost hai | Pehle se verified backup factor use karo. |
| Admin ke saare TOTP factors lost hain | Controlled emergency recovery aur approval process; normal support-ticket action nahi. |

Support workflow account takeover ka shortcut nahi banna chahiye. Public error messages account existence reveal na karein; evidence aur authorization server-side check hon; recovery actions audit hon.

## 9. Login, OTP aur security email/message plan

**Important status:** OTP length/expiry/attempt counts, resend quotas, email wording, message timing aur final templates abhi **approve nahi hue**. Neeche team review ke liye recommended starting policy hai—not Supabase defaults ka claim.

### 9.1 Recommended starting guardrails (LOCKED NAHI)

| Action | Proposed initial guardrail | Limit hit ho to response |
|---|---|---|
| Email/phone OTP request | Har destination par 60-second resend cooldown; har destination ke liye 15 minutes mein max 3 sends; extra IP/account/device risk limits | Naya code mat bhejo; generic wait message do. Har repeated attempt par email mat bhejo. |
| OTP verification | Har challenge par 5 incorrect attempts, uske baad challenge invalidate; naya challenge required | Generic error; repeated challenge creation/verification ko rate-limit karo. |
| Password login | Configurable account/source/device rate limits; generic failure response | Temporary backoff/challenge; caller ko mat batao ki email account exist karta hai ya nahi. |
| Identity-link failures | Ek account par 15 minutes mein 5 failed attempts | Sirf linking flow throttle/challenge; automatic global logout nahi. |
| Source se linking attempts | Ek source par 15 minutes mein 20 attempts | Flow/source throttle/challenge; shared IP akela sab accounts revoke karne ka evidence nahi. |
| Security email | Confirmed high-confidence security events aur important identity/security changes par bhejo; duplicate alerts deduplicate karo | Har low-risk failed attempt par spam mat bhejo. Notification limit ho tab bhi audit event preserve karo. |

**OTP expiry:** Numeric OTP ke liye short expiry choose karo (suggested 5 minutes), aur flow ke hisaab se provider configuration use karo. Production numbers lock karne se pehle Supabase project settings aur provider rate limits verify karo. Yeh assume mat karo ki Supabase defaults upar diye proposed values ke barabar hain.

Koi threshold apne aap user ko compromised classify nahi kare. Account-wide session revoke karne se pehle strong evidence aur correlation chahiye. Logs mein raw OTPs, passwords, access tokens, refresh tokens, Google ID tokens ya Authorization headers kabhi nahi hone chahiye.

### 9.2 Proposed email templates (DRAFT COPY — FINAL NAHI)

Neeche templates sirf examples hain. Final brand tone, localization, support URL, sender/domain, legal footer, deduplication aur exact send conditions approve karni baaki hain.

#### A. Numeric email OTP / email verification
**Trigger:** User explicitly email OTP request kare ya email verify karna ho.  
**Mat bhejo:** Har rapid click par; pehle cooldown aur quotas apply karo.

**Subject:** Your Wynkie verification code

**Body:**
> Hi,  
> Aapka Wynkie verification code **{{OTP_CODE}}** hai. Yeh **{{OTP_EXPIRY_MINUTES}} minutes** mein expire hoga aur sirf ek baar use ho sakta hai.  
> Agar aapne code request nahi kiya, to email ignore kar sakte hain. Yeh code kisi ke saath share na karein—even agar koi Wynkie se hone ka claim kare.  
> — Team Wynkie

#### B. Password-reset email
**Trigger:** Auth provider password-reset request accept kare. Bahar se response generic rakho, chahe email registered ho ya nahi.

**Subject:** Reset your Wynkie password

**Body:**
> Hi,  
> Humein aapka Wynkie password reset karne ki request mili hai. Aage badhne ke liye yeh secure reset link/code use karein: {{RESET_ACTION}}  
> Agar aapne request nahi ki thi, to email ignore kar dein. Reset complete hone tak password change nahi hoga.  
> — Team Wynkie

#### C. New sign-in / new device notification
**Trigger:** Decide karna baaki hai ki har successful new-device login par notify karein ya sirf privileged/high-risk sign-ins par. Recommended baseline: privileged sign-ins par hamesha notification; normal customer notification configurable ho taaki unnecessary emails na aayein.

**Subject:** New sign-in to your Wynkie account

**Body:**
> Hi,  
> Aapke Wynkie account mein {{TIMESTAMP_WITH_TIMEZONE}} par {{DEVICE_SUMMARY}} se naya sign-in detect hua.  
> Agar yeh aap the, to kuch karne ki zaroorat nahi. Agar pehchaan mein nahi aa raha, Wynkie app/website ko directly open karein, active sessions review karein, unknown sessions sign out karein aur account secure karein.  
> Hum kabhi reply mein password ya OTP nahi maangenge.  
> — Team Wynkie Security

#### D. Core Admin session replaced
**Trigger:** Purana Core Admin app session successfully replace ho.

**Subject:** Your Wynkie administrator session was replaced

**Body:**
> {{TIMESTAMP_WITH_TIMEZONE}} par ek naye administrator sign-in ne purane Wynkie app session ko replace kiya.  
> Agar aapne yeh initiate kiya tha, to koi action zaroori nahi. Agar aapne nahi kiya, designated security administrator se turant contact karein aur emergency account-recovery process follow karein.  
> Event reference: {{EVENT_ID}}  
> — Wynkie Security

#### E. Suspicious identity-linking activity — sirf high-confidence case
**Trigger:** Unauthorized identity link confirm ho ya high-confidence compromise ho—not sirf ek failed attempt ya shared IP activity.

**Subject:** Security alert for your Wynkie account

**Body:**
> Humein {{TIMESTAMP_WITH_TIMEZONE}} par aapke Wynkie account mein identity-linking activity mili hai jise review karna zaroori hai. Precaution ke taur par affected Wynkie app sessions sign out kiye gaye ho sakte hain.  
> Wynkie ko directly open karein, verified method se sign in karein, linked sign-in methods aur active sessions review karein. Kuch unfamiliar lage to recovery steps follow karein.  
> Kisi ke saath OTP ya password share na karein.  
> Event reference: {{EVENT_ID}}  
> — Wynkie Security

#### F. Email/phone identity changed
**Trigger:** Verified identity/contact details successfully change hon.

**Subject:** Your Wynkie account details were updated

**Body:**
> {{TIMESTAMP_WITH_TIMEZONE}} par aapke Wynkie account se linked verified {{CONTACT_TYPE}} change kiya gaya.  
> Agar aapne yeh change kiya, to action ki zaroorat nahi. Agar aapne nahi kiya, possible ho to verified method se sign in karein aur official app/website ke through Wynkie support/security se contact karein.  
> Event reference: {{EVENT_ID}}  
> — Team Wynkie Security

#### G. Admin MFA reset/recovery
**Trigger:** Privileged MFA recovery complete ho; safe hone par pre-existing verified contact channels par bhejo.

**Subject:** Administrator security recovery completed

**Body:**
> {{TIMESTAMP_WITH_TIMEZONE}} par Wynkie administrator account ke liye MFA recovery action complete hua. Account ko dobara MFA setup karna pad sakta hai aur affected sessions sign out hue ho sakte hain.  
> Agar aapne recovery initiate nahi ki, designated security administrator se turant contact karein.  
> Event reference: {{EVENT_ID}}  
> — Wynkie Security

### 9.3 Kin actions par email jaana chahiye?

**Recommended baseline, approval pending:**
- Eligible request rate limits pass karne ke baad hi verification/reset email bhejo.
- Har wrong OTP ya har rate-limit event par email mat bhejo.
- Successful contact/identity changes aur privileged session replacement par notify karo.
- High-confidence suspicious linking/account compromise par notify karo aur duplicate alerts deduplicate karo.
- Admin MFA reset/emergency recovery par notify karo.
- Har successful privileged sign-in par notification dene ka option consider karo.
- Email na bhi bhejo, security-relevant events protected audit logs mein record karo.
- Transactional outbox/retry mechanism use karo, taaki temporary Resend failure se important security notification silently lose na ho. Outbox payload/logs mein OTPs ya secrets mat rakho.

### 9.4 Security event audit fields (candidate)

Nayi table add karne se pehle existing audit/event models inspect karo. Candidate fields: event ID, timestamp, actor/target internal user IDs, event type/outcome, reason/risk rule, safe correlation ID, sanitized source/client metadata, action taken, notification result aur reviewer. Access protect karo; retention define karo; secrets log mat karo. “Immutable” tabhi kehna jab database permissions/triggers ya separately protected append-only log store required protection enforce kare.

---

# PART B — CART AUR GUEST ACCESS

## 10. Public aur authenticated product behavior

| Feature | Login required? | Current status |
|---|---|---|
| Public products browse/search | Nahi | User requirement stated |
| Shops/vendor profiles browse karna | Nahi | User requirement stated |
| Public services/rentals browse karna | Nahi | User requirement stated |
| Public reviews dekhna | Nahi | Public browsing ke saath consistent recommendation; implementation se pehle product policy verify karo |
| Review post karna | Haan | User requirement stated |
| Post/content item like karna | Haan | User requirement stated |
| Comment karna | Haan | User requirement stated |
| Shop ke map/navigation directions kholna | Haan | User requirement stated |
| Device GPS/location use karna | Alag OS permission | Login ka matlab location permission nahi |
| Guest cart aur booking details prepare karna | Shuruat mein login nahi | Preference final review pending |
| Checkout/payment/booking confirmation | Haan | Preference final review pending |

Protected actions ka login enforcement server-side hona chahiye, sirf frontend button hide/disable karke nahi. Public read endpoints sirf intended public fields expose karein, validation aur rate limits ke saath. Vendor profile ke har field ko public assume mat karo.

### 10.1 Map login flow

**PREFERENCE — PENDING FINAL PRODUCT-FLOW REVIEW:**
1. User bina login shop browse karta hai.
2. User **Map / Directions** tap karta hai.
3. Website/app user ko sign in karne ko kehti hai.
4. Successful login ke baad wahi exact shop/map/directions state restore karo aur destination preserve rakho.
5. Open redirect prevent karne ke liye sirf validated internal route/state ya opaque intent preserve karo—not arbitrary user-supplied redirect URL.
6. Agar current location chahiye, to location permission alag se maango. Login GPS consent nahi hai.

## 11. Guest cart direction

**PREFERENCE — PENDING FINAL REVIEW:** Server-side guest cart use karo jiska token random, unguessable aur opaque ho. Login se pehle cart ko user identity se separate rakho.

### 11.1 Token handling

- Cryptographically secure random token use karo; recommendation: kam se kam 256 bits entropy.
- Database mein raw token nahi, uska one-way hash/verifier store karo.
- Token URL, analytics payload, logs ya error message mein mat daalna.
- **Web:** Properly configured Secure/HttpOnly cookie aur cookie-authenticated state-changing requests ke liye CSRF protection use karo.
- **React Native:** Sensitive token ke liye plain AsyncStorage ke bajaye OS-backed secure storage use karo.
- Cart transfer successful hone par guest token rotate/invalidate karo; failed merge se token time se pehle consume nahi hona chahiye.
- Guest token sirf us guest cart ka access de—profile, orders, addresses, payments ya doosre private resources ka nahi.
- Guest cart creation aur write endpoints par abuse controls lagao.

### 11.2 Guest-cart lifetime

**PREFERENCE — PENDING FINAL REVIEW:**
- Qualifying activity na ho to 7 din baad expire.
- Creation se 30 din ki hard absolute expiry; activity is cap ko extend nahi karegi.
- Expiry backend par enforce karo; cleanup job sirf storage hygiene ke liye hai, sole enforcement mechanism nahi.
- Decide karna baaki hai ki cart dekhna, items add/remove karna aur merge preview ko activity maana jayega ya nahi. Sirf background polling se expiry extend nahi honi chahiye.

### 11.3 Guest cart, booking draft aur checkout

**PREFERENCE — PENDING FINAL REVIEW:**
- Public user guest cart mein products add kar sake aur login ke bina service/rental booking details prepare kar sake.
- Checkout/payment ya booking confirmation se pehle login zaroori hoga.
- Cart mein product add karne se stock reserve nahi hota.
- Service/rental draft prepare karne se timeslot ya rental asset reserve nahi hota.
- Confirmation/checkout par price, availability, branch eligibility, policy aur required contact verification dobara validate karo.
- Login ke baad guest cart transfer, account merging se alag hai. Guest aur authenticated user ke account records ko blindly merge mat karna.

## 12. Guest-cart merge: commit se pehle preview

**PREFERENCE — PENDING FINAL REVIEW:** Agar guest cart aur existing account cart dono mein items hain, to combined-cart preview dikhao; final account cart save karne se pehle user conflicts review kare.

### 12.1 Duplicate item ki identity

Sirf display name dekh kar duplicate items combine mat karo. Same line identify karne ke liye exact sellable identity (jaise listing variant ya menu item), same branch/location aur normalized configuration/modifier selections use karne ka proposal hai. Size/pack/SKU, paid modifiers ya branch alag ho to separate rakho—jab tak exact equivalence prove na ho.

### 12.2 Same item, same branch

**PREFERENCE — PENDING FINAL REVIEW:** Preview mein guest aur account cart ki quantities ka sum propose karo. Effective quantity cap exceed ho to conflict dikhao aur user se adjust/resolve karwao. Quantity silently truncate mat karo.

### 12.3 Same product, different branch

**PREFERENCE — PENDING FINAL REVIEW:** Branch-specific lines separate rakho. Branch silently switch kabhi mat karo. Merge preview mein user choose kar sake ki kaunsi line keep/remove karni hai; checkout par selected branch, price aur stock validate honge.

### 12.4 Quantity rules

**PREFERENCE — PENDING FINAL REVIEW:** Category defaults ke saath listing-level overrides allow karne ka proposal hai, lekin platform-enforced limits ke andar. Har sellable item active hone se pehle effective unit, minimum, maximum aur increment/step define hona chahiye. Weighted items ke liye compatible unit aur explicit fractional precision chahiye. Exact category numeric values abhi **NOT DECIDED** hain.

Model karne ke liye examples (approved values nahi): countable item → integer quantity only; weighed product → configured unit/precision; menu item → countable quantity + exact modifier configuration; rental/service → normal product quantity merge se alag availability/booking rules.

### 12.5 Stale price aur unavailable items

- Client se aayi price trusted nahi hai.
- Merge preview current server-side listing price use kare aur price change dikhaye.
- Preview ke baad price badhe to aage badhne se pehle user ki renewed acknowledgement chahiye.
- Unavailable items conflict ke roop mein dikhao; silently delete ya substitute mat karo.
- Preview aur confirmation ke beech inventory/price change ho sakta hai; confirmation par aur zaroorat ke hisaab se checkout par revalidate karo.
- Merge stock reserve nahi karta. Checkout existing atomic reservation rules/mechanism use karega.

### 12.6 Transaction safety aur idempotency

Proposed merge-confirmation flow:
1. Read-only preview banao aur version/revision ya equivalent conflict-detection reference do.
2. Confirmation par user authenticate karo aur guest token ki ownership/validity verify karo.
3. Relevant carts dobara read/lock karo; cart revisions, item identity, quantity caps, current prices aur availability-related conflicts re-evaluate karo.
4. Proper locking/serialization ke saath PostgreSQL transaction mein merge apply karo, operation result record karo aur guest token consume/revoke karo.
5. Koi bhi step fail ho to saari merge changes rollback hon; partial merge ya token jaldi consume nahi hona chahiye.
6. Merge attempt ke liye idempotency key use karo. Same key + same request aaye to previous result return karo; same key + different payload ho to reject karo. Retry se quantity double add nahi honi chahiye.
7. Preview stale ho to silently changes accept karne ke bajaye updated preview return karo.
8. Successful commit ke baad browser cookie ya mobile token clear/rotate karo aur guest token consumed mark karo. Repeated calls safe hon.

Sirf Prisma transaction race conditions apne aap solve nahi karti. Proper row locks/serialization, deterministic lock order, conflict handling aur concurrent requests ke tests chahiye.

## 13. Current schema — kya known hai aur kya unknown

Project ki reports/earlier design references mein yeh cheezein mention hui hain:
- `carts` aur `cart_items`.
- `checkout_sessions` aur `inventory_reservations`.
- `inventory_balances` with `on_hand_qty`, `reserved_qty`, aur shared online/POS inventory.
- Earlier requirements documentation mein `listing_variants.is_weighted` aur `listing_variants.quantity_unit`.
- Latest audit summary mein quantity precision `numeric(12,3)` aur money precision `numeric(12,2)` report hui thi.
- Earlier ERD mein `order_items.quantity` aur historical item/price snapshots.

**VERIFY BEFORE BUILDING:** Upar wali references se prove nahi hota ki har field current live schema mein present hai. Actual `prisma/schema.prisma`, migrations aur live database ko read-only field-by-field inspect karna hoga. Specially verify karo:
- Current `CartItem` mein quantity, selected branch/location, configuration/modifier aur price observation/version fields hain ya nahi.
- Category defaults/listing-level quantity min/max/step fields already exist karte hain ya nahi.
- Cart, inventory, checkout, `OrderItem`, returns aur POS mein quantity type/precision/constraints consistent hain ya nahi.
- `auth_sessions`/`refresh_tokens`/`auth_identities` models exist karte hain ya nahi, aur kaunse extend hone chahiye.
- Existing audit/outbox/idempotency mechanisms reuse ho sakte hain ya nahi.

Sirf purane ERD ke basis par duplicate tables create ya migrations apply mat karo.

## 14. Cart, inventory, checkout aur POS ke liye shared quantity contract

Proposed consistency principle: ek server-side policy module/service quantity semantics ko sab jagah consistently validate kare; database constraints important invariants ko protect karein.

| Flow | Expected validation |
|---|---|
| Cart add/update | Unit, minimum, maximum, step aur precision; sellable/branch relationship validate; stock reserve nahi karna |
| Guest-cart merge | Same quantity rules; exact duplicate identity; cap conflict preview mein; idempotent merge |
| Checkout | Price, stock, listing status, branch aur quantity revalidate; atomic reservation; overselling roko |
| POS sale | Wahi branch `inventory_balances` aur quantity rules use hon; alag uncoordinated stock count nahi |
| Cancellation/return/adjustment | Lifecycle aur fulfilled/refunded quantity ke against validate; auditable movement aur balances consistently update |
| Weighted items | Compatible units aur configured precision; silently round ya truncate kabhi nahi |

Earlier audits mein kuch snapshots ke liye reservation lifecycle/concurrency gaps report hue the. Assume mat karo ki latest code mein woh sab fix ho gaye—implementation se pehle current code aur tests verify karo.

---

# PART C — REJECTED YA AVOID KIYE GAYE APPROACHES

## 15. Authentication approaches jo isi form mein adopt nahi karni

1. **Har login method ke liye alag internal user account banana** — avoid. Isse duplicate identities aur fragmented order/vendor history ka risk hai. Ek canonical user identity aur multiple verified methods prefer hain.
2. **Client ke role ya `isAdmin` flag ko trust karna** — reject. Role/permissions server-side records se resolve aur enforce hone chahiye.
3. **Backend app session revoke hone ka matlab underlying Supabase session bhi definitely revoke hua** — incorrect. Express app-session gate ONE KEEP APIs block kar sakta hai; provider session/JWT ki limitation separately samajhni hogi.
4. **Har session/device ko Supabase provider par arbitrary revoke kar sakte hain, aisa claim karna** — avoid. Available sign-out scopes aur exact provider behavior verify karo.
5. **Production SMS OTP ko guaranteed free assume karna** — reject. Test numbers aur production SMS delivery/cost alag cheezein hain.
6. **Supabase Auth ke hote hue bina need custom password/OTP stack banana** — avoid. Isse password security, expiry, replay protection, rate limiting aur recovery ka extra burden aata hai.
7. **Shared IP par threshold cross hote hi saare users ko logout karna** — reject. Shared IP false positives de sakta hai aur denial-of-service attack ke liye use ho sakta hai.
8. **Last verified login method unlink karne dena** — reject. User recovery route ke bina account se lock out ho sakta hai.
9. **Shared everyday break-glass admin account ya unrestricted Customer Care MFA reset** — reject. Accountability/separation of duties kharab hoti hai aur recovery bypass ban jata hai.
10. **Explicit policy/grant review ke bina Supabase Data API se business tables directly expose karna** — prohibited. Zaroorat na ho to Data API disable karo; grants, RLS, functions aur doosri Supabase services alag se review karo.
11. **Supabase service-role key ko Prisma PostgreSQL connection URL ke roop mein use karna** — incorrect. Prisma ko PostgreSQL credentials/connection string chahiye. Service-role API key aur database role alag secrets hain.
12. **Login sirf frontend mein enforce karna** — reject. Hidden button access control nahi hota. Express ko authentication aur authorization enforce karni hogi.
13. **Login ke baad arbitrary redirect URL use karna** — reject. Open redirect prevent karne ke liye sirf validated internal destination/state preserve karo.

## 16. Kaunse decisions abhi open hain? (Khud se assume mat karna)

### Authentication
- Numeric OTP expiry, verification attempts, resend cooldowns aur quotas.
- Kya sab privileged roles ko fixed launch date tak TOTP enroll karna compulsory hoga aur exact onboarding gate kya hoga.
- TOTP backup-factor requirements aur emergency operator ke evidence rules.
- Role-wise final app-session limits/expiry/inactivity rules aur limit exceed hone par exact behavior.
- Har customer sign-in par notify karna hai ya sirf high-risk/privileged sign-ins par.
- Final security email copy, localization, deduplication aur send conditions.
- Hosted project mein Supabase automatic identity linking ka final behavior/configuration.
- Vendor contact/business verification rules, category ke hisaab se.
- Account deletion, data retention aur support verification policy.

### Cart
- Guest-cart persistence/expiry aur merge preview behavior ki final approval.
- Har category ke exact min/max/step defaults aur allowed unit conversions.
- Menu options/modifiers aur product bundles ke liye exact duplicate-line key.
- Kya guest multiple devices ke beech cart save/share kar sakta hai (current proposal: opaque token separate rahe aur access token holder tak limited ho).
- Booking draft persistence aur expiry rules.
- Live Prisma models mein currently kaunse fields hain—verify karna zaroori hai.

---

# PART D — TESTING AUR RELEASE GATES

## 17. Auth acceptance-test matrix (future test plan mein zaroor ho)

- Invalid, expired, reused aur allowed attempts se zyada use kiye gaye OTP reject hon; web/mobile par rate limits consistent hon.
- Google JWT server-side validate ho; client-supplied email/role/user ID ko proof na maana jaye.
- Unverified email existing account se auto-link na ho.
- Matching verified email ke liye actual tested Supabase auto-linking behavior follow ho.
- Phone-only identity linking mein existing account control ka proof maanga jaye; duplicate accounts blindly merge na hon.
- Last verified identity ko replacement verified method ke bina unlink na kiya ja sake.
- Har protected API invalid JWT, expired/revoked app session, disabled account, insufficient permission ya wrong tenant/branch scope ko reject kare.
- Activity ya token refresh se 30-day absolute app-session expiry extend na ho.
- Privileged 30-minute inactivity policy configured background polling ko ignore kare.
- Simultaneous logins role-configured session limits cross na kar paayein; transaction/locking race tests hon.
- Core Admin replacement ke liye explicit intent + fresh TOTP evidence required ho; failed/stale intent old session ko active rakhe.
- App-session revoke next Express request block kare; tests explicitly verify karein ki chosen flow ke mutabik provider revocation/expiry tak underlying Supabase token refresh/verify ho sakta hai.
- Admin MFA reset approved recovery path require kare; sessions sahi handle hon, notifications/audit kaam karein aur MFA re-enrollment compulsory ho.
- Email failures retry/monitor hon aur logs mein OTPs/tokens leak na hon.
- Public product/shop/service browsing login ke bina chale; map directions, likes, comments, review posting, checkout aur booking confirmation selected auth gates enforce karein.

## 18. Cart acceptance-test matrix (future test plan)

- Guest token cryptographically random ho, raw form mein store/log na ho, backend expiry enforce kare aur token cart ke bahar kisi resource ka access na de.
- Guest cart configured inactivity deadline aur hard absolute deadline par expire ho; activity absolute cap extend na kare.
- Same exact variant + same branch + same normalized options ka quantity preview ke hisaab se merge ho; different variants/branches separate rahein.
- Quantity cap/step/precision violations conflict ke roop mein dikhaye jaayein, silently truncate/round na hon.
- Price change aur unavailable item preview mein dikhein; stale revision ke saath confirmation updated preview return kare.
- Same idempotency key ke repeated merge requests quantity double add na karein.
- Concurrent merge/login/cart update partial merge na karein aur guest token time se pehle consume na ho.
- Successful merge guest token rotate/consume kare; replay old guest cart expose ya modify na kare.
- Merge stock reserve na kare; checkout price/inventory revalidate karke atomically reserve kare.
- POS aur online checkout concurrent load mein same branch inventory safely update karein.
- Guest-to-account merge guess/reuse kiye gaye token se kisi aur user ka cart transfer ya reveal na kar sake.

## 19. Security aur database release gates

Koi bhi public API live karne se pehle:
- Actual Prisma schema aur migration history read-only inspect karo; existing session/cart/quantity/audit/idempotency models verify karo.
- Supabase Data API configuration verify karo aur confirm karo ki disable hone par REST/GraphQL application tables expose nahi kar rahe.
- Least-privilege PostgreSQL runtime role banao; grants aur RLS behavior test karo. `BYPASSRLS` assume karke limited role mat banao—RLS enabled aur policies zero hon to queries default-deny ho sakti hain; authorization/grant/RLS strategy ko reconcile karna hoga.
- Supabase service-role aur DB credentials sirf server-side managed environment secrets mein rakho; web/mobile bundles mein kabhi nahi.
- Controllers public karne se pehle centralized authentication, session-validation, RBAC/resource-scope middleware implement karo.
- HTTPS, strict CORS allow-list, cookie auth ho to secure cookies/CSRF, payload validation, rate limiting, safe errors, security headers aur secret-free logs rakho.
- Disposable/staging database par tests karo aur real PostgreSQL ke against concurrency test karo; sirf mocks par rely mat karo.
- Audit events aur mail delivery observable hon; failure ke liye retry/alerts ho.
- Backups, restore test, secret rotation, incident response aur dependency updates launch requirements hain.

---

# PART E — TEAM SUMMARY

## 20. Team ke liye one-minute summary

Humne initial identity provider ke liye Supabase Auth Free, auth emails ke liye Resend aur chaar login methods select kiye hain: phone OTP, Google, email/password aur numeric email OTP. ONE KEEP ek canonical internal user identity rakhega, jabki customer/vendor capabilities aur authorization alag rahenge. Express Supabase JWT verify karega aur server-side app-session gate, current RBAC, tenant scope aur custom absolute expiry enforce karega. Customer/vendor sessions ka proposed/approved absolute lifetime 30 days hai. Privileged sessions ke liye stricter role-based limits aur TOTP MFA recommended direction hain, lekin detailed rules final review ke pending hain. Hum explicitly accept karte hain ki ONE KEEP app session revoke karne se underlying Supabase Auth session ka arbitrary per-device revocation guaranteed nahi hota.

Public product/shop/service discovery login ke bina available hogi. Shop ke map/directions kholna, review post karna, like/comment karna, checkout aur booking confirmation ke liye login chahiye. Guest carts aur booking drafts ko login ke bina allow karne ka proposal hai; guest cart opaque server-side token use karega. Login par guest cart aur account cart dono mein items hon to preview dikhega aur user conflicts review karega. Exact quantity rules, kuch expiry values, final email copy/rate limits aur current schema ke fields abhi approval/verification maangte hain.

**Is document se koi implementation prompt ya database migration authorize nahi hoti.** Next step open items ko review/approve karna, actual schema inspect karna, final requirements spec banana, aur uske baad hi implementation prompt plan banana hai.

## 21. Source references

- Supabase user sessions aur session controls: https://supabase.com/docs/guides/auth/sessions
- Supabase sign-out scopes aur JWT expiry limitation: https://supabase.com/docs/guides/auth/signout
- Supabase TOTP MFA enrollment/challenge/verify: https://supabase.com/docs/guides/auth/auth-mfa/totp
- Supabase MFA assurance levels: https://supabase.com/docs/guides/auth/auth-mfa
- Supabase identity linking: https://supabase.com/docs/guides/auth/auth-identity-linking
- Supabase Send Email Hook / Resend: https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook
- Supabase auth email delivery restrictions / custom SMTP: https://supabase.com/docs/guides/auth/auth-smtp
- Supabase test auth flows: https://supabase.com/docs/guides/auth/testing-auth-flows
- Supabase Data API security aur grants/RLS: https://supabase.com/docs/guides/api/securing-your-api
- Resend pricing: https://resend.com/pricing
- OWASP Session Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- OWASP Authentication Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- OWASP Input Validation Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html
- PostgreSQL explicit locking: https://www.postgresql.org/docs/current/explicit-locking.html
- PostgreSQL transaction isolation: https://www.postgresql.org/docs/current/transaction-iso.html
- Prisma transactions: https://www.prisma.io/docs/orm/prisma-client/queries/transactions



---

# Appendix B — Complete ERD Blueprint v1 (source, verbatim)

# ONE KEEP — Complete Modular ERD Blueprint v1

**Database:** PostgreSQL on AWS RDS  
**ORM:** Prisma  
**Files/media:** Amazon S3 with CDN delivery  
**ID convention:** UUID primary keys  
**Money:** `NUMERIC(12,2)` plus explicit `currency` (default `INR`)  
**Time:** `TIMESTAMPTZ` stored in UTC; retain each location's time zone for schedules.

> This is the logical ERD and implementation blueprint, not a production migration. It is deliberately modular: the MVP should build the core modules first, while social, advanced ads, visual AI, private calls and split-pay group shopping can be enabled in later phases. Mermaid diagrams can be previewed in VS Code with a Mermaid extension or in a Markdown renderer that supports Mermaid.

## 0. Product and data-model decisions represented here

- One user account can act as a customer, vendor staff member, rider or platform admin, subject to separate permissions. Platform admin does not automatically mean vendor owner.
- One vendor can operate multiple shops/branches and publish multiple products, restaurant menu items, services and rental listings.
- The shared catalogue holds canonical product identity and approved shared images. Vendor listings hold vendor-specific offers; branch inventory and optional branch price overrides are separate.
- A product listing must have a valid identity, price, stock/availability and a suitable approved image before being published. AI illustrations may be used only as clearly labelled illustrations—not represented as photographs of the actual item.
- The product/grocery checkout supports multiple vendors, with one customer-facing payment/order group and separate vendor orders. Each vendor shipment/fulfilment remains independently trackable. Restaurant order lines can use the same order grouping, while service bookings and rental reservations keep their own lifecycle and payment context.
- Checkout stock reservations last **5 minutes** by default and are released on expiry. Online and POS stock changes update the same branch inventory immediately.
- Vendor settlement/payout eligibility occurs after delivery and applicable settlement, refund-risk and dispute checks. Minimum payout threshold should be configurable; ₹500 is a proposed starting value, not a hard-coded assumption.
- The platform charges commission on fulfilled item subtotal and adjusts commission for refunded/cancelled items. Direct-pay services use lead-based monetisation in the MVP; direct payments are not falsely recorded as platform-collected payments.
- Vendor-defined return/replacement windows are snapshotted onto each order line at purchase time, subject to platform minimum rules and applicable law. Existing orders must not silently inherit a later policy edit.
- Closed-shop orders are never silently queued. The customer must accept a next-available slot or explicitly request queueing.
- Vendor-configured rental deposits are separate from rental income; refunds, deductions and disputes are separately recorded.
- Customer prepaid wallet is **not** in the MVP schema. Vendor earnings/payout ledger is different from a customer stored-value wallet.
- Seller-of-record, GST/tax treatment, invoice issuer and invoice numbering remain subject to Indian CA/legal validation. The schema stores issuer/type so those decisions can be configured safely.

---

# 1. High-level system ERD

```mermaid
erDiagram
    USERS ||--o{ VENDOR_MEMBERSHIPS : joins
    VENDORS ||--o{ VENDOR_MEMBERSHIPS : has_staff
    VENDORS ||--o{ VENDOR_LOCATIONS : operates
    VENDORS ||--o{ LISTINGS : publishes
    CATEGORIES ||--o{ LISTINGS : classifies
    LISTINGS ||--o{ LISTING_VARIANTS : offers
    VENDOR_LOCATIONS ||--o{ INVENTORY_BALANCES : stocks
    LISTING_VARIANTS ||--o{ INVENTORY_BALANCES : counted_as
    LISTINGS ||--o{ LISTING_MEDIA : shows
    MEDIA_ASSETS ||--o{ LISTING_MEDIA : referenced_by
    USERS ||--o{ CARTS : owns
    CARTS ||--o{ CART_ITEMS : contains
    CARTS ||--o{ CHECKOUT_SESSIONS : checks_out
    CHECKOUT_SESSIONS ||--o{ INVENTORY_RESERVATIONS : reserves
    CUSTOMER_ORDERS ||--o{ VENDOR_ORDERS : split_into
    VENDOR_ORDERS ||--|{ ORDER_ITEMS : contains
    CUSTOMER_ORDERS ||--o{ PAYMENT_ORDERS : paid_through
    PAYMENT_ORDERS ||--o{ PAYMENT_ATTEMPTS : attempts
    PAYMENT_ORDERS ||--o{ PAYMENT_ALLOCATIONS : allocates
    VENDOR_ORDERS ||--o{ PAYMENT_ALLOCATIONS : receives_allocation
    VENDOR_ORDERS ||--o{ SHIPMENTS : fulfilled_by
    VENDOR_ORDERS ||--o{ COMMISSION_ENTRIES : incurs
    VENDORS ||--o{ VENDOR_LEDGER_ENTRIES : ledger
    VENDORS ||--o{ PAYOUTS : receives
    USERS ||--o{ SERVICE_BOOKINGS : books
    USERS ||--o{ RENTAL_RESERVATIONS : rents
```

This overview shows the main spine only; module-level diagrams below show the additional relationships.

# 2. Identity, authorization, vendors and branches — MVP foundation

```mermaid
erDiagram
    USERS ||--o| USER_PROFILES : has
    USERS ||--o{ USER_ADDRESSES : saves
    USERS ||--o{ AUTH_ACCOUNTS : authenticates_with
    USERS ||--o{ OTP_CHALLENGES : verifies
    USERS ||--o{ REFRESH_TOKENS : owns
    USERS ||--o{ USER_ROLES : assigned
    ROLES ||--o{ USER_ROLES : granted_to
    ROLES ||--o{ ROLE_PERMISSIONS : contains
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : mapped
    USERS ||--o{ VENDOR_MEMBERSHIPS : participates
    VENDORS ||--o{ VENDOR_MEMBERSHIPS : grants_access
    ROLES ||--o{ VENDOR_MEMBERSHIPS : scopes_access
    VENDOR_MEMBERSHIPS ||--o{ VENDOR_MEMBERSHIP_LOCATIONS : limited_to
    VENDOR_LOCATIONS ||--o{ VENDOR_MEMBERSHIP_LOCATIONS : staff_scope
    VENDORS ||--o{ VENDOR_LOCATIONS : operates
    VENDORS ||--o{ VENDOR_DOCUMENTS : submits
    VENDORS ||--o{ VENDOR_VERIFICATIONS : requests
    USERS ||--o{ AUDIT_LOGS : performs
    REGIONS ||--o{ DISTRICTS : contains
    DISTRICTS ||--o{ VENDOR_LOCATIONS : contains
    USERS ||--o{ ADMIN_ASSIGNMENTS : assigned
    DISTRICTS ||--o{ ADMIN_ASSIGNMENTS : scopes

    USERS {
      uuid id PK
      string display_name
      string email UK
      string phone UK
      string account_status
      datetime created_at
      datetime updated_at
    }
    VENDORS {
      uuid id PK
      string legal_name
      string display_name
      string slug UK
      uuid created_by_user_id FK
      string onboarding_status
      string verification_status
      string business_status
    }
    VENDOR_MEMBERSHIPS {
      uuid id PK
      uuid vendor_id FK
      uuid user_id FK
      uuid role_id FK
      string membership_status
      boolean all_locations_access
      datetime joined_at
    }
    VENDOR_LOCATIONS {
      uuid id PK
      uuid vendor_id FK
      uuid district_id FK
      string location_type
      string name
      string address
      string postal_code
      decimal latitude
      decimal longitude
      string timezone
      string location_status
    }
    ROLES {
      uuid id PK
      string code UK
      string name
      boolean is_system_role
      boolean is_active
    }
    PERMISSIONS {
      uuid id PK
      string code UK
      string module
      string description
    }
```

### Identity/access table notes

| Table | Key fields and purpose |
|---|---|
| `users` | `id PK`, display name, unique nullable email/phone, status, verification timestamps. One login identity for the platform. |
| `user_profiles` | `user_id PK/FK`, profile name/avatar/bio/preferences. Keep optional user-facing profile details out of auth records. |
| `user_addresses` | `id PK`, `user_id FK`, recipient/contact/address/pincode/lat/long/default flag. Orders copy an address snapshot at checkout. |
| `auth_accounts` | `id PK`, `user_id FK`, provider (`GOOGLE`, etc.), provider subject; unique `(provider, provider_subject)`. Allows Google login without forcing a password. |
| `otp_challenges` | `id PK`, user/destination, purpose, code hash, expiry, attempts, verified time. Never store an OTP in plaintext. |
| `refresh_tokens` | `id PK`, user FK, token hash, expiry, revoked time, device metadata. |
| `roles`, `permissions`, `role_permissions`, `user_roles` | DB-managed platform role/permission assignments. Permission *keys* still need backend-supported enforcement; a dashboard must not allow privilege escalation. |
| `vendors` | Business entity, independent from login user; one owner can potentially have more than one vendor account. |
| `vendor_memberships` | Vendor-specific user access and role. Owner, manager, billing staff and inventory staff are role configurations, not hard-coded vendor types. |
| `vendor_membership_locations` | Optional per-branch access for vendor staff. If `all_locations_access=true`, no per-location allow-list is needed. |
| `vendor_documents`, `vendor_verifications` | Submitted documents, review status, reviewer, notes, dates. Sensitive file objects stay in S3 behind access control. |
| `vendor_locations` | Shop/branch/restaurant/warehouse/service base location. A vendor can have many locations. |
| `vendor_location_hours` | `id PK`, location FK, weekday, opening/closing time, interval number, timezone is inherited from location. Permit multiple open intervals per day. |
| `vendor_location_closures` | `id PK`, location FK, start/end timestamp, reason, `is_temporary`; supports holiday, temporary closure and unexpected unavailability. |
| `regions`, `districts`, `admin_assignments` | Administrative geography and district-admin scope. Customer-facing address should not be exposed before the product's required signup/verification/pickup rules pass. |
| `audit_logs` | Actor, action, resource type/id, timestamp, before/after or JSON metadata, request ID. Record sensitive permission changes, stock corrections, refunds and admin overrides. |

**Role design:** A customer is not automatically a vendor. Vendor permissions are granted via `vendor_memberships`; platform admin roles via `user_roles`. Customer care does not automatically gain vendor privileges. Backend authorization checks both permission and resource scope (vendor, branch, district, assigned delivery).

# 3. Shared catalogue, listings, images and stock — MVP foundation

```mermaid
erDiagram
    CATEGORIES ||--o{ CATEGORIES : parent_of
    CATEGORIES ||--o{ LISTINGS : classifies
    VENDORS ||--o{ LISTINGS : owns
    LISTINGS ||--o| PRODUCT_LISTING_DETAILS : product_data
    CATALOG_PRODUCTS ||--o{ CATALOG_VARIANTS : has
    CATALOG_PRODUCTS ||--o{ CATALOG_PRODUCT_IMAGES : illustrated_by
    MEDIA_ASSETS ||--o{ CATALOG_PRODUCT_IMAGES : shared_image
    LISTINGS ||--o{ LISTING_VARIANTS : sells
    CATALOG_VARIANTS o|--o{ LISTING_VARIANTS : canonical_match
    LISTINGS ||--o{ LISTING_MEDIA : uses
    MEDIA_ASSETS ||--o{ LISTING_MEDIA : referenced_by
    LISTINGS ||--o{ LISTING_LOCATIONS : available_at
    VENDOR_LOCATIONS ||--o{ LISTING_LOCATIONS : hosts
    LISTING_VARIANTS ||--o{ BRANCH_VARIANT_PRICES : overrides_price
    VENDOR_LOCATIONS ||--o{ BRANCH_VARIANT_PRICES : branch_price
    LISTING_VARIANTS ||--o{ INVENTORY_BALANCES : stocked_as
    VENDOR_LOCATIONS ||--o{ INVENTORY_BALANCES : holds
    INVENTORY_BALANCES ||--o{ INVENTORY_MOVEMENTS : history
    INVENTORY_BALANCES ||--o{ INVENTORY_RESERVATIONS : reserved
    CHECKOUT_SESSIONS ||--o{ INVENTORY_RESERVATIONS : holds_for
    VENDORS ||--o{ IMPORT_JOBS : uploads
    IMPORT_JOBS ||--o{ IMPORT_ROWS : contains

    CATALOG_PRODUCTS {
      uuid id PK
      string canonical_name
      string brand
      string model
      string gtin UK
      string source_status
      json attributes
    }
    CATALOG_VARIANTS {
      uuid id PK
      uuid catalog_product_id FK
      string variant_label
      string gtin UK
      json variant_attributes
    }
    MEDIA_ASSETS {
      uuid id PK
      string storage_key UK
      string content_sha256 UK
      string mime_type
      bigint byte_size
      int width
      int height
      string rights_status
      string moderation_status
    }
    LISTINGS {
      uuid id PK
      uuid vendor_id FK
      uuid category_id FK
      string listing_type
      string title
      string slug
      string status
      string moderation_status
      datetime published_at
    }
    LISTING_VARIANTS {
      uuid id PK
      uuid listing_id FK
      uuid catalog_variant_id FK
      string vendor_sku
      decimal base_price
      string unit
      boolean is_active
    }
    INVENTORY_BALANCES {
      uuid id PK
      uuid location_id FK
      uuid listing_variant_id FK
      decimal on_hand_qty
      decimal reserved_qty
      decimal reorder_level
    }
```

### Catalogue and image entities

| Table | Key fields and purpose |
|---|---|
| `categories` | `id PK`, nullable `parent_id FK`, name/slug, listing type, active flag, sort order, risk/approval policy. Enforce a maximum hierarchy depth of 3 in business validation. |
| `category_attributes` | Optional structured/filterable attribute definitions per category (e.g. size, material, model); add only for attributes that need filtering/validation. |
| `catalog_products` | Shared canonical identity for a product/model: canonical name, brand, model, GTIN/barcode if available, verified status, attributes, authorized source. It does **not** hold vendor price or stock. |
| `catalog_variants` | Shared variant identity: pack size/colour/model/GTIN and variant attributes. One catalog product can have many variants. |
| `catalog_product_images` | Shared image references for catalogue products/variants; `media_asset_id FK`, product or variant FK, image role, primary flag, approval status, sort order. Enforce at least one approved primary image before publish through application validation. |
| `media_assets` | Canonical media file: unique storage key and exact-file SHA-256, media type, byte size, image dimensions, upload/process status, rights and moderation status. Store file bytes in S3, not PostgreSQL. |
| `media_asset_sources` | `id PK`, `media_asset_id FK`, uploader/provider/source reference, license/rights evidence, verification status. Same bytes may be deduplicated while keeping source/rights evidence. |
| `media_asset_variants` | `id PK`, `media_asset_id FK`, rendition (`THUMB`, `CARD`, `DETAIL`), storage key, format, dimensions. Unique `(media_asset_id, rendition, format)`. |
| `listings` | Common discovery record: `id PK`, `vendor_id FK`, category FK, type (`PRODUCT`, `FOOD`, `SERVICE`, `RENTAL`), title/slug/description, listing status, moderation status, publish time. Vendor-specific offer, not global product identity. |
| `product_listing_details` | `listing_id PK/FK`, nullable `catalog_product_id FK`, match status (`VERIFIED`, `PENDING_REVIEW`, `UNMATCHED`), product identity/condition fields. Unique catalog match is not mandatory for unique local goods. |
| `listing_variants` | Vendor-specific sellable SKU/variant: listing FK, optional canonical variant FK, vendor SKU, option attributes, selling base price, unit, active flag. Unique SKU within the vendor/listing scope. A simple product still has one default variant. |
| `listing_media` | Vendor-specific images/media for the listing (real item photos, restaurant dishes, rental condition/portfolio). References `media_assets`; never store blobs in this table. |
| `listing_locations` | Junction `(listing_id, location_id)` with branch status, available flag, local notes/lead time. Allows same listing to be sold or offered at multiple branches. |
| `branch_variant_prices` | Optional price override keyed by `(listing_variant_id, location_id)`; if absent, use listing variant's base price. This supports the recommended assumption that branch prices *may* differ. |

### Inventory, imports and reservations

| Table | Key fields and purpose |
|---|---|
| `inventory_balances` | Unique `(listing_variant_id, location_id)`; `on_hand_qty`, `reserved_qty`, reorder level and `updated_at`. Available quantity = on-hand minus reserved, subject to sales eligibility. |
| `inventory_movements` | `id PK`, inventory FK, movement type, `on_hand_delta`, `reserved_delta`, source type/id, actor, idempotency key, created timestamp. Append-only for sale, return/restock, transfer, adjustment, reserve and release. Source type/id is polymorphic and must be validated by the backend. |
| `inventory_reservations` | `id PK`, checkout session FK, inventory FK, quantity, status, expires at, optional resulting order-item FK. Default expiry is 5 minutes. Expiry job releases reserved quantity atomically. |
| `inventory_transfers` | Transfer header: vendor FK, source and destination locations, status, created/approved/received actors/times. |
| `inventory_transfer_items` | Transfer FK, listing variant FK, quantity dispatched/received, discrepancy reason. Dispatch creates source movement; receipt creates destination movement. |
| `import_jobs` | Vendor FK, uploaded media/file key, import kind (`CSV`, `XLSX`, `PHOTO_LIST`), mapping/config, status, total/success/error rows, created by, completion time. |
| `import_rows` | Job FK, source row number, raw data JSON, normalized fields, matched listing/catalog IDs when known, validation status/error codes, approval result. Keep original file and row-level report for audit. |

### Image and catalogue workflow

1. Import a CSV/XLSX, supplier catalogue, barcode list or photo of a stock list.
2. Match known products by GTIN/barcode, brand, model and attributes; uncertain fuzzy matches are suggestions, not automatic merges.
3. Reuse an authorized approved catalogue image where available. Otherwise request a real vendor/supplier image, use an assisted workflow, or show a clearly labelled AI-generated **illustration** only where category policy permits.
4. Hash exact duplicate files and reuse the asset. Perceptual similarity can flag likely duplicates for review but must not merge different product variants automatically.
5. Require valid product identity, price, stock/availability and suitable approved imagery before customer-facing publish. Keep incomplete listings in `DRAFT`/`PENDING_REVIEW`.

# 4. Restaurants, services and rentals — separate lifecycle models

```mermaid
erDiagram
    VENDOR_LOCATIONS ||--o| RESTAURANT_LOCATION_DETAILS : configures
    LISTINGS ||--o| MENU_ITEMS : food_listing
    MENU_ITEMS ||--o{ MENU_ITEM_OPTION_GROUPS : permits
    MENU_OPTION_GROUPS ||--o{ MENU_ITEM_OPTION_GROUPS : attached_to
    MENU_OPTION_GROUPS ||--o{ MENU_OPTIONS : contains
    LISTINGS ||--o| SERVICE_DETAILS : service_listing
    LISTINGS ||--o{ SERVICE_AVAILABILITY_RULES : scheduled_by
    LISTINGS ||--o{ SERVICE_BLOCKED_PERIODS : blocks
    USERS ||--o{ SERVICE_BOOKINGS : books
    LISTINGS ||--o{ SERVICE_BOOKINGS : requested
    SERVICE_BOOKINGS ||--o{ SERVICE_QUOTES : quoted
    SERVICE_BOOKINGS ||--o{ SERVICE_BOOKING_EVENTS : history
    LISTINGS ||--o| RENTAL_DETAILS : rental_listing
    LISTINGS ||--o{ RENTAL_ASSETS : has_assets
    LISTINGS ||--o{ RENTAL_QUANTITY_BALANCES : quantity_pool
    USERS ||--o{ RENTAL_RESERVATIONS : creates
    RENTAL_RESERVATIONS ||--|{ RENTAL_RESERVATION_ITEMS : contains
    RENTAL_RESERVATION_ITEMS ||--o{ RENTAL_ASSET_ASSIGNMENTS : allocates
    RENTAL_ASSETS ||--o{ RENTAL_ASSET_ASSIGNMENTS : assigned
    RENTAL_RESERVATIONS ||--o{ RENTAL_DEPOSIT_TRANSACTIONS : deposit_activity
    RENTAL_RESERVATIONS ||--o{ RENTAL_INSPECTIONS : inspected
    RENTAL_RESERVATIONS ||--o{ RENTAL_DAMAGE_CLAIMS : claims

    MENU_ITEMS {
      uuid listing_id PK,FK
      uuid location_id FK
      decimal base_price
      int prep_time_minutes
      string availability_status
    }
    SERVICE_DETAILS {
      uuid listing_id PK,FK
      string pricing_mode
      decimal base_price
      int duration_minutes
      string booking_mode
      string fulfilment_mode
    }
    SERVICE_BOOKINGS {
      uuid id PK
      uuid customer_id FK
      uuid listing_id FK
      uuid location_id FK
      datetime starts_at
      datetime ends_at
      string status
      string payment_mode
      decimal agreed_amount
    }
    RENTAL_DETAILS {
      uuid listing_id PK,FK
      string pricing_unit
      decimal rate_amount
      string approval_mode
      string deposit_mode
      decimal deposit_amount
    }
    RENTAL_RESERVATIONS {
      uuid id PK
      uuid customer_id FK
      string booking_number UK
      string status
      datetime created_at
      decimal total_amount
    }
    RENTAL_RESERVATION_ITEMS {
      uuid id PK
      uuid reservation_id FK
      uuid listing_id FK
      uuid location_id FK
      int quantity
      datetime starts_at
      datetime ends_at
      decimal rate_snapshot
      decimal deposit_snapshot
    }
```

### Restaurant tables

| Table | Purpose |
|---|---|
| `restaurant_location_details` | Branch-specific restaurant settings such as order acceptance mode, default preparation time and operating state. Link one-to-one to a vendor location. |
| `menu_items` | A `FOOD` listing subtype; price, prep time and availability mode. Ingredient/recipe-based inventory is deferred; MVP tracks menu-item availability only. |
| `menu_option_groups`, `menu_options`, `menu_item_option_groups` | Sizes/add-ons/customisations (e.g. size, extra cheese). Store chosen option name and price snapshots on order items. Enforce required/min/max choice counts in application validation. |

### Service tables

| Table | Purpose |
|---|---|
| `service_details` | Listing subtype with pricing mode (`FIXED`, `FROM_PRICE`, `QUOTE`), duration, confirmation mode (`AUTO`, `VENDOR_APPROVAL`), fulfilment mode (`AT_VENDOR`, `CUSTOMER_LOCATION`, `REMOTE`) and cancellation configuration. |
| `service_availability_rules` | Repeating weekly availability windows, capacity, timezone/branch scope. |
| `service_blocked_periods` | Holidays, leaves, temporary blocks and schedule exceptions. |
| `service_bookings` | Independent lifecycle: customer, listing, vendor location/provider, start/end time, status, booking mode snapshot, payment mode (`PLATFORM`, `DIRECT_VENDOR`), agreed price snapshot and customer notes. Prevent overlapping confirmed reservations transactionally. |
| `service_quotes` | Quote versions, proposed amount, description, expiry and customer/vendor acceptance status. |
| `service_booking_events` | Append-only confirmation, reschedule, cancellation, no-show and completion history. |

### Rental tables

| Table | Purpose |
|---|---|
| `rental_details` | Listing subtype with hourly/daily/weekly rate, minimum/maximum duration, approval mode, pickup/delivery options, deposit mode (`NONE`, `OPTIONAL`, `REQUIRED`) and deposit calculation. |
| `rental_assets` | Individually tracked serialised asset (camera A, camera B), branch, asset code/serial, condition and status. |
| `rental_quantity_balances` | Quantity pool per rental listing/branch for bulk items (chairs, tables). Availability must be calculated across overlapping reservation intervals, not just a single current count. |
| `rental_reservations` | Booking header and approval/payment lifecycle. Auto-confirm or vendor-approval mode is configured per listing. |
| `rental_reservation_items` | Listing/branch, quantity, start/end, rate/deposit snapshots; supports individual-assets and quantity-based inventory. |
| `rental_asset_assignments` | Links individual assets to a reservation item. Lock/check asset calendar transactionally to prevent overlap. |
| `rental_deposit_transactions` | Collection, refund, deduction and adjustment entries; deposit is not sales revenue. Store provider refs/idempotency where applicable. |
| `rental_inspections` | Outgoing/incoming condition, performed by, timestamps and evidence references. |
| `rental_damage_claims` | Proposed deduction, reason, amount, evidence, customer response, dispute status and adjudicated amount. Do not auto-deduct a disputed amount without the agreed review process. |
| `rental_extensions` *(Phase 2)* | Extension request, revised end time, price change and decision. Add when extensions become an actual launch requirement. |

# 5. Cart, checkout, orders, POS and inventory reservations — MVP core

```mermaid
erDiagram
    USERS ||--o{ CARTS : owns
    SHOPPING_GROUPS o|--o{ CARTS : shared_cart
    CARTS ||--o{ CART_ITEMS : contains
    LISTING_VARIANTS o|--o{ CART_ITEMS : product_item
    MENU_ITEMS o|--o{ CART_ITEMS : food_item
    CARTS ||--o{ CHECKOUT_SESSIONS : starts
    CHECKOUT_SESSIONS ||--o{ INVENTORY_RESERVATIONS : reserves
    CHECKOUT_SESSIONS ||--o| CUSTOMER_ORDERS : finalizes_as
    USERS o|--o{ CUSTOMER_ORDERS : places
    CUSTOMER_ORDERS ||--|{ VENDOR_ORDERS : split_into
    VENDORS ||--o{ VENDOR_ORDERS : fulfils
    VENDOR_LOCATIONS ||--o{ VENDOR_ORDERS : fulfils_at
    POS_SESSIONS o|--o{ VENDOR_ORDERS : records
    VENDOR_ORDERS ||--|{ ORDER_ITEMS : contains
    LISTING_VARIANTS o|--o{ ORDER_ITEMS : purchased_variant
    MENU_ITEMS o|--o{ ORDER_ITEMS : purchased_food
    ORDER_ITEMS ||--o{ ORDER_ITEM_OPTIONS : selected_options
    CUSTOMER_ORDERS ||--o{ ORDER_EVENTS : history
    VENDOR_ORDERS ||--o{ VENDOR_ORDER_EVENTS : history
    ORDER_ITEMS ||--o{ ORDER_ITEM_EVENTS : history

    CUSTOMER_ORDERS {
      uuid id PK
      string order_number UK
      uuid customer_id FK
      string channel
      string currency
      decimal items_subtotal
      decimal discount_total
      decimal tax_total
      decimal delivery_total
      decimal grand_total
      string payment_status
      string status
      datetime placed_at
    }
    VENDOR_ORDERS {
      uuid id PK
      uuid customer_order_id FK
      uuid vendor_id FK
      uuid location_id FK
      string order_type
      string channel
      string status
      datetime acceptance_deadline_at
      decimal item_subtotal
      decimal customer_delivery_charge
      decimal delivery_cost_actual
      decimal commission_amount
      decimal vendor_net_amount
    }
    ORDER_ITEMS {
      uuid id PK
      uuid vendor_order_id FK
      uuid listing_id FK
      uuid listing_variant_id FK
      uuid menu_item_id FK
      string item_name_snapshot
      string sku_snapshot
      decimal quantity
      decimal unit_price_snapshot
      decimal fulfilled_quantity
      decimal refund_quantity
      json return_policy_snapshot
    }
```

### Transaction tables and rules

| Table | Purpose |
|---|---|
| `carts` | User-owned cart; optional `shopping_group_id` for group-cart extension. A cart can contain offerings from multiple vendors. |
| `cart_items` | Product variant **or** restaurant menu item, quantity, selected location, added-by user and current-price observation. Enforce exactly one sellable FK. Server revalidates price/stock at checkout. |
| `checkout_sessions` | Checkout attempt, expiry, totals/quote snapshot, status and idempotency key. It does not guarantee payment until the provider confirms it. |
| `inventory_reservations` | Temporary stock holds linked to checkout; 5-minute default expiry. Use atomic updates/row locks and an expiry worker. Late payment callbacks must reconcile without overselling or silently losing a paid order. |
| `customer_orders` | One customer-facing order group / checkout. One successful payment can cover the group. `channel` distinguishes online vs POS-created order group; customer may be null for permitted walk-in POS sales. |
| `vendor_orders` | Child order split by vendor, branch and fulfilment type. Each can be independently accepted, packed, cancelled, delivered or refunded partially. Vendor timeout triggers admin escalation and unresolved cases may cancel/refund. |
| `order_items` | Historical line snapshots: name, SKU, price, tax, discount, quantity, fulfilled/refunded quantity and return policy version/snapshot. Never recompute old invoice lines from the current listing. |
| `order_item_options` | Selected restaurant option/modifier and price snapshot. |
| `order_events`, `vendor_order_events`, `order_item_events` | State changes with actor, old/new status, reason and time. Use the appropriate source of truth for each lifecycle. |
| `pos_sessions` | Optional register/cash-drawer session: branch, opened/closed by, opening/closing cash and status. |

**Critical check constraints:** `order_items` and `cart_items` must reference exactly one of `listing_variant_id` or `menu_item_id` in MVP. Each `vendor_order` belongs to one customer-order group, one vendor and one fulfilment branch. Product sales and POS sales update the same `inventory_balances`. Offline payments must be labelled as manually recorded/externally received, not falsely marked as payment-provider-confirmed.

### Multi-vendor checkout policy

- Product/grocery checkout: one customer order + one payment context; split into vendor orders per vendor/branch; allocate the captured amount to each child order.
- Restaurant menu orders can use the shared order grouping, but kitchen preparation and delivery remain vendor-order specific.
- Service bookings and rentals keep separate booking/reservation lifecycles in MVP, while reusing the common payment subsystem.
- Group shopping and member split-pay are a later-phase extension; do not let the group-cart feature weaken checkout ownership, delivery-address or stock-reservation checks.

# 6. Payments, refunds, commission, invoices and vendor ledger

```mermaid
erDiagram
    CUSTOMER_ORDERS ||--o{ PAYMENT_ORDERS : payable_context
    SERVICE_BOOKINGS o|--o{ PAYMENT_ORDERS : payable_context
    RENTAL_RESERVATIONS o|--o{ PAYMENT_ORDERS : payable_context
    PAYMENT_ORDERS ||--o{ PAYMENT_ATTEMPTS : attempts
    PAYMENT_ORDERS ||--o{ PAYMENT_WEBHOOK_EVENTS : receives
    PAYMENT_ORDERS ||--o{ PAYMENT_ALLOCATIONS : distributes
    VENDOR_ORDERS ||--o{ PAYMENT_ALLOCATIONS : allocated_to
    PAYMENT_ORDERS ||--o{ REFUNDS : refunded_by
    REFUNDS ||--o{ REFUND_LINES : covers
    ORDER_ITEMS o|--o{ REFUND_LINES : item_refund
    VENDOR_ORDERS ||--o{ COMMISSION_ENTRIES : commission
    COMMISSION_RULES ||--o{ COMMISSION_ENTRIES : applied
    VENDORS ||--o{ VENDOR_LEDGER_ENTRIES : subledger
    VENDORS ||--o{ VENDOR_PAYOUT_ACCOUNTS : receives_to
    VENDORS ||--o{ PAYOUTS : requests
    PAYOUTS ||--o{ PAYOUT_ITEMS : includes
    VENDOR_LEDGER_ENTRIES ||--o{ PAYOUT_ITEMS : paid_by
    VENDOR_ORDERS ||--o{ INVOICES : invoiced
    INVOICES ||--|{ INVOICE_LINES : contains
    INVOICES ||--o{ CREDIT_NOTES : corrected_by
    CREDIT_NOTES ||--|{ CREDIT_NOTE_LINES : contains

    PAYMENT_ORDERS {
      uuid id PK
      uuid customer_order_id FK
      uuid service_booking_id FK
      uuid rental_reservation_id FK
      decimal amount
      string currency
      string provider
      string status
      string idempotency_key UK
    }
    PAYMENT_ATTEMPTS {
      uuid id PK
      uuid payment_order_id FK
      string provider_order_id
      string provider_payment_id
      decimal amount
      string status
      datetime initiated_at
    }
    COMMISSION_ENTRIES {
      uuid id PK
      uuid vendor_order_id FK
      uuid order_item_id FK
      uuid commission_rule_id FK
      decimal eligible_fulfilled_subtotal
      decimal rate_snapshot
      decimal commission_amount
      string entry_type
      uuid reverses_entry_id FK
    }
    VENDOR_LEDGER_ENTRIES {
      uuid id PK
      uuid vendor_id FK
      uuid vendor_order_id FK
      string entry_type
      string direction
      decimal amount
      string currency
      datetime available_at
      string source_type
      string source_id
      string idempotency_key UK
    }
    PAYOUTS {
      uuid id PK
      uuid vendor_id FK
      decimal requested_amount
      decimal approved_amount
      string status
      string provider_reference
      datetime requested_at
      datetime completed_at
    }
```

### Payment and finance entities

| Table | Purpose |
|---|---|
| `payment_orders` | A payment obligation/context for a customer order, service booking or rental reservation. Enforce that **exactly one** context FK is populated and make each context FK unique where one payment obligation per context is intended. Payment retries live in `payment_attempts`; payment context for a multi-vendor customer order is a single amount. |
| `payment_attempts` | Provider order/payment IDs, attempt number, amount, state and timestamps. A failed attempt does not erase the checkout. |
| `payment_webhook_events` | Unique `(provider, provider_event_id)`, raw/normalised payload, received/processed time and processing result. Enforce idempotency on callback handling. Protect payloads/access. |
| `payment_allocations` | Amount allocation from the one captured multi-vendor payment to each vendor order. Sum allocations must reconcile with the captured amount, after explicit adjustments. |
| `refunds`, `refund_lines` | Refund request/provider refund status; lines optionally link to order item, booking/reservation or deposit context. Enforce that each refund line references exactly one supported source. Partial refunds are first-class. |
| `commission_rules` | Effective-dated rules by category/listing type/vendor eligibility, rate, basis and cap if needed. Do not hard-code the rate into every service. |
| `commission_entries` | Immutable commission calculations per fulfilled line/order; store fulfilled subtotal and rate snapshot. Refund/cancel adjustments are new negative/reversal entries, not edits to the original entry. Direct-pay services are excluded in MVP unless a later policy explicitly changes that. |
| `vendor_ledger_entries` | Append-only vendor subledger for sale credits, commission debits, refund adjustments, holds/releases and payout debits. `source_type/source_id` is a polymorphic reference; enforce source validation and idempotency in the backend. Do not treat a mutable `balance` field as accounting truth. |
| `vendor_payout_accounts` | Vendor beneficiary/payment-provider account reference, verification state and last-4/opaque token. Do not store raw banking credentials unnecessarily. |
| `payouts` | Daily payout request, requested/approved amount, status, holds, provider reference and completion time. Funds eligible only after delivery plus settlement/risk checks. Minimum threshold should be configured in admin settings; proposed initial value ₹500. |
| `payout_items` | Payout-to-ledger-entry allocation, with unique entry allocation to prevent paying the same earning twice. |
| `invoices` | Invoice issuer type (`VENDOR` or `PLATFORM`), vendor/order references as applicable, customer/recipient details snapshot, invoice number, type, issue date, totals, tax treatment status and immutable issued state. Seller-of-record and GST details require CA/legal confirmation. |
| `invoice_lines` | Product/service description, SKU, quantity, unit price, discount, tax code/rate/amount and total snapshots. |
| `credit_notes`, `credit_note_lines` | Corrections against an issued invoice. Preserve original invoice; don't silently rewrite/delete it. |
| `direct_payment_records` | For direct-pay service bookings: amount and vendor-reported method/reference, customer confirmation/evidence and verification status. Clearly distinguish reported direct payment from a platform-collected transaction. |
| `rental_deposit_transactions` | Separate rental deposit collection/refund/deduction records; link provider transaction/refund references and claims. Deposits are not normal vendor earnings. |

**Financial invariants:** all values use decimal/numeric, never floating point. Payment webhooks and payout operations need idempotency keys. Reconcile payment capture, allocations, refunds, fees and vendor ledger. The vendor can request payout daily, but a request is not guaranteed to settle instantly. Payout eligibility starts after delivery and depends on provider settlement, reserve/hold policy and disputes.

# 7. Return/replacement policy, cancellations and disputes

```mermaid
erDiagram
    VENDORS ||--o{ VENDOR_RETURN_POLICIES : configures
    CATEGORIES o|--o{ VENDOR_RETURN_POLICIES : scopes
    LISTINGS o|--o{ VENDOR_RETURN_POLICIES : scopes
    VENDOR_ORDERS ||--o{ RETURN_REQUESTS : returned_from
    RETURN_REQUESTS ||--|{ RETURN_ITEMS : contains
    ORDER_ITEMS ||--o{ RETURN_ITEMS : returned_line
    RETURN_REQUESTS ||--o{ RETURN_EVENTS : history
    RETURN_REQUESTS ||--o{ EXCHANGE_CASES : may_become
    EXCHANGE_CASES ||--o{ EXCHANGE_ITEMS : replaces
    ORDER_ITEMS ||--o{ EXCHANGE_ITEMS : original_item
    DISPUTES ||--o{ DISPUTE_MESSAGES : discusses
    DISPUTES ||--o{ DISPUTE_EVIDENCE : proves

    VENDOR_RETURN_POLICIES {
      uuid id PK
      uuid vendor_id FK
      uuid category_id FK
      uuid listing_id FK
      int return_window_days
      boolean returns_allowed
      boolean exchanges_allowed
      datetime effective_from
      datetime effective_to
    }
    RETURN_REQUESTS {
      uuid id PK
      uuid vendor_order_id FK
      uuid requested_by FK
      string request_type
      string reason_code
      string status
      datetime requested_at
      datetime resolved_at
    }
    RETURN_ITEMS {
      uuid id PK
      uuid return_request_id FK
      uuid order_item_id FK
      decimal quantity
      string received_condition
      string resolution
    }
```

### Policy and returns notes

- `vendor_return_policies` supports vendor defaults, category overrides and listing-specific overrides. Define precedence explicitly: listing policy → category policy → vendor default, while platform minimum rules and applicable law override less-protective terms.
- Snapshot the resolved policy/version to `order_items.return_policy_snapshot` at purchase time.
- `return_requests` supports return or replacement; `return_items` supports partial return quantities and reason/condition. Eligible cases may auto-approve; exceptions and disputes go to review.
- `exchange_cases` and `exchange_items` connect the original item to replacement item/order fulfilment. An exchange is not merely a refund with a different label.
- `disputes`, `dispute_messages`, `dispute_evidence` support vendor/customer/admin evidence. Only create a dedicated dispute record when a case is actually disputed; ordinary customer support remains in support tickets.
- Refund of an unavailable grocery line must be item-level: the fulfilled remainder continues. Commission is adjusted for unfulfilled/refunded value.
- Vendor-caused cancellation, customer cancellation before packing and cancellation after rider pickup must have different, configured rules. Keep `cancellation_reason`, actor, stage and refund outcome as event data.

# 8. Delivery, route batching, pickup and free-delivery thresholds

```mermaid
erDiagram
    VENDOR_ORDERS ||--o{ SHIPMENTS : produces
    SHIPMENTS ||--o{ SHIPMENT_ITEMS : contains
    ORDER_ITEMS ||--o{ SHIPMENT_ITEMS : delivered_line
    DELIVERY_BATCHES ||--o{ DELIVERY_BATCH_SHIPMENTS : groups
    SHIPMENTS ||--o{ DELIVERY_BATCH_SHIPMENTS : assigned_to_batch
    DELIVERY_PARTNERS ||--o{ DELIVERY_ASSIGNMENTS : provider
    RIDER_PROFILES ||--o{ DELIVERY_ASSIGNMENTS : rider
    SHIPMENTS ||--o{ DELIVERY_ASSIGNMENTS : assigned
    DELIVERY_ASSIGNMENTS ||--o{ DELIVERY_EVENTS : tracks
    DELIVERY_ASSIGNMENTS ||--o{ DELIVERY_PROOFS : proof
    DELIVERY_FEE_RULES ||--o{ DELIVERY_FEE_CALCULATIONS : applied
    SHIPMENTS ||--o{ DELIVERY_FEE_CALCULATIONS : priced

    SHIPMENTS {
      uuid id PK
      uuid vendor_order_id FK
      string shipment_type
      string status
      uuid destination_address_id FK
      json destination_snapshot
      datetime ready_at
      datetime delivered_at
    }
    DELIVERY_BATCHES {
      uuid id PK
      uuid vendor_location_id FK
      string batch_code UK
      datetime planned_departure_at
      string status
      decimal route_distance_estimate
    }
    DELIVERY_ASSIGNMENTS {
      uuid id PK
      uuid shipment_id FK
      uuid delivery_partner_id FK
      uuid rider_user_id FK
      string assignment_mode
      string status
      string provider_shipment_id
      datetime assigned_at
    }
    DELIVERY_FEE_RULES {
      uuid id PK
      string area_code
      string delivery_mode
      decimal minimum_order_subtotal
      decimal standard_fee
      decimal express_fee
      boolean active
    }
```

### Delivery entities and decisions

| Table | Purpose |
|---|---|
| `shipments` | Physical fulfilment unit per vendor order/destination. Product parcels and restaurant orders have distinct readiness/handling timing. Pickup orders can use a pickup fulfilment record without a rider. |
| `shipment_items` | Quantity of each order line included in a shipment. Supports partial shipment/partial grocery fulfilment. |
| `delivery_batches` | Local-route batch collecting multiple ready shipments within a planned window. Do not confuse a 3-hour batch planning window with a guaranteed 3-hour delivery ETA. |
| `delivery_batch_shipments` | Many-to-many between batch and shipments, with stop sequence/pickup/dropoff stop type. A shipment should not be in two active batches at the same time. |
| `delivery_partners` | External provider abstraction with provider code, capabilities, webhook configuration reference and active status. Store secrets in AWS Secrets Manager, not this table. |
| `rider_profiles` | Rider user ID, verification/availability status and delivery capabilities for in-house riders. External riders need not be platform users. |
| `delivery_assignments` | Either an internal rider or an external partner assignment, auto-assigned or admin override. Enforce the allowed assignment target combination. |
| `delivery_events`, `delivery_proofs` | Tracking events, failed attempts, delivery proof object reference and actor/time. Avoid collecting more precise location history than operationally necessary. |
| `delivery_fee_rules` | Area/vendor subtotal threshold, standard/express rates, effective dates, eligibility and priority. The threshold applies per vendor subtotal. |
| `delivery_fee_calculations` | Checkout-time snapshot of rule, eligible vendor subtotal, calculated fee, subsidy and customer charge. Lets the customer see a consolidated checkout summary while accounting per vendor/shipment remains traceable. |
| `delivery_destinations` *(group-shopping extension)* | Optional recipient/address per member/order group if group shopping chooses multiple delivery addresses. Store address snapshots and access controls. |

**Delivery rule:** free standard delivery applies when the *eligible per-vendor subtotal* reaches the configured threshold. The UI can show a consolidated delivery summary, but the server records each vendor-order charge, subsidy and actual delivery cost. Express remains paid (dedicated rider or priority batch), subject to capacity. Admin override must be audited.

# 9. Subscriptions, ads, verified leads and QR campaigns

```mermaid
erDiagram
    USERS o|--o{ SUBSCRIPTIONS : customer_plan
    VENDORS o|--o{ SUBSCRIPTIONS : vendor_plan
    SUBSCRIPTION_PLANS ||--o{ SUBSCRIPTIONS : selected
    SUBSCRIPTION_PLANS ||--o{ PLAN_FEATURES : includes
    SUBSCRIPTION_PROMOTIONS o|--o{ SUBSCRIPTIONS : discounts
    SUBSCRIPTIONS ||--o{ SUBSCRIPTION_EVENTS : history
    VENDORS ||--o{ AD_CAMPAIGNS : advertises
    AD_CAMPAIGNS ||--o{ AD_BUDGET_TRANSACTIONS : budget
    AD_CAMPAIGNS ||--o{ AD_EVENTS : measures
    VENDORS ||--o{ QR_CAMPAIGNS : creates
    QR_CAMPAIGNS ||--o{ LEAD_EVENTS : attributes
    VENDORS ||--o{ LEAD_EVENTS : receives
    LEAD_EVENTS ||--o| LEAD_CHARGES : may_charge

    SUBSCRIPTION_PLANS {
      uuid id PK
      string audience_type
      string code UK
      string name
      decimal list_price
      string billing_interval
      boolean is_active
    }
    SUBSCRIPTIONS {
      uuid id PK
      uuid plan_id FK
      uuid user_id FK
      uuid vendor_id FK
      string status
      datetime trial_start_at
      datetime current_period_end
      datetime grace_end_at
    }
    AD_CAMPAIGNS {
      uuid id PK
      uuid vendor_id FK
      string campaign_name
      decimal budget_amount
      string status
      datetime start_at
      datetime end_at
    }
    LEAD_EVENTS {
      uuid id PK
      uuid vendor_id FK
      uuid listing_id FK
      uuid qr_campaign_id FK
      string lead_source
      string verification_status
      boolean billable
      datetime created_at
    }
```

### Growth monetisation notes

| Table | Purpose |
|---|---|
| `subscription_plans` | Customer/vendor audience, list price (e.g. ₹999), billing interval, status. Subscription billing is not charged at launch; plans/features may be trialled with a 100% introductory discount that results in ₹0 due. Do not auto-charge without clear consent. |
| `plan_features` | Feature code, limit/value and plan FK; e.g. AI usage quota, listing limits, premium analytics, included verified-lead quota. |
| `subscriptions` | Exactly one subscriber target (`user_id` for customer or `vendor_id` for vendor), plan, lifecycle, trial/discount/grace period and renewal consent. Enforce one target FK only. |
| `subscription_promotions` | `id PK`, code, eligible audience/plan, list-price/discount rules, effective dates, use limits and consent/renewal terms. Supports ₹999 list price with an introductory 100% discount producing ₹0 due without silently charging later. |
| `subscription_events` | Trial started, feature enabled, grace period, downgrade, renewal/cancellation history. Preserve vendor data/listings when a premium plan ends. |
| `subscription_usage` | Metered feature usage against entitlement: AI credits, included leads, boosted listing limits. |
| `ad_campaigns` | Vendor, target area/category, duration, budget, bid/placement settings, status and clear sponsored-label configuration. |
| `ad_budget_transactions` | Prepaid budget top-up, spend, adjustment and refund entries. Never keep only a mutable campaign balance. |
| `ad_events` | Impressions, clicks, leads/conversions with campaign/listing and timestamp; apply retention/aggregation policy as volume grows. |
| `qr_campaigns` | Vendor/branch/listing, target URL/action, start/end, coupon/configuration and status. |
| `lead_events` | Enquiry/call/request/QR scan attributed to vendor/listing/campaign, contact verification status, duplicate/fraud flags, qualification and dispute state. A QR scan alone is not automatically a billable verified lead. |
| `lead_charges` | Billable verified lead charge or included-quota consumption, reversal/refund and dispute outcome. |

**Revenue separation:** commission, subscription revenue, lead charges, ad spend and delivery subsidies need separate transaction types/reconciliation reports. They must not be mixed into a single opaque “vendor balance”.

# 10. Social, group shopping, reviews, support and notifications

```mermaid
erDiagram
    USERS ||--o{ POSTS : authors
    VENDORS o|--o{ POSTS : business_posts
    POSTS ||--o{ POST_MEDIA : contains
    MEDIA_ASSETS ||--o{ POST_MEDIA : uses
    POSTS ||--o{ POST_LISTINGS : tags
    LISTINGS ||--o{ POST_LISTINGS : tagged_in
    POSTS ||--o{ POST_COMMENTS : comments
    POSTS ||--o{ POST_LIKES : liked
    USERS ||--o{ VENDOR_FOLLOWS : follows
    VENDORS ||--o{ VENDOR_FOLLOWS : followed
    USERS ||--o{ STORIES : posts_story
    STORIES ||--o{ STORY_MEDIA : contains
    USERS ||--o{ CONVERSATIONS : customer
    VENDORS ||--o{ CONVERSATIONS : vendor
    CONVERSATIONS ||--o{ MESSAGES : contains
    USERS ||--o{ MESSAGES : sends
    USERS ||--o{ SHOPPING_GROUP_MEMBERS : joins
    SHOPPING_GROUPS ||--o{ SHOPPING_GROUP_MEMBERS : contains
    USERS ||--o{ REVIEWS : writes
    LISTINGS o|--o{ REVIEWS : receives
    VENDORS o|--o{ REVIEWS : receives
    USERS ||--o{ SUPPORT_TICKETS : opens
    SUPPORT_TICKETS ||--o{ SUPPORT_MESSAGES : contains
    USERS ||--o{ NOTIFICATIONS : receives

    POSTS {
      uuid id PK
      uuid author_user_id FK
      uuid author_vendor_id FK
      string post_type
      string caption
      string status
      datetime published_at
    }
    CONVERSATIONS {
      uuid id PK
      uuid customer_user_id FK
      uuid vendor_id FK
      string status
      datetime created_at
    }
    REVIEWS {
      uuid id PK
      uuid user_id FK
      uuid listing_id FK
      uuid vendor_id FK
      string review_type
      int rating
      string body
      string moderation_status
    }
```

### Community and support tables

| Table | Purpose |
|---|---|
| `posts` | Customer or vendor business post/reel. Enforce exactly one author identity (`author_user_id` or `author_vendor_id`). Vendor posting is optional, not required for listing. |
| `post_media` | S3 asset references, order, clip/image role and duration metadata. |
| `post_listings` | Tags products, restaurant dishes, services or rentals inside a post/reel. |
| `post_comments`, `post_likes` | Standard interaction data with uniqueness preventing duplicate likes per actor/post. Moderation/reporting can be added as needed. |
| `vendor_follows` | Customer-to-vendor follow relation; unique `(user_id, vendor_id)`. |
| `stories`, `story_media` | Expiring story posts (e.g. 24h/3d/7d according to selected option), media references and optional highlights later. Expiry is a timestamp; don't rely solely on deleting rows. |
| `conversations`, `messages`, `message_attachments` | Direct messaging restricted to customer↔vendor. Do not create customer↔customer conversation membership. Vendor staff can answer subject to branch/vendor permissions. |
| `shopping_groups`, `shopping_group_members` *(Phase 2)* | Group owner, invited members, role/status. A shared cart can record who added each item. |
| `group_checkout_preferences` *(Phase 2)* | Creator-pays or split-pay mode, common vs member-specific delivery address preference. |
| `group_payment_shares` *(Phase 2)* | Group checkout/member share amount, payment status and allocation to provider payment. Prevent paying the same share twice; do not activate until split-pay and provider reconciliation are implemented. |
| `group_delivery_destinations` *(Phase 2)* | Member/address snapshot and the order items/vendor shipments routed to that destination. Supports a common address or multiple member destinations with separate delivery-fee calculation. |
| `reviews` | Review target listing/vendor, rating/body, moderation status and review type. A general feedback review is not labelled as verified. Enforce exactly one target type. |
| `review_verifications` | Links a verified review to a completed order item, service booking or rental reservation. A verified-purchase badge is only granted after validating completed transaction status. |
| `support_tickets`, `support_messages`, `support_attachments` | Customer/vendor issue queue, assigned customer-care/admin user, priority/status, conversation and attachments. Reuse for normal support rather than adding duplicate complaint tables. |
| `suggestions`, `bug_reports` | Product feedback/feature ideas and structured bugs with status, reporter, severity, reproduction steps and evidence. |
| `notifications`, `notification_deliveries` | In-app/email/SMS/WhatsApp/push notification intent and provider delivery status, retry/idempotency data. |

# 11. AI search, grocery-list ingestion and future visual AI

```mermaid
erDiagram
    USERS ||--o{ AI_CONVERSATIONS : starts
    AI_CONVERSATIONS ||--o{ AI_MESSAGES : contains
    USERS ||--o{ SEARCH_EVENTS : searches
    SEARCH_EVENTS ||--o{ SEARCH_FEEDBACK : receives
    USERS ||--o{ GROCERY_LISTS : creates
    GROCERY_LISTS ||--|{ GROCERY_LIST_ITEMS : contains
    GROCERY_LIST_ITEMS ||--o{ GROCERY_MATCH_CANDIDATES : matched_to
    LISTING_VARIANTS ||--o{ GROCERY_MATCH_CANDIDATES : candidate
    USERS ||--o{ AI_USAGE_EVENTS : consumes
    USERS ||--o{ VISUALIZATION_SESSIONS : creates
    VISUALIZATION_SESSIONS ||--o{ VISUALIZATION_ASSETS : uses

    AI_CONVERSATIONS {
      uuid id PK
      uuid user_id FK
      string title
      string status
      datetime created_at
    }
    AI_MESSAGES {
      uuid id PK
      uuid conversation_id FK
      string role
      string content
      json metadata
      datetime created_at
    }
    GROCERY_LISTS {
      uuid id PK
      uuid user_id FK
      string input_mode
      uuid source_media_asset_id FK
      string status
      datetime created_at
    }
    GROCERY_LIST_ITEMS {
      uuid id PK
      uuid grocery_list_id FK
      string requested_text
      decimal requested_quantity
      string unit
      string match_status
    }
    GROCERY_MATCH_CANDIDATES {
      uuid id PK
      uuid grocery_list_item_id FK
      uuid listing_variant_id FK
      decimal match_score
      decimal quoted_price
      string vendor_availability
      boolean customer_approved
    }
```

### AI data notes

| Table | Purpose |
|---|---|
| `ai_conversations`, `ai_messages` | User-visible AI conversation history; roles, content, timestamps and carefully scoped metadata. Apply retention/access controls, especially to voice/photo content. |
| `search_events` | Normalised query text, language, filters, result counts and request context. Keep analytics retention bounded; don't store sensitive voice transcription unnecessarily. |
| `search_feedback` | User feedback on search results or answer quality. |
| `grocery_lists`, `grocery_list_items` | User's grocery request from text, voice or photo; keep the original media in S3 via `media_assets` when needed. |
| `grocery_match_candidates` | Candidate product/vendor offers and matching confidence. Same-product/same-price substitution may proceed only under the agreed rule; other product or price substitutions require customer approval. If no source matches, mark unavailable—do not silently add a different item. |
| `ai_usage_events` | Metered usage for rate limiting, debugging and future subscription entitlements. Avoid storing secrets/raw model credentials. |
| `listing_embeddings` *(optional technical table)* | Listing ID, model version, embedding vector and update timestamp if using `pgvector`. Add after choosing the actual retrieval design and Prisma compatibility approach. |
| `visualization_sessions`, `visualization_assets` *(Phase 3)* | Clothing try-on or room/furniture previews; consent, input/output media references and expiry. Must label simulation as illustrative and provide privacy/retention controls. |
| `private_consultation_sessions` *(Phase 3)* | Private in-app consultations for eligible services. Customer camera off by default, no recording by default, access-controlled verification, reporting and retention policy. |

# 12. Shared status values and state-transition rules

Use Prisma enums for stable system states. Use configuration tables for business values that admins must change without deploying code (e.g. delivery thresholds, return windows, trial offers). Suggested enums:

- User/vendor: `PENDING`, `ACTIVE`, `SUSPENDED`, `REJECTED`, `CLOSED` where appropriate.
- Listing: `DRAFT`, `PENDING_REVIEW`, `ACTIVE`, `PAUSED`, `REJECTED`, `ARCHIVED`.
- Inventory reservation: `ACTIVE`, `CONSUMED`, `RELEASED`, `EXPIRED`.
- Customer order: `PENDING_PAYMENT`, `CONFIRMED`, `IN_PROGRESS`, `PARTIALLY_FULFILLED`, `FULFILLED`, `PARTIALLY_CANCELLED`, `CANCELLED`, `CLOSED`.
- Vendor order: `PLACED`, `PROCESSING`, `PACKING`, `READY_FOR_FULFILMENT`, `DISPATCHED`, `DELIVERED`, `CANCEL_REQUESTED`, `CANCELLED`, `FAILED`.
- Payment: `CREATED`, `PENDING`, `AUTHORIZED`, `CAPTURED`, `FAILED`, `PARTIALLY_REFUNDED`, `REFUNDED`, `REQUIRES_RECONCILIATION`.
- Refund: `REQUESTED`, `APPROVED`, `SUBMITTED`, `SUCCEEDED`, `FAILED`, `REJECTED`.
- Service/rental booking: `REQUESTED`, `PENDING_APPROVAL`, `CONFIRMED`, `IN_PROGRESS`/`ACTIVE`, `COMPLETED`/`RETURNED`, `CANCELLED`, `REJECTED`, `DISPUTED` as lifecycle-specific sets.
- Delivery: `CREATED`, `READY_FOR_PICKUP`, `ASSIGNED`, `PICKED_UP`, `IN_TRANSIT`, `DELIVERED`, `FAILED_ATTEMPT`, `RETURNING`, `CANCELLED`.

Do **not** force every domain into one universal status enum. Keep separate histories for customer order, vendor order, line item, payment, refund, booking and delivery. Every transition must be validated by backend services; a frontend status change is not authoritative.

# 13. Key constraints, indexes and transactional invariants

1. Use UUID primary keys consistently. All money is `NUMERIC`, never floating point; all monetary snapshots carry currency.
2. Add FK indexes for common joins, plus composite indexes based on actual access paths, e.g. `(vendor_id, status)`, `(location_id, listing_variant_id)`, `(customer_id, created_at)`, `(vendor_order_id, status)`.
3. Unique constraints: user email/phone when present; provider identity; vendor slug; `(listing_id, vendor_sku)`; `(location_id, listing_variant_id)` inventory; `(provider, provider_event_id)` webhook; idempotency keys for payment/refund/payout/import events.
4. Enforce non-negative inventory quantities and `reserved_qty <= on_hand_qty` where the inventory definition supports it. Use conditional atomic updates/transactions and appropriate row locks. Do not rely on a prior frontend stock read.
5. Five-minute checkout reservation expiry is a server-side rule. Payment success arriving near/after expiry must be reconciled idempotently before confirming fulfilment or taking corrective action.
6. `cart_items` and `order_items`: exactly one supported sellable reference must be populated. Enforce via SQL `CHECK` constraints in migrations if Prisma schema cannot express the exact invariant.
7. For rental assets, prevent overlapping active allocations with transaction-safe locking and preferably a PostgreSQL exclusion constraint over `(asset_id, rental time range)` if the chosen range representation permits it. For quantity pools, compute overlapping reserved quantity within a transaction.
8. `vendor_orders` group by vendor/location/fulfilment; maintain immutable line snapshots. Partial fulfilment/refund cannot force the whole customer-order group to cancel.
9. Payment allocations, commission amounts, refunds and payout allocations must reconcile. Use one idempotency key per external action/event; never “fix” financial history by overwriting completed rows.
10. Commission basis is fulfilled eligible item subtotal. Record rule/rate snapshot and negative adjustment entries for refunded/unfulfilled items. Taxes, discounts and legal commission basis need final commercial/tax review.
11. Vendor payout is eligible only after delivery and settlement/risk checks. ₹500 threshold is a configurable proposal, not a permanent schema constant. Do not pay any ledger earning twice.
12. Free delivery threshold is **per vendor eligible subtotal**, while checkout may show a consolidated summary. Store the applied rule, customer charge, subsidy and actual cost snapshot for analysis.
13. `return_policy_snapshot` is written to each purchased line. A vendor policy update does not rewrite past orders. Applicable law/platform minimum rules override a vendor's less-protective policy.
14. The shared product catalogue image must have authorized source/rights and approval status. SHA-256 deduplicates exact bytes; perceptual similarity only flags candidates, never automatically merges product identity.
15. Store files only in S3/object storage; use least-privilege access, signed URLs where needed, scanning/moderation and lifecycle rules. No public access to vendor identity documents, rental dispute evidence or private-call uploads by default.
16. Role/permission changes, admin overrides, manual inventory adjustments, order cancellations, return decisions, deposit deductions and payouts must be auditable.
17. Retention/deletion policy is required for OTPs, tokens, AI chats, search logs, delivery location events, image uploads, IDs and support evidence.
18. Use soft deletion only where needed; use inactive/archived status for referenced catalogue/business records. Do not physically delete financial/invoice/history records required for audit.

# 14. Build order: do not implement every future feature at once

## MVP schema/build order

1. Identity, roles/permissions, vendors, vendor memberships, branch locations/hours.
2. Categories, shared catalogue, listings, media assets and image validation.
3. Product variants, branch price overrides, inventory balances/movements/transfers/reservations, CSV/XLSX import and POS stock updates.
4. Cart/checkout/customer order/vendor orders/order items, restaurant menu items and essential order history.
5. Payment attempts/webhooks, allocations, refunds, commission entries, vendor ledger, invoices/credit notes and payout requests.
6. Delivery shipments, batch assignment, delivery fee rules and status events.
7. Basic service bookings, rental reservations/assets/deposits/return inspections.
8. Support, verified reviews, notifications, AI search/grocery-list matching.

## Later phases

- Vendor/customer subscription payments after the free introductory launch; entitlement/grace-period support can exist earlier.
- QR lead charging, prepaid ads budget and advanced campaign analytics.
- Social feed/reels/stories, vendor follows, customer-to-vendor DMs and group shopping/split payments.
- Advanced rental extensions/damage dispute automation and supplier inventory integrations.
- Ingredient-level restaurant stock, recipe management and wastage accounting.
- Visual try-on/room preview and private consultations/video calls.
- Customer stored-value wallet only after appropriate legal/provider design; it is not the same as the vendor payout ledger.

# 15. Assumptions still requiring product or professional validation

- Seller-of-record, invoice issuer, GST/tax logic, invoice numbering and the marketplace's legal obligations must be confirmed with an Indian CA/legal advisor before production.
- Exact commission percentages, discount handling in commission basis, return/replacement windows, payout holds, payout threshold and provider settlement schedule should be admin-configurable or explicitly approved before coding.
- Vendor can configure return/replacement periods, but the UI and backend must enforce applicable law and platform minimum rules.
- Exact threshold and eligibility for free delivery must be based on unit economics; the rules table is configurable.
- Multi-vendor single payment applies to the customer order group. Whether one checkout should combine food, product, service and rental flows can be delivered gradually; separate booking lifecycles remain in this design.
- Rental deposit claims need an agreed evidence/appeal/hold workflow. Do not automatically take disputed deposit money without the agreed process.
- Group shopping supports creator-pays and split-pay as a product goal, but split-pay and multiple member delivery addresses should be a later-phase implementation unless launch requires them.
- Private video consultation needs separate privacy, identity verification, abuse-reporting and retention decisions before its tables/feature are activated.

**Bottom line:** This ERD is a complete logical blueprint for ONE KEEP's planned platform, but it is intentionally not a 1:1 migration script. Implement the MVP modules first, validate every state transition and money movement, then add later-phase modules without overloading the first release.



---

# Appendix C — Database Blueprint v1 (source, verbatim)

# ONE KEEP — Database Blueprint v1

**Purpose:** A practical first PostgreSQL schema for a local-commerce platform supporting products for sale, rental items, appointments/consultations, vendors with multiple capabilities, user/admin roles, mixed-vendor checkout, and future AI/geographic search.

**Status:** Proposed design, not yet implemented or load-tested. Confirm assumptions before applying migrations to any non-empty database.

## 1. Locked design decisions

1. PostgreSQL is the primary source of truth.
2. A user can hold multiple roles (consumer, vendor, delivery partner, admin); roles are not baked into a single `user_type` column.
3. One vendor profile can offer multiple listing types and can operate multiple locations.
4. A `listing` contains shared discoverable information. `product_details` or `service_details` holds subtype-specific fields.
5. An `offer` represents how a listing can be transacted: `SALE`, `RENTAL`, or `APPOINTMENT`. A product listing can have both sale and rental offers.
6. Shopping `orders` and time-bound `bookings` are separate workflows.
7. One customer checkout can include products from multiple vendors: `orders` is the customer-level checkout; `vendor_orders` is each vendor's fulfilment unit; `order_items` belong to a vendor order.
8. Coordinates start as latitude/longitude fields for easier v1 portability. Add PostGIS only after confirming the chosen PostgreSQL host supports the extension and the geographic query requirements justify it.
9. Use Prisma ORM v7 (stable line) for Node/Express model access and migrations, or reviewed SQL migrations if preferred. Keep migration files in Git. Prisma's v7 development flow uses `prisma migrate dev`; production uses `prisma migrate deploy`.
10. Do not store raw card details, passwords, or uploaded file bytes in the database. Store provider references and object-storage keys. Passwords must be securely hashed (Argon2id preferred, or an accepted alternative), never plaintext.

## 2. Core ER diagram (Mermaid)

```mermaid
erDiagram
  USERS ||--o{ USER_ROLES : has
  ROLES ||--o{ USER_ROLES : assigned
  USERS ||--o| VENDOR_PROFILES : owns
  VENDOR_PROFILES ||--o{ VENDOR_LOCATIONS : operates
  VENDOR_PROFILES ||--o{ VENDOR_CAPABILITIES : enables
  USERS ||--o{ USER_ADDRESSES : saves
  CATEGORIES ||--o{ CATEGORIES : parent_of
  VENDOR_PROFILES ||--o{ LISTINGS : creates
  VENDOR_LOCATIONS o|--o{ LISTINGS : location_for
  CATEGORIES ||--o{ LISTINGS : categorizes
  LISTINGS ||--o{ LISTING_MEDIA : has
  LISTINGS ||--o| PRODUCT_DETAILS : product_data
  LISTINGS ||--o| SERVICE_DETAILS : service_data
  LISTINGS ||--o{ OFFERS : can_be_offered_as
  OFFERS ||--o| INVENTORY : tracks
  OFFERS ||--o{ AVAILABILITY_RULES : schedule
  OFFERS ||--o{ AVAILABILITY_EXCEPTIONS : exceptions
  USERS ||--o| CARTS : owns
  CARTS ||--o{ CART_ITEMS : contains
  OFFERS ||--o{ CART_ITEMS : selected
  USERS ||--o{ ORDERS : places
  ORDERS ||--|{ VENDOR_ORDERS : split_into
  VENDOR_PROFILES ||--o{ VENDOR_ORDERS : fulfils
  VENDOR_ORDERS ||--|{ ORDER_ITEMS : contains
  OFFERS ||--o{ ORDER_ITEMS : sold_as
  USERS ||--o{ BOOKINGS : makes
  OFFERS ||--o{ BOOKINGS : reserved_as
  BOOKINGS ||--o{ BOOKING_EVENTS : history
  ORDERS o|--o{ PAYMENTS : paid_by
  BOOKINGS o|--o{ PAYMENTS : paid_by
  PAYMENTS ||--o{ REFUNDS : may_have
  USERS ||--o{ REVIEWS : writes
  LISTINGS ||--o{ REVIEWS : receives
  USERS ||--o{ FAVORITES : saves
  LISTINGS ||--o{ FAVORITES : saved
  USERS ||--o{ NOTIFICATIONS : receives
```

## 3. MVP tables and suggested fields

Use UUID primary keys (generated in the database or application). Use `TIMESTAMPTZ` for timestamps, `NUMERIC(12,2)` for money, ISO currency codes such as `INR`, and explicit status enums or checked text values. Most tables should have `created_at`; mutable core tables should also have `updated_at`.

### Identity and business setup

#### `users`
- `id UUID PK`
- `full_name VARCHAR(120) NOT NULL`
- `email VARCHAR(255) NULL UNIQUE` (store normalized lowercase)
- `phone VARCHAR(20) NULL UNIQUE` (normalize to E.164 where possible)
- `password_hash TEXT NULL` (null if using OTP/external identity only)
- `avatar_url TEXT NULL`
- `account_status` = `ACTIVE | PENDING_VERIFICATION | SUSPENDED | DELETED`
- `email_verified_at TIMESTAMPTZ NULL`, `phone_verified_at TIMESTAMPTZ NULL`
- `created_at`, `updated_at`, `deleted_at TIMESTAMPTZ NULL` (soft-delete only where policy allows)
- Check: at least one of email/phone or a configured external identity is present. Avoid logging secrets.

#### `roles`
- `id UUID PK`, `code VARCHAR(32) UNIQUE NOT NULL`, `label VARCHAR(80) NOT NULL`
- Seed codes: `CUSTOMER`, `VENDOR`, `DELIVERY_PARTNER`, `ADMIN`, `SUPER_ADMIN`.

#### `user_roles`
- `user_id UUID FK -> users.id`, `role_id UUID FK -> roles.id`
- `assigned_at TIMESTAMPTZ`, `assigned_by UUID NULL FK -> users.id`
- Composite PK: (`user_id`, `role_id`). Enforce admin role assignment through protected server-side operations.

#### `user_addresses`
- `id UUID PK`, `user_id UUID FK -> users.id`
- `label VARCHAR(40)`, `recipient_name VARCHAR(120)`, `phone VARCHAR(20)`
- `address_line1 VARCHAR(255)`, `address_line2 VARCHAR(255) NULL`, `locality VARCHAR(120) NULL`
- `city VARCHAR(100)`, `district VARCHAR(100) NULL`, `state VARCHAR(100)`, `postal_code VARCHAR(20)`, `country_code CHAR(2) DEFAULT 'IN'`
- `latitude DOUBLE PRECISION NULL`, `longitude DOUBLE PRECISION NULL`, `is_default BOOLEAN DEFAULT FALSE`
- `created_at`, `updated_at`.
- Partial unique index: one default address per user, where `is_default = true`.

#### `vendor_profiles`
- `id UUID PK`, `owner_user_id UUID UNIQUE FK -> users.id`
- `display_name VARCHAR(160) NOT NULL`, `slug VARCHAR(180) UNIQUE NOT NULL`
- `legal_business_name VARCHAR(200) NULL`, `description TEXT NULL`
- `contact_email VARCHAR(255) NULL`, `contact_phone VARCHAR(20) NULL`
- `verification_status` = `PENDING | VERIFIED | REJECTED`
- `business_status` = `DRAFT | ACTIVE | SUSPENDED | CLOSED`
- `verified_at TIMESTAMPTZ NULL`, `created_at`, `updated_at`
- Keep sensitive tax/KYC details out of general profile fields; add protected verification records only when required.

#### `vendor_capabilities`
- `vendor_id UUID FK -> vendor_profiles.id`, `capability VARCHAR(32) NOT NULL`, `enabled_at TIMESTAMPTZ`
- Composite PK (`vendor_id`, `capability`). Capability values: `SALE`, `RENTAL`, `SERVICE`, `CONSULTATION`.
- This supports onboarding/feature gating. Actual live capability should still be inferred/validated against active offers; a capability flag alone must not make a non-existent listing searchable.

#### `vendor_locations`
- `id UUID PK`, `vendor_id UUID FK -> vendor_profiles.id`
- `name VARCHAR(120) NOT NULL`, `address_line1 VARCHAR(255) NOT NULL`, `address_line2 VARCHAR(255) NULL`
- `locality VARCHAR(120) NULL`, `city VARCHAR(100) NOT NULL`, `district VARCHAR(100) NULL`, `state VARCHAR(100) NOT NULL`, `postal_code VARCHAR(20)`, `country_code CHAR(2) DEFAULT 'IN'`
- `latitude DOUBLE PRECISION NULL`, `longitude DOUBLE PRECISION NULL`
- `is_primary BOOLEAN DEFAULT FALSE`, `is_active BOOLEAN DEFAULT TRUE`, `created_at`, `updated_at`
- Coordinate checks: latitude between -90 and 90; longitude between -180 and 180. Add a geospatial index/ PostGIS in a later migration if needed.

### Catalog and offers

#### `categories`
- `id UUID PK`, `parent_id UUID NULL FK -> categories.id`
- `name VARCHAR(100) NOT NULL`, `slug VARCHAR(120) UNIQUE NOT NULL`
- `listing_scope` = `PRODUCT | SERVICE | BOTH`
- `is_active BOOLEAN DEFAULT TRUE`, `sort_order INTEGER DEFAULT 0`, `created_at`, `updated_at`

#### `listings`
- `id UUID PK`, `vendor_id UUID FK -> vendor_profiles.id`, `vendor_location_id UUID NULL FK -> vendor_locations.id`
- `category_id UUID FK -> categories.id`
- `listing_type` = `PRODUCT | SERVICE`
- `title VARCHAR(180) NOT NULL`, `slug VARCHAR(220) NOT NULL`, `description TEXT NULL`
- `attributes JSONB NOT NULL DEFAULT '{}'::jsonb` (flexible attributes; do not put core transaction fields here)
- `status` = `DRAFT | PENDING_REVIEW | ACTIVE | REJECTED | ARCHIVED`
- `published_at TIMESTAMPTZ NULL`, `created_at`, `updated_at`, `archived_at TIMESTAMPTZ NULL`
- Unique (`vendor_id`, `slug`). Index (`status`, `category_id`), (`vendor_id`, `status`), and use full-text/indexing strategy based on search tests.

#### `listing_media`
- `id UUID PK`, `listing_id UUID FK -> listings.id`
- `storage_key TEXT NOT NULL` (object storage key, not file bytes), `media_type` = `IMAGE | VIDEO`
- `alt_text VARCHAR(200) NULL`, `sort_order INTEGER DEFAULT 0`, `is_primary BOOLEAN DEFAULT FALSE`, `created_at`
- Index (`listing_id`, `sort_order`). A partial unique index can enforce one primary media row per listing.

#### `product_details`
- `listing_id UUID PK/FK -> listings.id`
- `brand VARCHAR(100) NULL`, `model VARCHAR(100) NULL`
- `condition` = `NEW | USED | REFURBISHED` (use only if relevant)
- `warranty_months INTEGER NULL`, `attributes JSONB NOT NULL DEFAULT '{}'::jsonb`
- A listing is either PRODUCT with product details or SERVICE with service details; validate this in application logic or a database trigger if strict enforcement is needed.

#### `service_details`
- `listing_id UUID PK/FK -> listings.id`
- `service_kind` = `CONSULTATION | REPAIR | HOME_SERVICE | OTHER`
- `delivery_mode` = `AT_VENDOR | AT_CUSTOMER | REMOTE`
- `duration_minutes INTEGER NULL`, `service_area_km NUMERIC(6,2) NULL`
- `requirements JSONB NOT NULL DEFAULT '{}'::jsonb`

#### `offers`
- `id UUID PK`, `listing_id UUID FK -> listings.id`
- `offer_type` = `SALE | RENTAL | APPOINTMENT`
- `label VARCHAR(120) NULL` (e.g., “Daily rental”, “30-minute consultation”)
- `price_amount NUMERIC(12,2) NOT NULL CHECK (price_amount >= 0)`
- `currency CHAR(3) NOT NULL DEFAULT 'INR'`
- `pricing_unit` = `ONE_TIME | PER_HOUR | PER_DAY | PER_SESSION`
- `deposit_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0)`
- `min_duration_minutes INTEGER NULL`, `max_duration_minutes INTEGER NULL`
- `status` = `ACTIVE | INACTIVE`, `created_at`, `updated_at`
- Index (`listing_id`, `status`), (`offer_type`, `status`), and price indexes only for demonstrated query patterns.
- Application rule: product offers can be SALE/RENTAL; service offers should be APPOINTMENT. A listing may have multiple offer rows, e.g. same camera for sale and for rent.

#### `inventory`
- `id UUID PK`, `offer_id UUID UNIQUE FK -> offers.id`
- `quantity_on_hand INTEGER NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0)`
- `quantity_reserved INTEGER NOT NULL DEFAULT 0 CHECK (quantity_reserved >= 0)`
- `low_stock_threshold INTEGER NULL`, `track_quantity BOOLEAN NOT NULL DEFAULT TRUE`
- `updated_at TIMESTAMPTZ`
- For sales, reserve/release stock inside a database transaction. For rental time windows, check overlapping confirmed/held bookings under transaction/locking; a single `quantity_reserved` counter is not enough to represent future rental availability.

#### `availability_rules`
- `id UUID PK`, `offer_id UUID FK -> offers.id`
- `day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6)`
- `start_time TIME NOT NULL`, `end_time TIME NOT NULL`, `slot_minutes INTEGER NULL`
- `timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata'`, `is_active BOOLEAN DEFAULT TRUE`
- Check `end_time > start_time`; index (`offer_id`, `day_of_week`, `is_active`). Use a clear weekday convention consistently (0=Sunday is recommended here).

#### `availability_exceptions`
- `id UUID PK`, `offer_id UUID FK -> offers.id`
- `starts_at TIMESTAMPTZ NOT NULL`, `ends_at TIMESTAMPTZ NOT NULL`
- `exception_type` = `BLOCKED | EXTRA_AVAILABILITY`, `reason VARCHAR(255) NULL`, `created_at`
- Check `ends_at > starts_at`; index (`offer_id`, `starts_at`, `ends_at`).

### Shopping and transactions

#### `carts`
- `id UUID PK`, `user_id UUID FK -> users.id`
- `status` = `ACTIVE | CHECKED_OUT | ABANDONED`, `created_at`, `updated_at`
- Add a partial unique index on `user_id` where `status = ACTIVE` so a user can keep cart history but have only one active cart at a time.

#### `cart_items`
- `id UUID PK`, `cart_id UUID FK -> carts.id`, `offer_id UUID FK -> offers.id`
- `quantity INTEGER NOT NULL CHECK (quantity > 0)`, `created_at`, `updated_at`
- Unique (`cart_id`, `offer_id`). Only SALE offers should be accepted in cart; rentals/services go through booking flows.

#### `orders`
- `id UUID PK`, `order_number VARCHAR(32) UNIQUE NOT NULL`, `customer_id UUID FK -> users.id`
- `status` = `PENDING_PAYMENT | PAID | PROCESSING | COMPLETED | CANCELLED | PARTIALLY_REFUNDED | REFUNDED`
- `currency CHAR(3) DEFAULT 'INR'`, `subtotal NUMERIC(12,2)`, `discount_total NUMERIC(12,2) DEFAULT 0`, `tax_total NUMERIC(12,2) DEFAULT 0`, `grand_total NUMERIC(12,2)`
- `shipping_address_snapshot JSONB NULL` (immutable snapshot at checkout, not only a pointer to the user's editable address)
- `created_at`, `updated_at`, `paid_at TIMESTAMPTZ NULL`, `cancelled_at TIMESTAMPTZ NULL`
- Index (`customer_id`, `created_at` DESC), (`status`, `created_at`). Snapshot money and titles at purchase time.

#### `vendor_orders`
- `id UUID PK`, `order_id UUID FK -> orders.id`, `vendor_id UUID FK -> vendor_profiles.id`
- `status` = `NEW | ACCEPTED | REJECTED | PROCESSING | READY_FOR_PICKUP | SHIPPED | COMPLETED | CANCELLED`
- `subtotal NUMERIC(12,2)`, `delivery_fee NUMERIC(12,2) DEFAULT 0`, `tax_total NUMERIC(12,2) DEFAULT 0`, `total NUMERIC(12,2)`
- `created_at`, `updated_at`, `accepted_at TIMESTAMPTZ NULL`, `completed_at TIMESTAMPTZ NULL`
- Unique (`order_id`, `vendor_id`); index (`vendor_id`, `status`, `created_at` DESC).

#### `order_items`
- `id UUID PK`, `vendor_order_id UUID FK -> vendor_orders.id`, `offer_id UUID FK -> offers.id`
- `listing_title_snapshot VARCHAR(180) NOT NULL`, `unit_price NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0)`
- `quantity INTEGER NOT NULL CHECK (quantity > 0)`, `line_total NUMERIC(12,2) NOT NULL CHECK (line_total >= 0)`
- `created_at`
- Snapshot title/price because a vendor may later edit or archive a listing. Do not cascade-delete financial/order history when a listing is removed.

#### `bookings`
- `id UUID PK`, `booking_number VARCHAR(32) UNIQUE NOT NULL`
- `customer_id UUID FK -> users.id`, `offer_id UUID FK -> offers.id`, `vendor_location_id UUID NULL FK -> vendor_locations.id`
- `starts_at TIMESTAMPTZ NOT NULL`, `ends_at TIMESTAMPTZ NOT NULL`, `quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0)`
- `status` = `REQUESTED | PENDING_PAYMENT | CONFIRMED | REJECTED | CANCELLED | COMPLETED | NO_SHOW | EXPIRED`
- `unit_price_snapshot NUMERIC(12,2) NOT NULL`, `deposit_amount NUMERIC(12,2) NOT NULL DEFAULT 0`, `total_amount NUMERIC(12,2) NOT NULL`, `currency CHAR(3) DEFAULT 'INR'`
- `customer_notes TEXT NULL`, `cancellation_reason TEXT NULL`, `created_at`, `updated_at`, `confirmed_at TIMESTAMPTZ NULL`, `cancelled_at TIMESTAMPTZ NULL`
- Check `ends_at > starts_at`; index (`customer_id`, `created_at` DESC), (`offer_id`, `status`, `starts_at`, `ends_at`), (`status`, `starts_at`). Enforce valid offer type in application logic.

#### `booking_events`
- `id UUID PK`, `booking_id UUID FK -> bookings.id`, `old_status VARCHAR(32) NULL`, `new_status VARCHAR(32) NOT NULL`
- `actor_user_id UUID NULL FK -> users.id`, `note TEXT NULL`, `created_at`
- Append-only status history; do not allow the client to directly set arbitrary statuses.

#### `payments`
- `id UUID PK`, `order_id UUID NULL FK -> orders.id`, `booking_id UUID NULL FK -> bookings.id`
- `provider VARCHAR(40) NOT NULL`, `provider_payment_id VARCHAR(160) NULL`, `idempotency_key VARCHAR(160) UNIQUE NOT NULL`
- `amount NUMERIC(12,2) NOT NULL CHECK (amount > 0)`, `currency CHAR(3) NOT NULL DEFAULT 'INR'`
- `status` = `CREATED | PENDING | SUCCEEDED | FAILED | CANCELLED | PARTIALLY_REFUNDED | REFUNDED`
- `provider_payload JSONB NULL` only if sanitized (no card data/secrets); `created_at`, `updated_at`, `succeeded_at TIMESTAMPTZ NULL`
- Add a SQL CHECK in the migration requiring exactly one of `order_id` or `booking_id` to be non-null. Verify provider webhook signatures and make handlers idempotent.

#### `refunds` (include if payment integration is in MVP; otherwise add before real refunds)
- `id UUID PK`, `payment_id UUID FK -> payments.id`, `amount NUMERIC(12,2) NOT NULL CHECK (amount > 0)`
- `reason TEXT NULL`, `status` = `REQUESTED | PROCESSING | SUCCEEDED | FAILED`
- `provider_refund_id VARCHAR(160) NULL UNIQUE`, `created_at`, `updated_at`
- Transactionally ensure total successful refunds never exceed the successful payment amount.

### Engagement and communication

#### `reviews`
- `id UUID PK`, `listing_id UUID FK -> listings.id`, `user_id UUID FK -> users.id`
- `rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5)`, `title VARCHAR(160) NULL`, `comment TEXT NULL`
- `status` = `PENDING | PUBLISHED | HIDDEN`, `created_at`, `updated_at`
- Unique (`listing_id`, `user_id`) for v1 (one review per user/listing); later support multiple reviews by anchoring them to a specific completed order item/booking.

#### `favorites`
- `user_id UUID FK -> users.id`, `listing_id UUID FK -> listings.id`, `created_at`
- Composite PK (`user_id`, `listing_id`).

#### `notifications`
- `id UUID PK`, `user_id UUID FK -> users.id`, `notification_type VARCHAR(50) NOT NULL`
- `title VARCHAR(160) NOT NULL`, `body TEXT NOT NULL`, `data JSONB NOT NULL DEFAULT '{}'::jsonb`
- `read_at TIMESTAMPTZ NULL`, `created_at`
- Index (`user_id`, `read_at`, `created_at` DESC).

## 4. Add later, not required for first schema migration

- `vendor_documents`: verification files and review state (store object-storage keys only).
- `delivery_assignments`: partner, vendor order, pickup/drop-off and delivery status; add when delivery is in scope.
- `search_events`: query text, anonymized user/session, result count and latency; set retention and avoid storing unnecessary sensitive query text.
- `audit_logs`: security/admin actions. For serious admin operations, add early rather than late.
- `refresh_tokens` or server-side `sessions`: only according to the chosen authentication strategy; store token hashes, not raw long-lived tokens.
- `listing_embeddings`: add after selecting pgvector or an external search system; don't make vector search a prerequisite for core catalog tables.
- `support_tickets`, `promotions`, `coupons`, `merchant_staff`, `product_variants`, `payouts/settlements`: add when their actual requirements are defined.

## 5. Key constraints, indexes and workflow rules

- Use database foreign keys for relational integrity; don't rely only on application code.
- Add indexes for actual access paths: login identifiers; `listings(vendor_id, status)`; `listings(category_id, status)`; `offers(listing_id, status)`; user order history; vendor order queue; booking availability lookup; unread notifications; favorites. Confirm via `EXPLAIN ANALYZE` before adding many extra indexes.
- Use keyset/cursor pagination for growing search feeds rather than ever-growing OFFSETs.
- Use soft-archive for listings/vendors where transaction history needs to remain. Do not cascade-delete completed orders, payments, refunds, or booking history.
- Use a database transaction for order checkout: verify active offers, reserve stock, create order/vendor orders/items, and record payment intent consistently. Use an idempotency key to prevent duplicate checkouts/payment intents.
- For appointment/rental booking, check availability and create the booking in one transaction. Lock the relevant offer/inventory row (`SELECT ... FOR UPDATE`) or use suitable exclusion/locking constraints so two concurrent requests cannot reserve the same capacity. A simple pre-check outside a transaction is unsafe.
- For product stock, update/reserve quantity atomically and release reservations on payment failure/expiry according to one defined policy.
- Store money in `NUMERIC(12,2)`, never floating point. Recalculate totals server-side; never trust client-calculated totals.
- Store upload files in object storage; database keeps references/metadata.
- Passwords must use a secure password hash, not plaintext. Never store raw bank/card information.
- AI/search should read authoritative prices and availability from database/backend. LLM output does not have authority to change stock, price, payment, or booking state.
- Start with latitude/longitude fields; add PostGIS geography and spatial indexes after choosing a compatible managed host and implementing the geo query.

## 6. Booking/order status outline

### Product purchase
`Cart -> Pending payment -> Paid -> Vendor accepted/processing -> Ready/shipped -> Completed`
Alternative exits: `Payment failed`, `Cancelled`, `Refund requested -> Refunded` (depending on policy). Track overall customer order separately from each `vendor_order` so a multi-vendor checkout can fulfil independently.

### Rental/consultation/service booking
`Requested or Pending payment -> Confirmed -> Completed`
Alternative exits: `Rejected`, `Cancelled`, `Expired`, `No-show`. Define when payment is taken (before confirmation or after vendor acceptance) before writing the state machine. Store every change in `booking_events`.

## 7. 90-minute AI-assisted implementation plan

1. **15 min:** Create/confirm an empty PostgreSQL development database and install Prisma ORM v7 dependencies in the existing backend project.
2. **20 min:** Ask AI to create `prisma/schema.prisma` for the core tables above, including relations, explicit `onDelete` rules, enums, and indexes.
3. **15 min:** Ask AI to audit its own schema for missing relation opposites, wrong cardinalities, nullable/required mismatches, and relation cycles. Then review the file yourself.
4. **15 min:** Generate migration with `npx prisma migrate dev --name init`; inspect `prisma/migrations/.../migration.sql` before relying on it. Add raw SQL checks/partial indexes that Prisma schema can't express cleanly.
5. **10 min:** Seed roles and a few categories, not fake production users.
6. **15 min:** Run migration against a fresh local/dev database, inspect tables/foreign keys/indexes, run a create/read smoke test, and commit the schema plus migration to Git.

Do not promise a 10,000-concurrent-user capacity based on schema alone. Load-test a realistic API workload later; active concurrency, endpoint mix, connection pool, indexes, host resources, and search query cost determine capacity.

## 8. Copy/paste prompt for your coding AI

> You are a senior PostgreSQL data architect. We are starting ONE KEEP, a local commerce and rental marketplace, using Node.js + Express and PostgreSQL. Use Prisma ORM v7 stable for the relational model and versioned migrations. Do not write business APIs yet.
>
> Design `prisma/schema.prisma` and the initial SQL migration for the core tables described in `ONE_KEEP_Database_Blueprint_v1.md`. Preserve these rules: users may have multiple roles; one vendor can sell and rent products and offer services/consultations; listings use common fields plus product/service detail tables; a listing can have multiple `SALE`, `RENTAL`, or `APPOINTMENT` offers; purchase orders are distinct from bookings; customer orders may contain multiple vendors and therefore use `orders -> vendor_orders -> order_items`; payments may belong to exactly one order or booking; money uses NUMERIC/Decimal; use UUIDs, timestamps with time zones, foreign keys, unique/check constraints, and sensible query indexes.
>
> Create the core models: users, roles, user_roles, user_addresses, vendor_profiles, vendor_capabilities, vendor_locations, categories, listings, listing_media, product_details, service_details, offers, inventory, availability_rules, availability_exceptions, carts, cart_items, orders, vendor_orders, order_items, bookings, booking_events, payments, refunds, reviews, favorites, notifications. Clearly list later-phase tables separately rather than inventing them now.
>
> Keep a single modular relational database; do not use one giant JSON column; use JSONB only for flexible attributes/metadata. Never store plaintext passwords, raw card data, or file bytes. Add TODO comments for database rules needing custom SQL (such as exactly one payment parent, one default address per user, and rental/appointment overlap protection). Do not claim booking concurrency is solved by a simple availability pre-check.
>
> Output in this order: (1) key assumptions, (2) relationship summary/ER diagram in Mermaid, (3) complete Prisma schema, (4) custom SQL migration additions and why needed, (5) exact local commands for migration and seed, (6) checklist to verify that every model/foreign key/index exists. Do not write API routes until the schema migration succeeds. After generating, perform a schema audit and point out unresolved product decisions instead of silently guessing.

## 9. Official references consulted

- PostgreSQL row-level locking and concurrency: https://www.postgresql.org/docs/17/explicit-locking.html
- PostGIS distance queries (for later geo phase): https://postgis.net/docs/ST_DWithin.html
- Prisma ORM v7 relational modelling: https://www.prisma.io/docs/orm/v7/prisma-schema/overview
- Prisma ORM v7 development/production migrations: https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production
- OWASP password storage guidance: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html



---

# Appendix D — Coupon Engine Backend Specification v1 (source, verbatim)

# ONE KEEP — Coupon Engine Backend Specification

**Version:** Draft v1.0  
**Status:** Consolidated from product-discovery decisions; **pending final review**.  
**Purpose:** Backend implementation reference for campaign creation, coupon issuance, eligibility, discount allocation, campaign budgeting, checkout/payment, replacement/restoration, notifications, and abuse/appeals.

> This specification records the selected business rules. Items called out in **Material blockers / decisions to sign off** are not silently resolved. Do not treat this draft as final legal, tax, or accounting approval.

## 1. Core invariants

1. The backend is the source of truth for eligibility, coupon status, expiry, discount math, campaign budgets and payment success. Never trust client-calculated discounts or client payment status.
2. Money must use integer paise or an exact decimal representation, never binary floating-point arithmetic. Persist currency (`INR`) and rounding policy.
3. Every operation that changes a coupon, budget reservation, discount allocation, redemption or restoration must be transactional and auditable.
4. Campaign rules are versioned. An issued coupon snapshots the applicable campaign terms so later edits cannot silently change that coupon's deal.
5. Campaigns can stop issuing new coupons when ended, paused or capped; already-issued coupons are honoured for their issued validity unless a documented legal, security or critical technical issue triggers a controlled suspension/review.
6. Replacement coupons are a continuation of the original promotional benefit, not an additional independent campaign redemption. Keep a linked chain and allow at most one active replacement benefit at a time.
7. A coupon is redeemed only after the payment provider confirms success and ONE KEEP independently verifies the payment. Starting payment or creating an order does not consume the coupon.
8. ONE KEEP-funded and vendor-funded promotional value must be separately attributable in ledgers and settlement calculations.

## 2. Campaign lifecycle, permissions and targeting

### 2.1 Campaign states

Suggested backend states: `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `SCHEDULED`, `ACTIVE`, `PAUSED`, `ENDED`, `REJECTED`, `ARCHIVED`.

- An authorised marketing/campaign team member can create and edit a draft.
- Publication requires approval from an authorised admin. Every platform-funded campaign must have its budget, eligibility and dates approved before publication/scheduling.
- Start time is inclusive; end time is exclusive. Campaign schedule uses `Asia/Kolkata` and is stored as canonical UTC timestamps plus the configured timezone.
- New grants stop when the campaign is ended/paused, a budget cap is reached, or a redemption cap is reached. Existing issued benefits remain valid according to their snapshot unless a permitted suspension/revocation process applies.
- Preserve the original terms on issued coupons when campaign rules change, except for a documented legal, security or critical technical issue reviewed through the emergency process.

### 2.2 Distribution modes

Each campaign selects one supported distribution mode:

- `PROMO_CODE`
- `AUTO_APPLY`
- `CLAIM_TO_WALLET`

Replacement coupons are issued automatically. Each usable benefit must become an account-bound coupon grant with its own idempotent issuance event and budget commitment. For a promo code or auto-apply campaign, bind/instantiate the customer-specific grant at the point the code is accepted or the benefit is claimed/applied, before discount commitment is confirmed.

### 2.3 Discount types supported at launch

- `FIXED_AMOUNT`
- `PERCENTAGE` with a mandatory maximum discount cap for campaign-budget reservation purposes.

Free-delivery coupons are out of launch scope. Platform coupons do not discount delivery fees, platform fees, or applicable taxes on those fees. There is no cash alternative.

### 2.4 Targeting

Campaigns explicitly define eligible category/subcategory, product and participating-vendor scope. Avoid accidental global eligibility; scope must be explicit. Customer targeting supports all customers, new customers and defined account/order-history cohorts using relevant, non-sensitive eligibility facts.

## 3. Data model outline

Adapt naming to the existing Prisma schema; these are logical entities and required fields, not a migration script.

### 3.1 `coupon_campaigns`

Required fields: `id`, `name`, `status`, `funding_source` (`ONE_KEEP`, `VENDOR`, `MIXED`), `distribution_mode`, `discount_type`, `fixed_amount_paise` or `percentage_basis_points`, `max_discount_paise`, `min_eligible_subtotal_paise`, `total_budget_paise`, `max_redemptions`, `per_customer_limit`, `starts_at`, `ends_at`, `timezone`, `eligibility_config/version`, `targeting_config/version`, `created_by`, `approved_by`, `approved_at`, `published_at`, timestamps.

Enforce sensible campaign validation: percentage campaigns need a maximum discount cap; start must precede end; monetary amounts cannot be negative; platform-funded campaigns need approval and a budget. `per_customer_limit` defaults to one independent campaign benefit per canonical customer account, with linked restoration benefits governed by the replacement-chain rules.

### 3.2 `coupon_grants` (customer-specific benefit)

Required fields: `id`, `campaign_id`, `account_id`, `grant_type` (`STANDARD`, `REPLACEMENT`), `benefit_chain_id`, `replaces_grant_id`, `replaced_by_grant_id`, `status`, `issued_at`, `expires_at`, `campaign_terms_snapshot`, `eligible_scope_snapshot`, `discount_snapshot`, `budget_reservation_id`, `issue_reason`, `suspension_reason`, `suspended_at`, `resumed_at`, `revoked_at`, timestamps.

Suggested internal statuses: `ACTIVE`, `SUSPENDED`, `REDEEMED`, `EXPIRED`, `REVOKED`, `SUPERSEDED`. The chosen customer-facing basic statuses are `Active`, `Redeemed` and `Expired`; a temporarily suspended benefit must still have an accurate unavailable notice when relevant. A replacement grant is linked to the same campaign and benefit chain and is account-bound.

Validity for replacement grants is exactly 168 hours from issuance (`expires_at = issued_at + 168 hours`), unless an approved suspension/appeal rule changes the effective validity. Store authoritative timestamps server-side.

### 3.3 `coupon_applications` and `coupon_discount_allocations`

Keep checkout application attempts distinct from redemption. Record `order_id`/`checkout_id`, `coupon_grant_id`, eligibility result, applicable campaign version, validation timestamp, pre-discount totals, vendor discounts, eligible subtotal, calculated discount, cap applied, customer-confirmation version/time, and application status.

Allocation rows should identify the relevant vendor and order item/line and include eligible line subtotal, vendor-funded discount allocation, ONE KEEP coupon allocation, funding source, rounding adjustment, tax/accounting references if required, and order snapshot. Ineligible lines must never receive a ONE KEEP coupon allocation.

### 3.4 `coupon_redemptions`

Record grant, benefit chain, order, verified payment reference, paid amount, status, `redeemed_at`, and any reversal/restoration linkage. Unique constraints must prevent the same payment event or grant from being redeemed twice. Redemption follows verified successful payment, not checkout application.

### 3.5 `campaign_budget_ledger`

Append-only ledger entries should include campaign, grant, order/payment/refund reference, entry type (`RESERVE`, `CONVERT_TO_SPEND`, `RELEASE`, `SPEND_REVERSAL`, `ADJUSTMENT`), amount in paise, idempotency key, actor/reason and timestamp. Do not edit past ledger entries; use compensating entries.

### 3.6 Audit, notification and enforcement records

Maintain:
- `coupon_audit_events`: actor, event, reason, before/after state references, timestamp and correlation/idempotency key.
- `coupon_notifications`: notification type, coupon grant, scheduled/sent/delivery status where available, read/dismiss/delete timestamps, and customer-visible retention metadata.
- `coupon_enforcement_cases` and `coupon_appeals`: evidence references, reason classification, decision/reviewer, deadlines, notices, restriction start/end, appeal outcome and audit references.

Apply least-privilege access. Retention duration for internal audit/evidence must follow a separately approved retention policy; customer deletion of notifications must not delete necessary accounting/audit records.

## 4. Eligibility and discount calculation

### 4.1 Validation sequence

At coupon claim/issuance and again during checkout/payment validation:

1. Confirm the customer account and campaign/grant state.
2. Check campaign schedule, grant expiry, suspension/revocation, targeting and usage limit.
3. Check eligible categories/products/vendors and customer cohort.
4. Apply vendor-funded product-level discounts first where stacking is permitted.
5. Calculate the eligible product subtotal across all eligible vendor lines; delivery charges, platform fees and taxes on those fees are excluded.
6. Validate minimum eligible cart and any per-customer/campaign limits.
7. Calculate ONE KEEP coupon discount, apply the configured maximum cap, then allocate discount only across eligible line items.
8. Reconcile totals and allocations to the exact paise. Persist a price/eligibility snapshot and require fresh customer confirmation if the payable total changes.

**Important:** The precise minimum-cart basis relative to vendor-funded discounts and product-tax treatment is listed as a material sign-off item in Section 12. Until signed off, do not hide that ambiguity in code.

### 4.2 Discount formula

- Percentage: `raw_discount = eligible_subtotal_after_vendor_discounts * percentage`; `discount = min(raw_discount, max_discount_cap, eligible_subtotal_after_vendor_discounts)`.
- Fixed amount: `discount = min(fixed_coupon_amount, eligible_subtotal_after_vendor_discounts)`.
- If a campaign permits zero-priced eligible products, the product payable amount may reach zero. Coupon value cannot pay delivery fees/platform fees or create cash credit.
- Customers explicitly select one eligible ONE KEEP promotional coupon and can preview savings. Never silently swap their choice for a different coupon.
- ONE KEEP promotional coupons do not stack with another promotional coupon. Vendor-funded product discounts may stack unless the campaign explicitly excludes them.

### 4.3 Multi-vendor/cart behavior

- Minimum eligible cart is combined across all vendors in the checkout, not required separately per vendor.
- Discount applies only to eligible lines, never to ineligible items.
- Allocate fixed or percentage discounts proportionally across eligible product lines/vendors after applicable vendor-funded discounts, respecting each line's eligible value.
- Round to the nearest paise using a deterministic largest-remainder method so allocations sum exactly to the checkout coupon discount.
- Store vendor-level allocation for settlement, refund/return and campaign reporting.

### 4.4 Price or eligibility changes

Revalidate product/vendor eligibility, prices, campaign state, coupon validity and total immediately before creating/confirming the payment attempt. If the cart falls below the minimum or eligibility changes, remove the coupon or affected lines as necessary, recalculate and clearly show the new total. Customer confirmation is required before payment for any changed payable amount. Never silently accept a changed total.

## 5. Redemption, payment and idempotency

1. Applying a coupon is not redemption.
2. Before payment starts, persist the final server-calculated order amount, coupon grant, campaign version, line-level allocations and a server-side validation timestamp.
3. If the coupon expires before payment starts, remove it, recalculate and ask the customer to confirm the new total.
4. If payment starts while the coupon is valid and the order/amount were validated, honour that discount even if the provider confirms success after expiry.
5. If payment fails and the customer retries after expiry, treat it as a new attempt: remove expired discount, recalculate and ask for confirmation.
6. Mark redeemed only after provider success is confirmed and verified by ONE KEEP. Payment failure alone does not consume the coupon.
7. Use idempotency keys and unique provider-event identifiers for payment/refund webhooks, issuance, redemption, restoration and budget ledger operations. Duplicate webhooks/retries must not duplicate orders, redemptions, restores or spend.
8. Any later cancellation/refund is a separate business flow; it must not implicitly undo ledger state without linked compensating entries.

## 6. Campaign limits and budget ledger

### 6.1 Caps

Campaign supports both a maximum total redemption count and maximum promotional budget, plus a per-customer limit. These are independently enforced. One customer may receive/redeem one independent benefit per campaign; linked replacement coupons are continuation of that same benefit chain, not additional independent campaign redemptions.

### 6.2 Atomic reservation

- Reserve the maximum committed liability when a customer-specific coupon grant is issued/claimed/applied and becomes usable. Reserve against the relevant funding owner's approved budget: the ONE KEEP campaign cap is charged only for the ONE KEEP-funded share, not automatically for the vendor-funded share.
- For a fixed coupon, reserve its fixed amount (bounded by any configured cap); for a percentage coupon, reserve its configured maximum discount cap. A percentage coupon must therefore have a maximum cap. For mixed funding, reserve each funding share separately and atomically.
- Perform the budget-cap check and reservation atomically (transaction/row lock or equivalent safe conditional update). Concurrent issuance cannot overspend the budget.
- At verified redemption, convert the reservation into actual platform-funded spend and release any unused difference. At grant expiry/revocation, release unused reservation. Record all changes in the append-only ledger.
- If budget cap or redemption cap is reached, stop new issuance. Already-issued coupons remain honoured under their snapshot unless subject to documented emergency suspension/revocation.
- For a qualifying cancellation/return that restores promotional value, create linked compensating ledger entries and a linked replacement grant; never double-count both the original commitment and replacement commitment as separate independent benefits. The accounting treatment for partial/full refund cases must reconcile in the ledger.

### 6.3 Funding and settlement

- Record funding source per discount allocation: ONE KEEP-funded, vendor-funded or explicitly apportioned mixed funding.
- ONE KEEP-funded discount is recorded as platform promotional expense. Vendor-funded discount is attributable to the vendor settlement ledger. Mixed funding must use explicit allocation rows. Each funding owner's cap/reservation must be accounted for separately; never implicitly charge vendor-funded discounts to ONE KEEP's promotional budget.
- Existing business rule: platform commission basis uses item subtotal before the ONE KEEP-funded discount. Exact commission/tax treatment where vendor discounts also apply requires financial/accounting sign-off.
- The promo engine must not infer tax treatment. Preserve product, fee and discount details needed for compliant invoices/settlement.

## 7. Replacement and restoration policy

### 7.1 When restoration is not allowed

- Customer-initiated cancellation: no automatic restoration and no manual restoration.
- Customer-preference post-delivery return: no automatic coupon restoration.

### 7.2 Qualifying vendor/platform failure

- For qualifying vendor/platform-caused cancellations or verified vendor/platform-fault returns, restore the promotional value through a linked replacement benefit, subject to the applicable return/cancellation policy.
- For full refund: issue the replacement after the refund has been successfully submitted and acknowledged by the payment provider. The provider-state mapping (accepted/pending/succeeded/failed/reversed) requires integration sign-off.
- For partial return: restore only the proportional discount attributable to the returned eligible items, using original per-item discount allocations; cumulative restoration cannot exceed the remaining unrestored value or the value attributable to those items.
- If refund later fails/is reversed: suspend an unused replacement coupon pending reconciliation. If already redeemed, refer to human review; do not automatically debit the customer or change a completed order's price.
- Repeated independently verified qualifying restorations are allowed, but two or more within a rolling 30 days trigger an Operations review without automatic customer denial.

### 7.3 Replacement eligibility and life

- A replacement lasts exactly 168 hours from its issuance, normally.
- Preserve original campaign eligibility, product/category constraints and minimum-cart requirement. If the original vendor is unavailable, the fallback is the same eligible category at any participating vendor; how to treat strict product-only campaigns is a blocker requiring sign-off.
- The original campaign ending or reaching its budget cap does not invalidate a replacement coupon already issued. It remains valid for its full 168 hours under its snapshotted terms unless a documented emergency process applies.
- A replacement must not stack with another promotional coupon. Replacement issuance/renewal invalidates or supersedes the previous active grant in the benefit chain; only one active replacement benefit may exist at a time.
- A restored coupon is not cash and has no cash alternative.

### 7.4 Refund/coupon reversal edge case

If a replacement grant was issued and the refund later fails/reverses:
- Suspend an unused coupon while Finance/Customer Care reconciles the refund.
- Escalate if unresolved after 3 business days.
- If reconciliation confirms the refund was valid, reactivate with a fresh 168-hour validity period from reactivation.
- If the replacement coupon was already redeemed, send the case to human review; do not automatically charge the customer. Preserve order amount and evidence for review.

## 8. Notifications and customer-facing presentation

### 8.1 Issue notification

At replacement issuance, create an in-app notification and send push where permitted. If push is unavailable/disabled, keep it in-app only; do not use email or WhatsApp fallbacks under the selected rule.

### 8.2 Expiry reminder

- Send one reminder 48 hours before expiry if the coupon is unused.
- Use in-app notification plus push where permitted; if push is unavailable, in-app only.
- Message: `Expires soon`. Show the exact expiry date at all times, but show the warning only on the coupon wallet card during the final 48 hours. Do not show this warning on coupon details or checkout under the selected rule.
- Create the in-app reminder even when push is unavailable. Track notification creation separately from push delivery.

### 8.3 Notification/wallet/history retention

- Reminder remains in the in-app notification centre until read or dismissed. At coupon expiry, mark the reminder as expired.
- After read/dismissal, keep the reminder in customer-facing notification history for 30 days, then remove it from that history. Customers may delete the reminder earlier. Deleting a reminder does not change coupon validity or remove the coupon from the wallet.
- An unused expired coupon remains in the wallet for 30 days after expiry labelled `Expired`, then is removed from the wallet. Keep it in coupon history indefinitely under the selected customer-facing rule.
- Coupon history sorted newest-first by coupon issue date. Use the same issue-date format for regular/replacement coupons; no separate “restored on” date or replacement label in the basic history view.
- Basic history details: campaign name, discount value, issue date and expiry date. Customer-facing basic statuses: `Active`, `Redeemed`, `Expired`; temporary suspension still requires a truthful unavailable notice when applicable.
- Internal accounting/audit records are separate from customer-facing history and are retained under the approved retention policy.

## 9. Abuse controls, investigations and appeals

### 9.1 Verification principles

- Confirmed abuse requires documented, corroborated evidence reviewed by an authorised investigator.
- One shared IP address, device, address or automated risk score is insufficient by itself to establish abuse.
- Investigate linked accounts independently using multiple relevant signals and case-specific evidence. Enforce campaign limits on canonical account ID; use verification/manual review for suspicious patterns.
- Suspected but unverified abuse may justify proportionate, temporary controls only when documented risk supports them. Do not label suspicion as confirmed abuse. Prioritise review and notify customers where safe/appropriate.
- If evidence is insufficient, close as unsubstantiated, remove controls imposed solely for that case, restore the coupon's remaining validity and retain a restricted audit record.

### 9.2 Restrictions

- First verified incident: standard 30-calendar-day restriction on relevant ONE KEEP-funded promotional coupons, with reason, effective timestamp, expiry and appeal path.
- Second independently verified incident within 90 days: human review; proposed 60-day restriction if supported by findings.
- Third verified incident within 90 days: senior independent review before any longer restriction. No automatic permanent ban.
- A restriction takes effect when notified and becomes effective; use server-side timestamp. A justified restriction may remain active during appeal, but its expiry is not automatically extended because appeal is pending.
- A modified appeal outcome applies from the original effective timestamp; if the revised period has elapsed, remove the restriction immediately.
- On expiry, restore ordinary promotion eligibility automatically unless another valid restriction applies.
- Scope restrictions to relevant ONE KEEP-funded promotions/replacement benefits. Unrelated vendor-funded promotions and ordinary purchases remain unaffected unless separately justified and disclosed.
- Preserve unrelated already-issued coupons by default. Suspend only coupons covered by documented findings or a justified risk review; include notice and appeal rights.

### 9.3 Emergency suspension and account security review

- Stop new issuance when a campaign is emergency-paused. Temporarily suspend only affected unused coupons for a suspected abuse or critical calculation/security issue; document the reason and notify affected customers when appropriate.
- Initial human review target: 1 business day. If unresolved, escalate and update the customer at least every 24 hours while active. Missing the deadline is not proof of abuse.
- An authorised account-security review blocks redemption and pauses the validity clock while the review is active. If cleared, reactivate the same coupon and preserve remaining validity; if a platform-imposed suspension consumes all usable time, provide a fresh 168-hour window on the same benefit.
- Emergency suspension notice: in-app notice with review reference and expected next update; no sensitive risk signals.

### 9.4 Appeals

- Appeal window: 7 calendar days after notice; late appeals may be accepted for a reasonable explanation or material new evidence.
- Reviewer must be authorised and independent of the original decision-maker; original decision-maker cannot be the sole appeal reviewer.
- Target decision: within 3 business days. Request missing evidence promptly; missed deadline escalates to Senior Operations.
- Outcomes: uphold, modify or overturn. Record rationale and corrective action.
- If appeal succeeds, reactivate the same coupon and preserve its eligibility/remaining validity. If platform-imposed suspension left no usable validity, provide a fresh 168-hour window on the same benefit.
- Notify customer in-app of outcome, general rationale, coupon/restriction status and next steps; do not expose sensitive detection signals.
- Future restrictions must be proportionate and time-limited, with reason, expiry and appeal route. Never impose an indefinite automatic ban.
- If a restriction expires during an appeal, let it expire; continue the appeal and correct records if later changed.

### 9.5 Evidence and permissions

Keep relevant campaign/coupon IDs, transaction/issuance timestamps, eligibility calculations, evidence references, reviewer actions, notices, appeal outcomes and audit events. Restrict sensitive evidence to authorised investigators/reviewers. Customer Care sees status, customer-facing rationale, deadlines and permitted actions only. Apply the approved evidence-retention policy.

## 10. Suggested backend API boundaries

Adjust route naming to the current Express conventions; all financial mutations must use server-side validation and transactional service methods.

### Admin/campaign management

- `POST /admin/coupon-campaigns` — create draft.
- `PATCH /admin/coupon-campaigns/:id` — update draft/version.
- `POST /admin/coupon-campaigns/:id/submit-approval` — submit for approval.
- `POST /admin/coupon-campaigns/:id/approve` — authorised approval.
- `POST /admin/coupon-campaigns/:id/publish` — schedule/activate after validation.
- `POST /admin/coupon-campaigns/:id/pause` and `/resume` — controlled lifecycle changes with audit reason.

### Customer/checkout

- `GET /me/coupons` — wallet, with authoritative status/expiry.
- `GET /me/coupon-history` — customer-facing history sorted by `issued_at` descending.
- `POST /coupons/claim` — claim a wallet coupon or bind a valid code to the account.
- `POST /checkout/:checkoutId/coupons/validate` — server-side eligibility and discount preview.
- `POST /checkout/:checkoutId/coupons/apply` and `/remove` — explicit customer selection/removal.
- Checkout/payment creation endpoint must persist validated totals, allocation rows, coupon snapshot and customer confirmation before starting payment.

### Payment/refund webhooks and restoration

- Provider payment webhook handler: verify signature, deduplicate event, reconcile payment and coupon redemption transactionally.
- Provider refund webhook/response handler: verify event, deduplicate, reconcile refund state, then issue/suspend/restore linked benefit according to the qualifying cause.
- Internal restoration service: require linked original coupon, qualifying reason code, refund/return references and idempotency key.

### Enforcement/appeals

- Restricted admin APIs to create/update case, suspend/revoke a coupon, record investigator decision, submit appeal, assign independent reviewer, record appeal outcome, and expire restrictions.
- Do not expose internal investigation evidence through customer-facing endpoints.

### Essential response fields

Coupon preview should return `eligible`, actionable `reason_code`/safe customer message, eligible subtotal, vendor-discount amount, ONE KEEP coupon discount, line/vendor allocations, delivery/platform fee (unchanged by coupon), final payable amount, campaign/grant IDs, validated-at timestamp and a quote/version token. Payment start must reject stale quote versions and recalculate.

## 11. Critical database/transaction rules

- Use a transaction for coupon grant issuance + budget reservation + audit event.
- Atomically compare budget commitments and enforce redemption caps under concurrency.
- Use unique idempotency keys for issuance/restoration/ledger writes and provider event IDs for webhooks.
- Use uniqueness/constraint strategy to prevent multiple active replacement grants in one benefit chain, and prevent independent duplicate redemption for the same campaign benefit/customer.
- Store original campaign version and eligible-scope snapshot on grants; store final applied price and allocation snapshots on order lines.
- Ledger is append-only. Reversals/returns use compensating entries, never destructive edits.
- Payment provider success, refund status, and server-side verification govern redemption/restoration; browser state never does.

## 12. Material blockers / sign-off required before production

These are the real unresolved areas; they are not UI micro-questions.

1. **Minimum-cart base with vendor-funded discounts:** The selected rule says eligible products before the ONE KEEP coupon and excludes delivery/platform fees; separate selected rules calculate ONE KEEP discounts after vendor-funded product discounts. Finalise whether the minimum threshold also uses the post-vendor-discount eligible subtotal. Keep the implementation in one shared calculation function so this decision is configurable/testable.
2. **Product-level campaign fallback:** Replacement fallback was selected as the same eligible category from any participating vendor, while the original product/category eligibility and minimum-cart terms are preserved. For campaigns restricted to exact SKUs/products, decide whether fallback remains exact-product-only or allows alternate products in the same category. Do not silently widen a product whitelist.
3. **Payment provider refund-state mapping:** Specify which provider response counts as “refund submitted and acknowledged,” and how `pending`, `succeeded`, `failed` and `reversed` states map to coupon issue/suspension/reactivation. Provider integration must be idempotent.
4. **Tax/invoice/commission accounting:** A CA/legal-reviewed rule must define product discount tax treatment, invoice representation, refunds, and the commission base where vendor-funded discounts coexist with ONE KEEP-funded discounts. Existing selected commission basis is item subtotal before the ONE KEEP-funded discount; treatment of vendor-funded discounts/tax still needs sign-off.
5. **Campaign budget reservation accounting for restoration/refunds:** Confirm ledger treatment for full/partial refund, original coupon spend reversal and replacement reservation so budget usage is neither double-counted nor prematurely released. Ledger must preserve audit history and exact funding source.
6. **Approved retention periods:** Define retention duration and access rules for internal fraud evidence, audit logs, coupon ledger and payment/refund references, subject to legal/accounting requirements. Customer-facing notification/history choices are already recorded separately.

## 13. Minimum acceptance tests

Before production, automate at least these cases:

1. Campaign cannot publish without required approval/budget/schedule fields.
2. Start time is inclusive; end time is exclusive in Asia/Kolkata.
3. Coupon targeting rejects ineligible customer/product/vendor and excludes ineligible lines from allocation.
4. Minimum-cart failure removes coupon and requires confirmation of revised total.
5. Fixed and percentage discounts respect cap, line-value bounds and exact-paise largest-remainder reconciliation.
6. Delivery/platform fees are never coupon-discounted.
7. Concurrent issuance cannot exceed budget or redemption cap.
8. Duplicate issuance/payment/refund webhooks cannot create duplicate grants, spends or restores.
9. Payment started while valid and then confirmed after expiry honours validated snapshot; a failed retry after expiry does not.
10. Coupon is redeemed only on verified payment success.
11. Customer cancellation does not restore coupon; qualifying vendor/platform failure follows refund/return restoration flow.
12. Partial returns cannot restore more than the discount attributable to returned eligible lines.
13. Campaign ending/budget cap does not invalidate previously issued replacement benefits.
14. Refund reversal suspends unused replacement; already-redeemed replacement is referred for human review without automatic debit.
15. Appeal success correctly reactivates the same benefit and validity; restriction expiry removes restrictions automatically.
16. Every state mutation emits an auditable event and a corresponding budget-ledger entry where applicable.

---

**Implementation recommendation:** Build the coupon calculation as a pure, unit-tested domain service; use transactional application services for issuance/redemption/restoration; keep budget/settlement accounting as append-only ledgers; and expose campaign/admin APIs only after permissions and approval checks exist. Start implementation with the signed-off rules above, but gate production launch on the six material sign-offs in Section 12.



---

# Appendix E — Promotions & Ads Manager Backend Specification v1 (source, verbatim)

# ONE KEEP — Promotions & Ads Manager
## Consolidated Backend Business Rules & Architecture Specification

**Version:** 1.0  
**Status:** Discovery baseline recorded; pending final product review and listed sign-offs  
**Platform direction:** React Native (Expo), Node.js/Express, Prisma, PostgreSQL on Supabase, backend/worker hosting on Render. No AWS dependency is assumed.  
**Currency / operating timezone:** INR and Asia/Kolkata are the initial operating assumptions; expand only through an explicit multi-currency/timezone design.

---

## 1. Purpose and scope

The Promotions & Ads Manager lets authorised ONE KEEP vendors promote their existing storefronts, posts, Reels, products, services and rentals to relevant local audiences. It provides regional targeting, campaign budget controls, sponsored placements, advertising-wallet billing, conversion attribution and Meta Ads-style performance analytics.

This is a local-commerce advertising product, not merely a social-media boost button. Its primary business outcome is measurable regional discovery and conversion: listing visits, messages, carts, bookings and paid orders.

The system must keep the following concerns logically separate while allowing them to reconcile:

1. **Ad delivery:** campaign eligibility, audience/region matching, placement, pacing and frequency controls.
2. **Ad billing:** prepaid wallet, budget reservation, valid billable events, spend ledger, tax documents, disputes and credits.
3. **Attribution and analytics:** paid-click journey, orders/bookings, net attributed revenue, refunds and ROAS.
4. **Governance:** permissions, approvals, content rights, moderation, invalid-traffic investigation and audit records.

A shared engagement-event pipeline may feed organic social analytics and paid-ad analytics, but paid spend and organic engagement must never be conflated.

## 2. Vendor-promotable assets

Vendors may promote existing ONE KEEP entities without creating duplicate catalog/content records:

- Existing Posts and Reels.
- Products.
- Services.
- Rentals.
- Vendor Storefronts.

A vendor may promote only assets belonging to a storefront they are authorised to manage. A creator's Reel or collaborative post may be promoted by a vendor only after explicit creator permission is recorded, including the permitted scope and expiry. Permission revocation must stop future delivery after the system processes the revocation; already-incurred valid charges remain subject to normal reconciliation.

Promoted products/services must remain active and eligible. If an asset becomes inactive, unavailable, out of stock, or its vendor is suspended, pause the affected promotion, stop new billable delivery, notify the vendor, reconcile in-flight events and resume only after eligibility is revalidated.

## 3. Campaign model and objectives

### 3.1 Primary objective

Each campaign has exactly one primary objective. Supported objectives:

- Reach.
- Video Views.
- Store Visits / Storefront Visits.
- Listing Views.
- Messages.
- Add to Cart.
- Bookings / Purchases.

The Ads Manager should still report the wider conversion funnel (where events exist), even if a funnel event is not the primary optimisation objective.

### 3.2 Placements

Sponsored placements may appear in:

- Discover / For You feed.
- Reels.
- Stories.
- Search results.
- Relevant listing recommendations.

The delivery engine may select compatible placements automatically. Ads must be clearly labelled **Sponsored** and remain distinguishable from organic ranking. Paid delivery must not silently manipulate organic creator/vendor ranking.

### 3.3 Campaign lifecycle

Recommended state model:

`DRAFT -> PENDING_APPROVAL -> APPROVED -> SCHEDULED -> ACTIVE -> PAUSED -> COMPLETED`

Additional terminal/exception states: `REJECTED`, `CANCELLED`, `SUSPENDED`, `FAILED_BILLING`.

- Campaign creation is limited to authorised campaign staff/vendor roles.
- An authorised admin approves publication.
- Every platform-funded campaign requires approval of budget, targeting/eligibility and dates before publish/schedule.
- Automated pre-checks run before publication. Flagged/high-risk promotions receive human review.
- Campaign delivery starts only after approval and payment/reservation verification.
- Material edits to budget, audience, targeting, creative, placement, asset or objective create a new campaign version and require the relevant reapproval. The currently approved version may continue until the new version is approved, provided budget and safety controls remain valid.
- A vendor can pause or cancel a campaign. Stop new delivery, reconcile in-flight valid events, then release unused reserved budget to the available advertising wallet. Cash refund is a separate process/policy.
- At the scheduled end time, complete the campaign automatically, reconcile delivered events and release unused reservations.
- No minimum reach, click, view, booking or sales volume is guaranteed. Charge only validated billable delivery. Verified platform billing errors are credited separately.

## 4. Geographic and audience targeting

### 4.1 Location source

- User-selected preferred locality is the default discovery/ad relevance location.
- Precise device location may be used only with the user's permission.
- Denying location permission must not break discovery or ad-supported use; manually selected locality remains available.
- Vendors choose city, locality, pincodes and/or radius around a selected map point.
- Radius is calculated using straight-line geographic distance. Pincode/locality inclusion and exclusion are supported.
- Where relevant, delivery/service coverage is an additional eligibility filter; an ad must not promise availability outside the vendor's service/delivery coverage.

### 4.2 Multiple regions

A campaign can contain separate regional ad groups, each with an individual regional budget cap and targeting configuration, plus one campaign-wide lifetime cap. Automated performance optimisation may shift spend only within vendor-approved regional limits. The system must record every allocation/shift.

### 4.3 Audience targeting

Allowed initial targeting dimensions:

- Geography.
- Relevant product/service categories and interests.
- Optional audience exclusions.

Do not target using sensitive personal attributes or opaque/inferred sensitive traits. Avoid uploading customer identity lists in the initial product. Targeting should be explainable to the advertiser and subject to user privacy/personalisation settings and applicable consent requirements.

## 5. Budget, bidding and wallet

### 5.1 Advertising wallet

- Separate prepaid advertising wallet; advertising charges are not automatically deducted from vendor sales settlements.
- Top-ups through supported payment gateway methods (UPI, cards and net banking).
- Credit wallet only after server-side verification of successful payment/provider confirmation.
- Wallet top-ups, reservations, spend, release, refunds, credits and adjustments must be auditable ledger entries.
- Use an immutable, double-entry or otherwise fully reconcilable ledger design. Do not rely on a mutable balance column as the sole financial record.
- Payment reversal/chargeback: freeze disputed funds and suspend campaigns funded by unavailable money where necessary. Reconcile provider evidence and investigate. Do not silently create a negative wallet balance or permanently block the vendor automatically.

### 5.2 Campaign budget reservation

- Reserve the approved lifetime budget atomically when activating/scheduling the campaign, after required approvals and successful wallet funding checks.
- Daily budget is a pacing/spending cap within the lifetime reservation, not an additional budget.
- Daily and lifetime caps are hard limits.
- Daily budget resets by Asia/Kolkata calendar day.
- Default even pacing across the scheduled window, optimised toward the selected objective. No overspend beyond caps.
- When a daily or lifetime cap is reached, pause delivery automatically, reconcile in-flight events, release excess reservation where appropriate and notify the vendor.
- At pause, cancellation or completion, release unused reserved money to available ad wallet after in-flight reconciliation. Actual cash withdrawal/refund follows a separate approved refund policy.
- When an issued campaign version is materially changed, budget reservation adjustments must be atomic and auditable.

### 5.3 Charging model

Selected starting model:

- CPM for Reach objectives.
- CPC for traffic/click objectives.
- Platform-managed automated bidding initially; no complex vendor manual bidding at launch.
- Valid CPM impressions and validated CPC clicks are billable after invalid-traffic filtering.
- Video plays that do not meet the applicable billable impression rule are reported separately and are not automatically billed.

**Important unresolved detail:** Video Views, Store Visits, Listing Views, Messages, Add to Cart and Bookings/Purchases are supported objectives, but the precise billing event/model for each has not yet been approved. Do not invent CPV, CPA or CPC mapping in implementation.

## 6. Impression, click, invalid-traffic and pacing rules

### 6.1 Raw vs billable impressions

Store raw impressions separately from billable impressions.

Selected initial qualification:

- Feed/Search display: at least 50% visible for one continuous second.
- Video/Reels/Stories: at least 50% visible for two seconds while the app is foregrounded.

These thresholds must be validated against the placement measurement implementation and advertiser disclosure. Do not count a simple media download as a view/impression.

### 6.2 CPC click validation

A click is billable only when it is a genuine user-initiated action that successfully triggers the intended destination action. Validate session/event identifiers; deduplicate rapid repeated clicks; filter automated/suspicious traffic.

### 6.3 Invalid traffic

- Flag suspicious events and temporarily exclude them from final billing while investigated.
- Use independent signals and an auditable decision, not one weak signal alone.
- Credit verified invalid charges back to the advertising wallet.
- Keep event-level evidence without exposing customer identities to vendors.
- Invalid-traffic detection thresholds, review evidence and final retention duration require a policy/configuration sign-off before production.

### 6.4 Frequency cap

Initial configurable guardrail, across placements per campaign:

- Maximum 3 impressions per user per day.
- Maximum 10 impressions per user per rolling 7 days.

Admins may tune limits and a campaign may set stricter limits. Define how anonymous users are handled without invasive fingerprinting; signed-in canonical account ID should be the primary frequency key.

### 6.5 Organic/sponsored balance

Initial guardrail: maximum one sponsored item per eight organic feed items, no consecutive placements from the same advertiser, with minimum relevance and safety checks. Admins can tune placement rules. These are delivery controls, not promises of a fixed ad volume.

## 7. Attribution and revenue reporting

### 7.1 Attribution model

- Last eligible paid click within a 7-day window.
- No view-through attribution at launch.
- One confirmed order may be attributed to only one campaign.
- Use canonical signed-in account identity across devices; do not expose customer identity in vendor reports.
- Record the paid click, campaign/version, asset, placement, timestamp, and the order/booking attribution result.

### 7.2 Revenue basis

ROAS attributed revenue = net merchandise/service value actually paid after discounts, less cancelled/refunded portions. Exclude GST/taxes, delivery and platform fees. Show gross item value separately.

- Do not report a cancelled/refunded amount as retained attributed revenue.
- Paid click billing remains valid when the resulting order is later cancelled/refunded, unless the advertising event itself is found invalid.
- Adjust revenue attribution for cancellations and refunds using linked adjustment records, not destructive edits.

### 7.3 Analytics metrics

Vendor campaign analytics:

- Impressions and unique reach.
- Frequency.
- Qualified video views and watch completion.
- Clicks, CTR and CPC.
- CPM and spend.
- Listing visits/profile/store visits.
- Messages.
- Add-to-cart events.
- Confirmed bookings/orders.
- Attributed net revenue and ROAS.
- Invalid traffic holds/credits where appropriate.

Display near-real-time estimates and provisional metrics. Daily reconciliation produces figures with explicit provisional/finalised status. Maintain event-to-ledger traceability.

## 8. Content rights, eligibility and moderation

- Vendors may promote only their own authorised storefront/listing/content.
- Creator/collaborator content requires explicit permission with scope and expiry.
- Revoked/expired permissions prevent future delivery.
- Automated pre-publication checks; low-risk content can publish after checks; high-risk/flagged content goes to human review.
- Sponsored creatives must be clearly labelled.
- Campaign/asset policy and category eligibility must be checked at creation, approval and delivery.
- Inactive/unavailable/out-of-stock products/services or suspended vendors pause affected promotions.
- Campaign rejection releases unused reserved budget after reconciliation and provides an actionable reason, without exposing sensitive internal detection information.
- Prohibited/restricted advertising categories and the legal review workflow remain to be formally approved.

## 9. Role-based access control

Initial vendor-side roles:

- **Owner:** all storefront campaigns, wallet and spending permissions, staff/role management.
- **Campaign Manager:** create/manage assigned campaigns and storefront scope; no unrestricted wallet withdrawal or ownership controls.
- **Finance/Analyst:** Finance can view wallet, invoices, billing and statements; Analyst can view aggregate campaign performance without spending control. If one combined role is used in UI, backend permissions must still separate finance and analytics capabilities.

All staff are scoped to authorised storefronts/branches. Core ONE KEEP admin and campaign-review permissions must be separately defined. Every privileged action is audited.

## 10. Billing statements, taxes and disputes

### 10.1 Documents

Provide:

- Advertising wallet top-up payment receipts.
- Advertising service tax invoices with base spend and applicable taxes separated.
- Credit notes/adjustments where legally required.
- Daily reconciled campaign statements and event-level billing evidence, redacted to avoid exposing customer identities.

Final GST/tax treatment, invoice issuer/supplier-of-record, place-of-supply and credit-note handling require CA/legal approval before production billing.

### 10.2 Vendor dispute workflow

- Vendor has 7 calendar days from the finalised statement to dispute.
- Provide campaign/event-level evidence without disclosing customer identities.
- Independent review target: 3 business days.
- If missed, escalate to Senior Finance with a 1-business-day target.
- If the senior target is also missed, credit the disputed amount to the vendor's advertising wallet and permanently close recovery of that specific charge.
- Keep disputed charges held while undisputed charges continue through normal settlement/reconciliation.
- Preserve case, reviewer, evidence, status and credit/recovery records.

## 11. Suggested domain entities (logical model, not final Prisma migrations)

| Entity | Purpose |
|---|---|
| `AdAccount` | Vendor/storefront advertising account and configuration. |
| `AdWallet` | Wallet identity, currency and current ledger projection. |
| `AdWalletLedgerEntry` | Immutable top-up, reservation, release, spend, refund, credit and adjustment entries. |
| `AdCampaign` | Campaign identity, objective, dates, global caps and lifecycle state. |
| `AdCampaignVersion` | Immutable approved configuration version. |
| `AdAdGroup` | Regional/audience/placement sub-campaign and regional cap. |
| `AdCreative` | Existing post/Reel/listing/storefront reference and creative metadata. |
| `AdCreativePermission` | Creator/collaborator authorisation, scope and expiry. |
| `AdPlacementConfig` | Compatible placement settings and format. |
| `AdBudgetReservation` | Lifetime and regional reserved amount and release state. |
| `AdDeliveryEvent` | Raw impression, qualified/billable impression, click and validation evidence. |
| `AdBillingEvent` | Valid billable CPM/CPC event linked to pricing version and campaign. |
| `AdSpendLedgerEntry` | Actual advertising spend and reversals/credits, linked to wallet ledger. |
| `AdAttributionTouch` | Eligible paid click, identity, window and campaign linkage. |
| `AdConversionAttribution` | One order/booking-to-campaign attribution and adjustment history. |
| `AdReportSnapshot` | Provisional/daily-finalised aggregate metrics. |
| `AdReviewCase` | Campaign/creative/invalid-traffic/chargeback/billing dispute review. |
| `AdReviewEvidence` | Restricted evidence references and audit metadata. |
| `AdBillingDispute` | Vendor dispute window, evidence, review and final outcome. |
| `AdRoleAssignment` | Owner/manager/finance/analyst scopes and permissions. |
| `AdAuditLog` | Who changed, approved, paused, credited or reviewed what and when. |

Avoid putting all campaign activity, wallet movements and attribution into one generic `transactions` table. Domain relationships and ledger invariants must remain explicit.

## 12. Suggested API/service boundaries

Illustrative Express API groups (final route naming can match existing project conventions):

### Wallet and billing

- `POST /api/v1/ad-wallet/topups` — create provider payment intent/order.
- `POST /api/v1/ad-wallet/provider-webhook` — verify provider event and credit idempotently.
- `GET /api/v1/ad-wallet` — wallet available/reserved balance and ledger summary.
- `GET /api/v1/ad-wallet/ledger` — authorised ledger history.
- `POST /api/v1/ad-wallet/refund-requests` — request permitted cash refund under approved policy.

### Campaigns

- `POST /api/v1/ad-campaigns` — create draft.
- `POST /api/v1/ad-campaigns/:id/submit` — submit for review.
- `POST /api/v1/ad-campaigns/:id/approve` — authorised approval.
- `POST /api/v1/ad-campaigns/:id/activate` — reserve budget and schedule/activate.
- `POST /api/v1/ad-campaigns/:id/pause` — pause, reconcile and release unused reservation.
- `POST /api/v1/ad-campaigns/:id/cancel` — cancel and reconcile.
- `POST /api/v1/ad-campaigns/:id/versions` — create a version for material edits.
- `GET /api/v1/ad-campaigns/:id/report` — authorised provisional/final report.

### Delivery and event ingestion

- Internal ad-serving service chooses eligible campaign/creative based on targeting, frequency, placement and budget state.
- `POST /api/v1/ad-events/batch` — ingest raw impression/click events with idempotency keys; server classifies billable events.
- Worker processes invalid-traffic checks, billing, attribution and analytics projections idempotently.

### Attribution and disputes

- Internal order/payment/refund events feed attribution; client must not declare an order paid.
- `POST /api/v1/ad-billing-disputes` — vendor creates dispute within allowed window.
- Admin/reviewer endpoints are role-gated and fully audited.

All money-changing and provider-webhook operations must be idempotent, transactional and concurrency-safe. The server is authoritative for price, budget, eligibility, charge and payment state.

## 13. Critical invariants and acceptance tests

1. Wallet available balance cannot be spent and reserved simultaneously.
2. Lifetime reserved campaign budgets cannot exceed available wallet funds or approved campaign caps.
3. Daily spend cannot exceed daily cap after in-flight event reconciliation; any overrun caused by race conditions must be corrected and audited, not silently accepted.
4. Total final campaign spend cannot exceed lifetime cap.
5. Duplicate webhook/event delivery cannot duplicate wallet credit, ad charge, reservation, conversion or refund adjustment.
6. A single paid order can be attributed to at most one campaign.
7. Refunded/cancelled order value is removed from net attributed revenue proportionately.
8. Creator permission must be active at ad delivery time.
9. Unavailable listing/vendor suspension pauses new delivery.
10. Vendor role cannot access another storefront's campaigns/wallet/reports.
11. Vendor reports never disclose viewer identities or sensitive targeting signals.
12. Campaign end, pause, cap exhaustion and cancellation all reconcile in-flight billable events before releasing unused reservation.
13. Invalid traffic is not final-billed until cleared; verified invalid charges create auditable wallet credits.
14. Every change to campaign configuration, approval, budget, wallet, dispute or credit is traceable to an actor and timestamp.
15. Ad billing is distinct from order settlement, vendor commission and platform-funded coupon accounting.

## 14. Remaining material blockers — do not silently guess

These are the only significant decisions/sign-offs identified before production billing and launch. Routine implementation details should use sensible defaults and do not need another discovery round.

### Blocker 1 — Billing model for non-CPM/CPC objectives

Reach is mapped to CPM and traffic/click objectives to CPC. Billing events for Video Views, Store Visits, Messages, Listing Views, Add to Cart and Bookings/Purchases are not fully decided. Choose whether to map these to CPM/CPC at launch or introduce CPV/CPA later. Do not charge by an unspecified metric.

### Blocker 2 — Actual price card and auction mechanics

CPM/CPC rate floors, regional pricing, advertiser competition, automated-bidding constraints, minimum bids/budgets and how delivery is ranked among eligible ads are not finalised. The system can support configurable rate cards, but finance/product must approve initial prices and bidding policy before activation.

### Blocker 3 — Tax/legal approval

CA/legal sign-off required for GST treatment, invoice issuer, place-of-supply, invoice timing, credit notes, advertising-wallet liability and refund handling.

### Blocker 4 — Invalid-traffic policy and evidence retention

Detection signals, confidence thresholds, review authority, credit timing, appeal rights and retention periods need a written risk/finance policy. Avoid making an automated risk score alone conclusive.

### Blocker 5 — Advertising category policy

Approve prohibited/restricted campaign categories, mandatory disclosures, regulated product/service review and escalation authority.

### Blocker 6 — Privacy/consent and regional targeting governance

Approve lawful basis/consent and retention for location signals, interests, ad-event data, frequency identification and cross-device paid-click attribution. Manual locality must remain available when precise location is denied.

### Blocker 7 — Advertiser refund/withdrawal policy

Unused campaign reservation returns to the available advertising wallet. Conditions for withdrawing wallet funds to the original payment source, wallet expiry (if any), chargeback fees and failed top-ups/refunds require an approved policy.

### Blocker 8 — Under-delivery and campaign remediation

Performance is not guaranteed and only actual valid delivery is charged. Define whether ONE KEEP offers optional campaign extension, make-good credits or no remedy beyond valid-event billing when delivery is low for reasons other than platform billing error.

---

## 15. Recommended implementation sequence

### Phase 1 — Finance-safe foundation

- RBAC and storefront scoping.
- Ad wallet payment intents, verified webhooks and immutable ledger.
- Campaign draft/version/approval lifecycle.
- Atomic lifetime reservation and daily cap accounting.
- Campaign pause/cancel/end reconciliation.

### Phase 2 — Controlled delivery MVP

- One or two placements first (e.g. Discover feed and listing recommendations).
- Regional locality/pincode/radius targeting.
- Sponsored labelling, frequency caps and relevance filters.
- CPM/CPC only for objectives with approved pricing/event definitions.
- Valid impression/click ingestion and provisional/final billing.

### Phase 3 — Conversion measurement and reporting

- Last-paid-click attribution.
- Order/refund/cancellation adjustments.
- Vendor dashboard funnel, spend, net revenue and ROAS.
- CSV exports and statements.
- Vendor disputes and invalid-traffic review workflow.

### Phase 4 — Expand placements and optimisation

- Reels, Stories and Search placements.
- Regional ad groups and constrained budget shifting.
- Objective optimisation, improved invalid-traffic detection and creative performance insights.
- Sponsored content controls and creator-permission workflows.

## 16. Technology deployment fit

Initial deployment assumption:

- **Mobile:** React Native + Expo.
- **API:** Node.js + Express on Render.
- **Database:** Supabase PostgreSQL accessed through Prisma.
- **Background jobs:** A separately deployed Render worker. Queue backend selection (PostgreSQL-backed BullMQ vs Redis/Valkey-backed BullMQ or another queue) is an infrastructure decision to validate against connection limits, durability, workload and cost. Do not treat Redis as the source of truth for financial records.
- **Video:** Managed video provider such as Bunny Stream is a candidate for HLS processing/delivery; confirm pricing, signed playback/privacy needs, webhook behaviour and real-device Expo playback before committing.
- **Media/images:** Reuse existing approved storage/CDN strategy where appropriate.

No AWS dependency is assumed. Do not add Kafka or microservices before actual traffic and load testing justify them.

---

## 17. Readiness assessment

The selected product rules are sufficiently consolidated to begin **schema mapping, technical design and a non-billable prototype**. Do not enable real vendor charging or public ad delivery until the material financial, legal, pricing, invalid-traffic and privacy blockers above have approved owners and decisions.

The next engineering activity should be to compare these logical entities and invariants with the current Prisma schema/PostgreSQL database, identify existing reusable models, then produce a migration plan. This specification is not itself a database migration or a claim that the existing application already implements these rules.



---

# Appendix F — Pasted Project/Part 4 and Discovery Notes (source, verbatim)

ONE KEEP Promotions & Ads Manager — Discovery Batch 3 decisions, all pending final review:
1. 1. Sponsored impression kab billable maana jayega? A: Recommended: Placement-specific visibility rules. Feed/Search display: at least 50% visible for 1 continuous second; video/Reels/Stories: at least 50% visible for 2 seconds while foregrounded. Record raw impressions separately from billable impressions.
2. 2. CPC campaign mein valid click kaise determine hoga? A: Recommended: Count only genuine user-initiated ad clicks that successfully trigger the intended destination action. Deduplicate rapid repeated clicks, validate session/event IDs and filter automated or suspicious traffic.
3. 3. Suspicious or invalid advertising traffic detect ho toh billing kaise handle karein? A: Recommended: Flag suspicious events, temporarily hold them from final billing, investigate using independent signals, and credit verified invalid charges back to the vendor wallet.
4. 4. Campaign ka ad delivery/pacing model kya ho? A: Recommended: Even pacing across the scheduled campaign window by default, with optimisation towards the selected objective. No guarantee of a fixed number of views, clicks or sales.
5. 5. Campaign expiry tak budget fully spend na ho toh? A: Recommended: Charge only validated delivery events, automatically complete the campaign at its end time and release unused reserved money to the available advertising wallet.
6. 6. Daily cap/lifetime budget exhaust hone par delivery kaise stop ho? A: Recommended: Automatically pause delivery at the applicable hard cap, reconcile any in-flight billable events, release excess reservations where appropriate and notify vendor.
7. 7. Ads Manager mein live spend versus final billing kaise show ho? A: Recommended: Show near-real-time estimated spend and provisional metrics, then daily reconciled figures with explicit finalised status. Keep an auditable event-to-ledger reconciliation.
8. 8. A paid click results in an order, but customer later cancels or receives a refund. What happens to advertising charges? A: Recommended: Keep the charge for a valid advertisement click; reverse/refund attributed revenue in ROAS reporting. Credit ad spend only if the original advertising event itself is verified invalid.
9. 9. Advertising wallet top-up is later charged back or payment is reversed. What should happen? A: Recommended: Freeze the disputed wallet balance and suspend campaigns funded by unavailable money where necessary. Reconcile payment-provider evidence and investigate; never silently create a negative wallet balance.
10. 10. Vendor advertising billing dispute ka process kya ho? A: Recommended: Give vendors 7 calendar days from the finalised statement to dispute. Provide campaign/event-level billing evidence without exposing customer identities. Independent review target: 3 business days; keep disputed charges held while undisputed charges remain settled.
Record all selections and implications. Continue with the next 10 high-impact Ads Manager decisions on campaign performance guarantees, regional targeting, billing/tax records, reporting access, and operational governance. Avoid trivial questions.
…
Bhai, next batch mein hum Ads Manager ke final operational rules cover karenge. Iske baad Ads Engine ki discovery consolidate karne ke kaafi close aa jayenge.

Discovery Batch 4 — Delivery, regional targeting, billing and governance
10 important decisions Pending final review

My recommendations marked hain.

Ads Manager — your selections

10 decisions
1. 1. Campaign performance guarantee ka kya rule ho?


A. Reach, clicks, views aur sales guaranteed nahi honge. Sirf actual validated billable delivery charge hogi; unused reservation release hogi. Verified platform billing errors separately credit honge.

B. Vendor ko minimum reach guarantee karo; shortfall par campaign automatically extend karo.

C. Campaign ka full approved budget charge karo regardless of actual delivery.
2. 2. User ki regional eligibility kaise determine karein?


A. User-selected preferred locality default rahe; current device location tabhi use ho jab user permission de. Targeting manually selected locality aur authorised location signals par ho.

B. Every session mein GPS mandatory ho.

C. Sirf registration city use ho; user locality change na kar sake.
3. 3. Map-based regional targeting ki geographic boundaries kya hon?


A. Selected map radius straight-line geographic distance se calculate ho; locality/pincode inclusion and exclusion available ho. Actual delivery/service coverage ka additional filter apply ho.

B. Road driving distance se radius calculate ho.

C. Only full-city targeting, map radius nahi.
4. 4. Ek campaign multiple cities/localities target kare toh budget kaise allocate ho?


A. Separate regional ad groups with individual regional caps and one overall campaign cap. Performance optimisation sirf vendor-approved regional limits ke andar budget shift kare.

B. One completely shared budget, no regional controls.

C. Har locality ke liye independent campaign compulsory ho.
5. 5. Ek hi user ko same advertisement kitni baar dikhaya ja sake?


A. Initial configurable cap 3 impressions per user/day and 10 per 7 days per campaign, across placements. Admin tuning and campaign-specific stricter caps supported hon.

B. Unlimited frequency; optimisation engine decide kare.

C. One impression per user per campaign only.
6. 6. Organic content aur sponsored ads ka feed balance kaise maintain ho?


A. Initial guardrail maximum one sponsored item per eight organic feed items, no consecutive same-advertiser placements, and minimum relevance/safety checks. Admin can tune placement rules.

B. Advertisements organic content ke beech unlimited display ho sakein.

C. Sponsored advertisements hamesha feed ke top par hon.
7. 7. Promoted product/service unavailable ho jaye toh campaign ka kya ho?


A. Automatically pause affected promotion when listing becomes inactive, unavailable, out of stock or vendor is suspended. Stop new billable delivery, notify vendor, and resume only after eligibility is revalidated.

B. Advertisement continue ho, even if product unavailable hai.

C. Campaign permanently cancel ho jaye; vendor manually new campaign banaye.
8. 8. Vendor advertising tax invoices and statements kaise generate hon?


A. Clearly separate base ad spend and applicable taxes. Provide wallet top-up payment receipts, compliant tax invoices for advertising services, and credit notes/adjustments where legally required. Final tax treatment requires CA validation.

B. Show one combined amount; tax details vendor ko na dikhayein.

C. Generate only annual consolidated statements.
9. 9. Ads reporting access and data export ka kya scope ho?


A. Owner sees all storefront campaigns and finances; Campaign Manager assigned campaigns; Finance sees wallet, invoices and billing; Analyst sees aggregate performance only. CSV export allowed without exposing customer identities.

B. Every vendor employee gets full financial and customer-level reports.

C. No exports; only dashboard viewing.
10. 10. Vendor billing dispute review deadline miss ho toh kya consequence ho?


A. Initial independent review target 3 business days; missed deadline escalates to Senior Finance with a 1-business-day target. If that deadline also fails, credit the disputed amount to the advertising wallet and permanently close recovery of that particular charge.

B. Keep the disputed charge pending indefinitely until someone reviews it.

C. Automatically reject the dispute whenever review deadlines are missed.
Architecture note: Is module mein separate Redis service ya AWS ki dependency assume nahi karenge. Current direction remains Render + Supabase PostgreSQL + Prisma + PostgreSQL-backed BullMQ worker + Bunny Stream, with actual load and cost testing before infrastructure upgrades. Ads billing ledger, prepaid wallet, engagement events and revenue attribution separate but reconcilable systems rahenge.

ONE KEEP Promotions & Ads Manager — Discovery Batch 4 decisions, all pending final review:
1. 1. Campaign performance guarantee ka kya rule ho? A: Recommended: Reach, clicks, views aur sales guaranteed nahi honge. Sirf actual validated billable delivery charge hogi; unused reservation release hogi. Verified platform billing errors separately credit honge.
2. 2. User ki regional eligibility kaise determine karein? A: Recommended: User-selected preferred locality default rahe; current device location tabhi use ho jab user permission de. Targeting manually selected locality aur authorised location signals par ho.
3. 3. Map-based regional targeting ki geographic boundaries kya hon? A: Recommended: Selected map radius straight-line geographic distance se calculate ho; locality/pincode inclusion and exclusion available ho. Actual delivery/service coverage ka additional filter apply ho.
4. 4. Ek campaign multiple cities/localities target kare toh budget kaise allocate ho? A: Recommended: Separate regional ad groups with individual regional caps and one overall campaign cap. Performance optimisation sirf vendor-approved regional limits ke andar budget shift kare.
5. 5. Ek hi user ko same advertisement kitni baar dikhaya ja sake? A: Recommended: Initial configurable cap 3 impressions per user/day and 10 per 7 days per campaign, across placements. Admin tuning and campaign-specific stricter caps supported hon.
6. 6. Organic content aur sponsored ads ka feed balance kaise maintain ho? A: Recommended: Initial guardrail maximum one sponsored item per eight organic feed items, no consecutive same-advertiser placements, and minimum relevance/safety checks. Admin can tune placement rules.
7. 7. Promoted product/service unavailable ho jaye toh campaign ka kya ho? A: Recommended: Automatically pause affected promotion when listing becomes inactive, unavailable, out of stock or vendor is suspended. Stop new billable delivery, notify vendor, and resume only after eligibility is revalidated.
8. 8. Vendor advertising tax invoices and statements kaise generate hon? A: Recommended: Clearly separate base ad spend and applicable taxes. Provide wallet top-up payment receipts, compliant tax invoices for advertising services, and credit notes/adjustments where legally required. Final tax treatment requires CA validation.
9. 9. Ads reporting access and data export ka kya scope ho? A: Recommended: Owner sees all storefront campaigns and finances; Campaign Manager assigned campaigns; Finance sees wallet, invoices and billing; Analyst sees aggregate performance only. CSV export allowed without exposing customer identities.
10. 10. Vendor billing dispute review deadline miss ho toh kya consequence ho? A: Recommended: Initial independent review target 3 business days; missed deadline escalates to Senior Finance with a 1-business-day target. If that deadline also fails, credit the disputed amount to the advertising wallet and permanently close recovery of that particular charge.
Record selections and important implications. Identify only remaining material Ads Engine blockers and prepare for consolidated backend specification. Do not ask another trivial batch.
…
Bhai, Ads Manager — Discovery Batch 4 ke saare 10 decisions recorded hain. ✅ Pending final review.

1. Batch 4 — Decisions and implications
#

Decision

Backend implication

1

No guaranteed reach, clicks, views or sales. Charge only validated delivery.

Billing depends on actual events, not promised results.

2

Preferred locality by default; GPS only with permission.

Location consent and manual locality support.

3

Radius uses straight-line distance, with locality/pincode inclusion and exclusion.

Geospatial targeting plus delivery/service coverage checks.

4

Regional ad groups with individual caps and one overall campaign cap.

Controlled budget allocation across regions.

5

Initial frequency cap: 3 impressions/day and 10 per rolling 7 days per campaign.

Cross-placement frequency management.

6

Maximum one sponsored item per eight organic items; no consecutive same-advertiser placements.

Feed-level ad pacing and diversity controls.

7

Pause promotion when listing becomes unavailable or vendor is suspended.

Catalog and vendor status events must reach Ads Engine.

8

Separate advertising spend, taxes, receipts, invoices and credit notes.

Financial ledger and tax-document integration.

9

Owner, Campaign Manager, Finance and Analyst permissions.

Storefront-scoped RBAC and restricted exports.

10

Disputes: 7-day filing window, 3-business-day review, then Senior Finance with 1-business-day target. If that deadline is missed, credit the disputed amount and permanently close recovery of that charge.

Auditable dispute workflow with defined financial consequences.

2. Remaining material blockers
8 production sign-offs
Ye naye discovery questions nahi hain. Ye decisions finance, compliance or technical validation se finalise hone chahiye.

Blocker

What needs approval

Billing models

Video Views, Messages, Store Visits, Listing Views, Cart and Purchase objectives ka exact charging event.

Pricing and bidding

Actual CPM/CPC rates, minimum budgets, regional pricing and automated bidding rules.

Tax and legal

GST treatment, invoice issuer, place of supply, credit notes and wallet accounting.

Invalid traffic

Fraud detection thresholds, evidence standards and credit approval.

Ad policies

Prohibited/restricted categories and mandatory advertising disclosures.

Privacy

Location, interests, event tracking and cross-device attribution consent and retention.

Wallet refunds

Unused balance withdrawal, original payment refund and chargeback handling.

Under-delivery

Whether low-delivery campaigns get optional extensions, make-good credits or only valid-event billing.

3. Consolidated backend specification ready
ONE KEEP — Ads Manager Backend Specification v1.0

Markdown · 17 sections · 437 lines

Created
Includes campaign lifecycle, targeting, placements, prepaid wallet, budget reservation, billing, attribution, ROAS, RBAC, database entities, Express APIs, financial invariants, dispute workflows and implementation phases.
Download Ads Manager Backend Specification

4. What can we start building now?
My recommendation is to proceed in this order:

Ads database and Prisma schema mapping

Map campaigns, campaign versions, ad groups, creatives, wallet, reservations, ledger and permissions against the existing database.

Vendor Ads Manager backend

Campaign creation, approval, pause/resume, regional targeting and budget controls.

Advertising wallet and billing

Payment verification, prepaid balance, reservations, spending and reconciliation.

Ad delivery and attribution

Sponsored placements, impression/click validation, order attribution and analytics.

Admin dashboard and dispute management

Approvals, billing disputes, invalid traffic and operational governance.

One important boundary: We have enough decisions to begin Prisma schema mapping and a non-billable prototype. Actual vendor charging and public paid-ad delivery should wait for the financial and compliance sign-offs.

Abhi social, Reels and Ads discovery ke decisions documented hain. Next sensible move is existing Prisma schema audit → consolidated social + Ads database architecture → migration plan. Seedha coding start karne se pehle existing tables reuse karna important hai; unnecessary duplicate tables nahi banani hain.


ONE_KEEP_Ads_Manager_Backend_Spec_v1.md
Document
i dont have actual knoweldge of legal work and i also cant afford legal team so please you can give advice which is legal search on internet for that also valid and best suitable for our work and also dont make assumptions give valid resns
Bhai, maine India ke official Gazette aur regulator sources check kiye hain. Ek bahut important update mila hai jo ONE KEEP ke search, sponsored listings aur dashboard design ko directly affect karta hai:

Consumer Protection (E-Commerce) Amendment Rules, 2026 9 September 2026 ko notify hue hain aur 1 January 2027 se effective honge. Inke under sponsored product/service listings ko clearly identify karna, search results ko misleading tareeke se manipulate na karna, discounts ke saath pichhle 30 din ki lowest price dikhana, seller ka naam invoice par platform ke naam jitne prominent font mein rakhna, aur annual dark-pattern self-audit jaise obligations add hue hain. 

consumeraffairs.gov.in
+2

Isliye hum aisa design banayenge jo January 2027 ke rules ke liye ready ho—baad mein poora search/ads system dobara nahi banana pade.

ONE KEEP — Practical Legal & Compliance Roadmap (India)
Bhai, ek baat clear: tumhe full-time legal team rakhne ki zaroorat nahi hai, lekin kuch legal decisions bina professional verification ke implement karna risky hoga.

Main tumhare liye current Indian laws ke basis par product rules, database requirements, policies aur compliance workflows design kar sakta hoon. Main har recommendation ke saath reason aur official source dunga. Jahan law unclear hai ya business structure matter karta hai, wahan usse clearly flag karunga.

Maine research 30 October 2026 tak ke available official sources par base ki hai.

1. Sabse important: ONE KEEP ko kis legal structure mein register karna chahiye?
Important legal requirement
Tumhara platform sirf local shops ki directory nahi hai. Isme:

Vendors apne products/services list karenge.

Customers online orders aur bookings karenge.

Platform checkout aur transactions facilitate karega.

Platform commission, subscriptions aur advertisements se revenue earn karega.

Ye structure Consumer Protection (E-Commerce) Rules ke marketplace e-commerce model se match karta hai. 

consumeraffairs.gov.in
+1

Rule 4(1) ka important requirement: E-commerce entity ko Companies Act 1956/2013 ke under incorporated company hona chahiye. Rule mein Indian-resident nodal contact ki requirement bhi hai. 

consumeraffairs.gov.in
+1

Meri recommendation
Private Limited Company ko primary structure consider karo, especially agar multiple founders hain.

Structure

Meri advice

Private Limited

Recommended Marketplace operator ke liye practical choice.

One Person Company

Single-founder situation mein eligibility check karo.

LLP

E-Commerce Rules ke company wording ke saath mismatch ka risk; bina legal opinion choose mat karna.

Sole proprietorship

Public transactional marketplace operator ke liye suitable nahi lagti under Rule 4(1).

Ek important distinction: Rules company require karte hain, specifically Private Limited company nahi. Private Limited meri business-structure recommendation hai.

Practical decision: Jab tak legal entity aur payment/tax structure clear nahi hota, app development, staging, dummy vendors aur sandbox transactions continue kar sakte ho. Public marketplace transactions start karne se pehle incorporation karo.

2. Consumer Protection and E-Commerce compliance
Yahan tumhare product design par direct impact hai.

2020 ke E-Commerce Rules already applicable hain. 2026 amendment 1 January 2027 se effective hoga. 

consumeraffairs.gov.in
+1

ONE KEEP mein ye mandatory design requirements rakho
Requirement

Product implementation

Platform identity

Legal company name, registered address, website and customer-care contact.

Grievance officer

Name, designation, email and phone number publicly available.

Complaint handling

Consumer complaints acknowledge within 48 hours and resolve within one month.

Seller identity

Business name, registration status, address, customer support and available contact information.

Seller agreement

Every marketplace seller ke saath prior written agreement.

Returns/refunds

Return, refund, exchange, warranty and delivery policies purchase se pehle visible.

Seller invoices

Seller's name prominently, same font size as marketplace entity's name.

Ranking transparency

Search/feed ranking ke important parameters aur unki relative importance explain karna.


consumeraffairs.gov.in
+2
Tumhare Search, AI and Sponsored Ads ke liye special rules
2027 amendment particularly important hai.

A. Sponsored placement

Search, Feed, Reels and Stories mein paid placements clearly Sponsored ya equivalent prominent label ke saath dikhne chahiye.

Tumhara Ads Engine aur organic ranking separate rakhne ka decision bilkul correct direction hai. 

consumeraffairs.gov.in

B. Search ranking

Sirf paise dene wale vendor ko top par rakhne ke liye search results manipulate karke user ko mislead nahi kar sakte.

Ranking factors jaise:

Location relevance

Listing relevance

Availability

Quality and seller performance

Freshness

Paid promotion

Inka simple public explanation aur relative importance provide karna hoga. Sponsored promotion ko organic relevance ke roop mein disguise mat karna. 

consumeraffairs.gov.in
+1

C. Price history

Agar tum product ko discount mein show karte ho, 2026 amendment ke according previous price woh lowest price hai jo discount announce karne se pehle 30 days mein tha.

Isliye database mein product_price_history rakho. Sirf original MRP store karna enough nahi hoga. 

consumeraffairs.gov.in

D. Dark patterns

1 January 2027 se annual self-audit aur certificate display requirement bhi hai.

Isliye checkout mein preselected add-ons, hidden charges, fake scarcity, deceptive discounts, confusing cancellation aur subscription traps avoid karna. 

consumeraffairs.gov.in
+1

E. Customer checkout

Purchase consent explicit affirmative action se hona chahiye. Pre-ticked checkboxes acceptable nahi hain.

Ek existing decision yahan flag karna zaroori hai: tumne ₹5 platform fee + GST per checkout aur cancellation ke case mein normally non-refundable fee discuss ki thi. E-Commerce Rules cancellation charges ko restrict karte hain unless platform bhi similar charge bear karta hai when it unilaterally cancels. ₹5 fee necessarily cancellation charge hai, ye main claim nahi kar raha, lekin cancellation par retain karna legal review ke bina implement mat karna. 

consumeraffairs.gov.in

3. GST — ONE KEEP ke liye sabse important financial compliance
Bhai, GST ko ignore karke marketplace launch mat karna.

Platform ki GST registration
CGST Act Section 24(x) electronic commerce operator ke liye compulsory registration provide karta hai, irrespective of its turnover. 

cbic-gst.gov.in

Matlab ₹20 lakh turnover ka wait karna safe assumption nahi hai.

GST TCS
Jab marketplace operator other suppliers ki taxable supplies ka consideration collect karta hai, Section 52 ke under TCS requirement arise hoti hai, subject to applicable exclusions.

Current notified TCS rate:

Intra-state: 0.25% CGST + 0.25% SGST = 0.5% total

Inter-state: 0.5% IGST

This reduced rate was notified effective 10 July 2024. 

cbic-gst.gov.in
+2

Important: TCS ONE KEEP ka revenue nahi hai. Isse separate tax accounting aur reconciliation mein maintain karna hoga.

Kya har vendor ke paas GSTIN compulsory hona chahiye?
Nahi, blanket rule mat lagana.

Notification 34/2023 certain small goods suppliers ko conditional exemption deti hai, provided:

Turnover applicable registration threshold ke andar ho.

Inter-state goods supply na ho.

ECO ke through sirf ek State/UT mein supply ho.

PAN ho.

GST portal par prescribed enrolment complete ho.

Services aur Section 9(5) categories ke rules different hain. 

gstcouncil.gov.in
+1

Isliye vendor onboarding mein ye fields rakho:

GST registered / Unregistered eligible / Enrolment pending / Not eligible / Verification required

Food and restaurant orders
Yahan extra care chahiye.

CGST Act Section 9(5) ke under specified restaurant services supplied through an e-commerce operator mein tax liability operator par aa sakti hai, as if it were the supplier. 

cbic-gst.gov.in
+1

FSSAI ne March 2026 mein ONDC-style e-commerce model ke buyer/seller apps ki responsibilities clarify ki hain. Is framework mein buyer and seller apps ke liye central licence applicability, digital invoices, food information and complaint responsibilities specified hain. 

fssai.gov.in
+1

Meri recommendation: Food/restaurant category ko tab tak public launch mat karna jab tak ONE KEEP ka own FSSAI role and licence confirm nahi ho jata. Sirf vendor ka FSSAI number collect karna sufficient assume mat karna.

4. Privacy, AI, recommendations and customer data
Tumhare platform mein bahut personal data generate hoga:

Location and preferred locality

Search history

Reels watch time

Likes, saves and follows

Shopping behaviour

DMs and customer-vendor conversations

Purchase and booking history

Isliye DPDP Act and Rules ko architecture stage se follow karne ki preparation karni chahiye.

Current legal timeline
The Digital Personal Data Protection Rules, 2025 were notified on 13 November 2025.

Their commencement is phased:

Rules 1, 2 and 17–21: already effective.

Rule 4: 13 November 2026.

Rules 3, 5–16 and 22–23: 13 May 2027.

Most core operational obligations under the Act are also scheduled for the 18-month stage, 13 May 2027. 

meity.gov.in
+1

ONE KEEP mein kya implement karna chahiye?
Feature

My recommendation

GPS

Manual locality default; precise location only with permission.

AI search history

Optional personalisation, clear opt-in and deletion.

Feed tracking

Purpose-specific disclosure and user controls.

AI vendor DMs

Clearly disclose AI identity and limit access to necessary vendor data.

Block/private accounts

Enforce visibility restrictions on backend, not just UI.

Data deletion

Delete data when legally no longer needed, while preserving statutory accounting records where required.

Data vendors

Contracts and security/deletion instructions for processors such as video, hosting and AI providers.

Consent under DPDP must be free, specific, informed, unconditional, unambiguous and based on clear affirmative action. 

meity.gov.in

Children: A child under DPDP is below 18. The Act provides for verifiable parental consent and prohibits behavioural monitoring/tracking and targeted advertising to children, subject to specified exemptions. 

meity.gov.in

My launch recommendation is an 18+ MVP for social feeds and personalised advertising. This is a risk-reduction choice, not a blanket statement that Indian law requires every social-commerce platform to be 18+.

5. Reels, Stories, DMs and content moderation
This area is easy to underestimate.

ONE KEEP will host user-created posts, Reels, comments, Stories, DMs and possibly reposts. That creates potential intermediary obligations under the IT Rules.

The exact classification of your commerce-plus-social platform needs to be assessed, but you should architect as though intermediary obligations may apply to its hosted UGC.

Current 2026 moderation timelines
MeitY's 2026 amended IT Rules explain the following timelines:

Complaint type

Timeline

General user grievance

7 days

Certain removal/disablement requests

36 hours

Certain nudity, sexual, morphed or impersonation content

2 hours

Government/court-directed unlawful content removal

3 hours


meity.gov.in
+2
This is why I would not launch unrestricted public Reels/Stories until you have a real moderation response process.

Backend recommendation: Create one moderation and grievance system with separate regulatory deadline types, so a normal complaint doesn't accidentally get treated with the same SLA as a two-hour urgent report.

Also, your currently selected AI capabilities are shopping search and vendor chat. These don't automatically mean you're running an AI video-generation service. However, if ONE KEEP later offers realistic AI-generated or manipulated images, videos or voices, the 2026 IT Rules introduce additional SGI labels, provenance and technical safeguards. 

MeitY

6. Payments and the advertising wallet
For customer order payments, my recommendation is to integrate an RBI-authorised Payment Aggregator that explicitly supports marketplace/seller settlements.

RBI distinguishes a Payment Aggregator, which receives and transfers funds to merchants, from a Payment Gateway, which mainly provides the technology layer. 

Function Wise Monetary
+1

Do not independently collect and pool vendor money into ONE KEEP's ordinary business account and then manually distribute it without the appropriate regulatory arrangement.

Ads prepaid balance
Your separate prepaid advertising balance can be designed with these restrictions:

Use only to purchase ONE KEEP's own advertising services.

No transfers between vendors or users.

No withdrawals or cash-out.

No paying third-party merchants.

Track every top-up, reservation, spend, credit and refund in an immutable ledger.

RBI's closed-system PPI definition is limited to purchasing goods/services from the issuing entity itself, without cash withdrawal or third-party settlement. 

Reserve Bank of India

This is a potentially suitable design for an internal advertising credit system, but classification depends on actual operation, not the label you use. Get the payment provider to confirm the structure before accepting paid top-ups.

7. My practical recommendation: don't launch every category together
ONE KEEP is trying to combine a marketplace, social network, advertising system, booking platform and AI assistant. Launching all these together creates unnecessary compliance costs.

Here's a safer rollout:

Phase

Launch scope

Compliance work

0 — Development

Staging, dummy vendors, sandbox payments, closed testing.

Company planning and document drafting.

1 — Marketplace MVP

Limited local geography and lower-regulation product/service categories.

Company incorporation, GST mapping, payment aggregator, seller agreement, grievance mechanism and consumer disclosures.

2 — Social MVP

Controlled Reels, Stories, DMs and reporting.

IT Rules classification, moderation staffing, privacy and content policy.

3 — Paid Ads

Vendor boosts and regional promotions.

Ad billing, sponsored disclosures, invoices, tax and invalid-traffic process.

4 — Food and sensitive categories

Food, restaurants and any other specially regulated verticals.

FSSAI and category-specific licensing before activation.

Minimum professional help — without hiring a legal team
I would spend money in this order:

First: One-time CA consultation

Ask a CA for a written answer to these exact points:

ONE KEEP's GST registration as an e-commerce operator.

TCS applicability and settlement flow.

GST treatment for vendor commission and subscriptions.

GST on ONE KEEP's advertising services.

Section 9(5) treatment of restaurant orders.

Coupon discounts, refunds and credit notes.

Vendor GST registration exceptions.

Customer invoices and seller-of-record responsibilities.

Second: Company incorporation support

A Company Secretary or qualified incorporation professional can handle incorporation and explain the ongoing annual compliance.

Third: Limited legal document review

Don't pay someone to draft the entire product from scratch. I can prepare the first drafts, and you can pay for a one-time review of:

Seller agreement

Customer Terms & Conditions

Privacy Notice

Refund, Return & Cancellation Policy

Advertising Terms

Community Guidelines and Moderation Policy

This is much cheaper than maintaining an in-house legal team, but I won't pretend it makes compliance cost zero.

8. Two decisions I would not silently assume
A. Seller-of-record model — the most important one

My recommendation is:

Recommended operating model
Vendor owns the goods/services, maintains inventory, fulfils the order and issues the customer invoice. ONE KEEP operates the marketplace, facilitates checkout through a suitable payment partner, handles platform support and invoices vendors for its own commission, subscription and advertising services.

Why? This aligns with your existing vendor inventory and fulfilment architecture. It also makes the legal distinction between marketplace sales and ONE KEEP's own services clearer.

If ONE KEEP instead purchases products from vendors and resells them under its own invoice, the GST, accounting and liability model changes. CBIC's own FAQ distinguishes those two models. 

CBIC
+1

B. Advertising audience data

One new 2026 E-Commerce Rule deserves special attention: Rule 5(6) restricts a marketplace's use of information it collects for advertising or promoting sellers associated with the marketplace, unless it obtains express affirmative consent from the consumers to whom that information relates. 

consumeraffairs.gov.in

This is relevant to your regional, interest-based Ads Manager.

My recommendation: don't implement individual customer behavioural targeting for vendor advertisements until its application to your exact data model is checked and the necessary express-consent flow is designed. You can still build regional campaign infrastructure using vendor-selected geographic parameters and non-personal aggregate reporting.

My final question — please confirm this before we design invoices and payment settlement
Will ONE KEEP operate as a marketplace where the vendor remains the seller of record and issues the customer's invoice, while ONE KEEP earns commission and platform fees?

I recommend this model based on your existing product decisions. The answer changes the GST, TCS, invoice, refund and seller-liability architecture.

Official sources worth bookmarking:

Department of Consumer Affairs — E-Commerce Rules and amendments.

CBIC GST — GST legislation, notifications and FAQs.

MeitY — DPDP Act, Rules and IT Intermediary Rules.

FSSAI — Food business licensing.

Reserve Bank of India — Payments and PPI regulation.

Bottom line: You can build ONE KEEP without a full-time legal team. But the company structure, seller-of-record model, GST, payment flow, grievance handling and moderation obligations must be correctly established before public transactional launch. Those are real legal requirements—not optional paperwork.

yes ONE KEEP operate as a marketplace where the vendor remains the seller of record and issues the customer's invoice, while ONE KEEP earns commission and platform fees? and its onto seller if he is having invoice or not some products do not need invoices or some seller do not provide invoices on some products and yes we will follow every guideline and legal things u can ask me about that also you give legal consicunices and recommandation what should we have to do, also you haven't ask for group dms and buy collective , ai things and other cases which is not asked yet also onboarding ko easy kese bnayege , jydatar chije ui or app se kr skege category add delete chng vgera also grocessary ka saman ki list upload kr skege specific store se jo allow krta ho billing ho payegi vendor k through hamare platform se or bhi bht kuch
Bhai, ab samajh aa raha hai ki ONE KEEP ka scope kitna bada hai. Tum sirf shopping app nahi bana rahe; tum local businesses ka operating system + social commerce + group shopping + AI-powered marketplace bana rahe ho.

Aur haan, ek important correction: vendor seller of record rahega, lekin iska matlab ye nahi ki ONE KEEP ki legal responsibility khatam ho jaati hai. Marketplace operator ki apni responsibilities bhi hongi.

1. Invoice ka legal issue — important clarification
Tumhari baat partly correct hai: har transaction ke liye GST Tax Invoice zaroori nahi hota. Lekin iska matlab ye nahi ki seller bina kisi bill ya receipt ke sale kar sakta hai.

India mein teen important document types samjho:

1. GST Tax Invoice

GST-registered seller
Jab normally GST-registered seller taxable goods/services supply karta hai, Section 31 ke according tax invoice issue karna hota hai.

Ismein GSTIN, taxable value, tax rate, tax amount, description aur applicable invoice particulars hone chahiye. 

CBIC Tax Information
+1

2. Bill of Supply

Composition / exempt supplies
GST composition scheme wale registered sellers aur exempt supplies ke cases mein applicable bill of supply issue hota hai. Ismein customer se GST separately collect nahi kiya ja sakta. 

CBIC

3. Commercial Bill / Cash Memo / Receipt

Unregistered seller / non-GST document
Unregistered seller GST Tax Invoice issue nahi kar sakta, lekin CBIC ordinary commercial invoice issue karne ki permission clarify karta hai. Usse GST charge nahi karna chahiye. 

CBIC

Ek special exception bhi hai
CBIC FAQ ke according, ₹200 se kam supply par registered seller certain conditions mein GST tax invoice issue na kar sake, provided buyer unregistered ho aur invoice request na kare. Seller ko end of day consolidated invoice maintain karna hota hai. Agar buyer invoice maange, toh invoice issue karna hota hai. 

CBIC

Lekin isko no-receipt permission mat samajhna.

Consumer Protection Act, 2019 Section 2(47)(vii) bill/cash memo/receipt issue na karne ko unfair trade practice ke scope mein rakhta hai. Consumer Protection (General) Rules, 2020 Rule 5 sales documents ke minimum particulars specify karta hai. 

India Code

Required particulars mein seller name/address, serial number, date, consumer name, product/service description, quantity, applicable tax/value, discounts, customer care details aur total charges ka breakup jaise fields shamil hain.

Electronic document ke liye seller signature ki requirement waived hai. 

India Code

Iska practical consequence: Sirf isliye ki GST tax invoice applicable nahi hai, seller ko customer ko bina sale document chhodne ki freedom nahi milti. Aise sellers ko blanket permission dena ONE KEEP ke liye consumer complaints aur unfair-trade-practice risk create kar sakta hai.

ONE KEEP ke liye meri recommendation
Har completed vendor suborder ke liye digital seller sales document available hona chahiye.

ONE KEEP automatically seller ki tax status ke hisaab se document generate karne mein help kare:

Seller/supply type

Customer ko document

Registered, taxable supply

GST Tax Invoice

Registered, exempt supply

Bill of Supply

Composition dealer

Bill of Supply

Unregistered seller

Commercial Bill / Receipt

Applicable low-value exception

Customer Sales Receipt; GST invoice handling under relevant exception

Vendor ko invoice manually banana zaroori nahi karenge
Yahi tumhari onboarding ko easy banane ka important part hai.

Meri recommendation:

ONE KEEP mein built-in Invoice & Billing Generator ho.

Vendor apni legal business details aur applicable tax status configure kare.

Vendor authorised agreement de ki platform uske behalf par digital sales documents generate kar sakta hai.

Invoice seller ke legal name aur seller-controlled numbering series ke under issue ho.

ONE KEEP document-generation technology provider rahe, seller ki jagah supplier nahi.

Vendor externally invoice banata hai toh upload/integration option bhi ho.

Payment gateway receipt aur seller sales invoice ko separate rakho.

Exact delegated invoicing, tax settings, invoice numbering aur applicable e-invoicing rules CA se validate karenge. Main ise bina validation ke automatic legal compliance declare nahi karunga.

Grocery aur Food ke liye extra legal requirement
Food category normal grocery category jaisi simple nahi hai.

Food sellers ko applicable FSSAI licence/registration chahiye.

FSSAI ne food businesses ke receipts, invoices, cash memos and bills par 14-digit FSSAI number mention karna mandatory kiya hai.

18 March 2026 ke FSSAI order ke mutabik, food-business/product listings aur transactions facilitate karne wale qualifying e-commerce food business entities ke liye Central FSSAI licence requirement bhi hai.

Pre-packaged commodities ke mandatory declarations ko online product listings mein display karna hoga. 

FSSAI
+2

Isliye grocery launch se pehle ONE KEEP ki own FSSAI position confirm karna zaroori hai. Seller ka licence aur platform ka applicable e-commerce FBO licence do alag compliance questions hain.

Ek aur upcoming change: Consumer Protection (E-Commerce) Amendment Rules, 2026, 1 January 2027 se effective honge. Search transparency, sponsored listing disclosures, price reductions and seller disclosures ke liye architecture abhi se prepare karenge. 

Press Information Bureau
+1

2. ONE KEEP onboarding and operations ka design
Meri recommendation hai ki vendor ko shuruaat mein 25 documents aur 50 fields bharne ke liye mat bolo.

Use progressive onboarding do:

Create storefront

Mobile OTP, business name, business type, locality, owner details. Draft store immediately create ho.

Complete business verification

PAN/business identity, bank/payout details, business address, GST status and applicable licences.

Set up business operations

Categories, products/services, opening hours, inventory, returns, preparation times and invoice settings.

Verification and publication

Relevant documents verified hone ke baad applicable selling features activate hon.

Vendor profile create karna aur legally regulated product sell karna same permission nahi hona chahiye.

3. Important features jo ab cover karenge
Category management through UI
Global taxonomy developers se edit nahi karwani chahiye.

Admin dashboard mein:

Add category/subcategory.

Rename and update description.

Enable/disable.

Change category icon/image.

Reorder and merge categories.

Map products when categories change.

Keep an audit history.

Important recommendation: Agar category ke andar existing listings, bookings ya orders hain, toh permanent delete mat karna. Soft-disable, archive or merge karo. Old transaction references preserve rahenge.

Vendors existing categories select kar sakein aur new category suggest kar sakein; global taxonomy directly modify nahi kar sakein.

Grocery list commerce
Target offering customers AI personal shoppers when they visit stores - Bring Me The News
Customer:

Specific grocery store select karega.

List type, upload ya photograph karega.

AI items identify karega.

Store catalogue se products match honge.

Missing products aur unavailable stock show honge.

Customer final cart verify karega.

Vendor ke through ONE KEEP payment facilitate karega.

Vendor fulfil karega aur customer ko seller document milega.

Tumhara pehle approved substitution rule yahan bhi maintain karenge: exact same product and price substitution automatic ho sakti hai; otherwise customer approval required.

Collective buying
Pei App by Ayda Oz for UP. on Dribbble
Meri recommendation: group buying mein har participant apni purchase aur payment independently kare. Group threshold complete hone par eligible discount unlock ho.

Isse group leader ko sabka paisa collect karna nahi padega, har buyer ka seller/order record separate hoga, aur invoices/refunds traceable rahenge.

Group DMs
Squad App Design by Masudur Rahman  for Uigeek Studio on Dribbble
Group DMs ko normal personal conversations, shopping groups aur group-buy conversations se connect karenge.

Vendor group mein automatically add nahi hoga. Members ko group membership aur shared information par control milna chahiye.

ONE KEEP AI
AI ko sirf ek chatbot nahi banayenge. Different roles honge:

Shopping AI: search, comparisons, recommendations.

Grocery AI: list parsing and catalogue matching.

Vendor AI: product descriptions, catalogue imports and customer FAQs.

Group Shopping AI: collective order coordination.

Business AI: sales summaries and inventory suggestions.

Admin AI: category mapping and moderation assistance.

Financial or irreversible actions—payment, refund, order cancellation, publishing and price changes—ke liye explicit authorised confirmation rahegi.

4. Discovery Batch 5 — Onboarding, Grocery, Group Buying, DMs and AI
10 important decisions Pending final review

My recommendations are marked. Ye decisions tumhare backend architecture aur actual customer/vendor workflows define karenge.

Your decisions

10 questions
1. 1. Vendor transaction document issue nahi kar sakta toh ONE KEEP ka rule kya ho?


A. Every completed vendor order must have the appropriate seller document. Tax status determines GST invoice, bill of supply or commercial receipt. Vendor who refuses all sale documents cannot activate transactional selling.

B. No document required for small local shops; only payment confirmation is enough.

C. Invoice optional rakho; customer request kare toh vendor provide kare.
2. 2. Digital invoice generator kis tarah operate kare?


A. ONE KEEP authorised platform tool ke roop mein seller ke behalf par document generate kare. Seller identity, tax classification, invoice series and document data seller-controlled hon. External POS invoice upload/integration bhi support ho.

B. Vendor ko har order ka invoice manually upload karna compulsory ho.

C. ONE KEEP har seller ki sale ke liye apne company name se invoice issue kare.
3. 3. Vendor onboarding kitna progressive hona chahiye?


A. Mobile OTP se draft storefront immediately; progressively PAN/business identity, bank/payout details, GST status and category-specific licences collect karo. Transaction/selling activation required checks complete hone par hi.

B. Saare documents aur verification ke bina storefront draft bhi create na ho.

C. Vendor immediately orders le sake, verification later karenge.
4. 4. Global categories ka management kaun kare?


A. UI-based Category Manager controlled by Core Admin; District Admin can propose changes; vendors choose approved categories or submit requests. In-use categories soft-disable/merge hon, hard delete nahi.

B. Every vendor apni global categories freely create/edit/delete kar sake.

C. Only developers database updates se categories manage karein.
5. 5. Vendor product/catalog onboarding ke liye kaunse import methods dein?


A. Manual entry, Excel/CSV, existing POS data and image/PDF assisted extraction. AI categories/attributes suggest kare; vendor review ke baad bulk publish ho.

B. Only manual product-by-product entry.

C. Any uploaded file automatically product listings create and publish kar de.
6. 6. Customers grocery shopping list kaise submit kar sakein?


A. Typed text, photo/image and PDF upload. AI list ko editable product/quantity checklist mein convert kare; customer confirmation ke bina cart/order create na ho.

B. Only manual typed lists.

C. Only photo upload with automatic AI checkout.
7. 7. Specific grocery store se shopping list match kaise ho?


A. Customer explicitly store select kare. List sirf us store ke active catalogue, stock and prices se match ho; missing products highlight hon. Other stores search karna separate customer choice ho.

B. ONE KEEP automatically different stores ke cheapest products mix kar de.

C. Platform automatically selected store change kar de based on availability.
8. 8. Variable-weight grocery products aur final billing kaise handle karein?


A. Customer-approved estimated maximum amount clearly show karo. Vendor actual picked quantity/weight update kare; lower final amount ka difference refund ho, higher amount customer approval ke bina charge na ho. Existing substitution consent rules apply hon.

B. Vendor order ke baad actual quantity aur price freely change kar sake.

C. Only fixed-pack/fixed-price groceries allow karein; loose-weight products later launch karein.
9. 9. Collective buying aur Group DMs ka integration kya ho?


A. User creates/invites people to group buy; each participant independently selects/pays their order. Dedicated linked group-buy chat available ho with member consent, vendor joining by invitation, separate individual order and invoice records.

B. One group leader everyone ka payment collect kare aur single bulk order place kare.

C. Group buying sirf shareable links se ho; group chat feature na ho.
10. 10. AI assistants ko kitni authority milni chahiye?


A. Separate consumer, vendor and group-shopping assistants. AI reads approved catalog/policies, suggests and drafts actions; customer/vendor confirmation required for orders, payments, refunds, inventory or price changes. Premium vendor AI can automatically answer approved FAQs and escalate to humans.

B. AI vendor/customer ki taraf se orders, refunds, price and inventory changes independently execute kare.

C. AI sirf search results aur text suggestions de; vendor DM automation aur grocery list parsing nahi.
5. Ek important promise about future legal research
Har relevant module mein main teen cheezein alag-alag identify karunga:

Legal requirement: Official law, notification, regulator rule or guideline.

Risk: Agar ONE KEEP implement nahi karta toh possible consumer, tax, payment, privacy or platform liability.

Recommendation: Minimum-cost, practical product implementation.

Main laws ko guess karke mandatory requirements nahi banaunga. Aur jahan actual legal position tumhare exact business structure, vendor category or payment flow par depend karegi, wahan validation blocker clearly identify karunga.

Meri priority: ONE KEEP ka onboarding itna simple ho ki small local shop owner bhi smartphone se store create, Excel inventory upload, category select, grocery billing, orders aur customer messages manage kar sake—bina technical knowledge ke. Saath mein platform ki compliance backend se enforce ho, vendor ko unnecessary paperwork na karna pade.

90% unorganized vendors tax chori nahi karna chahte, unhe compliance se darr lagta hai. Agar aap unko bologe ki "Aapka poora dhandha white (No. 1) ho jayega aur aapko IT return/GST dena padega", toh wo haath jod kar kahenge: "Bhaiya, aap apna Wynkie apne paas rakho, mujhe dhandha nahi karna app par."

Swiggy, Zomato, aur Zepto (jab wo chote the) unhone isi problem ko face kiya tha aur isko "Aggregator Model" (Section 9(5) aur TCS/TDS exceptions) ke through solve kiya.

Aap apne legal aur business model ko is darr (fear) se kaise bachaoge, iske 3 Master Hacks hain jo un-educated dukaandaar ko ekdum relax kar denge:

Hack 1: The "You Are Not Generating GST" Pitch
Jab aap bill (cash memo) customer ko bhej rahe ho, toh wo GST invoice NAHI hai (agar unke paas GSTIN nahi hai).

The Reality: Wo ek simple "Delivery Receipt" ya "Commercial Slip" hai. Isme tax ₹0 likha hoga.
The Pitch to Vendor: "Chachaji, hum aapka GST nahi kaat rahe hain. App sirf customer ko ek parchi (receipt) dikhata hai ki usne ₹200 ka saamaan liya hai, taaki kal ko wo ye na bole ki usne ₹500 diye the. Ye aapki safety ke liye hai, Modi-ji ko bhejne ke liye nahi!"
Legal Backup: Jab tak dukaandaar ka turnover GST threshold (₹40 Lakh for goods) cross nahi karta, use bill of supply (commercial invoice) par GST lagana/dena legal requirement nahi hai.
Hack 2: TDS (Tax Deducted at Source) Under Section 194-O (The ₹5 Lakh Relief)
E-commerce operators (jaise Wynkie) ke liye income tax rule hai ki jab wo vendor ko payment karenge, toh unhe 1% TDS kaatna hota hai. Ye sunkar vendor darr jayega ki "Meri income tax mein chali jayegi!"

The Relief (Exemption Hack): Income Tax Act (Section 194-O) mein clear exception hai: Agar kisi vendor (Individual/HUF) ki Wynkie ke through total gross sale saal bhar mein ₹5 Lakh se kam hai, toh aapko unka koi TDS nahi kaatna hai.
The Pitch to Vendor: "Bhaiya, jab tak aap Wynkie se saal ka 5 lakh (maheene ka ₹40,000) nahi kama lete, aapka 1 rupiya bhi tax mein nahi katega. Aapko PAN card sirf formality ke liye dena hai, TDS aapka ₹0 hi katega."
Note: Jaise hi unki app se sale ₹5 lakh cross hogi (jo unki khushi ki baat hogi), tab automatically 1% kategi. Us time wo dhandha badhne ki khushi mein 1% dene ko raazi ho jayenge.
Hack 3: TCS (Tax Collected at Source) Under GST - The Exemption
Agar aap GST registered platform ho (e-commerce operator), toh aam taur par aapko vendors ka 1% TCS (GST) kaatna hota hai.

The Relief (The Aggregator Exemption): Agar aapka dukaandaar Unregistered hai (uska GSTIN nahi hai), toh GST Council ki recent clarification (Oct 2023) ke mutabik: Unregistered suppliers (up to threshold) e-commerce platforms ke through interstate (state ke bahar) supply nahi kar sakte, lekin intra-state (apne hi shahar/state mein) kar sakte hain, aur aise chhote unregistered vendors ka e-commerce operator ko TCS kaatne ki zaroorat nahi hai.
The Pitch to Vendor: "Bhaiya, aap local dukaan ho, local customer ko de rahe ho. Aap par GST aur TCS lagu (applicable) hi nahi hota. Aapka paisa aapke account mein bina GST kate aayega!"
UI-based Category Manager controlled by Core Admin; District Admin can propose changes; vendors choose approved categories or submit requests. In-use categories soft-disable/merge hon, hard delete nahi.Manual entry, Excel/CSV, existing POS data and image/PDF assisted extraction. AI categories/attributes suggest kare; vendor review ke baad bulk publish ho.. Typed text, photo/image and PDF upload. AI list ko editable product/quantity checklist mein convert kare; customer confirmation ke bina cart/order create na ho.Customer explicitly store select kare. List sirf us store ke active catalogue, stock and prices se match ho; missing products highlight hon. Other stores search karna separate customer choice ho.Customer-approved estimated maximum amount clearly show karo. Vendor actual picked quantity/weight update kare; lower final amount ka difference refund ho, higher amount customer approval ke bina charge na ho. Existing substitution consent rules apply hon.

User creates/invites people to group buy; each participant independently selects/pays their order. Dedicated linked group-buy chat available ho with member consent, vendor joining by invitation, separate individual order and invoice records. ye buying grp bhi dms me hi ho ham chahte h ki dm me koi item send kre to vhi pe vo cart me add krne ka option ho or 2 carts ho group cart agr bnaya hua h to or personal cart , dusra ki grp cart me jo order hoga payment method vhi decide ho ki grp me ek bnda krega ya automatically seprate hoga sab me kitna kya percent hissa jayegaSeparate consumer, vendor and group-shopping assistants. AI reads approved catalog/policies, suggests and drafts actions; customer/vendor confirmation required for orders, payments, refunds, inventory or price changes. Premium vendor AI can automatically answer approved FAQs and escalate to humans.

…
Bhai, ye direction ONE KEEP ke liye kaafi important hai. Tumhari thinking ka main objective sahi hai: small vendors ko marketplace par lana without intimidating them with unnecessary paperwork.

Lekin legal compliance ko chhupakar onboarding easy banana aur compliance ko simple language mein explain karke onboarding easy banana—dono alag cheezein hain. Humein second approach use karni chahiye.

Maine tumhare legal claims ko current Indian laws, official CBIC/GST notifications aur Income-tax Act 2025 se verify kiya hai.

1. Tumhare 3 Master Hacks ka legal audit
Hack 3: Conditional exemption confirmed Hack 1: Pitch needs correction

Hack 1 — "You are not generating GST"
Iska central idea sahi hai, lekin proposed vendor pitch mein ek serious problem hai.

Unregistered vendor GST Tax Invoice issue nahi kar sakta aur GST collect bhi nahi kar sakta. Lekin woh ordinary commercial invoice, cash memo ya sales receipt issue kar sakta hai. CBIC bhi explicitly ye distinction clarify karta hai. 

cbic-gst.gov.in
+1

Consumer Protection Rules ke Rule 5 mein seller ke bill/receipt ke minimum particulars diye gaye hain, aur Consumer Protection Act mein prescribed receipt issue na karna unfair trade practice ke scope mein hai. 

consumeraffairs.nic.in
+1

Iska practical matlab:

Har customer ko GST Tax Invoice dena compulsory nahi.

Lekin har sale ko bina proper sales document ke chhodna bhi safe nahi.

Unregistered seller ke liye commercial receipt generate ho sakti hai.

Registered seller ke liye applicable Tax Invoice ya Bill of Supply generate karna hoga.

ONE KEEP ka solution
ONE KEEP Digital Billing Assistant

GST Registered Seller

GST Tax Invoice / Bill of Supply
Eligible Unregistered Seller

Commercial Sales Receipt
Composition Seller

Bill of Supply
Document generation depends on the seller's verified tax classification and nature of supply.

Vendor ko sirf initially apni business information aur applicable tax status configure karna hoga. ONE KEEP authorised digital billing generate karega, seller ke behalf par, with seller identity and appropriate numbering controls.

Legal condition: Seller ko expressly authorise karna hoga. Document mein ONE KEEP ko seller ya supplier ke roop mein present nahi karna. Electronic receipt mein seller ki physical signature generally required nahi hoti under Consumer Protection General Rules. 

consumeraffairs.nic.in
+1

Sabse important correction: Tumhara proposed dialogue:

"Ye sirf parchi hai, Modi ji ko bhejne ke liye nahi."

Ye bilkul use mat karna.

Kyun? Eligible unregistered goods suppliers ki sales details bhi ONE KEEP ko GSTR-8 statement mein report karni hoti hain. Notification 37/2023 specifically kehta hai ki un supplies par Section 52 TCS collect nahi karna hai, lekin supply details GSTR-8 mein furnish karni hain. 

notfn_37_english

Matlab TCS nahi katega, lekin government reporting phir bhi ho sakti hai.

Hack 2 — ₹5 lakh TDS relief
₹5 lakh exemption exists with conditions
Tumhara ₹5 lakh wala basic concept valid hai. Lekin current law mein statutory reference update ho chuka hai.

Very important: Income-tax Act, 2025, 1 April 2026 se effective hai. Isliye October 2026 ke transactions ke liye old Section 194-O ko current provision ke roop mein quote nahi karna chahiye. 

wmstatic-prd.incometaxindia.gov.in

Current provision:

Section 393(1), Table 8(v): e-commerce operator payments par 0.1% TDS.

Section 393(4), Table Serial No. 11: special exemption for eligible individuals and HUFs. 

incometaxindia.gov.in
+1

Condition

Requirement

Vendor type

Individual or HUF

Annual gross sales/services through e-commerce

Maximum ₹5,00,000

Identity requirement

PAN or Aadhaar furnished to ONE KEEP

TDS

No deduction when all conditions are satisfied

Above threshold

Generally 0.1% on the entire gross amount, not merely the excess

Important exceptions:

Partnership firms, LLPs and companies don't get this individual/HUF ₹5 lakh exemption.

₹5 lakh is an annual threshold, not a monthly ₹40,000 limit.

TDS is not the vendor's final income tax. It is withheld and deposited as tax credit against the vendor's tax liability.

Even if the vendor is below ₹5 lakh, this does not automatically exempt the vendor from filing an income-tax return or paying income tax if otherwise liable.

Direct payment from customer to vendor does not necessarily avoid TDS: the new Act treats specified buyer-to-seller direct payments for platform-facilitated transactions as payments by the e-commerce operator. 

incometaxindia.gov.in

ONE KEEP recommendation: System mein annual platform-facilitated gross sales ka tracker rakho, vendor identity/PAN ke saath. Threshold exceed hone par settlement engine applicable TDS apply kare. Multiple storefronts same PAN ke under hon toh unke accounts ko aggregate karne ka control bhi rakho.

Hack 3 — GST registration exemption and TCS
Real legal relaxation, but narrowly conditional
Ye tumhare small-goods-vendor onboarding ke liye genuinely useful provision hai.

Goods vendors — Notification 34/2023
Eligible unregistered goods suppliers ko ECO ke through supply karne ke liye GST registration se exemption mil sakti hai, subject to conditions:

Previous financial year aur current financial year ka aggregate turnover applicable Section 22 threshold ke andar ho.

Supplier inter-state goods supply na kare.

ECO ke through goods supply ek se zyada State/UT mein na kare.

PAN furnished ho.

GST common portal par PAN, business address aur State declare karke enrolment number mil chuka ho.

Enrolment number ke bina supply start na ho.


gstcouncil.gov.in
+1
Notification 37/2023 ke under, ONE KEEP eligible unregistered suppliers ke goods par Section 52 TCS collect nahi karega; lekin GSTR-8 mein unki supplies report karega. 

notfn_37_english

GST thresholds — ₹40 lakh wala point
Tumhara ₹40 lakh figure universal nahi hai.

Type

General threshold

Important condition

Exclusive goods supplier

₹40 lakh

Only in eligible States and subject to conditions

Services supplier

₹20 lakh

Lower threshold in specified special-category States

Mixed goods and services

Generally ₹20 lakh

Relevant State-specific rules apply

Punjab mein qualifying exclusive-goods seller generally ₹40 lakh threshold category mein aa sakta hai. Lekin grocery shop agar taxable goods ke saath taxable services bhi supply karti hai, toh ₹40 lakh ko automatically assume mat karna. Aggregate turnover PAN-based and all-India calculation hota hai. 

gstcouncil.gov.in
+1

Service vendors — separate relaxation
Notification 65/2017 services suppliers ko certain conditions ke under e-commerce platform se supply karne par threshold exemption deti hai:

₹20 lakh aggregate turnover all-India.

₹10 lakh for specified special-category States.

Section 9(5) notified services excluded.


gstcouncil.gov.in
+1
Section 9(5) ka matlab ye nahi ki har marketplace service par ONE KEEP GST pay karega. Sirf specifically notified services ke liye ECO deemed supplier ki responsibility leta hai.

TCS — actual financial impact
Registered suppliers ke taxable supplies par, jab consideration ECO collect karta hai, Section 52 TCS applicable ho sakta hai.

Current notified rate:

Intra-state: 0.25% CGST + 0.25% SGST = 0.5%.

Inter-state: 0.5% IGST.

Ye vendor ke electronic cash ledger mein tax credit ke roop mein reflect hota hai; ONE KEEP ka revenue nahi hai. Eligible unregistered goods suppliers ke liye Notification 37/2023 ka no-TCS procedure alag hai. 

gstcouncil.gov.in
+3

What if ONE KEEP allows an ineligible unregistered vendor?
Ye sabse important platform risk hai.

CGST Act Section 122(1B) ke under, Section 52 TCS collect karne ke liye liable ECO par penalty ho sakti hai:

₹10,000 or the amount of tax involved, whichever is higher, in specified cases including permitting ineligible unregistered supply, ineligible inter-state supply, or incorrect reporting of eligible unregistered suppliers' goods in GSTR-8. 

gstcouncil.gov.in
+2

Isliye sirf vendor ka checkbox tick kar dena sufficient verification nahi hai.

2. ONE KEEP ka low-friction vendor compliance system
Meri recommendation ek Vendor Compliance Passport hai. Vendor ko GST law ki sections nahi padhni padengi. App simple questions poochega aur backend applicable compliance route determine karega.

Vendor onboarding — suggested experience
Step 1
Business profile

Shop name, owner details, mobile verification, category, business address and State.

Step 2
Business type

Goods only / Services only / Both / Food business / Rentals.

Step 3
Tax status

GST registered / Not registered / Composition scheme / Exempt supply. Ask turnover range and whether business supplies through other states or platforms.

Step 4
Verification

PAN, GSTIN where applicable, GST portal enrolment number for eligible unregistered goods suppliers, bank/payout verification and category-specific licences.

Step 5
Store setup

Products, inventory, POS/Excel imports, invoices/receipts, timings and delivery preferences.

Compliance result

Store profile

Draft created
Selling permission

After checks
Store creation can be easy. Order acceptance is enabled only after required checks for the vendor's specific business type.

Don't make full ITR uploads or GST registration mandatory for every vendor by default. Ask for the documents and confirmations applicable to their specific legal route. PAN remains important, especially for GST enrolment and the income-tax TDS exception.

Vendor-facing explanation we should use
"ONE KEEP aapka business account, billing, order records aur payment statements manage karne mein help karta hai. GST registration ki requirement aapke business type, turnover aur supply location par depend karti hai. Agar aap unregistered supply ke liye legally eligible hain, toh hum usi route ke according kaam karenge. Hum aapko GST-free ya tax-free hone ki guarantee nahi dete. Jo statutory reporting ya tax deduction applicable hogi, woh clearly explain ki jayegi."

This reassures vendors without making false promises.

Food/grocery special case: FSSAI ka 18 March 2026 order e-commerce entities that list food businesses/products and facilitate their orders/transactions ke liye Central FSSAI licence requirement clarify karta hai. Grocery onboarding aur ordinary retail onboarding ko exactly same compliance flow mat do. 

FSSAI

3. Tumhare onboarding, grocery, category and AI decisions recorded
Tumhare previous answers ko bhi record kar raha hoon. Sab pending final review hain.

Module

Recorded decision

Category Manager

Core Admin controls global categories; District Admin proposes; vendors select or request additions.

Category deletion

In-use categories soft-disable/merge; no hard deletion.

Vendor catalogue import

Manual, Excel/CSV, POS, image/PDF assisted AI extraction; vendor reviews before publishing.

Grocery lists

Text, photo and PDF; AI converts to editable checklist.

Grocery store matching

Customer selects a specific store; match only its active catalogue, stock and prices.

Missing grocery products

Highlight unavailable items; don't silently substitute from another store.

Variable-weight grocery

Customer approves estimated maximum; vendor records actual weight; lower amount refunded, higher amount requires approval.

Collective buying

Group shopping occurs inside DMs with linked group-buy conversations.

AI assistants

Separate consumer, vendor and group-shopping assistants. Human/customer confirmation required for sensitive financial or irreversible actions.

4. Personal Cart + Group Cart — important architecture decision
Tumhari latest clarification ko new product requirement ke roop mein record kar raha hoon.

Personal Cart

Private to individual user.

Independently managed

Personal checkout

Personal order records

Group Cart

Shared within its group DM.

Collaborative items

Member-wise allocations

Group checkout

Example: Product sharing inside DMs
Group Shopping — Friends

Group Cart
Rohan · Shared a product

Plain Biscuits
Product listing

₹120 · Vendor listing

Add Personal

Add to Group

Illustrative UI flow; not a live cart.

Mera recommendation hai ki shared item card ko actual catalogue listing se link kiya jaye, price/availability ko checkout par revalidate kiya jaye, aur har group-cart line ke saath added_by_member_id and allocated_quantity maintain ho.

Important payment principle: Group members ke paise ONE KEEP ke internal peer-to-peer wallet mein pool nahi karenge. One-member full payment ya split payment ko suitable payment aggregator's supported marketplace flow ke through implement karenge. Custom split functionality se pehle provider and legal review necessary hoga.

Common delivery address aur separate individual delivery addresses—dono group-shopping modes ko bhi preserve karenge, jaisa pehle decide kiya tha.

5. Discovery Batch 6 — Group DMs, Group Cart and Collective Buying
10 high-impact decisions Pending final review

Ab group buying ko properly design karte hain. Especially payment splitting, group threshold, individual invoices aur refunds—ye sab database aur payment architecture ko directly affect karte hain.

My recommendations marked hain.

Group Commerce decisions

10 questions
1. 1. Group Cart checkout mein payment kaun kare?


A. Checkout ke time group choose kare: (1) one organiser pays the full amount, or (2) separate member payments. Split mode mein item-owner allocation default ho; equal/custom percentage/fixed-amount split options bhi available hon.

B. Only group organiser full payment kare. Split payment future mein.

C. Every member must always pay separately. Single payer option nahi.
2. 2. Split payment mein member-wise share kaise calculate ho?


A. Default each member pays their own item allocation plus proportional share of common charges/taxes, discounts and delivery. Custom fixed/percentage allocation can override this, provided total shares add up exactly to checkout total.

B. Always divide total amount equally among all group members.

C. Group organiser manually each member ka payment amount assign kare, without automatic calculation.
3. 3. Group-buy discount unlock hone ke liye participants kaise count hon?


A. Only successfully paid and confirmed participant quantities count towards vendor's minimum group-buy threshold; simply joining the chat or group doesn't count.

B. Every person who joins the group counts, whether payment hua hai ya nahi.

C. Group organiser ke approval se participants count hon, payment later.
4. 4. Group-buy deadline tak minimum threshold complete nahi hua toh?


A. Cancel the group-buy deal, automatically initiate eligible refunds to each successful payer's original payment method, and release unpaid reservations. Never silently charge normal prices instead.

B. Extend the deal indefinitely until the threshold is reached.

C. Charge regular price to all participants unless they manually cancel.
5. 5. Kya ek Group Cart mein multiple vendors ke products ho sakte hain?


A. Yes. One shared group cart can contain multiple vendors, but checkout generates separate vendor suborders. Each vendor's group-buy discount and minimum quantity are calculated independently.

B. One Group Cart = one vendor only. Different vendors require different group carts.

C. One group cart with mixed vendors and one combined group discount across all vendors.
6. 6. Group threshold achieve hone ke baad koi member cancel kare toh kya ho?


A. Member cancellation/refund individual level par handle ho. Before group-buy confirmation, threshold dobara check ho; if it is no longer met, apply disclosed group cancellation and refund rules. Never increase other members' share automatically.

B. Remaining members automatically pay the cancelled member's amount.

C. Once threshold is achieved, no member can cancel or receive a refund.
7. 7. Group DM mein membership and privacy ka rule kya ho?


A. Invite-only groups; owner/admin members invite or remove kar sakein. New members join karne ke baad ke messages dekhein, older private history nahi. Leaving/removal stops future access, but paid orders remain accessible to relevant customers.

B. Anyone with a shared link can join and see the full conversation history.

C. Every member can invite unlimited people and everyone gets full message history.
8. 8. Group Cart ke items ka editing control kis ke paas ho?


A. Members manage their own contributed items/quantities. Others can suggest edits; changing another member's allocation requires their confirmation. Group owner can manage group settings and initiate checkout.

B. Every group member can modify or delete every other member's items.

C. Only group organiser can add, edit or remove items for everyone.
9. 9. Common vs individual delivery addresses mein delivery fees kaise split hon?


A. Common delivery address: allocate shared delivery cost proportionally across participant shares. Separate addresses: calculate delivery fee independently per participant. Show every person's final amount before payment.

B. Always split one delivery fee equally, regardless of delivery address.

C. Group organiser always pays the complete delivery charge.
10. 10. Group DM AI Shopping Assistant ko kitni chat access honi chahiye?


A. AI only when explicitly invoked through Ask AI/@Wynkie. It can access the relevant group conversation and Group Cart for that interaction, visibly notify members, never read private DMs, and obtain necessary confirmations before actions. No silent monitoring.

B. AI continuously reads every group message and independently makes group shopping decisions.

C. AI can only see products in the Group Cart, never the group conversation.
6. Ek strategic recommendation
ONE KEEP ke vendor experience mein teen cheezein bilkul separate honi chahiye:

Storefront: Public discovery, categories, products, Stories, Reels and promotions.

Vendor Console: Inventory, orders, POS billing, procurement, staff, invoices and analytics.

Compliance Passport: GST/FSSAI/document status, applicable reporting and payout eligibility.

Vendor ko ye teen interfaces ek hi app mein milenge, lekin responsibilities aur permissions separately managed hongi.

Aur group commerce mein main ek rule strongly recommend karta hoon: group ke kisi member ki payment failure ka burden automatically doosre members par transfer nahi hona chahiye. Payment, order, invoice, refund and delivery responsibility har participant ke liye traceable honi chahiye.

Isse ONE KEEP unorganized vendors ke liye easy bhi rahega aur backend financial records bhi clean rahenge.




---

# Appendix G — Pasted Security/Part 5/Environment Notes (source, verbatim)

thk h jb part 5 do na to usse khna .env.example bhi update krde taki m .env me actual scerects daldu jo jo require h
Bilkul. Part 5 ka prompt dete waqt ye requirement mandatory rakhenge.

Ek important distinction: .env.example mein variable names aur placeholders honge, actual secrets nahi. Tum actual API keys, passwords aur credentials apni local .env file mein add karoge.

Part 5 ke prompt mein ye instruction include hogi:

ENVIRONMENT CONFIGURATION — MANDATORY
During Part 5 implementation:

Update the root .env.example with every new environment variable required by Part 5.

Include variables for database, inventory, POS, storage, integrations and external services wherever applicable.

Add clear comments describing each variable.

Separate required and optional variables.

Include safe placeholder values, never actual credentials.

Update environment validation so missing required variables produce clear error messages.

Ensure .env remains in .gitignore.

Never commit, print or expose actual secrets.

Update the setup documentation with instructions for configuring local .env.

Verify that the application starts successfully after the required environment variables are configured.

Before completing Part 5, provide a list of all newly introduced environment variables and explain where their actual values must come from.

Aur haan, existing .env.example ko overwrite nahi karna—Part 1–4 ke existing variables preserve karke incremental update karna hai.

Isse har naye part ke baad tumhe pata rahega ki .env mein kya add karna hai.

acha abhi isne yaar koi middleware ya security use nhi ki zod helmet types to hamare backend me proper secruity k liye jo important and usefull middleware h vo bhi add krvana part 5 me
Bilkul. Ye gap ignore nahi karna chahiye. Sirf authentication + RBAC hone ka matlab backend secure hona nahi hai. Humein request validation, HTTP security, abuse protection, safe error handling aur logging bhi chahiye.

Lekin ek important baat: Part 1–4 mein kuch security controls already implement hue hain. Part 5 mein Antigravity ko blindly saare middleware install karne ke bajaye existing security audit karke missing protections add karne ko kahenge.

Part 5 mein ye security requirements add hongi
Middleware / Control	Purpose
Zod	Request body, params aur query validation
Helmet	Secure HTTP response headers
CORS	Approved frontend origins ko hi access
Rate Limiting	API abuse, brute-force aur excessive requests control
Central Error Handler	Internal errors, stack traces aur secrets leak hone se rokna
Request Size Limits	Oversized payload attacks prevent karna
Secure Logging	Passwords, tokens, secrets aur sensitive data redact karna
Request ID	Har request ki tracing aur debugging
HPP Protection	HTTP parameter pollution se protection, compatibility check ke saath
Upload Validation	MIME, magic bytes, file size aur storage path validation
Proxy/TLS Configuration	Production deployment mein trusted proxy aur HTTPS handling
Kuch important conditions bhi hongi
Existing authentication middleware ko duplicate nahi karna. JWT, sessions, RBAC, MFA aur RLS controls integrate karne hain.
CORS ko * nahi rakhna. Environment-based allowed origins hone chahiye.
Rate limits endpoint sensitivity ke according hone chahiye.
CSRF protection tab add karna jab cookie-based authentication flow mein zaroorat ho. Har jagah blindly nahi.
Zod validation frontend par depend nahi karegi. Backend independently validate karega.
Middleware ka correct execution order verify karna hoga.
Sirf package install karna implementation nahi maana jayega. Actual routes par coverage aur tests verify karne honge.
.env.example bhi update hoga
Part 5 mein naye environment variables add honge, agar required hue. Existing Part 1–4 variables preserve rahenge. Actual secrets sirf tumhare local .env mein rahenge, jo Git mein commit nahi hoga.

Meri recommendation: Part 5 ko sirf Inventory/POS implementation mat samajhna. Ismein ek dedicated Backend Security Hardening task bhi rakho, jo existing architecture ke saath integrate ho.

Is requirement ko Part 5 ke instructions mein include karenge.

ONE KEEP — Part 4 Final Live Verification Report
Architecture Tier: Modular Monolith Backend API
   Roadmap Part: Part 4 of 13 (Categories, Catalogue, Listings, Media, Geospatial & AI Search)
   Status: VERIFIED & AWAITING FOUNDER SIGN-OFF
   Test Suite Summary: 329 PASSING, 0 FAILING, 5 SKIPPED

1. Remote Supabase Runtime RLS Suite — Terminal Output
The background remote Supabase runtime security test suite completed with exit code 0:

bash

$ node --test tests/runtime-security-rls.test.js

text

◇ injected env (1) from .env

▶ ONE KEEP — Part 1: Database Runtime Security & Tenant Isolation Suite

  ✔ 1. Vendor A cannot read Vendor B orders (3068.388834ms)

  ✔ 2. Vendor A cannot read Vendor B listings or private vendor data (1523.276417ms)

  ✔ 3. Vendor A cannot change Vendor B inventory (3635.671042ms)

  ✔ 4. Vendor staff cannot access unassigned branches (1479.192167ms)

  ✔ 5. Customer cannot access another customer private records (1833.827ms)

  ✔ 6. District Admin is restricted to assigned districts (1612.957375ms)

  ✔ 7. Core Admin permissions work only through authorized backend paths (1788.351959ms)

  ✔ 8. Tenant context cannot leak across pooled database connections (1643.877083ms)

  ✔ 9. Missing tenant context denies restricted access (default deny) (1536.99975ms)

  ✔ 10. Runtime role cannot disable or modify database triggers (220.309667ms)

  ✔ 11. Runtime role cannot alter schema or migrations (249.342709ms)

  ✔ 12. Immutable vendor ledger entries cannot be updated or deleted (1885.039334ms)

  ✔ 13. Anonymous/public browsing can query published listings and branches, but cannot query private data (2051.05475ms)

  ✔ 14. Authenticated customer can manage own addresses, view published catalog, but cannot access vendor private data (1913.995375ms)

  ✔ 15. Authenticated vendor manages own catalog/orders, accesses order address snapshot, but CANNOT access customer address book (1686.531709ms)

  ✔ 16. District Admin exact jurisdiction authorization without loose matching (2328.136917ms)

  ✔ 17. Security functions are SECURITY INVOKER and unprivileged execution is blocked (539.247083ms)

  ✔ 18. Authentication bootstrap lifecycle allows OTP and user onboarding while blocking unauthorized user discovery (1285.836875ms)

  ✔ 19. Core Admin address access is strictly purpose-bound and vendors have 0 access (3748.926583ms)

◇ injected env (0) from .env

  ✔ 20. Branch address and coordinates are masked when isPickupEnabled is false (1468.11725ms)

  ✔ 21. Vendor order fulfillment projection minimises customer private fields (1350.6585ms)

  ✔ 22. Cart and Checkout RLS allows customer workflows while isolating cross-customer data (1914.219083ms)

  ✔ 23. Stock reservations and reaper worker function securely under onekeep_app (1757.686459ms)

  ✔ 24. Policy WITH CHECK prevents cross-tenant spoofing and data tampering (1912.949ms)

  ✔ 25. All 11 truly deferred tables remain strictly inaccessible (fail-closed default deny) (1425.653791ms)

  ✔ 26. vendor_compliance_documents isolates vendor evidence and restricts adjudication to Core Admin (2986.044209ms)

  ✔ 27. compliance_rules allows District Admin proposal while reserving approval strictly to Core Admin (2914.942125ms)

  ✔ 28. security_audit_logs allows append-only inserts, blocks reads to non-admins, and prevents mutation at trigger level (3691.85875ms)

  ✔ 29. branch_operating_hours database trigger enforces interval sequence and blocks overlapping hours (2167.639875ms)

✔ ONE KEEP — Part 1: Database Runtime Security & Tenant Isolation Suite (55626.698791ms)

ℹ tests 29

ℹ suites 1

ℹ pass 29

ℹ fail 0

ℹ cancelled 0

ℹ skipped 0

ℹ todo 0

ℹ duration_ms 55751.377625

Total Tests: 29
Passing: 29
Failing: 0
Skipped: 0
Exit Code: 0
Database Environment: Remote Supabase PostgreSQL (db.wvsytgquphupjitscwoe.supabase.co:5432)
Runtime Role: onekeep_app (NOSUPERUSER, NOBYPASSRLS, non-owner, restricted DML only)
2. Production Embedding Configuration Verification
Hardened in src/infrastructure/ai/embedding-provider.js and verified in tests 15.1–15.3:

Live Provider Support: Integrates OpenAI (text-embedding-3-small, OPENAI_API_KEY) and Google Gemini (text-embedding-004, GEMINI_API_KEY). If neither is configured in production, the constructor immediately throws.
Model & Dimensions: Configured for text-embedding-3-small / text-embedding-004 (version v1) outputting 1536-dimensional unit vectors, matching pgvector schema embedding vector(1536).
Query/Document Compatibility: Symmetric 1536-dim vector cosine space guarantees that document content embeddings and query vector filters operate identically under <=>.
No Deterministic Test Vectors in Production: When NODE_ENV === 'production', calling _generateDeterministicVector or attempting mockMode: true strictly throws: Error: Deterministic mock embeddings are strictly prohibited in production.
Safe Fallback when Provider is Unavailable: If the live provider fails in production, it throws an operational error which AiSearchService.executeAiSearch catches without crashing, safely degrading to structured SQL keyword/entity/price-ceiling matching. Synthetic vectors are never written to the pgvector store.
3. Media Cleanup Endpoint Authorization Verification
Hardened in src/modules/media/media.routes.js and verified in tests 15.4–15.7:

Endpoint: POST /api/v1/media/cleanup-expired
Authorized Execution Paths:      
Internal / System Workers: Carries header X-Internal-System-Key matching INTERNAL_SYSTEM_KEY or INTERNAL_MONITORING_SECRET, injecting { userId: 'system-worker', roles: ['SYSTEM'] }.
Core Administration: Authenticated user with role CORE_ADMIN or SYSTEM.
Rejection of Unauthorized Callers:      
Unauthenticated requests return 401 Unauthorized (AUTH_REQUIRED).
Requests from authenticated customers or vendors lacking CORE_ADMIN/`SYSTEM` return 403 Forbidden (FORBIDDEN).
Audit Logging: Every execution records an immutable audit record in security_audit_logs (action = 'EXPIRED_UPLOAD_INTENTS_CLEANED').
4. Table Inventory Numbering Reconciliation
Formally reconciled across docs/database/table-inventory.md, schema-coverage-matrix.md, and ADR 0017:

Table Number	Table Physical Name	Module	Primary Key & Spatial/Vector Index	Introduced In
#109	platform_districts	Regional Governance	UUID v7 (id), unique district_code, GiST on boundary_polygon (SRID 4326)	Part 2 / DEC-34
#110	content_embeddings	AI Semantic Search	UUID v7 (id), HNSW on embedding vector_cosine_ops (m=16, ef_construction=64)	Part 4 / DEC-17
Total Authoritative Application Tables: Exactly 110 tables (108 baseline tables + Table #109 + Table #110).
UUID Primary Key Compliance: 100% (108 single UUID id PKs, 2 composite UUID PKs).
5. Full Monolith Regression Test Suite Results
====================================================================================================

ONE KEEP BACKEND TEST RECONCILIATION & REGRESSION MATRIX

====================================================================================================

Suite Name                                     Test File                               Pass Fail Skip

----------------------------------------------------------------------------------------------------

1. Backend Foundation & Domain Commerce        tests/backend-foundation.test.js         112   0    0

2. Part 2: Auth, Sessions & Security           tests/part2-auth-sessions.test.js         39   0    0

3. Part 3: Users, RBAC, Vendors & Compliance   tests/part3-users-rbac-vendors.test.js    42   0    0

4. Part 4: Categories, Catalogue & AI Search   tests/part4-catalog-listings-search.test  76   0    0

5. Remote Supabase PostgreSQL Integration      tests/supabase-real-integration.test.js   30   0    0

6. PostgreSQL Database Runtime Security & RLS  tests/runtime-security-rls.test.js        29   0    0

7. Auth Provider Identity Verification         tests/supabase-provider-verification.js    1   0    5

----------------------------------------------------------------------------------------------------

TOTAL VERIFIED TESTS                                                                    329   0    5

====================================================================================================

\text{Reconciled Total: } 112 + 39 + 42 + 76 + 30 + 29 + 1 = 329\text{ PASS, } 0\text{ FAIL, } 5\text{ SKIPPED}
6. Scope Boundary Enforcement
As strictly ordered:

Part 5 (Inventory, Transfers & POS) has NOT been started.
Checkout, payment gateways, and delivery implementations remain untouched.
The monolithic backend is fully synchronized, tested, documented in ADR 0017, and paused for founder sign-off.
…
Yaar, this is a much stronger final report. The earlier blockers are mostly closed, and I checked the numbers and technical claims rather than just accepting the status label.

RLS verification passed Test arithmetic reconciled Embedding provider needs correction

1. What is now verified in the report
RLS: 29/29 remote PostgreSQL runtime tests passed, with exit code 0. This closes the earlier uncertainty about the live security suite.

Regression suite: 
112
+
39
+
42
+
76
+
30
+
29
+
1
=
329
112+39+42+76+30+29+1=329. The arithmetic is correct.

Table inventory: 108 baseline tables plus two additions equals 110. The numbering conflict is reconciled.

Media cleanup: The report documents restricted execution paths and audit logging.

Scope: Part 5, checkout, payments and delivery have not been started. Good scope discipline.

One qualification: these are results reported by Antigravity. I haven't independently executed its test suite or inspected the repository.

2. One genuine issue: Gemini model is retired
The report claims support for:

text-embedding-004 using GEMINI_API_KEY

That is a problem. Google's Gemini API release notes say text-embedding-004 was shut down on January 14, 2026. We're now in November 2026, so this is not a future migration concern. 

T.co
+1

The supported replacement I'd investigate is gemini-embedding-2. Google's current documentation supports 1,536-dimensional output using output_dimensionality, so it can fit your existing vector(1536) schema. 

Google AI for Developers
+1

There is another architectural issue worth fixing at the same time:

OpenAI and Gemini embeddings are not interchangeable just because both return 1,536 numbers. Their vector spaces are different. A document embedded with OpenAI cannot safely be compared against a query embedded with Gemini merely because their dimensions match.

Require Antigravity to enforce:

One consistent provider/model for both document indexing and query embedding within an embedding space.

Provider, model, version and dimensions recorded for every embedding.

Search queries restricted to the matching embedding space.

A proper re-embedding strategy when changing models.

No mixing old and new vectors during a model migration.

3. Send Antigravity this correction before sign-off
Part 4 — Final Embedding Provider Correction
Part 4 has passed the live RLS verification and regression reconciliation. Before requesting final founder sign-off, correct the production embedding configuration.

1. Replace the retired Gemini model
The current implementation references text-embedding-004 through GEMINI_API_KEY. This model was shut down on January 14, 2026.

Migrate Gemini API support to gemini-embedding-2, with explicitly configured output_dimensionality: 1536, or use another currently supported Google embedding model.

Do not assume model availability. Verify an actual API request and validate the returned vector length.

2. Enforce embedding-space consistency
OpenAI and Google embedding vectors must not be mixed in the same searchable embedding space.

Ensure:

Document embeddings and query embeddings use the same provider and model.

Every stored embedding records provider, model, model version and dimensions.

Repository queries filter to the correct embedding configuration.

Model changes trigger a controlled re-embedding process.

Old and new embedding spaces cannot accidentally be compared.

3. Production verification
Add or update tests for:

Live Gemini API embedding generation.

Actual 1536-dimensional output.

Live OpenAI API embedding generation.

Query/document provider and model mismatch rejection.

Unsupported or retired model rejection.

Provider outage and structured-search fallback.

No synthetic embedding writes in production.

Re-embedding and migration safety.

Do not expose API keys in logs or test output.

4. Documentation and configuration
Update the provider implementation, relevant tests, ADRs, API/AI documentation and .env.example.

Preserve existing environment variables. Add only genuinely required configuration, with safe placeholders and explanations. Keep real API keys in the gitignored .env file.

5. Final report
Return:

Actual changed file list.

Exact model IDs and dimensionality configuration.

Actual live-provider verification output, with secrets redacted.

Updated regression test totals.

Explicit confirmation that document/query embedding spaces cannot be mixed.

Do not reopen unrelated Part 4 features or begin Part 5 work. Stop after this correction and await founder sign-off.

4. My verdict
Part 4 is accepted in principle, but I would hold final sign-off until this embedding correction is complete.

I wouldn't throw away the 329 passing tests or reopen the rest of the work. The issue is specific and fixable. Once the provider configuration and embedding-space consistency are verified, Part 4 can be signed off and Part 5 can begin.

And remember: the security middleware hardening we just discussed should be included in Part 5 as a separate task—not used as an excuse to disturb the already-tested Part 1–4 foundation.

ab ek baat or ham vector less rag ka use krna chahte h kya vo shi option h ? ya fir hame vector vala hi use krna chahiye please guide us dont please me jo shi h vo btana
Meri honest recommendation: ONE KEEP ke liye pure vectorless RAG bhi galat choice hogi aur pure vector search bhi. Hybrid search sabse sensible architecture hai.

Aur ek important distinction: tumhare marketplace mein har search ko RAG ki zaroorat nahi hai. Product discovery aur RAG-based question answering do alag problems hain.

1. Pehle samjho: Vectorless vs Vector RAG
Vectorless RAG (lexical retrieval)

Ismein documents ya products ko embeddings mein convert karne ki zaroorat nahi hoti. Search ke liye keyword matching, full-text search, filters aur fuzzy matching use hote hain.

Example: User searches:

Amul milk 1 litre

Samsung 256GB phone

Aashirvaad atta 5kg

System product names, brands, identifiers aur descriptions mein exact ya similar words search karta hai.

PostgreSQL ke tsvector, websearch_to_tsquery() aur ts_rank() iske liye useful hain. Typo tolerance ke liye pg_trgm bhi use kar sakte ho. 

PostgreSQL
+2

Vector-based retrieval

Ismein product descriptions aur user query ko numerical embeddings mein convert karte hain. Phir semantic similarity ke basis par relevant results retrieve hote hain.

Example:

User searches: "Something comfortable for walking long distances."

Products might be described as:

Running shoes

Cushioned walking shoes

Lightweight sports shoes

Exact keywords match na hone ke bawajood semantic search relevant products discover kar sakta hai.

But vector similarity ka matlab ye nahi ki returned product actually user ki requirements fulfil karta hai.

2. ONE KEEP mein kaunsa approach kahan useful hoga?
User search

Best retrieval approach

Amul milk 1 litre

Exact + lexical

Samsung 256GB under ₹20,000

Structured SQL + lexical

Milk under ₹60 near me

SQL + PostGIS

Amul milk (typo ke saath)

Fuzzy + lexical

Something for a small kitchen

Semantic + lexical

Gift for a 5-year-old under ₹500

Semantic + structured filters

Plumber available tonight near me

Structured search + PostGIS

Product similar to this one

Vector similarity

Notice something important: Price, stock, branch availability, seller status and distance ko vectors decide nahi karenge. Ye authoritative database fields se validate hone chahiye.

3. ONE KEEP ke liye recommended architecture
User Natural Language Query

"Find comfortable walking shoes under ₹2,000 nearby"

Query Understanding

Extract category, intent, budget, brand, location and constraints

Lexical Retrieval

PostgreSQL FTS, exact matching, aliases, pg_trgm

Semantic Retrieval

Embeddings + pgvector similarity

Hybrid Ranking / Result Fusion

Combine candidate rankings using Reciprocal Rank Fusion (RRF)

Authoritative SQL + PostGIS Filters

Actual price, stock, published status, branch, distance and availability

Final Ranked Product / Service Listings

This hybrid approach is also supported by the PostgreSQL ecosystem: pgvector recommends combining vector search with full-text search, using techniques such as RRF or reranking. 

GitHub
+1

4. What I would actually implement in ONE KEEP
I'd split search into these five responsibilities:

Component

Technology / responsibility

Exact search

PostgreSQL B-tree indexes, SKU, GTIN, brand and product identifiers

Keyword search

PostgreSQL Full Text Search

Typo-tolerant search

pg_trgm, aliases and normalized terms

Semantic search

pgvector

Location and availability

PostGIS + structured SQL

A few critical rules:

Exact barcode/SKU matches should outrank semantic similarity.

Price and stock filters must be applied using actual database values.

Search must never expose unpublished or unauthorized listings.

Branch-level stock must be checked against the selected branch.

Semantic search must not return a product merely because its description sounds similar.

Hindi, English and Hinglish searches need deliberate normalization, aliases and transliteration support. An English full-text configuration alone won't solve this.

5. Does vector search justify its extra complexity?
Vector search has real costs:

Embedding generation and API usage.

Embedding storage and index maintenance.

Re-generating embeddings when searchable product content changes.

Provider availability and latency.

Model migrations and compatibility management.

Also, two embedding models producing the same vector dimensions does not mean their embeddings belong to the same semantic space. Your Part 4 embedding-provider correction is therefore important.

On the other hand, removing vectors would sacrifice a useful capability: finding relevant results when a customer describes what they need rather than knowing the exact product name.

6. My final recommendation
Recommended for ONE KEEP
Keep pgvector, but don't make vector search the foundation of every search request.

My proposed implementation:

Exact, structured and lexical retrieval should be the foundation.

Use vector retrieval for vague, descriptive and intent-based searches.

Combine both when semantic understanding can improve recall.

Apply authoritative SQL and PostGIS constraints to the resulting candidates.

Use RRF for combining rankings initially; don't introduce a complicated reranking model until real search data justifies it.

And don't decide based on which architecture sounds more AI-powered. Build a test dataset of approximately 200–300 realistic queries, including Hindi, Hinglish, typos, exact product names and descriptive queries. Compare vectorless and hybrid results using Recall@10, nDCG@10, zero-result rate and p95 latency.

If vector search doesn't materially improve relevance on those tests, reduce its usage. If it does, keep it.

My verdict: ONE KEEP should use hybrid retrieval (lexical + semantic + structured + geospatial), not pure vectorless RAG. But the actual marketplace search engine should be retrieval-first, not an LLM generating answers for every query. That's the more practical and scalable design.

thik h to mene 3 cheeze khi thi ye rag chng bhi part 4 extended me dal dena or middlewares vala bhi or .env.example vala bhi or latest with high tokens vala dalna or high token vala gemini model ka mtlb ye nhi ki uski ability ow ho bdiya model dalna jo best suited ho iss work. k liye or tokens bhi ache mile trial k lye and also jo part 4 k review me problems aaye vo bhi dal dena wait for part 4 ka feeedback uske bad prompt dena
Samajh gaya. Abhi Part 4 Extended ka prompt nahi dunga. Pehle tum Part 4 ka feedback share karna; uske baad sab kuch consolidate karke ek complete prompt dunga.

Maine ye requirements note kar li hain:

RAG/Search: Vectorless-only nahi. Hybrid retrieval — PostgreSQL exact/structured search + Full Text Search + typo tolerance + pgvector semantic search + PostGIS. RRF/reranking tabhi jab justified ho.

Security middleware: Zod, Helmet, CORS, rate limiting, safe error handling, request limits, secure logging aur baaki relevant protections. Existing security duplicate nahi karni.

.env.example: Saare naye required/optional variables, safe placeholders aur descriptions. Existing variables preserve; real secrets sirf gitignored .env mein.

Gemini model: Latest aur workload ke liye best-suited embedding model select karna. Sirf maximum token/context window dekhkar nahi. Quality, dimensions, latency, compatibility aur actual free-trial/API quota compare karna. Quotas bhi us waqt current documentation se verify karenge.

Part 4 review issues: Retired text-embedding-004, embedding-space compatibility, model/provider consistency aur review mein saamne aayi baaki problems — sab cover karenge.

Ek important distinction: embedding model aur text-generation model alag purposes serve karte hain. ONE KEEP ke semantic search ke liye humein primarily best embedding model chahiye, sirf bada context window wala Gemini chatbot model nahi.

Tum feedback bhejo. Uske baad ek hi consolidated, high-detail implementation prompt banayenge; Part 5 prematurely start nahi karenge.

This might also interest you.



ONE KEEP — Part 4 Final Embedding Provider Correction & Monolith Verification Report
All requirements for the production embedding configuration and space consistency correction have been implemented, migrated on remote PostgreSQL, and verified across all test suites.

Refer to the complete artifact report: part4-implementation-report.md.

1. Retired Gemini Model Migration
Shutdown Model Replacement: Following Google's January 14, 2026 shutdown of text-embedding-004, Google embedding support has been migrated to gemini-embedding-2 with mandatory output_dimensionality: 1536 via embed_content_config and header-based credential transport (x-goog-api-key).
Retired Model Rejection: Instantiating EmbeddingProvider with text-embedding-004, models/text-embedding-004, or embedding-001 throws an explicit error: Retired model rejected: '<model>' was shut down on January 14, 2026. For Google Gemini, migrate to 'gemini-embedding-2' with output_dimensionality: 1536.
2. Embedding-Space Consistency & Remote Database Migration
Database Migration: Created and applied forward-only migration prisma/migrations/20261102070000_part4_embedding_space_consistency/migration.sql to remote Supabase PostgreSQL (db.wvsytgquphupjitscwoe.supabase.co):      
Added provider VARCHAR(50) NOT NULL DEFAULT 'OPENAI' and dimension INTEGER NOT NULL DEFAULT 1536 to Table #110 content_embeddings.
Replaced single-model unique constraint with uq_content_embeddings_entity_provider_model (entity_type, entity_id, provider, model_name).
Added composite index idx_content_embeddings_space (provider, model_name, dimension).
Zero Cross-Space Contamination:      
EmbeddingProvider.validateEmbeddingSpaceCompatibility strictly validates that query and document spaces match across provider, modelName, and dimension. Comparing OpenAI vectors with Gemini vectors throws: Embedding space provider mismatch: cannot mix 'OPENAI' with 'GEMINI'.
VectorSearchRepository queries filter strictly by ce.provider = $provider AND ce.model_name = $modelName AND ce.dimension = $dimension.
Safe Re-Embedding & Space Purge:      
VectorSearchRepository.reembedEntities re-indexes catalog items under the target provider/model without mutating or corrupting active search vectors.
VectorSearchRepository.purgeOldEmbeddingSpace safely prunes legacy spaces once cutover is complete.
Production Invariants & Secret Protection:      
When NODE_ENV === 'production', deterministic mock embeddings and synthetic vector writes are strictly prohibited.
API keys (sk-..., AIza...) are strictly redacted from URLs, diagnostics, and error logs via EmbeddingProvider.redactSecret.
3. Provider Segregation & Live Verification Output
A dedicated suite tests/embedding-provider-live.test.js was created adhering to the provider segregation pattern (marking unconfigured live API keys as CREDENTIALS_UNAVAILABLE, never counting mocks as live successes):

text

◇ injected env (1) from .env

▶ ONE KEEP — Live Embedding Provider & Space Consistency Suite

  ﹣ 1. Google Gemini Live: gemini-embedding-2 generates 1536-dim vectors (0.7ms) # NOT RUN — CREDENTIALS_UNAVAILABLE: Real GEMINI_API_KEY not configured in environment. Mocked tests are never counted as live provider tests.

  ﹣ 2. OpenAI Live: text-embedding-3-small generates 1536-dim vectors (0.06ms) # NOT RUN — CREDENTIALS_UNAVAILABLE: Real OPENAI_API_KEY not configured in environment. Mocked tests are never counted as live provider tests.

  ✔ 3. Retired Gemini models are strictly rejected at instantiation (0.25ms)

  ✔ 4. Embedding space isolation strictly prevents cross-provider and cross-model contamination (0.14ms)

  ✔ 5. Zero synthetic or mock vectors permitted in NODE_ENV=production (0.10ms)

  ✔ 6. API credentials and bearer tokens are strictly redacted in diagnostics and errors (0.10ms)

✔ ONE KEEP — Live Embedding Provider & Space Consistency Suite (1.86ms)

ℹ tests 6 | suites 1 | pass 4 | fail 0 | skipped 2

4. Monolith Regression Reconciliation
====================================================================================================

ONE KEEP BACKEND TEST RECONCILIATION & REGRESSION MATRIX

====================================================================================================

Suite Name                                     Test File                               Pass Fail Skip

----------------------------------------------------------------------------------------------------

1. Backend Foundation & Domain Commerce        tests/backend-foundation.test.js         112   0    0

2. Part 2: Auth, Sessions & Security           tests/part2-auth-sessions.test.js         39   0    0

3. Part 3: Users, RBAC, Vendors & Compliance   tests/part3-users-rbac-vendors.test.js    42   0    0

4. Part 4: Categories, Catalogue & AI Search   tests/part4-catalog-listings-search.test  80   0    0

5. AI Live Embedding Provider & Space Check    tests/embedding-provider-live.test.js      4   0    2

6. Remote Supabase PostgreSQL Integration      tests/supabase-real-integration.test.js   30   0    0

7. PostgreSQL Database Runtime Security & RLS  tests/runtime-security-rls.test.js        29   0    0

8. Auth Provider Identity Verification         tests/supabase-provider-verification.js    1   0    5

----------------------------------------------------------------------------------------------------

TOTAL VERIFIED TESTS                                                                    337   0    7

====================================================================================================

Passing Tests Arithmetic: 112 + 39 + 42 + 80 + 4 + 30 + 29 + 1 = 337\text{ PASS}
Skipped Tests: 7 (2 external AI credential checks + 5 external Supabase/Resend auth checks)
Failing Tests: 0
5. Documentation & Changed Files
.env.example: Added EMBEDDING_PROVIDER, OPENAI_API_KEY, OPENAI_EMBEDDING_MODEL (text-embedding-3-small), GEMINI_API_KEY, GEMINI_EMBEDDING_MODEL (gemini-embedding-2), and EMBEDDING_DIMENSION (1536).
src/infrastructure/ai/embedding-provider.js: Gemini migration, embed_content_config 1536-dim, space isolation, retired model rejection, key redaction.
src/repositories/VectorSearchRepository.js: Space-filtered vector queries, reembedEntities, purgeOldEmbeddingSpace.
src/modules/search/ai-search.service.js: Space metadata forwarding into hybrid vector search.
prisma/schema.prisma: Added provider and dimension to ContentEmbedding model, updated unique constraint and space index.
docs/decisions/0017-categories-catalogue-listings-media-geospatial-ai-search.md: Section 13 added covering Gemini model migration, space isolation, and regression results.
docs/database/table-inventory.md & docs/database/schema-coverage-matrix.md: Table #110 updated and REQ-82 added.
docs/api/api-catalog.md: API-SRC-01 updated with space isolation and model specifications.
6. Scope Boundary Confirmation
Part 5 (Inventory, Transfers & POS), checkout, payment gateways, and delivery tasks have not been started. Execution is stopped here awaiting founder review and sign-off.

…
Reconciled model choices

Consolidated the review, clarified embedding limits, and separated model roles


Searched 3 websites

Listed conversation files for artifact report

Finalized Part 4 and retrieval scope

Refined Gemini implementation scope and audited search design

Consolidated implementation details

Ab report mil gaya. Is baar Part 4 ke liye ek consolidated extension banana sahi rahega—alag-alag chhote prompts dene se Antigravity changes ko inconsistent tareeke se implement kar sakta hai.

Pehle final report ka honest review
337 passing 0 failing 7 skipped

Jo genuinely achha hai:

Embedding-space isolation implement hui.

OpenAI aur Gemini ke different vector spaces ko mix hone se roka.

Forward-only database migration report hui.

Production mein synthetic embeddings prohibit kiye.

.env.example mein embedding configuration add ki gayi.

RLS ke 29 live database tests pass hue.

Lekin ek unresolved issue hai: Gemini aur OpenAI ke actual live API tests dono CREDENTIALS_UNAVAILABLE ke kaaran skipped hain. Iska matlab implementation ke unit/invariant tests pass hue, lekin external provider se real embeddings generate hone ki verification abhi nahi hui. 0.7ms aur 0.06ms ko live API performance mat samajhna—woh skipped tests hain.

Gemini model selection
Maine current official Google documentation check ki hai:

gemini-embedding-2 current stable embedding model hai.

Iska input limit 8,192 tokens hai.

768, 1,536 aur 3,072 dimensions recommended hain.

Ye text, images, audio, video aur PDFs ko unified embedding space mein support karta hai. Isliye ONE KEEP ke future product-image discovery ke liye bhi useful ho sakta hai. 

Google AI for Developers
+1

Meri recommendation: gemini-embedding-2 ko filhaal replace mat karo. Existing 1,536-dimension schema ke saath ye sensible choice hai.

Ek alag cheez: natural-language query parsing ke liye embedding model nahi, ek text-generation model chahiye. Current Google pricing documentation mein gemini-3.5-flash-lite high-volume processing aur translation ke liye positioned hai aur free tier listed hai. gemini-2.5-flash bhi comparison candidate ho sakta hai. Actual project quotas AI Studio mein check karne honge, kyunki limits RPM, TPM aur RPD ke basis par project-level par apply hoti hain. 

Google AI for Developers
+3

Ek privacy point bhi important hai: Google ki free-tier pricing documentation ke mutabik free-tier content product improvement ke liye use ho sakta hai; paid tier mein ye use nahi hota. Isliye customer addresses, private orders ya sensitive vendor data free API ko mat bhejna. Public catalogue data ke embeddings alag matter hain. 

Google AI for Developers
+1

Antigravity prompt — Part 4 Extended
Is prompt mein existing Part 4 ko dobara build nahi karna hai. Ye targeted extension + verification hai. Ismein RAG/search improvement, model selection, backend security hardening aur environment configuration ek hi implementation scope mein rahenge.

ONE KEEP — Part 4 Extended: Hybrid Retrieval, AI Provider Verification & Backend Security Hardening
Role
Act as a senior backend architect, PostgreSQL/PostGIS/pgvector engineer, AI search engineer and application security engineer.

You are extending the existing ONE KEEP modular-monolith backend.

This is an extension of Part 4 of 13. It is NOT permission to start Part 5.

The existing implementation, migrations, architecture, APIs, tests and documented decisions must be treated as the source of truth. Inspect the repository before changing anything.

0. Mandatory Pre-Implementation Audit
Before writing code:

Read .agents/skills/one-keep-database-engineering/SKILL.md and follow its instructions.

Read part4-implementation-report.md in its actual repository location.

Review the existing:

prisma/schema.prisma

Part 4 migration history

src/infrastructure/ai/embedding-provider.js

src/repositories/VectorSearchRepository.js

src/modules/search/

src/modules/catalog/

src/modules/media/

Express application/bootstrap and middleware registration

.env.example and .gitignore

docs/api/api-catalog.md

docs/api/openapi.yaml

relevant ADRs, database inventory and test files

Run and record the current regression suite before changes.

Inspect the actual implementation rather than relying only on the implementation report.

Current reported baseline
The latest report claims:

337 PASS

0 FAIL

7 SKIPPED

29/29 remote PostgreSQL runtime RLS tests passed.

However, the Gemini and OpenAI live embedding API tests were skipped because actual credentials were unavailable. Do not describe those providers as live-verified.

Keep a clear distinction between unit tests, mocked integration tests, real remote database tests and real external-provider tests.

Create a gap list before implementation. Do not modify already-working features without a documented reason.

1. AI Embedding Provider: Production Verification
1.1 Keep the correct model unless evidence justifies changing it
The existing Google embedding integration uses:

Model: gemini-embedding-2

Output dimensionality: 1536

Existing database dimension: vector(1536)

Google API credential: GEMINI_API_KEY

Treat gemini-embedding-2 as the current baseline, not as an instruction to blindly upgrade again.

Verify its current official documentation and model availability before implementation. Confirm the actual API request format, response structure, returned vector dimensions, authentication and error behaviour.

The model supports an 8,192-token input limit and recommends 768, 1536 and 3072-dimensional output configurations. Preserve 1536 unless a documented benchmark proves another dimension is materially better and the database migration is justified.

Do not confuse:

Embedding input-token limit

Generative model context window

Output-token limit

API rate/quota limits

They are different measurements.

Long catalogue content must be normalized and safely chunked or summarized according to the embedding model's actual input limit. Never silently truncate meaningful product attributes.

1.2 Real provider tests
Create or update the dedicated live-provider test suite.

The test must genuinely call the configured external API and verify:

Gemini gemini-embedding-2 returns a nonempty vector.

Returned vector has exactly 1536 dimensions.

Every value is finite and valid.

OpenAI text-embedding-3-small returns the expected configured dimension.

API errors, authentication failures, rate limits and timeouts are handled safely.

Query and document embedding use the same embedding space.

Provider/model/dimension mismatches are rejected.

No deterministic or synthetic vectors are written in production.

Provider outages safely fall back to structured/lexical search without crashing the application.

A missing API key must produce an explicit SKIPPED: CREDENTIALS_UNAVAILABLE result. Never count a skipped test as a live success.

Provide a command such as npm run test:ai-live if one does not already exist.

The founder will put actual API keys in the local .env. Never ask them to paste secrets into the chat, terminal report or source code.

1.3 Embedding-space migration integrity
Audit the Part 4 migration:

prisma/migrations/20261102070000_part4_embedding_space_consistency/migration.sql

The migration added provider and dimension metadata to content_embeddings.

A critical check is required: do not blindly assume that every legacy embedding belongs to OPENAI just because a migration default says OPENAI.

Before trusting the migration:

Inspect existing model names and actual provider provenance.

Verify that historical rows are correctly classified.

Identify unknown or ambiguous legacy embeddings.

Exclude invalid or incorrectly classified spaces from semantic search.

Re-embed affected records when required.

Do not compare incompatible vectors.

Preserve the existing provider/model/dimension consistency enforcement.

Review reembedEntities and purgeOldEmbeddingSpace for safe behaviour:

Re-embedding must not corrupt the currently active searchable index.

Cutover must be explicit and reversible where practical.

Old embeddings must not be purged before the target embedding space is complete and active.

Report indexed, pending, failed and excluded record counts.

Ensure retrying a re-embedding job is idempotent.

Never mix OpenAI and Gemini embeddings or different model versions merely because they have equal dimensions.

2. ONE KEEP Search: Implement Proper Hybrid Retrieval
The search engine must not become vector-only or keyword-only.

Implement a hybrid retrieval architecture that uses each method for the problem it solves best.

2.1 Search layers
A. Exact and structured search
Use authoritative PostgreSQL fields and indexes for:

SKU, barcode, GTIN and product identifiers.

Exact product names.

Brand and variant.

Category/subcategory.

Price ranges.

Vendor and branch.

Published/listing status.

Actual inventory and availability, wherever Part 4 already exposes those fields.

Exact identifier matches must receive priority over approximate semantic matches.

B. PostgreSQL lexical search
Evaluate and implement where useful:

PostgreSQL Full Text Search using tsvector, websearch_to_tsquery() and ts_rank().

GIN indexes for searchable fields.

pg_trgm for typo-tolerant and partial matching.

unaccent and normalized searchable text where appropriate.

Product names, brands, categories, descriptions, attributes and searchable aliases.

Do not assume English-only search is sufficient.

Support Hindi, English and Hinglish discovery through appropriate normalization, synonyms, aliases and transliteration strategies.

Do not claim that a PostgreSQL English text-search configuration automatically provides accurate Hindi/Hinglish search.

C. Semantic vector retrieval
Use the existing pgvector implementation for semantic discovery.

Examples:

"Something comfortable for long walks."

"A gift for a five-year-old under ₹500."

"Products suitable for a small kitchen."

"An affordable alternative to this product."

Use the consistent embedding provider/model configuration. Preserve existing pgvector indexing and avoid unnecessary table redesign.

D. Geospatial retrieval
Use PostGIS and authoritative branch/location data.

Nearby results must respect:

Valid branch coordinates.

Pickup/public-visibility rules.

Branch status and operating restrictions.

Existing geographic authorization and RLS.

Actual distance and user-requested radius.

Do not use vector similarity as a substitute for distance calculations.

2.2 Hybrid ranking
Run appropriate lexical and vector candidate retrieval, then combine the results.

Start with Reciprocal Rank Fusion (RRF) or another simple, explainable ranking approach.

Ranking rules:

Exact SKU/GTIN/barcode matches must not be buried by semantic ranking.

Exact product-name and brand matches should receive suitable priority.

Lexical and semantic candidates can be fused.

Structured constraints must remain authoritative.

An LLM must never invent a product, price, discount, stock value, branch or availability.

A semantically similar result is not necessarily an exact match.

Use a reranker only if evaluation shows measurable improvement. Do not introduce a costly additional model layer just because it is available.

2.3 Search pipeline
Use a clear and testable flow:

User query
→ Query normalization and intent/constraint extraction
→ Exact identifier and structured matching
→ Lexical candidate retrieval
→ Semantic candidate retrieval when useful
→ Hybrid ranking/fusion
→ Authoritative PostgreSQL/PostGIS filtering and authorization
→ Final search results

Apply visibility, publication and authorization constraints inside the retrieval queries where possible, not merely after returning candidates to application code.

Maintain fail-closed behaviour.

2.4 Generative model for query understanding
Embedding and text-generation models have different jobs.

Do not use an embedding model to produce structured query filters.

An optional generative model may help with ambiguous natural-language queries, category inference, query rewriting or extraction of filters.

Examples:

"Show me good shoes under two thousand."

"Mujhe 500 rupaye ke andar kitchen ke liye kuch chahiye."

"Find a nearby store selling 1 litre milk."

The generative model may propose structured filters, but the backend must validate all of them using Zod and authoritative database values.

Never let model output directly execute SQL or bypass authorization.

Use deterministic extraction for straightforward queries. Call an LLM only when it is useful; do not require an LLM request for every search.

3. Select the Best Gemini Generative Model for This Work
This is a separate decision from selecting the embedding model.

Do not automatically choose:

The model with the biggest context window.

The model with the largest output-token allowance.

The cheapest model if its accuracy is inadequate.

A preview/experimental model simply because its advertised limits look attractive.

Research current official Google documentation at implementation time.

Evaluate currently available stable Gemini candidates, including suitable Flash/Lite models such as gemini-3.5-flash-lite and gemini-2.5-flash if they remain available and supported. Include newer stable candidates if relevant.

Choose a model suited to:

Structured natural-language query parsing.

Hindi, English and Hinglish understanding.

Category and attribute extraction.

Price, brand and location constraint extraction.

Reliable structured/JSON output.

Low latency and high request volume.

Good quality on short search queries.

Practical free-tier testing.

Do not select a low-quality model merely to get more free tokens.

3.1 Benchmark before final selection
Create a small evaluation set of realistic ONE KEEP queries and compare shortlisted models on:

Exact extraction accuracy.

Category accuracy.

Brand and attribute extraction.

Minimum/maximum price extraction.

Hindi/Hinglish understanding.

Invalid or hallucinated filter rate.

Structured output validity.

p50/p95 latency.

Token usage per query.

Current free-tier availability and quota.

Prefer a strong, efficient model for this constrained workload over a large reasoning model that adds unnecessary latency and cost.

3.2 Verify trial limits correctly
Read official documentation for:

Free-tier eligibility.

RPM (requests per minute).

TPM (input tokens per minute).

RPD (requests per day).

Any applicable batch or token-per-day limits.

Current input and output token pricing.

Model availability for the free tier.

Data handling/training policy.

Inspect the actual active project quotas in Google AI Studio whenever possible. These limits can vary by project and account; do not invent a fixed quota.

Distinguish an 8,192-token embedding input limit from an API project's TPM/RPD limits.

Report:

The selected model and why.

Stronger alternatives considered.

Free-tier eligibility.

Actual visible project quota, when available.

Any quota that could not be verified.

Whether a paid billing upgrade is required for higher usage.

The free-tier terms must be considered. Do not send customer personal information, private addresses, orders, payment information or sensitive vendor data to a free-tier AI API.

Only send the minimum necessary, non-sensitive query or public catalogue text.

If no model provides a safe, sufficiently capable and practical free-tier option, say so instead of pretending there is one.

4. Search Evaluation and Performance Tests
Build a curated search evaluation dataset of at least 200 realistic queries if practical. Keep it deterministic and version-controlled without real user PII.

Include:

Exact product names.

SKU, barcode and brand searches.

Typos and partial terms.

Attribute and specification queries.

Price-constrained queries.

Natural-language discovery.

Hindi searches.

Hinglish searches.

Transliteration and common spelling variations.

Ambiguous queries.

No-result queries.

Compare:

Exact + structured + lexical retrieval.

Semantic vector retrieval.

Hybrid retrieval.

Measure:

Recall@10.

nDCG@10.

MRR where appropriate.

Zero-result rate.

False-positive rate for exact constraints.

p50 and p95 latency.

Model calls and token usage per query.

The purpose is to prove whether hybrid retrieval improves search quality over vectorless retrieval, not merely to demonstrate that both methods return results.

Report actual measured results. Do not fabricate benchmark numbers.

Keep expensive LLM reranking optional and justify it with measured gains.

5. Backend Security Middleware Audit & Hardening
This requirement applies to the existing ONE KEEP backend, not only newly written Part 4 code.

First audit what is already implemented in Parts 1–4. Reuse and strengthen existing controls. Avoid duplicate or incompatible middleware.

Read the official Express security guidance and use maintained packages compatible with the current Express version.

5.1 Required security controls
Evaluate and implement as appropriate:

Request validation — Zod
Validate request body, route parameters and query parameters.

Validate every Part 4 public and mutating endpoint.

Reject unexpected fields where appropriate.

Validate pagination, sorting, filters and identifier formats.

Do not trust frontend validation.

Convert validation failures into consistent safe 400 responses.

HTTP security headers — Helmet
Configure Helmet for the actual API architecture.

Verify security headers in automated tests.

Configure CSP appropriately if the API serves any browser content or documentation.

Configure HSTS only with correct production HTTPS assumptions.

Do not apply settings that unintentionally break legitimate clients.

CORS
Exact environment-based origin allowlist.

No permissive wildcard with credentials.

Correct preflight handling.

Explicit allowed methods and headers.

Handle browser clients and native mobile clients correctly; CORS is not authentication.

Reject unauthorized browser origins.

Rate limiting
General API rate limits.

Stricter limits on login/bootstrap, public search, sensitive writes and expensive AI endpoints.

Consider per-IP and authenticated-user limits.

Avoid permanently locking out valid customers due to shared IPs.

Use a shared/distributed store in multi-instance production where required; do not pretend an in-memory per-process limiter protects a multi-instance deployment.

Do not add Redis only for this feature unless the architecture and cost justify it.

Payload and parser limits
Strict JSON and URL-encoded body size limits.

Reject malformed or excessively large payloads.

Set upload-size limits independently from ordinary JSON limits.

Protect expensive endpoints from abusive payload sizes.

Error handling
Centralized error-handling middleware.

Consistent error response shape.

No production stack traces, SQL internals, database credentials, API keys or secret-bearing diagnostics in responses.

Preserve useful request IDs and safe error codes.

Avoid swallowing unexpected errors silently.

Logging and request tracing
Use the existing logging convention.

Add a request/correlation ID if one is not already present.

Redact authorization headers, cookies, API keys, passwords, OTPs, payment data and sensitive personal information.

Never log full secrets.

Do not log raw provider response objects if they can contain credentials or private input.

Proxy and transport security
Configure Express trust proxy only for the actual deployment topology.

Do not blindly trust every forwarded header.

Verify secure cookie and HTTPS assumptions if cookies are used.

Do not break IP-based rate limits through incorrect proxy configuration.

File/media validation
Preserve existing Part 4 media security.

Enforce upload-size and allowed-type restrictions.

Validate file signatures/magic bytes, not only client-provided MIME types.

Prevent unsafe paths and cross-vendor storage access.

Keep media cleanup internal/system-only or Core Admin-only as already designed.

Keep immutable audit logging for privileged cleanup.

HTTP parameter pollution
Audit whether it is relevant to the current Express/query-parser configuration.

Reject ambiguous duplicate parameter values through validation or use a compatible maintained protection.

Do not add an outdated package blindly.

CSRF
Apply CSRF protection if the actual authentication flow relies on browser cookies and requires it.

Do not add incompatible CSRF middleware to bearer-token flows without a clear threat model.

5.2 Middleware execution order
Verify and document the actual middleware chain.

A reasonable order to evaluate is:

Proxy/TLS-aware configuration.

Request ID and safe request context.

Security headers.

CORS.

Body parsers with limits.

Rate limiting.

Authentication and session validation.

RBAC, MFA and tenant/branch scope.

Zod request validation.

Route handlers and services.

Not-found handler.

Central error handler.

Adapt to the existing application. This is not permission to reorder critical authentication, RLS or audit operations without validating their dependencies.

5.3 Preserve existing security architecture
Never weaken or bypass:

Supabase JWT verification.

Application session revocation.

MFA/AAL2 requirements.

RBAC and permission checks.

Vendor, branch and district scope.

PostgreSQL RLS.

Runtime onekeep_app role restrictions.

Purpose-bound address access.

Immutable audit records.

Middleware is an additional layer, not a replacement for database security.

5.4 Security tests
Add automated tests for:

Valid and invalid Zod payloads.

Unknown/unexpected request fields.

Invalid query and route parameters.

CORS allowlist and deny cases.

Preflight behaviour.

Security response headers.

Rate limit enforcement.

Oversized and malformed request bodies.

Production error leakage.

Secret redaction in logs.

Request ID propagation.

Upload MIME/signature/size validation.

Unauthorized media cleanup.

Existing authentication, RBAC, tenant-scope and RLS regressions.

Do not declare production security readiness merely because Helmet, Zod or another package has been installed.

Review new dependencies for maintenance and known vulnerabilities. Record dependency audit findings and explain unresolved issues.

6. .env.example and Secret Configuration
This is mandatory.

The latest report already added embedding variables. Preserve these and all previous Part 1–4 variables.

Update .env.example incrementally; never overwrite it with a smaller replacement.

Include every environment variable genuinely introduced or required by this extension, such as:

Embeddings
EMBEDDING_PROVIDER

OPENAI_API_KEY

OPENAI_EMBEDDING_MODEL

GEMINI_API_KEY

GEMINI_EMBEDDING_MODEL

EMBEDDING_DIMENSION

Generative query understanding
Selected Gemini text-generation model variable.

Any required provider selection/configuration.

Only add variables that are actually used by the implementation.

Security
Allowed CORS origins.

Proxy/trusted-proxy configuration if needed.

Rate-limit configuration if configurable.

Body-size limits if configurable.

Any other actual security settings required by the code.

For every variable:

Clearly explain its purpose.

Mark required versus optional.

Use safe placeholder values only.

Explain where the founder obtains the real value.

Do not include working credentials.

Do not create duplicate variable names.

Preserve existing environment configuration.

Ensure .env remains gitignored.

Never:

Put real secrets in .env.example.

Print API keys in terminal output.

Commit real keys.

Ask the founder to paste secrets into chat.

Expose credentials in logs or errors.

Validate required environment variables at startup with clear, safe error messages. Optional providers must not accidentally be treated as configured when credentials are missing.

Provide a clear setup and test command after the founder inserts actual secrets locally.

7. API, Database and Documentation Synchronization
Update only documentation affected by this extension.

Review and update:

docs/api/api-catalog.md

docs/api/openapi.yaml

Relevant Part 4 ADR.

docs/database/table-inventory.md

docs/database/schema-coverage-matrix.md

AI/search architecture documentation.

Security middleware documentation.

Environment setup documentation.

Test/reconciliation documentation.

Document:

Search pipeline and ranking strategy.

Exact, lexical, semantic and geospatial responsibilities.

Embedding provider/model/dimension metadata.

Migration and re-embedding safety.

Selected Gemini generative model and its use.

Actual free-tier/quota findings and limitations.

Security middleware order and configuration.

New environment variables.

Tests and any skipped dependencies.

Do not invent APIs or claim functionality that has not been implemented.

Do




---

# Appendix H — Architecture Map (raw Excalidraw clipboard data)

The source file uses Excalidraw JSON/clipboard structure despite its `.mmd` extension. The raw source is preserved below.

```json
{"type":"excalidraw/clipboard","workspaceId":"nXbqL4YKC71wrXs7ukgg","elements":[{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"left","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-273.4999999999999,"y":-61.890625000000114,"mode":"normal","text":"Website Overview","html":"<p data-slate-node=\"element\" id=\"8a1x_vkor5cIW2nEYkDs2\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Website Overview</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Website Overview"}],"id":"8a1x_vkor5cIW2nEYkDs2"}],"verticalAlign":"middle","figureId":null,"id":"cgoZYLr8x6-HL2isoJFWf","type":"textbox","width":127.6468734741211,"height":21.875,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1546538287,"version":164,"isDeleted":false,"hasFixedBounds":false,"modifiedAt":1792506126556,"zIndex":37},{"x":-262.8847656249999,"y":-19.541015625000114,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"o2OkRfCkpwHGevZ3v6-Fb","type":"rectangle","width":106.041015625,"height":37.611328125,"angle":0,"groupIds":["A2GMvj2YqnFsPtY9G8m4S"],"lockedGroupId":"A2GMvj2YqnFsPtY9G8m4S","seed":1378121921,"version":256,"isDeleted":false,"zIndex":38,"modifiedAt":1792506023670},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-257.8847656249999,"y":-11.672851562500114,"mode":"normal","text":"front page","html":"<p data-slate-node=\"element\" id=\"VDITVSki6Q1dvT5R6_MhO\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">front page</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"front page"}],"id":"VDITVSki6Q1dvT5R6_MhO"}],"verticalAlign":"middle","figureId":null,"id":"hJa6HGSOzizG2yEB44cvm","type":"textbox","width":96.041015625,"height":21.875,"angle":0,"groupIds":["A2GMvj2YqnFsPtY9G8m4S"],"lockedGroupId":"A2GMvj2YqnFsPtY9G8m4S","seed":479485423,"version":254,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792506023670,"zIndex":39},{"x":-256.8847656249999,"y":80.07031249999989,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"JCkGKDL__niQnD5Omhsor","type":"rectangle","width":106.041015625,"height":37.611328125,"angle":0,"groupIds":["0fg-eV088S4i9QTJgtSSq"],"lockedGroupId":"0fg-eV088S4i9QTJgtSSq","seed":1640420175,"version":327,"isDeleted":false,"zIndex":40,"modifiedAt":1792506218010},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-251.8847656249999,"y":87.93847656249989,"mode":"normal","text":"is Customer","html":"<p data-slate-node=\"element\" id=\"CbgAvTBP_xuqqFoJ1BtlP\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">is Customer</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"is Customer?"}],"id":"CbgAvTBP_xuqqFoJ1BtlP"}],"verticalAlign":"middle","figureId":null,"id":"mgWvSeBKTAe0oVDuI4sGC","type":"textbox","width":96.0374984741211,"height":21.875,"angle":0,"groupIds":["0fg-eV088S4i9QTJgtSSq"],"lockedGroupId":"0fg-eV088S4i9QTJgtSSq","seed":496470927,"version":259,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792506218010,"zIndex":41},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":-203.8642578124999,"y":22.070312499999886,"points":[[0,0],[0,56]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down"],"segmentHandleManualPositions":{}},"lastCommittedPoint":null,"startBinding":{"elementId":"o2OkRfCkpwHGevZ3v6-Fb","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"down"},"portOrientation":"outward"},"endBinding":{"elementId":"JCkGKDL__niQnD5Omhsor","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"up"},"portOrientation":"outward"},"id":"SNeaY9QhdplVw6Z5gYIZz","width":0,"height":56,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":557714721,"version":1173,"isDeleted":false,"zIndex":42,"modifiedAt":1792506218061},{"x":-626.3925781249999,"y":82.69140624999989,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"mcWXapGMdLaH6GgQ_mG1w","type":"rectangle","width":105.029296875,"height":31.875,"angle":0,"groupIds":["ld-VRKEkZlMEoc8iLOkck"],"lockedGroupId":"ld-VRKEkZlMEoc8iLOkck","seed":2144466081,"version":307,"isDeleted":false,"zIndex":43,"modifiedAt":1792506218010},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-621.3904304504393,"y":87.69140624999989,"mode":"normal","text":"No","html":"<p data-slate-node=\"element\" id=\"XIwzl6i7BcZ4vVJZaJ84v\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">No</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"No"}],"id":"XIwzl6i7BcZ4vVJZaJ84v"}],"verticalAlign":"middle","figureId":null,"id":"rqthsNCqsgIVKU9Wl8z0M","type":"textbox","width":95.0250015258789,"height":21.875,"angle":0,"groupIds":["ld-VRKEkZlMEoc8iLOkck"],"lockedGroupId":"ld-VRKEkZlMEoc8iLOkck","seed":1728279087,"version":306,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792506218010,"zIndex":44},{"type":"arrow","x":-258.8847656249999,"y":98.87597656249989,"strokeColor":"#1c1c1c","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["left","up","left"]},"points":[[0,0],[-130.2392578125,0],[-130.2392578125,-0.2470703125],[-260.478515625,-0.2470703125]],"lastCommittedPoint":[-94.5283203125,31.009765625],"startBinding":{"elementId":"JCkGKDL__niQnD5Omhsor","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"left"}},"endBinding":{"elementId":"mcWXapGMdLaH6GgQ_mG1w","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"}},"id":"GIoflt4YJMzUV7skHEo8s","width":260.478515625,"height":0.2470703125,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":384059361,"version":2165,"isDeleted":false,"modifiedAt":1792506218010,"zIndex":45},{"x":-66.23242187499989,"y":86.18359374999989,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"Ph9LZrH2p3ZrPdQpF5C0U","type":"rectangle","width":109.529296875,"height":31.875,"angle":0,"groupIds":["tfu8I2ueREDi3NfuVIv4F"],"lockedGroupId":"tfu8I2ueREDi3NfuVIv4F","seed":1909241985,"version":1484,"isDeleted":false,"zIndex":46,"modifiedAt":1792511587923},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-61.227931976318246,"y":91.18359374999989,"mode":"normal","text":"Yes","html":"<p data-slate-node=\"element\" id=\"VW5pJKvTq2HsfpnSEz1hA\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Yes</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Yes"}],"id":"VW5pJKvTq2HsfpnSEz1hA"}],"verticalAlign":"middle","figureId":null,"id":"fbfjNi1QFeuQm2NSdVJm6","type":"textbox","width":99.52031707763672,"height":21.875,"angle":0,"groupIds":["tfu8I2ueREDi3NfuVIv4F"],"lockedGroupId":"tfu8I2ueREDi3NfuVIv4F","seed":1635774465,"version":1474,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511587924,"zIndex":47},{"type":"arrow","x":-148.8437499999999,"y":98.87597656249989,"strokeColor":"#1c1c1c","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","down","right"]},"points":[[0,0],[40.3056640625,0],[40.3056640625,3.2451171875],[80.611328125,3.2451171875]],"lastCommittedPoint":[110.86425781249989,30.318359375000114],"startBinding":{"elementId":"JCkGKDL__niQnD5Omhsor","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"}},"endBinding":{"elementId":"Ph9LZrH2p3ZrPdQpF5C0U","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"left"}},"id":"zL2S52o8BUdruvbdH7oFH","width":80.611328125,"height":3.2451171875,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1850565295,"version":6021,"isDeleted":false,"modifiedAt":1792511587923,"zIndex":48},{"x":-626.3925781249999,"y":193.5664062499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"FFoLrtiTdb3omyih63GXQ","type":"rectangle","width":105.029296875,"height":31.875,"angle":0,"groupIds":["Xmf_1RMZt7KVei7v7_7tg"],"lockedGroupId":"Xmf_1RMZt7KVei7v7_7tg","seed":1899515407,"version":294,"isDeleted":false,"zIndex":49,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-621.3925781249999,"y":198.5664062499999,"mode":"normal","text":"authe","html":"<p data-slate-node=\"element\" id=\"LTX_L2Lb-wg2mPnuh7VOq\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">authe</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"auth"}],"id":"LTX_L2Lb-wg2mPnuh7VOq"}],"verticalAlign":"middle","figureId":null,"id":"t9P3AfhnGCii08N7k09sV","type":"textbox","width":95.0250015258789,"height":21.875,"angle":0,"groupIds":["Xmf_1RMZt7KVei7v7_7tg"],"lockedGroupId":"Xmf_1RMZt7KVei7v7_7tg","seed":1445542433,"version":59,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510633249,"zIndex":50},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":-573.8779296874999,"y":116.56640624999989,"points":[[0,0],[0,75]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down"],"segmentHandleManualPositions":{}},"lastCommittedPoint":null,"startBinding":{"elementId":"mcWXapGMdLaH6GgQ_mG1w","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"down"},"portOrientation":"outward"},"endBinding":{"elementId":"FFoLrtiTdb3omyih63GXQ","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"up"},"portOrientation":"outward"},"id":"IrtPsiie8QTX0nvm430Lp","width":0,"height":75,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":398892641,"version":684,"isDeleted":false,"zIndex":51,"modifiedAt":1792510633249},{"x":-626.3925781249999,"y":293.4414062499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"yh6ifmBtwj8apA_NoxVWN","type":"rectangle","width":105.029296875,"height":31.875,"angle":0,"groupIds":["_SF4dCHld2NRo_iuBfiFS"],"lockedGroupId":"_SF4dCHld2NRo_iuBfiFS","seed":1830536577,"version":806,"isDeleted":false,"zIndex":52,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-621.3925781249999,"y":298.4414062499999,"mode":"normal","text":"RBAC","html":"<p data-slate-node=\"element\" id=\"gyrINmKL4vJcSUyRzh0Qa\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">RBAC</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"RBAC"}],"id":"gyrINmKL4vJcSUyRzh0Qa"}],"verticalAlign":"middle","figureId":null,"id":"xYuG2fiwSVlrFtfJACtT-","type":"textbox","width":95.0250015258789,"height":21.875,"angle":0,"groupIds":["_SF4dCHld2NRo_iuBfiFS"],"lockedGroupId":"_SF4dCHld2NRo_iuBfiFS","seed":48064289,"version":285,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510633249,"zIndex":53},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":-573.8779296874999,"y":227.4414062499999,"points":[[0,0],[0,64]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down"],"segmentHandleManualPositions":{}},"lastCommittedPoint":null,"startBinding":{"elementId":"FFoLrtiTdb3omyih63GXQ","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"down"},"portOrientation":"outward"},"endBinding":{"elementId":"yh6ifmBtwj8apA_NoxVWN","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"up"},"portOrientation":"outward"},"id":"rDeSn8SC7If9b1l6zQGsP","width":0,"height":64,"angle":0,"groupIds":["o394DVxWslFiw1kuBaWP1"],"lockedGroupId":"o394DVxWslFiw1kuBaWP1","seed":1468927759,"version":2302,"isDeleted":false,"zIndex":54,"modifiedAt":1792510633249,"textGap":[-16.137499809265137,20.0625,32.27499961853027,23.875]},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-586.015429496765,"y":248.5039062499999,"mode":"normal","text":"yes","html":"<p data-slate-node=\"element\" id=\"iO27EU0lYFWoBmIUBHJrV\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">yes</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"yes"}],"id":"iO27EU0lYFWoBmIUBHJrV"}],"verticalAlign":"middle","figureId":null,"id":"Ua3dOSrkujMU0UGFUkmnD","type":"textbox","width":24.274999618530273,"height":21.875,"angle":0,"groupIds":["o394DVxWslFiw1kuBaWP1"],"lockedGroupId":"o394DVxWslFiw1kuBaWP1","seed":1004558369,"version":411,"isDeleted":false,"hasFixedBounds":false,"modifiedAt":1792510633249,"zIndex":55},{"x":-845.4218749999999,"y":193.5664062499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"oXE8RBEObsxb8MoV-fLb7","type":"rectangle","width":105.029296875,"height":31.875,"angle":0,"groupIds":["bQILuUfAQXr5HOyzsu5w5"],"lockedGroupId":"bQILuUfAQXr5HOyzsu5w5","seed":2008190863,"version":621,"isDeleted":false,"zIndex":56,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-840.4218749999999,"y":198.5664062499999,"mode":"normal","text":"signup page","html":"<p data-slate-node=\"element\" id=\"DEJo5DdTMjHhs2P8p5C5g\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">signup page</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"signup page"}],"id":"DEJo5DdTMjHhs2P8p5C5g"}],"verticalAlign":"middle","figureId":null,"id":"v8jRaNB3jRsHgbInRq7me","type":"textbox","width":95.0250015258789,"height":21.875,"angle":0,"groupIds":["bQILuUfAQXr5HOyzsu5w5"],"lockedGroupId":"bQILuUfAQXr5HOyzsu5w5","seed":477181903,"version":336,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510633249,"zIndex":57},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":-628.3925781249999,"y":209.5039062499999,"points":[[0,0],[-110,0]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["left"],"segmentHandleManualPositions":{}},"lastCommittedPoint":null,"startBinding":{"elementId":"FFoLrtiTdb3omyih63GXQ","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"left"},"portOrientation":"outward"},"endBinding":{"elementId":"oXE8RBEObsxb8MoV-fLb7","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"},"portOrientation":"outward"},"id":"qIJ93uzVNBqY-F27JsiwM","width":110,"height":0,"angle":0,"groupIds":["BIGoSJMTZGgC69gWHhtbB"],"lockedGroupId":"BIGoSJMTZGgC69gWHhtbB","seed":2116760801,"version":1707,"isDeleted":false,"zIndex":58,"modifiedAt":1792510633249,"textGap":[-69.20468807220459,-11.9375,28.40937614440918,23.875]},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-693.5972661972045,"y":198.5664062499999,"mode":"normal","text":"No","html":"<p data-slate-node=\"element\" id=\"GnKrK8JlCpd6kt3xkSo4l\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">No</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"No"}],"id":"GnKrK8JlCpd6kt3xkSo4l"}],"verticalAlign":"middle","figureId":null,"id":"4JwOLeFOjr_jmVtWBxCJL","type":"textbox","width":20.40937614440918,"height":21.875,"angle":0,"groupIds":["BIGoSJMTZGgC69gWHhtbB"],"lockedGroupId":"BIGoSJMTZGgC69gWHhtbB","seed":726847503,"version":228,"isDeleted":false,"hasFixedBounds":false,"modifiedAt":1792510633249,"zIndex":59},{"type":"arrow","x":-792.9072265624999,"y":227.4414062499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down","right"]},"points":[[0,0],[0,85.55859375000011],[166.9072265624999,85.55859375000011]],"lastCommittedPoint":[124.90722656249989,-11.441406249999886],"startBinding":{"elementId":"oXE8RBEObsxb8MoV-fLb7","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"down"}},"endBinding":{"elementId":"yh6ifmBtwj8apA_NoxVWN","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CustomPort","relativeOffset":[-0.9925244072524428,0.2272058823529483],"direction":"left"}},"id":"fzoMG-CD4lz2VxiwuSlDa","width":166.9072265624999,"height":85.55859375000011,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":111158145,"version":2838,"isDeleted":false,"modifiedAt":1792510633249,"zIndex":60},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"left","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-646.9999999999999,"y":594.1093749999999,"mode":"normal","text":"manage stocks\nbilling options\ncreate post/ Reels\nfollows/ following \ndirect mess\nstory\nanaylicts\npromotions **\nedit reviews\ncolab\ncustomer care\n prdocut inventory/ service managment/ rental management/ consultancy \ncoupons\ncalendar\ncancellation\ncustomer history\nai analysis\nQr code\nsimulator\nlocation permission\nMaps\nview count\nDelivery/ Tracking","html":"<ul data-slate-node=\"element\" id=\"YXnR_uBj_W3Ol4WMQU8XO\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">manage stocks</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">billing options</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">create post/ Reels</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">follows/ following </span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">direct mess</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">story</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">anaylicts</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">promotions **</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">edit reviews</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">colab</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">customer care</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\"> prdocut inventory/ service managment/ rental management/ consultancy </span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">coupons</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">calendar</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">cancellation</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">customer history</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">ai analysis</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Qr code</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">simulator</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">location permission</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Maps</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">view count</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Delivery/ Tracking</span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"manage stocks"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"billing options"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"create post/ Reels"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"follows/ following "}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"direct mess"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"story"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"anaylicts"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"promotions **"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"edit reviews"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"colab"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"customer care"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":" prdocut inventory/ service managment/ rental management/ consultancy "}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"coupons"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"calendar"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"cancellation"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"customer history"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"ai analysis"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Qr code"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"simulator"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"location permission"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Maps"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"view count"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Delivery/ Tracking"}]}]}],"id":"YXnR_uBj_W3Ol4WMQU8XO","listType":1}],"verticalAlign":"middle","figureId":null,"id":"muvoUjyISTjQGj3clMj7e","type":"textbox","width":147,"height":634.375,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1100429423,"version":604,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510633249,"zIndex":61},{"x":-1003.3925781249999,"y":399.3164062499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"vvXg0jpJIsLNON8fV5gC7","type":"rectangle","width":105.029296875,"height":31.875,"angle":0,"groupIds":["hncDBxWjf0c_xqS0QR74C"],"lockedGroupId":"hncDBxWjf0c_xqS0QR74C","seed":1027209665,"version":1228,"isDeleted":false,"zIndex":62,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-998.3925781249999,"y":404.3164062499999,"mode":"normal","text":"Admin","html":"<p data-slate-node=\"element\" id=\"AvCzWNwKvRdvdAqL1uQoy\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Admin</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Admin"}],"id":"AvCzWNwKvRdvdAqL1uQoy"}],"verticalAlign":"middle","figureId":null,"id":"E8NgUkgirOjP9F55s-I9w","type":"textbox","width":95.0250015258789,"height":21.875,"angle":0,"groupIds":["hncDBxWjf0c_xqS0QR74C"],"lockedGroupId":"hncDBxWjf0c_xqS0QR74C","seed":1104680719,"version":403,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510633249,"zIndex":63},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":-573.8779296874999,"y":327.3164062499999,"points":[[0,0],[0,35],[-377,35],[-377,70]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down","left","down"]},"lastCommittedPoint":null,"startBinding":{"elementId":"yh6ifmBtwj8apA_NoxVWN","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"down"}},"endBinding":{"elementId":"vvXg0jpJIsLNON8fV5gC7","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"up"}},"id":"RvnQ_wCHx8JPdCQNlTnYZ","width":377,"height":70,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1187790543,"version":1466,"isDeleted":false,"zIndex":64,"modifiedAt":1792510633249},{"x":-626.3632812499999,"y":424.4414062499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"yjiPcEVltbY_sRWCg5bg3","type":"rectangle","width":105.029296875,"height":31.875,"angle":0,"groupIds":["CMvariDZbk-TuAE6pebqk"],"lockedGroupId":"CMvariDZbk-TuAE6pebqk","seed":1084235119,"version":1136,"isDeleted":false,"zIndex":65,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-621.3632812499999,"y":429.4414062499999,"mode":"normal","text":"Vendor","html":"<p data-slate-node=\"element\" id=\"L5r6Gf5DFf43sMYAcoUXg\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Vendor</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Vendor"}],"id":"L5r6Gf5DFf43sMYAcoUXg"}],"verticalAlign":"middle","figureId":null,"id":"tluogKJWnruxwTPjwdXF9","type":"textbox","width":95.0250015258789,"height":21.875,"angle":0,"groupIds":["CMvariDZbk-TuAE6pebqk"],"lockedGroupId":"CMvariDZbk-TuAE6pebqk","seed":1564698817,"version":274,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510633249,"zIndex":66},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":-573.8779296874999,"y":327.3164062499999,"points":[[0,0],[0,95.125]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down"],"segmentHandleManualPositions":{}},"lastCommittedPoint":null,"startBinding":{"elementId":"yh6ifmBtwj8apA_NoxVWN","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"down"},"portOrientation":"outward"},"endBinding":{"elementId":"yjiPcEVltbY_sRWCg5bg3","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"up"},"portOrientation":"outward"},"id":"LjGt1NjeDvgu2ottzwEWR","width":0,"height":95.125,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":789443841,"version":1271,"isDeleted":false,"zIndex":67,"modifiedAt":1792510633249},{"x":-357.3632812499999,"y":413.4414062499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"ZxlfLrDGqSHD2NuLp1OPm","type":"rectangle","width":105.029296875,"height":31.875,"angle":0,"groupIds":["M1tQMwdDABer43jcVQhYk"],"lockedGroupId":"M1tQMwdDABer43jcVQhYk","seed":1224507457,"version":994,"isDeleted":false,"zIndex":68,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-352.3632812499999,"y":418.4414062499999,"mode":"normal","text":"Delivery","html":"<p data-slate-node=\"element\" id=\"8Rf5fIyUA9xNKO-ZZKs9s\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Delivery</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Delivery"}],"id":"8Rf5fIyUA9xNKO-ZZKs9s"}],"verticalAlign":"middle","figureId":null,"id":"N56qBLw9DNdFoJYfPV6_O","type":"textbox","width":95.0250015258789,"height":21.875,"angle":0,"groupIds":["M1tQMwdDABer43jcVQhYk"],"lockedGroupId":"M1tQMwdDABer43jcVQhYk","seed":1746988719,"version":173,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510633249,"zIndex":69},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":-574,"y":325,"points":[[0,0],[0,37.316406249999886],[269.1513671875001,37.316406249999886],[269.1513671875001,86.44140624999989]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down","right","down"],"segmentHandleManualPositions":{"1":[null,37.316406249999886]}},"lastCommittedPoint":null,"startBinding":{"elementId":"yh6ifmBtwj8apA_NoxVWN","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CustomPort","relativeOffset":[-0.0023245002324521883,0.9801470588235366],"direction":"down"},"portOrientation":"inwardOrOutward"},"endBinding":{"elementId":"ZxlfLrDGqSHD2NuLp1OPm","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"up"},"portOrientation":"inwardOrOutward"},"id":"B1NJ323f5S62uQHMtDpji","width":269.1513671875001,"height":86.44140624999989,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":859529295,"version":1309,"isDeleted":false,"zIndex":70,"modifiedAt":1792510633249},{"x":-626.3632812499999,"y":513.3164062499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"BwgH0eEMrr6VxwdNNTGDa","type":"rectangle","width":105.029296875,"height":31.875,"angle":0,"groupIds":["c-W50gU4zrYbtz-P7w4xF"],"lockedGroupId":"c-W50gU4zrYbtz-P7w4xF","seed":50644641,"version":1188,"isDeleted":false,"zIndex":71,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-621.3632812499999,"y":518.3164062499999,"mode":"normal","text":"Dashboarda","html":"<p data-slate-node=\"element\" id=\"1oDX3iJOVpRe_AS7aEuRd\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Dashboarda</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Dashboard"}],"id":"1oDX3iJOVpRe_AS7aEuRd"}],"verticalAlign":"middle","figureId":null,"id":"pQRNwJS5c7ucQGx5PdAwO","type":"textbox","width":95.0250015258789,"height":21.875,"angle":0,"groupIds":["c-W50gU4zrYbtz-P7w4xF"],"lockedGroupId":"c-W50gU4zrYbtz-P7w4xF","seed":1386430511,"version":25,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510633249,"zIndex":72},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":-573.8486328124999,"y":458.3164062499999,"points":[[0,0],[0,53]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down"],"segmentHandleManualPositions":{}},"lastCommittedPoint":null,"startBinding":{"elementId":"yjiPcEVltbY_sRWCg5bg3","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"down"},"portOrientation":"outward"},"endBinding":{"elementId":"BwgH0eEMrr6VxwdNNTGDa","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"up"},"portOrientation":"outward"},"id":"lX9quFADQ39a0qD1j8wZi","width":0,"height":53,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":831074287,"version":173,"isDeleted":false,"zIndex":73,"modifiedAt":1792510633249},{"type":"arrow","x":-573.8486328124999,"y":547.1914062499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down","right","down"]},"points":[[0,0],[0,22.458984375],[0.3486328125,22.458984375],[0.3486328125,44.917968750000114]],"lastCommittedPoint":[0.3486328125,47.917968750000114],"startBinding":{"elementId":"BwgH0eEMrr6VxwdNNTGDa","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"down"}},"endBinding":{"elementId":"muvoUjyISTjQGj3clMj7e","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"up"}},"id":"V0-aD6jJ4arkrE21SrFQr","width":0.3486328125,"height":44.917968750000114,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":466182735,"version":451,"isDeleted":false,"modifiedAt":1792510633249,"zIndex":74},{"x":-1003.3925781249999,"y":505.1914062499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"kZIJk-If80pMbpxHDPXSK","type":"rectangle","width":105.029296875,"height":53.75,"angle":0,"groupIds":["GvfbmFupP_LnpwHnHLeeN"],"lockedGroupId":"GvfbmFupP_LnpwHnHLeeN","seed":169224481,"version":1340,"isDeleted":false,"zIndex":75,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-998.3925781249999,"y":510.1914062499999,"mode":"normal","text":"District admin dash","html":"<p data-slate-node=\"element\" id=\"P9qhVw8w1DW2i9wJ7Ubf-\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">District admin dash</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"District admin dash"}],"id":"P9qhVw8w1DW2i9wJ7Ubf-"}],"verticalAlign":"middle","figureId":null,"id":"_KDiOY7iEsMws6BWCnZ3p","type":"textbox","width":95.0250015258789,"height":43.75,"angle":0,"groupIds":["GvfbmFupP_LnpwHnHLeeN"],"lockedGroupId":"GvfbmFupP_LnpwHnHLeeN","seed":395044271,"version":124,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510633249,"zIndex":76},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":-950.8779296874999,"y":433.1914062499999,"points":[[0,0],[0,70]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down"],"segmentHandleManualPositions":{}},"lastCommittedPoint":null,"startBinding":{"elementId":"vvXg0jpJIsLNON8fV5gC7","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"down"},"portOrientation":"outward"},"endBinding":{"elementId":"kZIJk-If80pMbpxHDPXSK","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"up"},"portOrientation":"outward"},"id":"SN0xfTFF_01gY_5JkKYrC","width":0,"height":70,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1754609007,"version":642,"isDeleted":false,"zIndex":77,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"left","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-1042.9999999999995,"y":684.0625,"mode":"normal","text":"staff mangement\nvendor management\ndelivery management\nuser management\nAudit Logs\nRole/ Permissions\nranking\ncatergory add \npromotions\ndistrict reports\nrefund intiate\ngeographic permissions\nnotifications\ncoupon permission\nsmart compare(district)\naccounts","html":"<ul data-slate-node=\"element\" id=\"TD5IT9EbvATPC8M9Qzz7z\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">staff mangement</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">vendor management</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">delivery management</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">user management</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Audit Logs</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Role/ Permissions</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">ranking</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">catergory add </span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">promotions</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">district reports</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">refund intiate</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">geographic permissions</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">notifications</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">coupon permission</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">smart compare(district)</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">accounts</span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"staff mangement"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"vendor management"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"delivery management"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"user management"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Audit Logs"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Role/ Permissions"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"ranking"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"catergory add "}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"promotions"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"district reports"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"refund intiate"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"geographic permissions"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"notifications"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"coupon permission"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"smart compare(district)"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"accounts"}]}]}],"id":"TD5IT9EbvATPC8M9Qzz7z","listType":1}],"verticalAlign":"middle","figureId":null,"id":"ijTy223qAGA8eTMT-WGMD","type":"textbox","width":185.41250610351562,"height":350,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1382839329,"version":818,"isDeleted":false,"hasFixedBounds":false,"modifiedAt":1792510633249,"zIndex":78},{"type":"arrow","x":-950.8779296874999,"y":560.9414062499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down","right","down"]},"points":[[0,0],[0,60.56054687500006],[0.5841827392581536,60.56054687500006],[0.5841827392581536,121.12109375000011]],"lastCommittedPoint":[-0.3783187866208664,43.996093750000114],"startBinding":{"elementId":"kZIJk-If80pMbpxHDPXSK","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"down"}},"endBinding":{"elementId":"ijTy223qAGA8eTMT-WGMD","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"up"}},"id":"f6VKQ-hX0ybK0OPudrc0U","width":0.5841827392581536,"height":121.12109375000011,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1529347009,"version":3808,"isDeleted":false,"modifiedAt":1792510633249,"zIndex":79},{"x":-1250.59375,"y":505.3164062499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"MkMmevumpnF6PHrdC9BPx","type":"rectangle","width":136.201171875,"height":53.75,"angle":0,"groupIds":["CbUAzoAkUCTxsLdZ8BA0g"],"lockedGroupId":"CbUAzoAkUCTxsLdZ8BA0g","seed":618309121,"version":1658,"isDeleted":false,"zIndex":80,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-1245.5916023254395,"y":521.2539062499999,"mode":"normal","text":"Core Admin","html":"<p data-slate-node=\"element\" id=\"yfo3KZBZ9x5On3gHEJYAn\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Core Admin</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Core Admin"}],"id":"yfo3KZBZ9x5On3gHEJYAn"}],"verticalAlign":"middle","figureId":null,"id":"u4Kg8oI-lMmm220v-oWLY","type":"textbox","width":126.1968765258789,"height":21.875,"angle":0,"groupIds":["CbUAzoAkUCTxsLdZ8BA0g"],"lockedGroupId":"CbUAzoAkUCTxsLdZ8BA0g","seed":2063359695,"version":350,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510633249,"zIndex":81},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":-950.8779296874999,"y":433.1914062499999,"points":[[0,0],[0,35.0625],[-231.6152343750001,35.0625],[-231.6152343750001,70.125]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down","left","down"]},"lastCommittedPoint":null,"startBinding":{"elementId":"vvXg0jpJIsLNON8fV5gC7","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"down"}},"endBinding":{"elementId":"MkMmevumpnF6PHrdC9BPx","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"up"}},"id":"zN5n288VuOkE2QV7kLH6o","width":231.6152343750001,"height":70.125,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":671839887,"version":2163,"isDeleted":false,"zIndex":82,"modifiedAt":1792510633249},{"type":"arrow","x":-1188,"y":559,"strokeColor":"#1c1c1c","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down","right","down"]},"points":[[0,0],[0,62.56445312499994],[237.70625305175827,62.56445312499994],[237.70625305175827,123.0625]],"lastCommittedPoint":[197.13632965087925,50.871093750000114],"startBinding":{"elementId":"MkMmevumpnF6PHrdC9BPx","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CustomPort","relativeOffset":[-0.08086326808632681,0.997529069767446],"direction":"down"}},"endBinding":{"elementId":"ijTy223qAGA8eTMT-WGMD","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"up"}},"id":"pKUjygm0Uo5X179waiZbe","width":237.70625305175827,"height":123.0625,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":71983169,"version":3488,"isDeleted":false,"modifiedAt":1792510633249,"zIndex":83},{"x":-812.3632812499999,"y":505.3164062499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"ck21jBBd6GrTxuUplHT4c","type":"rectangle","width":116.025390625,"height":48.9921875,"angle":0,"groupIds":["fRam5uBK5bUewzBQ3G0Gq"],"lockedGroupId":"fRam5uBK5bUewzBQ3G0Gq","seed":673413647,"version":1438,"isDeleted":false,"zIndex":84,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-807.3632812499999,"y":518.8749999999999,"mode":"normal","text":"customer care","html":"<p data-slate-node=\"element\" id=\"f_kRaWiBaiD9XfIfFmGxT\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">customer care</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"customer care"}],"id":"f_kRaWiBaiD9XfIfFmGxT"}],"verticalAlign":"middle","figureId":null,"id":"RCxK7SpGNL0daX8qWO4DV","type":"textbox","width":106.025390625,"height":21.875,"angle":0,"groupIds":["fRam5uBK5bUewzBQ3G0Gq"],"lockedGroupId":"fRam5uBK5bUewzBQ3G0Gq","seed":1485406799,"version":216,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510633249,"zIndex":85},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":-950.8779296874999,"y":433.1914062499999,"points":[[0,0],[0,35.0625],[196.52734375,35.0625],[196.52734375,70.125]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down","right","down"]},"lastCommittedPoint":null,"startBinding":{"elementId":"vvXg0jpJIsLNON8fV5gC7","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"down"}},"endBinding":{"elementId":"ck21jBBd6GrTxuUplHT4c","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"up"}},"id":"RXuhjiRiOUmzOGtVY3DGC","width":196.52734375,"height":70.125,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":2037658209,"version":1453,"isDeleted":false,"zIndex":86,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"left","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-820.9999999999997,"y":684.0625,"mode":"normal","text":"fraud\nlegal\ndisputes\nsuspend\nretstrictions\nmess forwarding\nduplicate listing \ntrust score\nplatform usage\nMaps\ncategory filter","html":"<ul data-slate-node=\"element\" id=\"ycEYIAJQhZy4Plv5L21ii\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">fraud</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">legal</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">disputes</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">suspend</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">retstrictions</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">mess forwarding</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">duplicate listing </span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">trust score</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">platform usage</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Maps</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">category filter</span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"fraud"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"legal"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"disputes"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"suspend"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"retstrictions"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"mess forwarding"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"duplicate listing "}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"trust score"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"platform usage"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Maps"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"category filter"}]}]}],"id":"ycEYIAJQhZy4Plv5L21ii","listType":1}],"verticalAlign":"middle","figureId":null,"id":"qiVR4uF701mxH0RUKfKbk","type":"textbox","width":134.38438415527344,"height":240.625,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1354480527,"version":497,"isDeleted":false,"hasFixedBounds":false,"modifiedAt":1792511556872,"zIndex":87},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":-754.3505859374999,"y":556.3085937499999,"points":[[0,0],[0,62.87695312500006],[0.5427780151369461,62.87695312500006],[0.5427780151369461,125.75390625000011]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down","right","down"]},"lastCommittedPoint":null,"startBinding":{"elementId":"ck21jBBd6GrTxuUplHT4c","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"down"}},"endBinding":{"elementId":"qiVR4uF701mxH0RUKfKbk","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"up"}},"id":"jtWLQ_FoIeZehgyhVvxxm","width":0.5427780151369461,"height":125.75390625000011,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1865876303,"version":1713,"isDeleted":false,"zIndex":88,"modifiedAt":1792511556872},{"type":"arrow","x":-950.8779296874999,"y":560.9414062499999,"strokeColor":"#000000","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down","right","down"],"segmentHandleManualPositions":{"1":[null,60.560546875000114]}},"points":[[0,0],[0,60.560546875000114],[197.07012176513695,60.560546875000114],[197.07012176513695,121.12109375000011]],"lastCommittedPoint":[196.1263694763186,113.12109375000011],"startBinding":{"elementId":"kZIJk-If80pMbpxHDPXSK","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"down"},"portOrientation":"inwardOrOutward"},"endBinding":{"elementId":"qiVR4uF701mxH0RUKfKbk","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"up"},"portOrientation":"inwardOrOutward"},"id":"6GkAeVmQfN9DawX5khE1B","width":197.07012176513695,"height":121.12109375000011,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":236938191,"version":1895,"isDeleted":false,"modifiedAt":1792511556873,"zIndex":89},{"type":"arrow","x":-1182.4931640625,"y":561.0664062499999,"strokeColor":"#000000","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down","right","down"]},"points":[[0,0],[0,60.49804687500006],[428.68535614013706,60.49804687500006],[428.68535614013706,120.99609375000011]],"lastCommittedPoint":[427.7416038513187,112.99609375000011],"startBinding":{"elementId":"MkMmevumpnF6PHrdC9BPx","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"down"}},"endBinding":{"elementId":"qiVR4uF701mxH0RUKfKbk","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"up"}},"id":"iUylBKaAFZeHeWTCgL4-s","width":428.68535614013706,"height":120.99609375000011,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":275119119,"version":2112,"isDeleted":false,"modifiedAt":1792511556873,"zIndex":90},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"left","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-1296.9999999999995,"y":685.0625,"mode":"normal","text":"big client k sath\nD.A. management\nregional reports\nadmin feedback\npolicy changes\nuptime monitor\nsmart comapre (regional)\nTeam acess (legal, developer)\naccounts","html":"<ul data-slate-node=\"element\" id=\"A6S0QEZvnW2kjivcL9oGu\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">big client k sath</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">D.A. management</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">regional reports</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">admin feedback</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">policy changes</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">uptime monitor</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">smart comapre (regional)</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Team acess (legal, developer)</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">accounts</span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"big client k sath"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"D.A. management"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"regional reports"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"admin feedback"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"policy changes"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"uptime monitor"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"smart comapre (regional)"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Team acess (legal, developer)"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"accounts"}]}]}],"id":"A6S0QEZvnW2kjivcL9oGu","listType":1}],"verticalAlign":"middle","figureId":null,"id":"mCxcJ-oyYn6zOh7eZ-xro","type":"textbox","width":228.921875,"height":196.875,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1493381057,"version":449,"isDeleted":false,"hasFixedBounds":false,"modifiedAt":1792510633249,"zIndex":91},{"type":"arrow","x":-1182.5390624999995,"y":561.0664062499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down"],"segmentHandleManualPositions":{}},"points":[[0,0],[0,121.99609375000011]],"lastCommittedPoint":[0.35566711425826725,110.99609375000011],"startBinding":{"elementId":"MkMmevumpnF6PHrdC9BPx","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"down"},"portOrientation":"outward"},"endBinding":{"elementId":"mCxcJ-oyYn6zOh7eZ-xro","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"up"},"portOrientation":"outward"},"id":"k0aSppTBo6lrW6ly8A-9N","width":0,"height":121.99609375000011,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1836152559,"version":1313,"isDeleted":false,"modifiedAt":1792510633249,"zIndex":92},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":-404.99999999999966,"y":525.0625,"mode":"normal","text":"maps\ntimings\nassigning algorithm\ndashboard\nanayltics\nwallet / payment\nstatus update\notp delivery( pre payment)\nfailed delivery","html":"<ul data-slate-node=\"element\" id=\"zSDG4QMSdj-3LgmC2bmbz\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">maps</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">timings</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">assigning algorithm</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">dashboard</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">anayltics</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">wallet / payment</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">status update</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">otp delivery( pre payment)</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">failed delivery</span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"maps"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"timings"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"assigning algorithm"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"dashboard"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"anayltics"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"wallet / payment"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"status update"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"otp delivery( pre payment)"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"failed delivery"}]}]}],"id":"zSDG4QMSdj-3LgmC2bmbz","listType":1}],"verticalAlign":"middle","figureId":null,"id":"Vai6HJ1hxo5JaJY19iZwr","type":"textbox","width":201.671875,"height":196.875,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1180764175,"version":384,"isDeleted":false,"hasFixedBounds":false,"modifiedAt":1792511753931,"zIndex":93},{"type":"arrow","x":-304.8486328124999,"y":447.3164062499999,"strokeColor":"#000000","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["down","right","down"]},"points":[[0,0],[0,37.87304687500006],[0.6845703125002274,37.87304687500006],[0.6845703125002274,75.74609375000011]],"lastCommittedPoint":[-0.27011489868141325,63.746093750000114],"startBinding":{"elementId":"ZxlfLrDGqSHD2NuLp1OPm","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"down"}},"endBinding":{"elementId":"Vai6HJ1hxo5JaJY19iZwr","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"up"}},"id":"iWRlHGetP1I_bnNPpKX-g","width":0.6845703125002274,"height":75.74609375000011,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":859541583,"version":1220,"isDeleted":false,"modifiedAt":1792511752970,"zIndex":94},{"x":359.7675781250001,"y":85.05859374999989,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"m7WxlB7t_3ooZNLSsOTKq","type":"rectangle","width":109.529296875,"height":31.875,"angle":0,"groupIds":["GD07hXUWdkaEbacutJGJo"],"lockedGroupId":"GD07hXUWdkaEbacutJGJo","seed":1356237455,"version":1735,"isDeleted":false,"zIndex":95,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":364.7699203491212,"y":90.05859374999989,"mode":"normal","text":"Dashboard","html":"<p data-slate-node=\"element\" id=\"HKKYHdHivPDEugdb6WRNW\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Dashboard</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Dashboard"}],"id":"HKKYHdHivPDEugdb6WRNW"}],"verticalAlign":"middle","figureId":null,"id":"iukWu9bw4OfYNUkn0Vc72","type":"textbox","width":99.52031707763672,"height":21.875,"angle":0,"groupIds":["GD07hXUWdkaEbacutJGJo"],"lockedGroupId":"GD07hXUWdkaEbacutJGJo","seed":1939744161,"version":589,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510633249,"zIndex":96},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":45.296875000000114,"y":102.12109374999989,"points":[[0,0],[156.2353515625,0],[156.2353515625,-1.125],[312.470703125,-1.125]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","up","right"],"segmentHandleManualPositions":{}},"lastCommittedPoint":null,"startBinding":{"elementId":"Ph9LZrH2p3ZrPdQpF5C0U","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"right"},"portOrientation":"outward"},"endBinding":{"elementId":"m7WxlB7t_3ooZNLSsOTKq","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"left"}},"id":"ENlUL77W9uDKycttUOh73","width":312.470703125,"height":1.125,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":899181025,"version":3173,"isDeleted":false,"zIndex":97,"modifiedAt":1792511587923},{"modifiedAt":1792510633249,"modifiedBy":"-P4OnkqA9PZzIQE0xz2X","type":"rectangle","userId":"PFfwogMf8XfYf1eOOFQS1ExEyCY2","version":1889,"x":643.2968750000001,"y":-90.43359375000011,"elementStyle":0,"roughness":0,"width":313.5363027572855,"height":228.75,"groupIds":["QThfSems5C2DIClwTt7dZ"],"lockedGroupId":"QThfSems5C2DIClwTt7dZ","seed":710221121,"zIndex":98,"id":"7B7x-CEQSBckA8KPZWvTI","isDeleted":false,"opacity":100,"angle":0,"shouldApplyRoughness":true,"diagramId":null,"containerId":null,"figureId":null,"fillStyle":"solid","backgroundColor":"transparent","strokeColor":"#1c1c1c","strokeWidth":1,"strokeStyle":"solid","strokeSharpness":"round","colorMode":0},{"modifiedAt":1792510633249,"modifiedBy":"-P4OnkqA9PZzIQE0xz2X","type":"textbox","userId":"PFfwogMf8XfYf1eOOFQS1ExEyCY2","version":686,"x":648.3017359733694,"y":-85.43359375000011,"scale":0.875,"fontSize":20,"textAlign":"center","fontFamily":2,"mode":"normal","text":"order history\npayment spending\nwallet\nfollowing\nupdate bio/ profile pic\nlog out \nlike/saved/comment post\nPrivacy/ secrutiy\npost history\ncustomer support","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"order history"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"payment spending"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"wallet"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"following"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"update bio/ profile pic"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"log out "}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"like/saved/comment post"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Privacy/ secrutiy"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"post history"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"customer support"}]}]}],"id":"4vX-_WSGIT3J4xld139Hw","listType":1}],"verticalAlign":"middle","width":303.5265808105469,"height":218.75,"groupIds":["QThfSems5C2DIClwTt7dZ"],"lockedGroupId":"QThfSems5C2DIClwTt7dZ","seed":1070058383,"hasFixedBounds":true,"zIndex":99,"id":"cl0GQoVQoxie_GPkBO7AF","isDeleted":false,"opacity":100,"angle":0,"shouldApplyRoughness":true,"diagramId":null,"containerId":null,"figureId":null,"backgroundColor":"transparent","fillStyle":"solid","strokeColor":"#1c1c1c","strokeWidth":1,"strokeStyle":"solid","strokeSharpness":"round","html":"<ul data-slate-node=\"element\" id=\"4vX-_WSGIT3J4xld139Hw\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">order history</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">payment spending</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">wallet</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">following</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">update bio/ profile pic</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">log out </span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">like/saved/comment post</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Privacy/ secrutiy</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">post history</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">customer support</span></span></span></div></li></ul>"},{"modifiedAt":1792510633249,"modifiedBy":"-P4OnkqA9PZzIQE0xz2X","type":"arrow","userId":"PFfwogMf8XfYf1eOOFQS1ExEyCY2","version":4265,"x":471.2968750000001,"y":100.99609374999989,"points":[[0,0],[85,0],[85,-77.0546875],[170,-77.0546875]],"fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","width":170,"height":77.0546875,"seed":654775119,"zIndex":100,"cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","up","right"]},"startBinding":{"elementId":"m7WxlB7t_3ooZNLSsOTKq","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"}},"endBinding":{"bindingType":"portOrCenter","elementId":"7B7x-CEQSBckA8KPZWvTI","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"left"}},"id":"ucXAhFsn6g_1KIneOd4Iu","isDeleted":false,"opacity":100,"angle":0,"roughness":1,"shouldApplyRoughness":true,"groupIds":[],"lockedGroupId":null,"diagramId":null,"containerId":null,"figureId":null,"lastCommittedPoint":null,"startArrowhead":null,"endArrowhead":"arrow","arrowHeadSize":12,"textGap":null,"gaps":[]},{"x":359.7675781250001,"y":153.0585937499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"uga2CO3v7Krq7UqErj0Sr","type":"rectangle","width":109.529296875,"height":31.875,"angle":0,"groupIds":["bGvnwuduWVqID6p30qFLd"],"lockedGroupId":"bGvnwuduWVqID6p30qFLd","seed":461900065,"version":1575,"isDeleted":false,"zIndex":101,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":364.7699203491212,"y":158.0585937499999,"mode":"normal","text":"Dms","html":"<p data-slate-node=\"element\" id=\"knFuQIDh7ceri8di50fKG\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Dms</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Dms"}],"id":"knFuQIDh7ceri8di50fKG"}],"verticalAlign":"middle","figureId":null,"id":"eeLzKBlqqB0lY9MvDgRew","type":"textbox","width":99.52031707763672,"height":21.875,"angle":0,"groupIds":["bGvnwuduWVqID6p30qFLd"],"lockedGroupId":"bGvnwuduWVqID6p30qFLd","seed":119469281,"version":428,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510633249,"zIndex":102},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":43,"y":102,"points":[[0,0],[226.5322265625001,0],[226.5322265625001,66.99609374999989],[314.7675781250001,66.99609374999989]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","down","right"],"segmentHandleManualPositions":{"1":[226.5322265625001,null]}},"lastCommittedPoint":null,"startBinding":{"elementId":"Ph9LZrH2p3ZrPdQpF5C0U","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CustomPort","relativeOffset":[0.9945790759464306,-0.007598039215679141],"direction":"right"}},"endBinding":{"elementId":"uga2CO3v7Krq7UqErj0Sr","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"left"}},"id":"U10duigeAx4fnhj1dB1g5","width":314.7675781250001,"height":66.99609374999989,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1202804079,"version":3276,"isDeleted":false,"zIndex":103,"modifiedAt":1792511595615},{"x":359.7675781250001,"y":228.0585937499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"qUupVvKUFAkifDV69VqKo","type":"rectangle","width":109.529296875,"height":31.875,"angle":0,"groupIds":["Ait4ET5iK2gEu6ZnKKKfc"],"lockedGroupId":"Ait4ET5iK2gEu6ZnKKKfc","seed":361506479,"version":1602,"isDeleted":false,"zIndex":104,"modifiedAt":1792510633249},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":364.7699203491212,"y":233.0585937499999,"mode":"normal","text":"Front page","html":"<p data-slate-node=\"element\" id=\"Qbz800EbVEK90XbWmBTg7\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Front page</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Front page"}],"id":"Qbz800EbVEK90XbWmBTg7"}],"verticalAlign":"middle","figureId":null,"id":"pRyUkk8Uh9HwUUJywaPc9","type":"textbox","width":99.52031707763672,"height":21.875,"angle":0,"groupIds":["Ait4ET5iK2gEu6ZnKKKfc"],"lockedGroupId":"Ait4ET5iK2gEu6ZnKKKfc","seed":302369633,"version":454,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510633249,"zIndex":105},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":45.296875000000114,"y":102.12109374999989,"points":[[0,0],[224.2353515625,0],[224.2353515625,141.875],[312.470703125,141.875]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","down","right"],"segmentHandleManualPositions":{"1":[224.2353515625,null]}},"lastCommittedPoint":null,"startBinding":{"elementId":"Ph9LZrH2p3ZrPdQpF5C0U","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"},"portOrientation":"inwardOrOutward"},"endBinding":{"elementId":"qUupVvKUFAkifDV69VqKo","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"left"},"portOrientation":"inwardOrOutward"},"id":"THVbd83VFaAQ19m4iL8a0","width":312.470703125,"height":141.875,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1974607809,"version":3114,"isDeleted":false,"zIndex":106,"modifiedAt":1792511587923},{"x":359.7675781250001,"y":483.0585937499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"kuSDekQjkeq9mIHwSjBsT","type":"rectangle","width":109.529296875,"height":31.875,"angle":0,"groupIds":["_Z6qmmSTe0vwn2Ovzg_Dr"],"lockedGroupId":"_Z6qmmSTe0vwn2Ovzg_Dr","seed":1140737313,"version":1727,"isDeleted":false,"zIndex":107,"modifiedAt":1792510726892},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":364.7699203491212,"y":488.0585937499999,"mode":"normal","text":"Search","html":"<p data-slate-node=\"element\" id=\"d-AWymibvJRGjCkQf2TFf\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Search</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Search"}],"id":"d-AWymibvJRGjCkQf2TFf"}],"verticalAlign":"middle","figureId":null,"id":"Bx-aFph0A76nH6dWR_a1T","type":"textbox","width":99.52031707763672,"height":21.875,"angle":0,"groupIds":["_Z6qmmSTe0vwn2Ovzg_Dr"],"lockedGroupId":"_Z6qmmSTe0vwn2Ovzg_Dr","seed":1338218127,"version":395,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510726893,"zIndex":108},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":45.296875000000114,"y":102.12109374999989,"points":[[0,0],[223.7353515625,0],[223.7353515625,400.8789062500001],[314.7031249999999,400.8789062500001]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","down","right"],"segmentHandleManualPositions":{"1":[223.7353515625,null]}},"lastCommittedPoint":null,"startBinding":{"elementId":"Ph9LZrH2p3ZrPdQpF5C0U","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"},"portOrientation":"inwardOrOutward"},"endBinding":{"elementId":"kuSDekQjkeq9mIHwSjBsT","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CustomPort","relativeOffset":[-0.9957559870896435,0.2512254901960856],"direction":"left"},"portOrientation":"inwardOrOutward"},"id":"V9pFDRBhZ3R7T4rSFQkYe","width":314.7031249999999,"height":400.8789062500001,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":902617455,"version":3746,"isDeleted":false,"zIndex":109,"modifiedAt":1792511587923},{"x":358.7675781250001,"y":787.0585937499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"Dob7NWsLQRzHx5CTnng0i","type":"rectangle","width":109.529296875,"height":31.875,"angle":0,"groupIds":["Zvo6PgLt1Bm_XEMXq2erq"],"lockedGroupId":"Zvo6PgLt1Bm_XEMXq2erq","seed":952182785,"version":1534,"isDeleted":false,"zIndex":110,"modifiedAt":1792511107572},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":363.7699203491212,"y":792.0585937499999,"mode":"normal","text":"Post/ Reels","html":"<p data-slate-node=\"element\" id=\"Ph8Zqeuz7XG7xbH1lM60-\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Post/ Reels</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Post/ Reels"}],"id":"Ph8Zqeuz7XG7xbH1lM60-"}],"verticalAlign":"middle","figureId":null,"id":"oLep7Cc-mGCRUG0cGdMLG","type":"textbox","width":99.52031707763672,"height":21.875,"angle":0,"groupIds":["Zvo6PgLt1Bm_XEMXq2erq"],"lockedGroupId":"Zvo6PgLt1Bm_XEMXq2erq","seed":2071312833,"version":243,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511107572,"zIndex":111},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":45.296875000000114,"y":102.12109374999989,"points":[[0,0],[223.7353515625,0],[223.7353515625,700.875],[311.470703125,700.875]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","down","right"],"segmentHandleManualPositions":{"1":[223.7353515625,null]}},"lastCommittedPoint":null,"startBinding":{"elementId":"Ph9LZrH2p3ZrPdQpF5C0U","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"},"portOrientation":"inwardOrOutward"},"endBinding":{"elementId":"Dob7NWsLQRzHx5CTnng0i","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"left"},"portOrientation":"inwardOrOutward"},"id":"X9FTdJwt6tF8mDNdvLScp","width":311.470703125,"height":700.875,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":222696591,"version":3090,"isDeleted":false,"zIndex":112,"modifiedAt":1792511594372,"textGap":null},{"x":352.7675781250001,"y":983.0585937499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"L7UMKNEGgncmGbVsNHJHF","type":"rectangle","width":109.529296875,"height":31.875,"angle":0,"groupIds":["cp6vM95JvxnNhyBIc4urY"],"lockedGroupId":"cp6vM95JvxnNhyBIc4urY","seed":2040727393,"version":1572,"isDeleted":false,"zIndex":113,"modifiedAt":1792511162685},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":357.7699203491212,"y":988.0585937499999,"mode":"normal","text":"Reviews","html":"<p data-slate-node=\"element\" id=\"JZ2wIVPUS6ELCsauZuQvE\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Reviews</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Reviews"}],"id":"JZ2wIVPUS6ELCsauZuQvE"}],"verticalAlign":"middle","figureId":null,"id":"owKJaVFtaOP81bVgaqc5n","type":"textbox","width":99.52031707763672,"height":21.875,"angle":0,"groupIds":["cp6vM95JvxnNhyBIc4urY"],"lockedGroupId":"cp6vM95JvxnNhyBIc4urY","seed":1509018863,"version":236,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511162686,"zIndex":114},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":45.296875000000114,"y":102.12109374999989,"points":[[0,0],[222.2353515625,0],[222.2353515625,896.875],[305.470703125,896.875]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","down","right"],"segmentHandleManualPositions":{"1":[222.2353515625,null]}},"lastCommittedPoint":null,"startBinding":{"elementId":"Ph9LZrH2p3ZrPdQpF5C0U","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"},"portOrientation":"inwardOrOutward"},"endBinding":{"elementId":"L7UMKNEGgncmGbVsNHJHF","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"left"},"portOrientation":"inwardOrOutward"},"id":"QI-nsX3NwlvI0vqSfnaTF","width":305.470703125,"height":896.875,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":729570095,"version":2801,"isDeleted":false,"zIndex":115,"modifiedAt":1792511592115},{"x":351.7675781250001,"y":1115.05859375,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"-ZivJeQNk7y_t9T0Ivpja","type":"rectangle","width":109.529296875,"height":75.625,"angle":0,"groupIds":["vTZ9ujcZBDe9qqsek2I8n"],"lockedGroupId":"vTZ9ujcZBDe9qqsek2I8n","seed":2121105615,"version":1513,"isDeleted":false,"zIndex":116,"modifiedAt":1792511224663},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":356.7699203491212,"y":1120.05859375,"mode":"normal","text":"Cart/ payment/\n\nOrder","html":"<p data-slate-node=\"element\" id=\"UJISmyPGhYlRDmvcoqBxR\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Cart/ payment/</span></span></span></p><p data-slate-node=\"element\" id=\"O7a0KGoEAD7UjMDNhdQox\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Order</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Cart/ payment/"}],"id":"UJISmyPGhYlRDmvcoqBxR"},{"type":"paragraph","children":[{"text":"Order"}],"id":"O7a0KGoEAD7UjMDNhdQox"}],"verticalAlign":"middle","figureId":null,"id":"I97063wWRu661EL8n4NV5","type":"textbox","width":99.52031707763672,"height":65.625,"angle":0,"groupIds":["vTZ9ujcZBDe9qqsek2I8n"],"lockedGroupId":"vTZ9ujcZBDe9qqsek2I8n","seed":20455279,"version":261,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511223201,"zIndex":117},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":45.296875000000114,"y":102.12109374999989,"points":[[0,0],[222.2353515625,0],[222.2353515625,1050.75],[304.470703125,1050.75]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","down","right"],"segmentHandleManualPositions":{"1":[222.2353515625,null]}},"lastCommittedPoint":null,"startBinding":{"elementId":"Ph9LZrH2p3ZrPdQpF5C0U","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"},"portOrientation":"inwardOrOutward"},"endBinding":{"elementId":"-ZivJeQNk7y_t9T0Ivpja","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"left"},"portOrientation":"inwardOrOutward"},"id":"WZlNRIZRhy4GYAq1XrjBH","width":304.470703125,"height":1050.75,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":163772321,"version":2608,"isDeleted":false,"zIndex":118,"modifiedAt":1792511587924},{"x":353.1183731744362,"y":1288.8944000870192,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"RCGeld7XnM7OEtPTlB3pF","type":"rectangle","width":122.20316842887269,"height":61.58997491298078,"angle":0,"groupIds":["cG16LcoV_nWoqCl5XTIqv"],"lockedGroupId":"cG16LcoV_nWoqCl5XTIqv","seed":590143841,"version":580,"isDeleted":false,"zIndex":119,"modifiedAt":1792511268263},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":358.1183731744362,"y":1308.7518875435096,"mode":"normal","text":"Qr Scanning","html":"<p data-slate-node=\"element\" id=\"wyhwK4Q6cAij-r2X7JM_F\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Qr Scanning</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Qr Scanning"}],"id":"wyhwK4Q6cAij-r2X7JM_F"}],"verticalAlign":"middle","figureId":null,"id":"GMHCBTjOkuWhKNp4cY4Ru","type":"textbox","width":112.20316842887269,"height":21.875,"angle":0,"groupIds":["cG16LcoV_nWoqCl5XTIqv"],"lockedGroupId":"cG16LcoV_nWoqCl5XTIqv","seed":132673793,"version":579,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511267077,"zIndex":120},{"type":"arrow","x":45.296875000000114,"y":102.12109374999989,"strokeColor":"#1c1c1c","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","down","right"],"segmentHandleManualPositions":{"1":[222.2353515625,null]}},"points":[[0,0],[222.2353515625,0],[222.2353515625,1217.5682937935098],[305.8214981744361,1217.5682937935098]],"lastCommittedPoint":[170.8214981744361,1091.7733063370192],"startBinding":{"elementId":"Ph9LZrH2p3ZrPdQpF5C0U","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"},"portOrientation":"inwardOrOutward"},"endBinding":{"elementId":"RCGeld7XnM7OEtPTlB3pF","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"left"},"portOrientation":"inwardOrOutward"},"id":"pxhUlVyUkPwy_iP2opMvB","width":305.8214981744361,"height":1217.5682937935098,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":663601711,"version":4140,"isDeleted":false,"modifiedAt":1792511587924,"zIndex":121},{"x":352.3614691046688,"y":1455.399668982368,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"xs8HLzP1KyEZk8jdTqq50","type":"rectangle","width":138,"height":72,"angle":0,"groupIds":["i3QU68MwHtJLymPWs-WwB"],"lockedGroupId":"i3QU68MwHtJLymPWs-WwB","seed":774675983,"version":372,"isDeleted":false,"zIndex":122,"modifiedAt":1792511348648},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":357.3614691046688,"y":1480.462168982368,"mode":"normal","text":"Try features","html":"<p data-slate-node=\"element\" id=\"S7KSbq6J52vKnbL1quiAe\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Try features</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Try features"}],"id":"S7KSbq6J52vKnbL1quiAe"}],"verticalAlign":"middle","figureId":null,"id":"u13pEViGLUfB2o3lBgiBy","type":"textbox","width":127.99687957763672,"height":21.875,"angle":0,"groupIds":["i3QU68MwHtJLymPWs-WwB"],"lockedGroupId":"i3QU68MwHtJLymPWs-WwB","seed":1839782465,"version":371,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511346969,"zIndex":123},{"type":"arrow","x":45.296875000000114,"y":102.12109374999989,"strokeColor":"#1c1c1c","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","down","right"],"segmentHandleManualPositions":{"1":[223.7353515625,null]}},"points":[[0,0],[223.7353515625,0],[223.7353515625,1389.278575232368],[305.0645941046687,1389.278575232368]],"lastCommittedPoint":[171.06459410466869,1237.278575232368],"startBinding":{"elementId":"Ph9LZrH2p3ZrPdQpF5C0U","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"},"portOrientation":"inwardOrOutward"},"endBinding":{"elementId":"xs8HLzP1KyEZk8jdTqq50","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"left"},"portOrientation":"inwardOrOutward"},"id":"ZCARvc7preXdS_WxzWh1Y","width":305.0645941046687,"height":1389.278575232368,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1196295279,"version":2965,"isDeleted":false,"modifiedAt":1792511587924,"zIndex":124},{"x":352.5434525755924,"y":1594.4267636104069,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"0BHM-TytpUUWC9hhmR64I","type":"rectangle","width":138,"height":72,"angle":0,"groupIds":["y9CuHEFxa1_p9lQcpHH1r"],"lockedGroupId":"y9CuHEFxa1_p9lQcpHH1r","seed":1271523119,"version":119,"isDeleted":false,"zIndex":125,"modifiedAt":1792511420598},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":357.5434525755924,"y":1619.4892636104069,"mode":"normal","text":"Trending","html":"<p data-slate-node=\"element\" id=\"2FGlDw54si3QGuAftpOgP\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Trending</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Trending"}],"id":"2FGlDw54si3QGuAftpOgP"}],"verticalAlign":"middle","figureId":null,"id":"gXIXT7cmgq6Neq3bWViT0","type":"textbox","width":127.99687957763672,"height":21.875,"angle":0,"groupIds":["y9CuHEFxa1_p9lQcpHH1r"],"lockedGroupId":"y9CuHEFxa1_p9lQcpHH1r","seed":1687820065,"version":118,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511339818,"zIndex":126},{"type":"arrow","x":45.296875000000114,"y":102.12109374999989,"strokeColor":"#000000","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","down","right"],"segmentHandleManualPositions":{"1":[222.2353515625,null]}},"points":[[0,0],[222.2353515625,0],[222.2353515625,1528.3056698604069],[305.2465775755923,1528.3056698604069]],"lastCommittedPoint":[173.2465775755923,1364.3056698604069],"startBinding":{"elementId":"Ph9LZrH2p3ZrPdQpF5C0U","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"},"portOrientation":"inwardOrOutward"},"endBinding":{"elementId":"0BHM-TytpUUWC9hhmR64I","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"left"},"portOrientation":"inwardOrOutward"},"id":"AOXZ3jY-tVaS7G66Kh7Ln","width":305.2465775755923,"height":1528.3056698604069,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1646037039,"version":1412,"isDeleted":false,"modifiedAt":1792511587924,"zIndex":127},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"left","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":881.7937189108198,"y":1114.749147606619,"mode":"normal","text":"     ","html":"<p data-slate-node=\"element\" id=\"MTknrSGr-oN7CfNvcB3fs\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">     </span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"     "}],"id":"MTknrSGr-oN7CfNvcB3fs"}],"verticalAlign":"middle","figureId":null,"id":"FnLVU0l75uiDLTuD1CG58","type":"textbox","width":22.137500762939453,"height":21.875,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":602769519,"version":14,"isDeleted":false,"hasFixedBounds":false,"modifiedAt":1792510633249,"zIndex":128},{"x":622.2968750000001,"y":173.0585937499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"J9w6zynaHSoQCJCfXrBI3","type":"rectangle","width":387.757907324593,"height":141.25,"angle":0,"groupIds":["UNRZAIbZNKHYpYYYqQ7-S"],"lockedGroupId":"UNRZAIbZNKHYpYYYqQ7-S","seed":1264415809,"version":2232,"isDeleted":false,"zIndex":129,"modifiedAt":1792510742642},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":627.2992248535159,"y":178.0585937499999,"mode":"normal","text":"Stories\ncategory menu\nreels/ search/ dash/ cart/ trendy/ camera/ Dm section\npost\nnotification","html":"<ul data-slate-node=\"element\" id=\"QfWN6B9isSTvkH3Z4b7Nf\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Stories</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">category menu</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">reels/ search/ dash/ cart/ trendy/ camera/ Dm section</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">post</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">notification</span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"Stories"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"category menu"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"reels/ search/ dash/ cart/ trendy/ camera/ Dm section"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"post"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"notification"}]}]}],"id":"QfWN6B9isSTvkH3Z4b7Nf","listType":1}],"verticalAlign":"middle","figureId":null,"id":"sskQMk4HZpH1lC1rociZK","type":"textbox","width":377.7484436035156,"height":131.25,"angle":0,"groupIds":["UNRZAIbZNKHYpYYYqQ7-S"],"lockedGroupId":"UNRZAIbZNKHYpYYYqQ7-S","seed":1434095055,"version":317,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510742642,"zIndex":130},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":471.2968750000001,"y":243.9960937499999,"points":[[0,0],[74.5,0],[74.5,-0.3125],[149,-0.3125]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","up","right"]},"lastCommittedPoint":null,"startBinding":{"elementId":"qUupVvKUFAkifDV69VqKo","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"right"}},"endBinding":{"elementId":"J9w6zynaHSoQCJCfXrBI3","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"left"}},"id":"Afx60JhGouSINs1w_6qV2","width":149,"height":0.3125,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":982756431,"version":2343,"isDeleted":false,"zIndex":131,"modifiedAt":1792510742642},{"x":614.1161613038165,"y":376.0108295420173,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"0YmMXKvIQfqRbzMqOeRJz","type":"rectangle","width":141.2527043269231,"height":31.975483939827427,"angle":0,"groupIds":["o5pcxiANPwWw9WEgQnSXn"],"lockedGroupId":"o5pcxiANPwWw9WEgQnSXn","seed":715953505,"version":134,"isDeleted":false,"zIndex":132,"modifiedAt":1792510747009},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":619.1161613038165,"y":381.061071511931,"mode":"normal","text":"Ai search","html":"<p data-slate-node=\"element\" id=\"_iQHVPlvLuTvSHg0yk_u3\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Ai search</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Ai search"}],"id":"_iQHVPlvLuTvSHg0yk_u3"}],"verticalAlign":"middle","figureId":null,"id":"AusyMaB7Zv4c8UEo5A0N-","type":"textbox","width":131.2527043269231,"height":21.875,"angle":0,"groupIds":["o5pcxiANPwWw9WEgQnSXn"],"lockedGroupId":"o5pcxiANPwWw9WEgQnSXn","seed":83843233,"version":133,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510732091,"zIndex":133},{"type":"arrow","x":471.2968750000001,"y":498.9960937499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","up","right"]},"points":[[0,0],[70.4096431519082,0],[70.4096431519082,-109.22285139842978],[142.70038704075682,-109.22285139842978]],"lastCommittedPoint":[145.7031249999999,-67.99609374999989],"startBinding":{"elementId":"kuSDekQjkeq9mIHwSjBsT","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"}},"endBinding":{"elementId":"0YmMXKvIQfqRbzMqOeRJz","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CustomPort","relativeOffset":[-1.001683497156761,-0.1391897095004803],"direction":"left"}},"id":"NVvRgKtWPTEuxxMp1eZuD","width":142.70038704075682,"height":109.22285139842978,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1670685953,"version":1057,"isDeleted":false,"modifiedAt":1792510732091,"zIndex":134},{"x":729.3688656307396,"y":477.49775862855574,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"IwIgUik8Fe680lpJY3QiE","type":"rectangle","width":133.37635216346155,"height":31.875,"angle":0,"groupIds":["AiWqXVvynxTdm1gxbpN8-"],"lockedGroupId":"AiWqXVvynxTdm1gxbpN8-","seed":1377124673,"version":266,"isDeleted":false,"zIndex":135,"modifiedAt":1792510805735},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":734.3688656307396,"y":482.49775862855574,"mode":"normal","text":"Search","html":"<p data-slate-node=\"element\" id=\"-WFQrtCKr1mxSdEP6V7Hz\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Search</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Search"}],"id":"-WFQrtCKr1mxSdEP6V7Hz"}],"verticalAlign":"middle","figureId":null,"id":"L5jzgzavmXtGTK7jS6orG","type":"textbox","width":123.37635216346155,"height":21.875,"angle":0,"groupIds":["AiWqXVvynxTdm1gxbpN8-"],"lockedGroupId":"AiWqXVvynxTdm1gxbpN8-","seed":1558784015,"version":263,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510803909,"zIndex":136},{"type":"arrow","x":471.2968750000001,"y":498.9701050690389,"strokeColor":"#1c1c1c","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right"],"segmentHandleManualPositions":{}},"points":[[0,0],[257.71548373025746,0]],"lastCommittedPoint":[148.7031249999999,89.00390625000011],"startBinding":{"elementId":"kuSDekQjkeq9mIHwSjBsT","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"},"portOrientation":"outward"},"endBinding":{"elementId":"IwIgUik8Fe680lpJY3QiE","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CustomPort","relativeOffset":[-1.0053458787063712,0.34728448254011823],"direction":"left"},"portOrientation":"outward"},"id":"MXgNgZBuwE0_7rGpr-j2n","width":257.71548373025746,"height":0,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1228203919,"version":1532,"isDeleted":false,"modifiedAt":1792510804253,"zIndex":137},{"x":613.4028199576627,"y":592.0390747343249,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"ym1a0R3yuQ0elGAqB3VYP","type":"rectangle","width":133.34239783653845,"height":31.875,"angle":0,"groupIds":["oEqa-ElC3qjZDftlZMy5I"],"lockedGroupId":"oEqa-ElC3qjZDftlZMy5I","seed":1958686785,"version":274,"isDeleted":false,"zIndex":138,"modifiedAt":1792510865622},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":618.4028199576627,"y":597.0390747343249,"mode":"normal","text":"Comparea","html":"<p data-slate-node=\"element\" id=\"QokaImV_05KZvPYdSoLfs\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Comparea</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Compare"}],"id":"QokaImV_05KZvPYdSoLfs"}],"verticalAlign":"middle","figureId":null,"id":"FUPFkc_mo2upndt2FHNfQ","type":"textbox","width":123.34239783653845,"height":21.875,"angle":0,"groupIds":["oEqa-ElC3qjZDftlZMy5I"],"lockedGroupId":"oEqa-ElC3qjZDftlZMy5I","seed":387894895,"version":273,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510729042,"zIndex":139},{"type":"arrow","x":471.2968750000001,"y":498.9960937499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","down","right"]},"points":[[0,0],[70.0529724788313,0],[70.0529724788313,113.3902656071499],[141.71672047178458,113.3902656071499]],"lastCommittedPoint":[0,83.90235598432508],"startBinding":{"elementId":"kuSDekQjkeq9mIHwSjBsT","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"}},"endBinding":{"elementId":"ym1a0R3yuQ0elGAqB3VYP","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CustomPort","relativeOffset":[-1.0058379704009086,0.2766923684909746],"direction":"left"}},"id":"0SqTW6wyZrX8IevPXoVCm","width":141.71672047178458,"height":113.3902656071499,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1580804239,"version":1505,"isDeleted":false,"modifiedAt":1792510729042,"zIndex":140},{"x":891.3688656307396,"y":343.0108295420173,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"dAVr6zKID-oWSIytCC_cS","type":"rectangle","width":179.94711538461559,"height":97.5,"angle":0,"groupIds":["RqUaWKVk_W2zGefCsZGk6"],"lockedGroupId":"RqUaWKVk_W2zGefCsZGk6","seed":564240481,"version":268,"isDeleted":false,"zIndex":141,"modifiedAt":1792510798434},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":896.3689812454107,"y":348.0108295420173,"mode":"normal","text":"regional language\nvoice support\nchat support\nimage support","html":"<ul data-slate-node=\"element\" id=\"k36nMcISFnXE97s3Qwkup\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">regional language</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">voice support</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">chat support</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">image support</span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"regional language"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"voice support"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"chat support"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"image support"}]}]}],"id":"k36nMcISFnXE97s3Qwkup","listType":1}],"verticalAlign":"middle","figureId":null,"id":"OQYTmq1Jrz1eUVEAlQM6C","type":"textbox","width":169.94688415527344,"height":87.5,"angle":0,"groupIds":["RqUaWKVk_W2zGefCsZGk6"],"lockedGroupId":"RqUaWKVk_W2zGefCsZGk6","seed":1118551073,"version":137,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510798434,"zIndex":142},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":757.3688656307396,"y":391.998571511931,"points":[[0,0],[66,0],[66,-0.23774196991371355],[132,-0.23774196991371355]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","up","right"]},"lastCommittedPoint":null,"startBinding":{"elementId":"0YmMXKvIQfqRbzMqOeRJz","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"right"}},"endBinding":{"elementId":"dAVr6zKID-oWSIytCC_cS","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"left"}},"id":"uDNJ-BqCPtkbuGX0cMkII","width":132,"height":0.23774196991371355,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":2064634415,"version":441,"isDeleted":false,"zIndex":143,"modifiedAt":1792510797810},{"x":1152.7452177942012,"y":400.49775862855574,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"eju4pBWkvanPkDVvuiDr_","type":"rectangle","width":133.37635216346155,"height":185,"angle":0,"groupIds":["CBwZ2HT4PVwNVEBGKeWKT"],"lockedGroupId":"CBwZ2HT4PVwNVEBGKeWKT","seed":943708993,"version":546,"isDeleted":false,"zIndex":144,"modifiedAt":1792511321902},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":1157.7452177942012,"y":405.49775862855574,"mode":"normal","text":"normal search\nfilter options\nlocation wise search\nnearest filter\nfav category\nrelated items\nhealth score","html":"<ul data-slate-node=\"element\" id=\"J2L2Mb0lp_XodOU2EfpUA\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">normal search</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">filter options</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">location wise search</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">nearest filter</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">fav category</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">related items</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">health score</span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"normal search"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"filter options"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"location wise search"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"nearest filter"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"fav category"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"related items"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"health score"}]}]}],"id":"J2L2Mb0lp_XodOU2EfpUA","listType":1}],"verticalAlign":"middle","figureId":null,"id":"QoxwFT3kbgwQ19-7leoVn","type":"textbox","width":123.375,"height":175,"angle":0,"groupIds":["CBwZ2HT4PVwNVEBGKeWKT"],"lockedGroupId":"CBwZ2HT4PVwNVEBGKeWKT","seed":1397714319,"version":202,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511321902,"zIndex":145},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":864.7452177942012,"y":493.43525862855574,"points":[[0,0],[143,0],[143,-0.4375],[286,-0.4375]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","up","right"]},"lastCommittedPoint":null,"startBinding":{"elementId":"IwIgUik8Fe680lpJY3QiE","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"right"}},"endBinding":{"elementId":"eju4pBWkvanPkDVvuiDr_","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"left"}},"id":"HkUsqMYeoQpBwh9auT1YX","width":286,"height":0.4375,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1353659727,"version":954,"isDeleted":false,"zIndex":146,"modifiedAt":1792511321902},{"x":886.7452177942012,"y":559.0390747343249,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"ZdIYvPCkXMqk7vZ1CNMiM","type":"rectangle","width":180.57076322115404,"height":97.5,"angle":0,"groupIds":["mrcbBgebEOPDcvK09aqEG"],"lockedGroupId":"mrcbBgebEOPDcvK09aqEG","seed":1990475361,"version":732,"isDeleted":false,"zIndex":147,"modifiedAt":1792510917827},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":891.7454431547782,"y":574.9765747343249,"mode":"normal","text":"2-5 most listed/ reviewd items\nvendor camparison\n﻿\n","html":"<ul data-slate-node=\"element\" id=\"RuBpDhC5sq9-P1L-SjQSi\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">2-5 most listed/ reviewd items</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">vendor camparison</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-zero-width=\"n\" data-slate-length=\"0\">﻿<br></span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"2-5 most listed/ reviewd items"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"vendor camparison"}]}]}],"id":"RuBpDhC5sq9-P1L-SjQSi","listType":1}],"verticalAlign":"middle","figureId":null,"id":"pZv9oqMAXm_aGyIs7oCd6","type":"textbox","width":170.5703125,"height":65.625,"angle":0,"groupIds":["mrcbBgebEOPDcvK09aqEG"],"lockedGroupId":"mrcbBgebEOPDcvK09aqEG","seed":1147203073,"version":317,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792510917828,"zIndex":148},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":748.7452177942012,"y":607.9765747343249,"points":[[0,0],[68,0],[68,-0.1875],[136,-0.1875]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","up","right"],"segmentHandleManualPositions":{}},"lastCommittedPoint":null,"startBinding":{"elementId":"ym1a0R3yuQ0elGAqB3VYP","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"right"},"portOrientation":"outward"},"endBinding":{"elementId":"ZdIYvPCkXMqk7vZ1CNMiM","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"left"},"portOrientation":"outward"},"id":"IPhQHuIyP8Yemj8QqLAEz","width":136,"height":0.1875,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1670255663,"version":1594,"isDeleted":false,"zIndex":149,"modifiedAt":1792510917894},{"x":578.2968750000001,"y":678.0585937499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"xCPi2u6SCjidos6ePhAMZ","type":"rectangle","width":244.44140625,"height":250.625,"angle":0,"groupIds":["DrEGNzWa1Ub_NHSDb0I8-"],"lockedGroupId":"DrEGNzWa1Ub_NHSDb0I8-","seed":1657632111,"version":2329,"isDeleted":false,"zIndex":150,"modifiedAt":1792511333761},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":583.2972640991212,"y":683.0585937499999,"mode":"normal","text":"Like/ Comment/ Share\nfollow\nvisit profile\nput on story\nTry Features\nrelated items (same vendor)\npaid promotions related item\nhighlights\nsave reel / add to cart\ncollab\nTag/ Caption","html":"<ul data-slate-node=\"element\" id=\"jYHNdfLtVmdk7g4NlE7id\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Like/ Comment/ Share</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">follow</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">visit profile</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">put on story</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Try Features</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">related items (same vendor)</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">paid promotions related item</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">highlights</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">save reel / add to cart</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">collab</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Tag/ Caption</span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"Like/ Comment/ Share"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"follow"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"visit profile"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"put on story"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Try Features"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"related items (same vendor)"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"paid promotions related item"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"highlights"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"save reel / add to cart"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"collab"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Tag/ Caption"}]}]}],"id":"jYHNdfLtVmdk7g4NlE7id","listType":1}],"verticalAlign":"middle","figureId":null,"id":"SpFTqkq90DnHuIo9hC-ao","type":"textbox","width":234.4406280517578,"height":240.625,"angle":0,"groupIds":["DrEGNzWa1Ub_NHSDb0I8-"],"lockedGroupId":"DrEGNzWa1Ub_NHSDb0I8-","seed":27367375,"version":853,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511333762,"zIndex":151},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":470.2968750000001,"y":802.9960937499999,"points":[[0,0],[53,0],[53,0.375],[106,0.375]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","down","right"]},"lastCommittedPoint":null,"startBinding":{"elementId":"Dob7NWsLQRzHx5CTnng0i","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"right"}},"endBinding":{"elementId":"xCPi2u6SCjidos6ePhAMZ","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"left"}},"id":"PN8IYibnDd5V9rRkbW55U","width":106,"height":0.375,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":318905601,"version":3486,"isDeleted":false,"zIndex":152,"modifiedAt":1792511333762},{"x":578.2968750000001,"y":950.0585937499999,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"bjU38U7e8Fki5C77Tvayw","type":"rectangle","width":235.72370793269226,"height":97.5,"angle":0,"groupIds":["BL5HpOkm45UPx069rR3RX"],"lockedGroupId":"BL5HpOkm45UPx069rR3RX","seed":504436257,"version":1753,"isDeleted":false,"zIndex":153,"modifiedAt":1792511408694},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":583.3001321645884,"y":955.0585937499999,"mode":"normal","text":"Security\nvendor review and rating\ncredits\nphoto review","html":"<ul data-slate-node=\"element\" id=\"s8yQi6ad6Dct7-uSSugGh\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Security</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">vendor review and rating</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">credits</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">photo review</span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"Security"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"vendor review and rating"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"credits"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"photo review"}]}]}],"id":"s8yQi6ad6Dct7-uSSugGh","listType":1}],"verticalAlign":"middle","figureId":null,"id":"flUm1PqpWxGV3jooOdBGd","type":"textbox","width":225.71719360351562,"height":87.5,"angle":0,"groupIds":["BL5HpOkm45UPx069rR3RX"],"lockedGroupId":"BL5HpOkm45UPx069rR3RX","seed":12945583,"version":255,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511408694,"zIndex":154},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":464.2968750000001,"y":998.9960937499999,"points":[[0,0],[56,0],[56,-0.1874999999998863],[112,-0.1874999999998863]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","up","right"]},"lastCommittedPoint":null,"startBinding":{"elementId":"L7UMKNEGgncmGbVsNHJHF","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"right"}},"endBinding":{"elementId":"bjU38U7e8Fki5C77Tvayw","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"left"}},"id":"g8qgpsC73WwLTswfitdGl","width":112,"height":0.1874999999998863,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1472960623,"version":1173,"isDeleted":false,"zIndex":155,"modifiedAt":1792511408694},{"x":578.2968750000001,"y":1093.05859375,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"KyHC6xg3s_oFgB2iqDyno","type":"rectangle","width":180.99864783653845,"height":119.375,"angle":0,"groupIds":["ckdUTLEr839A3rAbNAVjF"],"lockedGroupId":"ckdUTLEr839A3rAbNAVjF","seed":1784854031,"version":1780,"isDeleted":false,"zIndex":156,"modifiedAt":1792511410436},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":583.2968750000001,"y":1108.99609375,"mode":"normal","text":"Coupons\n[payment provider name intentionally omitted]\nEdit order\nwishlist/ fav list","html":"<ul data-slate-node=\"element\" id=\"dEbWWyqi48HzzirD2fqxw\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Coupons</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">[payment provider name intentionally omitted]</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Edit order</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">wishlist/ fav list</span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"Coupons"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"[payment provider name intentionally omitted]"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Edit order"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"wishlist/ fav list"}]}]}],"id":"dEbWWyqi48HzzirD2fqxw","listType":1}],"verticalAlign":"middle","figureId":null,"id":"Ryu-YVagM5W5khAJPPaaX","type":"textbox","width":170.99864783653845,"height":87.5,"angle":0,"groupIds":["ckdUTLEr839A3rAbNAVjF"],"lockedGroupId":"ckdUTLEr839A3rAbNAVjF","seed":1227472463,"version":270,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511410436,"zIndex":157},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":463.2968750000001,"y":1152.87109375,"points":[[0,0],[56.5,0],[56.5,-0.125],[113,-0.125]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","up","right"]},"lastCommittedPoint":null,"startBinding":{"elementId":"-ZivJeQNk7y_t9T0Ivpja","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"right"}},"endBinding":{"elementId":"KyHC6xg3s_oFgB2iqDyno","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"left"}},"id":"Uml09oEmGyd4vHljIPEKu","width":113,"height":0.125,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1792456289,"version":1017,"isDeleted":false,"zIndex":158,"modifiedAt":1792511410436},{"x":578.3215416033089,"y":1248.8944000870192,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"FOfEQUJuwkXOFGp_Ka3NQ","type":"rectangle","width":122.20316842887269,"height":141.25,"angle":0,"groupIds":["9EYYamT7GliMHFu2WCvdr"],"lockedGroupId":"9EYYamT7GliMHFu2WCvdr","seed":1874255233,"version":790,"isDeleted":false,"zIndex":159,"modifiedAt":1792511413095},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":583.3215416033089,"y":1253.8944000870192,"mode":"normal","text":"Camera\nscans qr security ( only one keep qr will scan) ","html":"<ul data-slate-node=\"element\" id=\"6HUlH-P4zndW4OjVhh3q2\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Camera</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">scans qr security ( only one keep qr will scan) </span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"Camera"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"scans qr security ( only one keep qr will scan) "}]}]}],"id":"6HUlH-P4zndW4OjVhh3q2","listType":1}],"verticalAlign":"middle","figureId":null,"id":"cJWpuwbw0N2WT4KpKePjC","type":"textbox","width":112.203125,"height":131.25,"angle":0,"groupIds":["9EYYamT7GliMHFu2WCvdr"],"lockedGroupId":"9EYYamT7GliMHFu2WCvdr","seed":1322991439,"version":213,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511413096,"zIndex":160},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":477.3215416033089,"y":1319.6893875435096,"points":[[0,0],[49.5,0],[49.5,-0.16998745649038938],[99,-0.16998745649038938]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","up","right"]},"lastCommittedPoint":null,"startBinding":{"elementId":"RCGeld7XnM7OEtPTlB3pF","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"right"}},"endBinding":{"elementId":"FOfEQUJuwkXOFGp_Ka3NQ","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"left"}},"id":"PKYS2QZROQN5EiJ8jaAPJ","width":99,"height":0.16998745649038938,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":835745551,"version":669,"isDeleted":false,"zIndex":161,"modifiedAt":1792511413096},{"x":578.3614691046688,"y":1437.399668982368,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"hRhpOvNow9IjFWFJxocQ_","type":"rectangle","width":266.96259014423083,"height":108.33233173076928,"angle":0,"groupIds":["NdUt2pTf2k6K7u5qUzdTE"],"lockedGroupId":"NdUt2pTf2k6K7u5qUzdTE","seed":91568271,"version":901,"isDeleted":false,"zIndex":162,"modifiedAt":1792511415769},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":583.3614691046688,"y":1447.8158348477527,"mode":"normal","text":"place the product\nalgo that makes easy for vendors\nwear and ai review on that\nmeasurement selection","html":"<ul data-slate-node=\"element\" id=\"90YmOeYGk8vobGNyiQIBJ\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">place the product</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">algo that makes easy for vendors</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">wear and ai review on that</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">measurement selection</span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"place the product"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"algo that makes easy for vendors"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"wear and ai review on that"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"measurement selection"}]}]}],"id":"90YmOeYGk8vobGNyiQIBJ","listType":1}],"verticalAlign":"middle","figureId":null,"id":"Jb4ng5y-bYz7yk_s5jXLu","type":"textbox","width":256.96259014423083,"height":87.5,"angle":0,"groupIds":["NdUt2pTf2k6K7u5qUzdTE"],"lockedGroupId":"NdUt2pTf2k6K7u5qUzdTE","seed":543479713,"version":471,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511415769,"zIndex":163},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":492.3614691046688,"y":1491.399668982368,"points":[[0,0],[42,0],[42,0.1661658653847553],[84,0.1661658653847553]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","down","right"],"segmentHandleManualPositions":{}},"lastCommittedPoint":null,"startBinding":{"elementId":"xs8HLzP1KyEZk8jdTqq50","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"right"},"portOrientation":"outward"},"endBinding":{"elementId":"hRhpOvNow9IjFWFJxocQ_","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"left"},"portOrientation":"outward"},"id":"rEdkz_BETMGKEm84oGWMB","width":84,"height":0.1661658653847553,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":570661857,"version":2101,"isDeleted":false,"zIndex":164,"modifiedAt":1792511415769},{"x":578.5434525755925,"y":1570.2506087627287,"strokeColor":"#1c1c1c","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"t3q4j5L_k-GK5JNQg3ge5","type":"rectangle","width":219.0703994978353,"height":119.375,"angle":0,"groupIds":["sBsScXejMuxd8K9_frEsO"],"lockedGroupId":"sBsScXejMuxd8K9_frEsO","seed":1929182785,"version":653,"isDeleted":false,"zIndex":165,"modifiedAt":1792511506764},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":583.5434960745101,"y":1575.2506087627287,"mode":"normal","text":"Trendy product\nTrendy Reel\nAuctions/ Bid\nTrendy vendors\nmonthly/ weekly/ daily ","html":"<ul data-slate-node=\"element\" id=\"riNeJ3uG2cytbOEBVVI8l\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Trendy product</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Trendy Reel</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Auctions/ Bid</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Trendy vendors</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">monthly/ weekly/ daily </span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"Trendy product"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Trendy Reel"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Auctions/ Bid"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Trendy vendors"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"monthly/ weekly/ daily "}]}]}],"id":"riNeJ3uG2cytbOEBVVI8l","listType":1}],"verticalAlign":"middle","figureId":null,"id":"-0hBCoF7AYw5UyUOSPEFO","type":"textbox","width":209.0703125,"height":109.375,"angle":0,"groupIds":["sBsScXejMuxd8K9_frEsO"],"lockedGroupId":"sBsScXejMuxd8K9_frEsO","seed":1903239681,"version":537,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511506764,"zIndex":166},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":492.5434525755924,"y":1630.4267636104069,"points":[[0,0],[42.00000000000003,0],[42.00000000000003,-0.4886548476781627],[84.00000000000006,-0.4886548476781627]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","up","right"]},"lastCommittedPoint":null,"startBinding":{"elementId":"0BHM-TytpUUWC9hhmR64I","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"right"}},"endBinding":{"elementId":"t3q4j5L_k-GK5JNQg3ge5","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"left"}},"id":"DcwzlAQwLQuVk3zau-8py","width":84.00000000000006,"height":0.4886548476781627,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":101302863,"version":1947,"isDeleted":false,"zIndex":167,"modifiedAt":1792511506764},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"left","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":106.40762764996998,"y":64.52540285932503,"mode":"normal","text":"Buy/Booking/Rental","html":"<p data-slate-node=\"element\" id=\"KdDsZBS2qS3MJBiIUUDkC\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Buy/Booking/Rental</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Buy/Booking/Rental"}],"id":"KdDsZBS2qS3MJBiIUUDkC"}],"verticalAlign":"middle","figureId":null,"id":"ux7uxoRlAEQ3MEdHZjR7H","type":"textbox","width":140.8093719482422,"height":21.875,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":402592751,"version":57,"isDeleted":false,"hasFixedBounds":false,"modifiedAt":1792511610763,"zIndex":168},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"left","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":90.90762764996998,"y":118.52540285932503,"mode":"normal","text":"Delivery/ Take away","html":"<p data-slate-node=\"element\" id=\"zObvo8KPw5DhOSrPDYWRE\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Delivery/ Take away</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Delivery/ Take away"}],"id":"zObvo8KPw5DhOSrPDYWRE"}],"verticalAlign":"middle","figureId":null,"id":"4raGfA_tHcIfVENpHY65P","type":"textbox","width":140.2296905517578,"height":21.875,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1306117711,"version":98,"isDeleted":false,"hasFixedBounds":false,"modifiedAt":1792511623287,"zIndex":169},{"x":352.57559639997,"y":1741.835949734325,"strokeColor":"#000000","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"HbCqKHNBythdvINqNSYnf","type":"rectangle","width":138,"height":72,"angle":0,"groupIds":["i6DWQjeWVAh7mk4Z2xOMF"],"lockedGroupId":"i6DWQjeWVAh7mk4Z2xOMF","seed":1738700257,"version":69,"isDeleted":false,"zIndex":170,"modifiedAt":1792511661689},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":357.57559639997,"y":1766.898449734325,"mode":"normal","text":"Order Tracking","html":"<p data-slate-node=\"element\" id=\"93kLrkoYwY-xCMEOsZxu1\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Order Tracking</span></span></span></p>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"paragraph","children":[{"text":"Order Tracking"}],"id":"93kLrkoYwY-xCMEOsZxu1"}],"verticalAlign":"middle","figureId":null,"id":"avTgQaPswsRW9aqNSzH_Z","type":"textbox","width":127.99687957763672,"height":21.875,"angle":0,"groupIds":["i6DWQjeWVAh7mk4Z2xOMF"],"lockedGroupId":"i6DWQjeWVAh7mk4Z2xOMF","seed":1606985423,"version":68,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511660239,"zIndex":171},{"type":"arrow","x":45.296875000000114,"y":102.12109374999989,"strokeColor":"#000000","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"elbow","startArrowhead":null,"endArrowhead":"arrow","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","down","right"],"segmentHandleManualPositions":{"1":[222.2353515625,null]}},"points":[[0,0],[222.2353515625,0],[222.2353515625,1675.714855984325],[305.27872139996987,1675.714855984325]],"lastCommittedPoint":[307.27872139996987,1662.714855984325],"startBinding":{"elementId":"Ph9LZrH2p3ZrPdQpF5C0U","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"right"},"portOrientation":"inwardOrOutward"},"endBinding":{"elementId":"HbCqKHNBythdvINqNSYnf","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"fixed.CardinalDirection","direction":"left"},"portOrientation":"inwardOrOutward"},"id":"lpEaIWX26kxhqryrFFNoy","width":305.27872139996987,"height":1675.714855984325,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1277187457,"version":1077,"isDeleted":false,"modifiedAt":1792511660239,"zIndex":172},{"x":590.57559639997,"y":1739.835949734325,"strokeColor":"#000000","backgroundColor":"transparent","colorMode":0,"fillStyle":"solid","elementStyle":0,"strokeWidth":1,"strokeStyle":"solid","roughness":0,"opacity":100,"strokeSharpness":"round","id":"HONe2Rx1OZqu0ntl-nF5S","type":"rectangle","width":138,"height":75.625,"angle":0,"groupIds":["84OUFm_O3pfCqsMxta_Cu"],"lockedGroupId":"84OUFm_O3pfCqsMxta_Cu","seed":651920751,"version":110,"isDeleted":false,"zIndex":173,"modifiedAt":1792511679506},{"strokeStyle":"solid","scale":0.875,"fontSize":20,"textAlign":"center","fillStyle":"solid","strokeColor":"#1c1c1c","fontFamily":2,"strokeWidth":1,"strokeSharpness":"round","x":595.57559639997,"y":1744.835949734325,"mode":"normal","text":"Tracking\nmaps\nLive updates","html":"<ul data-slate-node=\"element\" id=\"fOLcqx9n9AzIt_SfV2HTj\"><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Tracking</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">maps</span></span></span></div></li><li data-slate-node=\"element\"><div data-slate-node=\"element\"><span data-slate-node=\"text\"><span data-slate-leaf=\"true\"><span data-slate-string=\"true\">Live updates</span></span></span></div></li></ul>","opacity":100,"backgroundColor":"transparent","roughness":0,"slate":[{"type":"list","children":[{"type":"list-item","children":[{"type":"div","children":[{"text":"Tracking"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"maps"}]}]},{"type":"list-item","children":[{"type":"div","children":[{"text":"Live updates"}]}]}],"id":"fOLcqx9n9AzIt_SfV2HTj","listType":1}],"verticalAlign":"middle","figureId":null,"id":"ci5KyyBNW1NQxkB4pDegU","type":"textbox","width":127.99687957763672,"height":65.625,"angle":0,"groupIds":["84OUFm_O3pfCqsMxta_Cu"],"lockedGroupId":"84OUFm_O3pfCqsMxta_Cu","seed":564766671,"version":44,"isDeleted":false,"hasFixedBounds":true,"modifiedAt":1792511679507,"zIndex":174},{"type":"arrow","startArrowhead":null,"endArrowhead":"arrow","x":492.57559639997,"y":1777.835949734325,"points":[[0,0],[48,0],[48,-0.1875],[96,-0.1875]],"fillStyle":"solid","strokeWidth":1,"roughness":1,"opacity":100,"strokeStyle":"solid","strokeSharpness":"elbow","backgroundColor":"#000","strokeColor":"#000000","cardinalElbowData":{"isEnabled":true,"preferredSegmentDirections":["right","up","right"]},"lastCommittedPoint":null,"startBinding":{"elementId":"HbCqKHNBythdvINqNSYnf","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"right"}},"endBinding":{"elementId":"HONe2Rx1OZqu0ntl-nF5S","bindingType":"portOrCenter","portLocationOptions":{"portLocation":"varying.CardinalDirection","preferredDirection":"left"}},"id":"Ts-8GOpHgVLncYH4AOSGA","width":96,"height":0.1875,"angle":0,"groupIds":[],"lockedGroupId":null,"seed":1788677377,"version":123,"isDeleted":false,"zIndex":175,"modifiedAt":1792511679507}]}
```


---

# End of master handoff

**For the next chat:** Read the main handoff first, then search the appendices for detailed source decisions. Ask only for missing repository files/logs or one material unresolved founder decision. Do not re-ask confirmed facts.
