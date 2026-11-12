# WYNKIE — Production Auth API 404 Root-Cause Fix & Deployment Report

**Date:** 2026-11-12  
**Repository:** `Ritesh9115/OneKeep`  
**Feature Branch:** `chore/phase6-functional-stabilization`  
**Pull Request:** `https://github.com/Ritesh9115/OneKeep/pull/2`  
**Production Merge Commit (`main`):** `4ec45c1d3a8764ef7700b20ededaee34075122c9`  

---

## 1. Root Cause Summary

`GET https://api.wynkie.in/api/v1/auth/providers` previously returned HTTP `404` (`Route not found: GET /api/v1/auth/providers`) because production Render services (`wynkie-api`, `wynkie-outbox-worker`, `wynkie-reaper-worker` configured in `render.yaml`) deploy directly from GitHub branch **`main`**, which was still pinned at `2f24fbd` (Phase 5.1).

On `2f24fbd`, `backend/src/modules/auth/auth.routes.js` only mounted legacy routes (`/session/bootstrap`, `/otp/send`, `/otp/verify`, `/password/reset-request`, `/password/reset-confirm`, `/me`, `/sessions`, `/sessions/:sessionId`, `/logout`, `/logout-all`). The Phase 6/7/7.1 and WYNKIE Auth changes (`GET /api/v1/auth/providers`, `POST /api/v1/auth/login`, `POST /api/v1/auth/signup`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/resend-verification`, single refresh authority via encrypted HttpOnly cookie `wynkie_rt`, PKCE ephemeral storage, and Standard Webhooks `v1,whsec_` secret decoding) existed only on `chore/phase6-functional-stabilization` and had not yet been promoted to `main`.

### Verified Architecture & Routing Path

- `backend/src/app.js` cleanly mounts `apiV1Router.use('/auth', authRouter)` and `app.use('/api/v1', apiV1Router)`.
- `shop/vercel.json` rewrites `/api/:path*` to `https://api.wynkie.in/api/:path*`, and `shop/.env.example` / the deployed `shop.wynkie.in` bundle (`/assets/index-Duj-8VVP.js`) use relative `/api/v1` so Shop auth traffic routes first-party through `shop.wynkie.in/api/v1/...`.

---

## 2. Pre-Release Fixes Applied Before Promotion

Two CI/Docker release blockers were discovered and resolved on `chore/phase6-functional-stabilization` prior to merging PR #2:

1. **`package-lock.json` sync (`2163b86`)**
   - `backend/Dockerfile` (`RUN npm ci`) and `.github/workflows/ci.yml` (`run: npm ci`) require root `package-lock.json` to match `shop/package.json`.
   - `packages["shop"].dependencies` was missing `"@supabase/supabase-js": "^2.118.0"`. Fixed via `npm install --package-lock-only`.
2. **Shop CI timing race fix in `shop/src/test/phase6-cart-checkout-coupons.test.jsx` (`d4e5703`)**
   - `Web Portals Build & Test (Node 24)` in GitHub Actions failed deterministically on `CartPage` promo application because `CartPage` disables the promo input and `Apply` button while `checkoutService.getQuote` is still settling (`isQuoting`), causing `fireEvent.click(Apply)` to fire before `Apply` became enabled under Node 24 microtask timing.
   - Added explicit `waitFor` assertions ensuring the promo input and `Apply` button are enabled prior to submitting the promo code.

---

## 3. Promoted Commits (`2f24fbd..d4e5703` via PR #2 -> `4ec45c1`)

| Commit | Summary |
| --- | --- |
| `d3fe5f9` | Backend Phase 6 stabilization (messaging, orders, POD payments, SSE disconnect, auth providers, pooler cap) |
| `89ff281` | Shop Phase 6 stabilization (DMs, home feed, Wynks, checkout, settings, auth recovery) |
| `f1d7a85` | Remove unused client `demoData` fallback module |
| `fedf1b7` | WYNKIE final recovery and functional acceptance report |
| `fa57b3a` | Phase 7 brand WebP assets, media loading, and query caching |
| `588e4ea` | Phase 7 Instagram-style profile header polish & tests |
| `142a84e` | Phase 7.1 cold-load optimization, compact feed payload & single-RTT fallback |
| `8997a6b` | Single refresh authority (`wynkie_rt`), hardened PKCE ephemeral storage, webhook `v1,whsec_` secret decoding |
| `bd9d002` | Security review & auth acceptance report (`docs/WYNKIE_AUTH_FINAL_ACCEPTANCE.md`) |
| `2163b86` | Sync `package-lock.json` with `shop` `@supabase/supabase-js` dependency |
| `d4e5703` | Eliminate `isQuoting` timing race in `shop/src/test/phase6-cart-checkout-coupons.test.jsx` |

**Merge Commit on `main`:** `4ec45c1d3a8764ef7700b20ededaee34075122c9` (PR `#2` standard merge commit; no history rewrite or force-push).

---

## 4. Database Safety & CI Verification

### Prisma & PostgreSQL Safety
- Verified via `cd backend && npx prisma migrate status`: `32 migrations found in prisma/migrations`, **`Database schema is up to date!`** (zero pending migrations, zero destructive operations, zero schema resets).
- `npm --prefix backend run prisma:validate`: **PASS** (`schema.prisma is valid`).
- `npm --prefix backend run prisma:format -- --check`: **PASS**.

### Automated Test Suites & GitHub Actions CI
- **GitHub Actions CI (`ONE KEEP CI — Platform Verification & Security Quality Gates`)** on `d4e5703`:
  - `pull_request` run `43256481847`: **SUCCESS** (4/4 jobs: `Backend Platform Integrity` & `Web Portals Build & Test` on Node 24 and Node 26).
  - `push` run `43256464294`: **SUCCESS** (4/4 jobs passing across Node 24 & Node 26).
- **Local Verification (on `d4e5703`):**
  - `npm --prefix backend run test:auth-flow`: **8/8 passed** (0 failed, 0 skipped).
  - `npm --prefix shop run build`: **PASS** (`vite build`, 2222 modules transformed in `3.08s`).
  - `CI=true npm test`: **PASS** (`backend` `683/683` passed / `0` failed / `0` skipped; `marketing` `5/5`; `shop` `18` files / `107/107`; `vendor` `5/5`; `admin` `5/5`; `delivery` `11/11`).

---

## 5. Production Rollout & Live Endpoint Verification

- **Vercel (`shop.wynkie.in`):** GitHub commit status `Vercel` reported `success` (`Deployment has completed`) on `4ec45c1d3a8764ef7700b20ededaee34075122c9`.
- **Render (`wynkie-api` -> `https://api.wynkie.in`):** Rolled over from `404` on `/api/v1/auth/providers` to live `200` response after merging `4ec45c1` to `main`. *(Note: `RENDER_API_KEY` and `render` CLI were not configured in this environment, so Render dashboard build logs could not be queried directly; rollout was verified via live HTTPS probes.)*

### Observed Production Responses (Post-Merge)

| Check | Status | Observed Result |
| --- | --- | --- |
| `GET https://api.wynkie.in/api/v1/health` | `200` | `{"success":true,"data":{"status":"UP","timestamp":"2026-11-12T16:20:00.780Z"}}` |
| `GET https://api.wynkie.in/api/v1/auth/providers` | `200` | `google.enabled: true` (`https://urzdpqitwtliccgjrufh.supabase.co`), `emailPassword.enabled: true`, `phoneOtp.enabled: false` (`SMS_PROVIDER_NOT_CONFIGURED`), `sessionPolicy: { minPersistentDays: 7, maxSessionHours: 720 }` |
| `GET https://shop.wynkie.in/api/v1/auth/providers` | `200` | Identical JSON payload routed cleanly via `shop/vercel.json` `/api/:path*` rewrite |
| `POST https://api.wynkie.in/api/v1/auth/refresh` (no cookie) | `401` | `{"success":false,"error":{"code":"AUTH_REQUIRED","message":"No active persistent session found. Please sign in."}}` |
| `POST https://shop.wynkie.in/api/v1/auth/refresh` (no cookie) | `401` | `{"success":false,"error":{"code":"AUTH_REQUIRED","message":"No active persistent session found. Please sign in."}}` |
| `GET https://api.wynkie.in/api/v1/auth/me` (unauthenticated) | `401` | `{"success":false,"error":{"code":"AUTH_REQUIRED","message":"Authentication required: Bearer token missing"}}` |
| `GET https://shop.wynkie.in/login` | `200` | `text/html; charset=utf-8` serving `/assets/index-Duj-8VVP.js` (`/api/v1` base verified) |
| `GET https://urzdpqitwtliccgjrufh.supabase.co/auth/v1/authorize?provider=google&redirect_to=https://shop.wynkie.in/auth/callback` | `302` | Redirects cleanly to `https://accounts.google.com/o/oauth2/v2/auth` |

> [!NOTE]
> A direct cross-origin probe (`OPTIONS https://api.wynkie.in/api/v1/auth/providers` / `auth/login` with `Origin: https://shop.wynkie.in`) returned `200` without `Access-Control-Allow-Origin`. Because `shop.wynkie.in` uses `/api/v1` via Vercel same-origin rewrites (`shop/vercel.json`), browser requests from `shop.wynkie.in` are unaffected and keep the `wynkie_rt` cookie first-party. However, if any external client calls `https://api.wynkie.in` directly cross-origin, confirm `CORS_ALLOWED_ORIGINS` / `ALLOWED_ORIGINS` in the Render dashboard includes `https://shop.wynkie.in`.

---

## 6. Hosted Browser & Google OAuth E2E Status

- **Status:** `BLOCKED / NOT TESTED`
- **Blocker:** Chrome Remote Debugging is inactive on the workstation (`ENOENT: no such file or directory, open '/Users/riteshsharma/Library/Application Support/Google/Chrome/DevToolsActivePort'` and `http://127.0.0.1:9222/json/version` unavailable), so the `browser` subagent could not attach to Chrome to render `https://shop.wynkie.in/login` or complete an interactive Google sign-in and `/auth/callback` session refresh test.
- **Recommended Manual Smoke Test:** Open `https://shop.wynkie.in/login` in Chrome -> confirm `GET /api/v1/auth/providers` returns `200` -> click **Continue with Google** -> complete Google login -> verify redirect to `/auth/callback`, `/api/v1/auth/session/bootstrap`, authenticated landing, and hard-reload persistence.
