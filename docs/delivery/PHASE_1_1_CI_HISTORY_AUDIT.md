# WYNKIE — Phase 1.1 GitHub Actions Failure History & Stabilization Audit

**Audit Date:** 2026-12-13  
**Repository:** `Ritesh9115/OneKeep`  
**Branch:** `fix/delivery-phase-1-1-security-stabilization`  
**Workflow File:** `.github/workflows/ci.yml` (`ONE KEEP CI — Platform Verification & Security Quality Gates`)

---

## 1. Access & Verification Constraints (Honesty Disclosure)

Inspection of external private GitHub Actions run logs was **blocked** in this execution environment:
- `gh` CLI is not installed (`gh: not found`).
- `Ritesh9115/OneKeep` is a private repository (`404` returned on unauthenticated GitHub REST API requests).
- Local Chrome remote debugging was inactive (`Could not find DevToolsActivePort for chrome at /Users/riteshsharma/Library/Application Support/Google/Chrome/DevToolsActivePort`).

Per engineering verification rules, external run logs that could not be fetched with authentication are **not** fabricated below and are classified honestly as `UNVERIFIABLE (AUTH BLOCKED)` unless root-caused directly in local repository code/tests/commit history.

---

## 2. Classification of Historical & Current CI Runs

| Run Group | Branch / Reference | Audit Status | Local Code / Git History Evidence & Disposition |
|---|---|---|---|
| **#133** | `fix/delivery-phase-1-1-security-stabilization` (`21206ac`) | **ROOT CAUSE CONFIRMED & FIXED** | `backend-verify` (Node 24/26) and `apps-verify` (Node 24/26) passed, while `postgres-integration` (`Run ID: 49139427231`) passed migrations/extensions and was **cancelled at `timeout-minutes: 10`** during the integration test step. Root cause inspection established: (1) `phase1-1-delivery-postgres.integration.test.js` imported `DeliveryService.js`, which initialized `redisManager` (`backend/src/infrastructure/cache/redis.client.js`) and opened an unmanaged `ioredis` TCP socket to CI `redis://localhost:6379` at `require()` time without calling `redisManager.disconnect()` in `finally` — keeping the Node event loop open after `test(...)` completion until the 10-minute job timeout cancelled the job (`node --test --test-timeout=30000` only bounds the test callback, not process exit); (2) `DeliveryTaskRepository.js` (lines 89/91, 124/126, 152/154, 179, 203, 462/464) and `ShipmentRepository.js` (lines 87/89) selected nonexistent `User.fullName` and `User.role` columns (`User` has `displayName` and `platformRoles`); (3) `phase1-1` asserted an outdated error regex (`/does not hold an authorized delivery partner role/` vs `partnerEligibility.js`'s `'does not have rider role'`). All three plus defensive `phase6c` `TEST_DATABASE_URL` scoping and CI step progress/timeouts (`timeout 120s`, `--test-reporter=spec`) are now fixed. |
| **#132, #131** | `fix/delivery-phase-1-1-security-stabilization` (`62d6b72`, `a107b5c`) | **CONFIRMED & FIXED LOCALLY** | Direct inspection of `backend/prisma/schema.prisma` (`model User`) + `backend/tests/phase1-1-delivery-postgres.integration.test.js:80-82` proved a **guaranteed fatal `PrismaClientValidationError` (`Unknown argument role`)** when executed against real Prisma Client & disposable PostgreSQL: physical `users` table has **no `role` column** (roles live in `user_platform_roles` -> `platform_roles`). Additionally, `partnerEligibility.js` previously inspected only `dbUser.role`, and `phase1-1-delivery-postgres.integration.test.js` passed `verifiedByUserId: ids.admin` to `DeliveryService.verifyDeliveryOtp` after Phase 1.1 restricted OTP/POD/completion to assigned partner roles. **All three issues are now fixed in code and test fixtures.** |
| **#91 – #81** | Earlier `feature/*` / `fix/*` / `main` delivery, showcase & admin/POS fixes | **UNVERIFIABLE (AUTH BLOCKED)** | Private CI logs inaccessible here. Local commit history shows prior fixes along `main` addressing real-DB Prisma schema mismatches and constraints (`9d37de2` POS constraints, `1e9ffcf` removed nonexistent `CatalogProduct.hsnCode/taxRate`, `33c5189`/`f9ddaf3` Prisma field alignment, `f759a2e` portal/test fixes). |
| **#79 – #69** | Earlier Admin Phase 1–4 / showcase iterations | **UNVERIFIABLE (AUTH BLOCKED)** | Private CI logs inaccessible here. Current `.github/workflows/ci.yml` executes across Node `[26, 24]`, requires non-empty `RUN_POSTGRES_INTEGRATION=true` + `TEST_DATABASE_URL`, and enforces zero skipped PG tests (`grep -q "# SKIP"` guard). |
| **#75 – #1** | Historical Phase 6A / 6B / 6C / earlier runs | **UNVERIFIABLE (AUTH BLOCKED)** | Private CI logs inaccessible here. Historical commit history shows prior remediations for CI PG extension setup (`postgis` + `vector` via `timescale/timescaledb-ha:pg16.16-ts2.32.2-all`), `backend/scripts/bootstrap-fresh-database.js`, and migration deployment. |

