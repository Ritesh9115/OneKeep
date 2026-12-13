# WYNKIE Smart Delivery — Production Readiness Audit Report

**Branch:** `feat/delivery-production-readiness-hardening`  
**Base Verified Commit:** `357930d6d3b05fb7f8585a0e629092e45e0bc731` (GitHub Actions Run #146)

---

## 1. Findings, Severity & Exact Fixes

| # | Severity | Finding | Exact Fix Implemented |
|---|---|---|---|
| 1 | **CRITICAL** | `RedisClientManager` exposed `isReady` as a boolean property and lacked `get`/`set`/`del`, while `DeliveryService`, `SmartDispatchService`, and `AdminDeliveryControlRepository` called `isReady()` as a function and silently returned `accepted: true` / `isOnline: true` when Redis was offline. | Unified on `isAvailable()` + facade `get()`, `set()`, `del()` in `backend/src/infrastructure/cache/redis.client.js`; refactored all delivery services/repositories to call `isAvailable()`; throw `503 SERVICE_UNAVAILABLE` on `updateRiderAvailability(isOnline: true)` and `updateRiderLocation()` when Redis is unavailable; updated `phase4a-delivery-live-tracking-postgres.integration.test.js` to test the real `RedisClientManager` (including disconnect/reconnect & stale GPS). |
| 2 | **HIGH** | `rediss://` connections used `rejectUnauthorized: false`, disabling TLS certificate verification. | Updated `RedisClientManager._buildTlsOptions()` to enforce `rejectUnauthorized: true` for `rediss://` and support optional `REDIS_TLS_CA_CERT` PEM bundles, while preserving `redis://` for local development. |
| 3 | **HIGH** | `DELIVERY_SOS_ALERT` outbox events swallowed insertion errors (`.catch(() => null)`), were absent from `notificationEvents.js`, and did not resolve authorized responders. | Added `DELIVERY_SOS_ALERT` to `CRITICAL_EVENT_TYPES` and `EVENT_REGISTRY`; removed `.catch(() => null)` so incident + outbox are atomic; resolved active geo-scoped responders via `EmployeeAssignment` (`CORE_ADMIN`, `REGIONAL_ADMIN`, `DISTRICT_ADMIN`, `CUSTOMER_CARE_SUPERVISOR`); updated `OutboxWorker` to dispatch notifications to resolved responders (failing into retry if 0 responders exist); updated `PartnerSafetyPanel.jsx` with consent-based foreground GPS capture and honest responder status (explicitly noting no automated phone/SMS/112 call). |
| 4 | **HIGH** | Support tickets lacked reporter ownership checks for `deliveryTaskId`/`batchId`, lacked `REGIONAL_ADMIN` & unscoped `DISTRICT_ADMIN` fail-closed checks, and had no Admin inbox endpoints/UI. | Added `_assertTaskAndBatchOwnership`, `_buildStaffGeoWhere`, strict `REGIONAL_ADMIN`/`DISTRICT_ADMIN`/`CUSTOMER_CARE_*` scope enforcement, and `listTicketsForStaff` in `DeliverySafetyRepository.js`; mounted `/admin/intelligence/delivery/support/tickets*` routes and rendered the **Delivery Support Ticket Inbox** in `admin/src/pages/DeliveryOperationsPage.jsx`. |
| 5 | **MEDIUM** | `.env.example` documented `DELIVERY_OSRM_BASE_URL` while backend read `OSRM_BASE_URL`; `backend/.env.production.example` lacked OSRM, `DELIVERY_OTP_SECRET`, `partner.wynkie.in`, and `REDIS_TLS_CA_CERT`. | Standardized on `OSRM_BASE_URL` across `.env.example`, `backend/.env.production.example`, `smartDispatchConfig.js`, and `osrm.adapter.js`; blocked `project-osrm.org` demo server and non-TLS `redis://` in `NODE_ENV=production` (`env.js` & `osrm.adapter.js`). |
| 6 | **MEDIUM** | Repeated customer tracking polls triggered redundant OSRM route calls; Partner UI did not separate device GPS status from backend sync status. | Added 30s per-task Redis ETA cache (`delivery:task:eta:${taskId}`) + explicit `etaComputedAt` in `DeliveryService.getPublicTracking` and `LiveTrackingPanel.jsx`; separated `gpsStatus` vs `syncStatus` in `RouteMapPanel.jsx`. |
| 7 | **LOW** | Earnings & payout operational safeguards verification. | Verified `PartnerEarningsRepository` requires approved `DeliveryEarningPolicy`, `DELIVERED` + `isOtpVerified` + `PAID`, immutable ledger triggers, bank KYC, and keeps `CASHFREE_PAYOUTS_CONTRACT_ENABLED=false`. |

---

## 2. Remaining External Dependencies (Pre-Production Checklist)
- **Self-Hosted OSRM Instance (`OSRM_BASE_URL`):** Must be provisioned with the regional OSM extract matching `OSRM_ROUTING_PROFILE=driving` before enabling Smart Dispatch or live road ETAs in production.
- **Production TLS Redis (`REDIS_URL` = `rediss://...`):** Must be provisioned (e.g., Upstash or ElastiCache with valid TLS cert; set `REDIS_TLS_CA_CERT` only if using a custom/private CA).
- **Commercial Map Basemap Tiles (`DELIVERY_MAP_TILE_URL`, `DELIVERY_MAP_ATTRIBUTION`):** Intentionally unconfigured until an approved commercial tile provider is provisioned.
- **Cashfree Live Payouts (`CASHFREE_PAYOUTS_CONTRACT_ENABLED=false`):** Remains disabled; requires separate production onboarding and explicit approval.
- **Approved `DeliveryEarningPolicy` & Active Geo-Scoped Responders:** At least one approved `DeliveryEarningPolicy` and active `Employee` + `EmployeeAssignment` responders (`CORE_ADMIN` / `DISTRICT_ADMIN` / `REGIONAL_ADMIN` / `CUSTOMER_CARE_SUPERVISOR`) must exist in production.
- **Real-Device Foreground GPS Checklist:**
  - Verify browser/PWA foreground GPS permission grant, denial (`DENIED`), timeout (`STALE`), and offline (`OFFLINE`) transitions on iOS Safari & Android Chrome.
  - Verify `Server Synced` vs `Server Sync Failed` status when network/Redis is interrupted.
  - Verify `OSRM_BASE_URL` latency and `delivery:task:eta:${taskId}` 30s caching under live customer polling.

---

## 3. GO / NO-GO Decision
- **Code & CI Readiness:** **GO** for staging/disposable CI verification (all security, Redis contract, TLS, SOS outbox, support geo-scope, and OSRM guards implemented and tested).
- **Production Live Traffic Launch:** **NO-GO until external infrastructure prerequisites are provisioned** (`OSRM_BASE_URL` self-hosted server, production `rediss://` URL, `DELIVERY_OTP_SECRET`, active geo-scoped responder `EmployeeAssignment` records, and approved `DeliveryEarningPolicy`).
