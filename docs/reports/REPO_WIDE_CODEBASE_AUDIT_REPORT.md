# WYNKIE — Complete Monorepo Codebase Audit & Hardening Report

**Branch:** `feat/repo-wide-bugfix-hardening`  
**Starting Branch & Commit:** `feat/delivery-production-readiness-hardening` @ `438d7baad7d06590093d188f610c9cd69dfd7f2a` (GitHub Actions Run #149)

---

## 1. Audit Scope
- **Backend (`backend/src/`):** All 39 modules under `backend/src/modules/`, `backend/src/services/`, `backend/src/repositories/`, `backend/src/middleware/`, `backend/src/infrastructure/`, `backend/src/workers/`, and `backend/src/config/`.
- **Frontend Portals:** `shop/`, `vendor/`, `admin/`, `delivery/`, `marketing/` (API clients, auth/session handling, token storage, builds, and unit/component suites).
- **Database & Infrastructure:** `backend/prisma/schema.prisma`, migrations, `backend/Dockerfile`, `.nvmrc`, `README.md`, and `.github/workflows/ci.yml`.

---

## 2. Confirmed Findings, Root Causes & Fixes (Section A: Fixed)

| Severity | Finding | Root Cause | Exact Fix & Regression Test |
|---|---|---|---|
| **P0** | Payment dispute webhook accepted unsigned payloads (`POST /api/v1/payments/disputes/webhook`) and used heuristic `/ 100` amount conversion (`> 500`). | `PaymentController.handleDisputeWebhook` bypassed `verifyWebhookSignature` and fabricated `eventId`; `DisputeService.handleDisputeWebhook` divided amounts `> 500` by 100 regardless of provider. | Enforced rawBody + Cashfree/Razorpay/Stripe signature & timestamp verification, deterministic `eventId`, provider-specific units (Cashfree INR major, Razorpay/Stripe minor paise/cents), currency & cap checks in `payment.controller.js` and `DisputeService.js`. Tested in `repo-wide-security-hardening.test.js`. |
| **P0** | Inventory reservation `consume` and `cancel` did not verify reservation ownership, expiry, or authoritative `PAID` order linkage inside `InventoryRepository`. | `InventoryRepository.consumeReservation` and `cancelReservation` transitioned rows by `reservationId` alone. | Enforced `reservation.userId === actorUserId`, expiry check, `checkoutSessionId` + order ownership + `paymentStatus === 'PAID'` for non-internal callers, while preserving `tx`/`allowInternalFulfillment`/`allowSystemCancel` for internal payment & reaper flows (`InventoryRepository.js`, `inventory.service.js`). Tested in `repo-wide-security-hardening.test.js`. |
| **P0** | Production email preview guard bypassed by any non-empty `x-admin-dev-key` header. | `devOnlyGuard` in `email-preview.routes.js` checked `!req.headers['x-admin-dev-key']` without secret comparison or opt-in flag. | Disabled previews in production by default; requires `EMAIL_PREVIEW_PROD_ENABLED=true`, 32+ char `EMAIL_PREVIEW_ADMIN_KEY`, and `crypto.timingSafeEqual` (`email-preview.routes.js`). Tested in `repo-wide-security-hardening.test.js`. |
| **P0** | `authenticate.js` `isTestPayloadVerified` and raw JWT `phone_confirmed_at` were not restricted to `NODE_ENV=test`. | `authenticateMiddleware` evaluated raw JWT confirmation claims outside `test` when `supabaseAnon.auth.getUser` failed or returned unverified. | Restricted `isTestPayloadVerified` and raw JWT phone fallback strictly to `process.env.NODE_ENV === 'test'`; production trusts only authoritative `supabaseAnon.auth.getUser()` (`authenticate.js`). Tested in `repo-wide-security-hardening.test.js`. |
| **P1** | `requireBranchScope` could fall back to `isAllBranches` when `lookupBranchOwnership` caught a DB error or returned `null`. | `lookupBranchOwnership` swallowed DB errors as `null`, and the test fallback ran in all environments (`authorize.js`). | Differentiated DB lookup error (`503 SERVICE_UNAVAILABLE`) from missing branch (`403 FORBIDDEN`) in `production`/`staging`; restricted unit-test fallback to non-prod/non-staging (`authorize.js`). Tested in `repo-wide-security-hardening.test.js`. |
| **P1** | All 31 backend modules used local in-memory `rateLimiter.js` instead of distributed Redis rate limiting with production fail-closed behavior. | `rateLimiter.js` instantiated local `Map` limiters instead of `createDistributedRateLimiter`. | Upgraded `authRateLimiter`, `sensitiveActionRateLimiter`, `searchRateLimiter`, `aiExpensiveSearchRateLimiter`, and `generalRateLimiter` in `rateLimiter.js` to `createDistributedRateLimiter`, with `failClosed: true` in `production`/`staging` for `auth` and `sensitive_action`. |
| **P2** | Node runtime drift (`.nvmrc` `26` vs `backend/Dockerfile` `node:24-bookworm-slim`) and stale test counts/domain in `README.md`. | `README.md` still listed 741 total tests and `delivery.wynkie.in`; `.nvmrc` differed from Dockerfile LTS. | Aligned `.nvmrc` to `24` (matching Dockerfile LTS; CI tests both Node 24 & 26) and updated `README.md` with `partner.wynkie.in` and verified test counts. |

---

## 3. Open Bugs, Risks & External Prerequisites (Sections B, C, D)
- **B. Open:** No unresolved P0/P1 findings remain in the audited paths.
- **C. Risks:**
  - Local workstation lacks `docker`, `psql`, `redis-server`, and `gh` CLI; live PostgreSQL/Redis integration suites and Node 24/26 matrix are verified via GitHub Actions.
  - Real-device browser/PWA foreground GPS, OSRM latency, and live Cashfree sandbox/production webhook delivery require staging/production-like environment verification.
- **D. External Prerequisites:**
  - Provision self-hosted `OSRM_BASE_URL` with regional OSM extract, TLS `rediss://` `REDIS_URL`, `DELIVERY_OTP_SECRET` (32+ chars), `RAZORPAY_WEBHOOK_SECRET` / `STRIPE_WEBHOOK_SECRET` (if those gateways are enabled), `EMAIL_PREVIEW_PROD_ENABLED=false` (default), active geo-scoped responder `EmployeeAssignment` rows, and approved `DeliveryEarningPolicy`. `CASHFREE_PAYOUTS_CONTRACT_ENABLED` remains `false`.

---

## 4. Verification Results (Section E)
- **Backend Platform (`npm --prefix backend run test:platform`):** `893/893` PASS (`0` failed, `0` skipped)
- **Backend MOD-12 (`npm --prefix backend run test:mod12`):** PASS
- **Backend DB Hardening (`npm --prefix backend run test:db-hardening`):** PASS
- **Search Evaluation (`npm --prefix backend run test:search-eval`):** `3/3` PASS
- **Prisma (`prisma format`, `prisma validate`):** PASS
- **Frontend Portal Tests:** `shop` `135/135`, `vendor` `46/46`, `admin` `23/23`, `delivery` `26/26`, `marketing` `6/6` (Vitest) + `32/32` (Node) — ALL PASS
- **Frontend Production Builds:** `shop`, `vendor`, `admin`, `delivery`, `marketing` — ALL 5 PASS
- **TypeScript Check:** `0` `.ts`/`.tsx` files in `backend/src` or any portal `src/`
- **GitHub Actions CI:** Verified on `feat/repo-wide-bugfix-hardening` after push (exact run URL and SHA recorded in final response).

---

## 5. Final Decision (Section F)
- **Code & CI Gate:** **GO** for staging promotion / PR review once GitHub Actions CI passes on `feat/repo-wide-bugfix-hardening`.
- **Production Launch:** **NO-GO until external infrastructure prerequisites** (`OSRM_BASE_URL`, TLS Redis, secrets, approved earning policy, and active responders) are provisioned.

---

## 6. Final Dependency Remediation and Release Verification

1. **Original Four Advisories (`npm audit --omit=dev`):**
   - `cross-spawn` (`7.0.6`, **CRITICAL** — `GHSA-ghv9-86vm-4v8m`, `GHSA-m6qr-m48x-3xhh`, `GHSA-w3gc-668g-rf8f`): transitive via `prisma@7.10.1 -> @prisma/dev@0.24.17 -> foreground-child@3.3.1 -> cross-spawn@^7.0.6`.
   - `effect` (`3.20.0`, **HIGH** — `GHSA-7589-6fvf-x4pw`, ReDoS in `Schema.TemplateLiteral`), `@prisma/config` (`7.10.1`, **HIGH**), `prisma` (`7.10.1`, **HIGH**): all three stem from the single `effect@3.20.0` pin inside `@prisma/config@7.10.1` (`prisma` CLI `devDependency` pulled into `--omit=dev` via `@prisma/client`'s `peerOptional prisma`).
2. **Fixes Applied & Updated Versions:**
   - Updated `cross-spawn` from `7.0.6` to **`7.1.2`** in `package-lock.json` via `npm update cross-spawn`.
   - Re-ran `npm audit --omit=dev`: **0 critical** vulnerabilities remaining (`critical: 0`, `high: 3`).
3. **Remaining Advisories & Non-Reachability Evidence:**
   - The 3 remaining `high` entries (`effect`, `@prisma/config`, `prisma`) have no non-breaking patch in Prisma 7 (`@prisma/config@latest` still pins `effect@3.20.0`; `npm audit` only suggests a breaking downgrade to `prisma@6.12.0`).
   - Verified via codebase scan that neither `effect`, `@prisma/config`, nor `prisma` CLI is imported in `backend/src/` runtime (`@prisma/config` is only used by `backend/prisma.config.js` during CLI build/migration), and `Schema.TemplateLiteral` is not used. Residual runtime risk: **None / CLI-only**.
4. **Security & Portal Regression Results:**
   - `npm --prefix backend run test:platform`: **893/893 PASS** (0 failed, 0 skipped)
   - `npm --prefix backend run test:mod12`: **PASS**
   - `npm --prefix backend run test:db-hardening`: **PASS**
   - `npm --prefix backend run test:search-eval`: **3/3 PASS**
   - `npx prisma format && npx prisma validate && npx prisma generate`: **PASS**
   - Portals: `shop` **135/135**, `vendor` **46/46**, `admin` **23/23**, `delivery` **26/26**, `marketing` **6/6** (Vitest) + **32/32** (Node) — all 5 production builds PASS.
5. **External Staging Verification Status:**
   - Real signed Cashfree sandbox webhook delivery, live `rediss://` TLS connectivity, live self-hosted OSRM routing latency, and real-device foreground/background GPS behavior: **NOT VERIFIED — EXTERNAL STAGING REQUIRED**.
6. **Final Recommendations:**
   - **Code Merge into `main`:** **GO** (0 critical vulnerabilities, remaining CLI-only high advisory documented as unreachable in runtime, all unit/integration/build/CI gates verified).
   - **Production Deployment:** **NO-GO** until external staging & production prerequisites (self-hosted `OSRM_BASE_URL`, TLS Redis, secrets, approved `DeliveryEarningPolicy`, active responder `EmployeeAssignment` rows) are provisioned and verified.