---

## 3. Shared CI & Schema-Alignment Defects Fixed in This Pass

1. **Real PostgreSQL Schema Mismatch (`User.role` vs `UserPlatformRole`):**
   - `backend/src/modules/delivery/partnerEligibility.js` now resolves partner roles across `UserPlatformRole` -> `PlatformRole.roleCode` in real PostgreSQL (while retaining `dbUser.role` / `user.role` support for mock harnesses).
   - `backend/tests/phase1-1-delivery-postgres.integration.test.js` now seeds `User` without nonexistent `role`, upserts `PlatformRole` (`DELIVERY_PARTNER`, `CORE_ADMIN`), and creates `UserPlatformRole` rows.
2. **Phase 1.1 Partner-Only Handover Alignment in PG Integration Suite:**
   - Updated `phase1-1-delivery-postgres.integration.test.js` to assert that `CORE_ADMIN` (`ids.admin`) and unassigned partners (`ids.rider` without Phase 2 `DeliveryPartnerProfile`) fail closed (`403`) on `verifyDeliveryOtp` / `completeTaskDelivery`, tests concurrent single-use `DeliveryTaskRepository.verifyOtp` against real PG, and tests `PaymentRepository.recordSuborderPaymentSuccess` separation against real PG + real `DoorstepPodQr`.
3. **`.github/workflows/ci.yml` & Event-Loop Teardown Hardening:**
   - Added least-privilege `permissions: { contents: read }`.
   - Scoped `concurrency` by `${{ github.workflow }}-${{ github.event_name }}-${{ github.ref }}`.
   - Deferred `redis.client.js` background auto-connect when `NODE_ENV === 'test'` and ensured `redisManager.disconnect()` + record cleanup run in `finally` across integration suites (`phase6a`, `phase6c`, `phase1-1`).
   - Added explicit PostgreSQL server version logging, `onekeep_app` `rolsuper = false` & `rolbypassrls = false` verification, strict `npx prisma migrate status` after `migrate deploy`, stage progress banners, `--test-reporter=spec`, and `timeout 120s` per integration test command.

---

## 4. Remaining External Verification Gate

Push the remediation commit on `fix/delivery-phase-1-1-security-stabilization` and inspect GitHub Actions run logs (once authenticated via `gh auth login` or browser session on `https://github.com/Ritesh9115/OneKeep/actions`) for:
- `backend-verify` (Node 24 & Node 26)
- `postgres-integration` (`prisma migrate deploy` + strict `prisma migrate status` + `phase6a`, `phase6c`, `phase1-1` PG suites + `test:search-eval`)
- `apps-verify` (Node 24 & Node 26 for `shop`, `vendor`, `admin`, `delivery`, `marketing`)
