# WYNKIE Smart Delivery — Phase 1 Environment Audit & Preparation Report

**Audit Date:** 2026-12-13  
**Scope:** Root monorepo, `backend/`, `delivery/`, `shop/`, `vendor/`, `admin/`, `marketing/`

> **Security Attestation:** Zero secret values, tokens, keys, or connection strings are printed in this report. All local `.env*` secret files were verified Git-ignored prior to modification.

---

## 1. Configuration Loading Architecture

- **Backend (`backend/src/config/env.js`)**: Uses `dotenv.config({ path: envPath })` resolving in order: `${cwd}/.env` -> `backend/.env` -> `<monorepo-root>/.env`. Production deploys (`render.yaml`) inject env vars directly into container `process.env`.
- **Frontend Workspaces (`delivery/`, `shop/`, `vendor/`, `admin/`, `marketing/`)**: Pure Vite (`import.meta.env.VITE_*`). In local development, Vite's `server.proxy` forwards `/api -> http://localhost:4000` (`delivery` runs on port `3004`, `vendor` `3002`, `admin` `3003`). In production on Vercel, `vercel.json` rewrites `/api/:path* -> https://api.wynkie.in/api/:path*`. Separate workspace `.env` files are **not** required unless overriding `VITE_*` public settings locally (only `shop/.env.local` exists locally).

---

## 2. Environment File Inventory & Git-Ignore Verification

| File Path | Git Status | Consumed By | Existing Shared Keys Verified (`<SET>`) |
|---|---|---|---|
| `.env` | Git-ignored (`.gitignore:11 **/.env`) | Root / `backend/` dev | `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `SESSION_COOKIE_SECRET`, `REDIS_URL`, `CLOUDINARY_*`, `RESEND_*`, `SEND_EMAIL_HOOK_SECRET`, `CASHFREE_ENV`, `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_API_VERSION`, `CASHFREE_EASY_SPLIT_ENABLED`, `CASHFREE_DIGITAL_POD_QR_ENABLED`, `INTERNAL_SYSTEM_KEY`, `OUTBOX_WORKER_SECRET`, `CORS_ALLOWED_ORIGINS`, `GEMINI_*`, `OPENAI_*` |
| `backend/.env` | Git-ignored (`.gitignore:11 **/.env`) | `backend/` CLI, Prisma, workers, tests | Same complete shared backend set as `.env` above |
| `.env.example` | Tracked template | Monorepo template | Updated in Phase 1 |
| `backend/.env.example` | Tracked template | Backend template | Updated in Phase 1 |
| `backend/.env.staging.example` | Tracked template | Staging reference | Untouched (reviewed; notes staging Cashfree/Redis/CORS guards) |
| `backend/.env.production.example` | Tracked template | Render production reference | Untouched (reviewed; note `CORS_ALLOWED_ORIGINS` still lists `delivery.wynkie.in`) |
| `shop/.env.example` & `shop/.env.local` | Template / Git-ignored | `shop/` Vite | `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` |

---

## 3. Newly Added Variables (Placeholders Only — No Existing Values Modified)

Appended under `# WYNKIE DELIVERY CONFIGURATION` to **`.env.example`**, **`backend/.env.example`**, **`.env`** (Git-ignored), and **`backend/.env`** (Git-ignored):

| Variable Name | Default / Value Set | Secret? | Consuming Component | Action Needed |
|---|---|---|---|---|
| `CASHFREE_PAYOUTS_CONTRACT_ENABLED` | `"false"` (example) / `false` (local) | Non-secret flag | `backend/src/services/SettlementService.js:242` | Keep `false` until Cashfree Payouts merchant contract is active for Phase 4 partner settlements. |
| `DELIVERY_OTP_SECRET` | *(empty placeholder)* | **YES (Secret)** | `backend/src/services/DeliveryService.js:41` | **Must be filled manually** with a strong 32+ char / 64-hex secret for local & production HMAC-SHA256 delivery OTP hashing (replaces insecure default fallback). |
| `DELIVERY_PORTAL_URL` | *(empty placeholder)* | Non-secret | `backend/src/modules/auth/auth.service.js`, `auth.controller.js` | **Fill manually** (`http://localhost:3004` locally, `https://partner.wynkie.in` in production once DNS/Vercel is ready). |
| `DELIVERY_MAP_TILE_URL` | *(empty placeholder)* | Non-secret | Future `delivery/` & `shop/` Leaflet maps (Phases 3–4) | **Fill manually** when Leaflet tile provider URL is chosen (avoid uncapped OSM community servers in production). |
| `DELIVERY_MAP_ATTRIBUTION` | *(empty placeholder)* | Non-secret | Future Leaflet map attribution string | **Fill manually** with matching tile provider attribution. |
| `DELIVERY_ROUTING_PROVIDER` | `osrm` | Non-secret | Future Phase 3/4 routing client | Pre-set to `osrm` per architecture plan. |
| `DELIVERY_OSRM_BASE_URL` | *(empty placeholder)* | Non-secret | Future Phase 3/4 backend/OSRM router | **Fill manually** when self-hosted OSRM instance URL is provisioned. |

---

## 4. Variables Intentionally NOT Added (Per Audit Rules)

- **Mapping/API Key Bloat Avoided:** `GOOGLE_MAPS_API_KEY`, `MAPBOX_TOKEN`, `UBER_H3_API_KEY`, `ORTOOLS_API_KEY` — **not required** (Leaflet, H3, OSRM, OR-Tools do not require paid third-party SDK keys).
- **Duplicate Storage / Auth / Cashfree Keys Avoided:** Existing `SUPABASE_*`, `CLOUDINARY_*`, `RESEND_*`, `REDIS_*`, `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV`, `CASHFREE_API_VERSION`, `CASHFREE_EASY_SPLIT_ENABLED`, `CASHFREE_DIGITAL_POD_QR_ENABLED` are already present and reused directly.
- **Database-Backed Ops Config Avoided:** Batch max parcel count, 3-hour max hold window, weight/volume caps, base payout per km, and SLA thresholds belong in Admin database configuration tables (`PlatformConfigPolicy` / future delivery rules tables), **not** `.env` files.
- **Unimplemented 3PL Credentials (`SHADOWFAX_*`, `DUNZO_*`, `SHIPROCKET_*`)**: Left out of active `.env` because current adapters in `backend/src/infrastructure/logistics/` are simulated stubs and Phase 2–4 focuses on WYNKIE's first-party Smart Delivery Network.

---

## 5. Keys Requiring Manual Configuration Before Production Rollout

1. **`DELIVERY_OTP_SECRET`**: Generate unique cryptographically random secret in Render production env and local `.env` / `backend/.env`.
2. **`DELIVERY_PORTAL_URL` & `CORS_ALLOWED_ORIGINS`**: Set `DELIVERY_PORTAL_URL=https://partner.wynkie.in` and include `https://partner.wynkie.in` in `CORS_ALLOWED_ORIGINS` (Render) and Vercel Partner (`delivery/`) project env vars (`VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) before Phase 2 portal cutover.
3. **`DELIVERY_MAP_TILE_URL`, `DELIVERY_MAP_ATTRIBUTION`, `DELIVERY_OSRM_BASE_URL`**: Provision/select compliant tile host and self-hosted OSRM URL prior to Phase 3/4 routing activation.
4. **Supabase Redirect URL Allowlist**: Add `https://partner.wynkie.in/auth/callback` when Phase 2 introduces Partner portal OAuth/auth callback flows.
