# WYNKIE Shop — Final Authentication Security Review, Live Activation & Acceptance Report

**Branch:** `chore/phase6-functional-stabilization`  
**Reviewed Implementation Commit SHA:** `8997a6b4e3db9c1b93a0a91de17c3d4203801673` (`8997a6b`)  
**Scope:** `shop/` authentication, session architecture & security review + `backend/src/modules/auth/` + `backend/src/modules/webhooks/webhook-verifier.js`  
**Unmodified Portals:** `marketing/`, `vendor/`, `admin/`, `delivery/` (zero files modified)  
**Production Promotion / Deployment:** NOT executed during this review (no merge to `main`, no push, no deploy).

---

## 1. Requirement Classification Matrix

| Section | Requirement | Status | Observed Evidence |
| :--- | :--- | :---: | :--- |
| **A. Session Storage Architecture** | Single refresh authority, no `localStorage`/`sessionStorage` persistent access/refresh tokens, custom Supabase storage adapter, multi-tab race & logout safety | **PASS** | Resolved dual-authority risk identified during review: [supabaseClient.js](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/lib/supabaseClient.js) now supplies `createPkceEphemeralStorage()` (`-code-verifier` in `sessionStorage` only during redirect; session objects in an in-memory `Map` only; `autoRefreshToken: false`); [apiClient.js](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/services/api/apiClient.js) + [authService.js](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/services/api/authService.js) enforce `POST /api/v1/auth/refresh` + `wynkie_rt` `HttpOnly` cookie as sole refresh authority with Web Locks + `BroadcastChannel`; backend adds per-`(sessionId, rtHash)` request coalescing. Verified by unit tests (`107/107` Shop, `8/8` backend auth flow). |
| **B. 7+ Day Persistence (Configured Architecture & API)** | Cookie `maxAge >= 7d`, backend `AuthSession >= 7d` without stretching JWT `exp`, refresh rotation, expired/revoked enforcement | **PASS** | `wynkie_rt` cookie configured with `Max-Age` up to `2592000s` (30 days ≥ 7 days) and `AuthSession` ceiling set to `720h` (`30d`); `session.service.js` never extends `expiresAt` on activity/refresh; short-lived JWT `exp` remains unmodified (not stretched to 7 days); revoked sessions immediately fail `GET /auth/me` and `POST /auth/refresh` (`401 SESSION_REVOKED`). **Duration Note:** 30-day configuration verified in code and unit/in-process tests (`>= 7 days` asserted); real wall-clock 7-day / multi-day wait was NOT waited in runtime. |
| **B. 7+ Day Persistence (Browser Close/Reopen & Live Supabase Session Policy)** | Browser refresh + browser close/reopen persistence, upstream Supabase inactivity/max-lifetime dashboard verification | **NOT TESTED / BLOCKED** | Chrome remote debugging inactive (`ENOENT` opening `DevToolsActivePort`), blocking live browser refresh and close/reopen E2E. Also Supabase dashboard Auth → Sessions inactivity/timebox values are not exposed on public `GET /auth/v1/settings` and require manual founder check in Supabase Dashboard. |
| **C. Google OAuth — Live Provider Activation** | Verify live `external.google` provider status on `urzdpqitwtliccgjrufh.supabase.co` & backend readiness endpoint | **PASS** | Live `GET https://urzdpqitwtliccgjrufh.supabase.co/auth/v1/settings` returned HTTP `200` with `external.google: true` and `GET /api/v1/auth/providers` in-process returned HTTP `200` with `google: { enabled: true, authorizeUrlBase: "https://urzdpqitwtliccgjrufh.supabase.co", reason: null }`. (Production `https://api.wynkie.in/api/v1/auth/providers` still returned HTTP `404` pending release to `main`.) |
| **C. Google OAuth — Real End-to-End Sign-In Flow** | Real browser click → Google login → `/auth/callback` → PKCE exchange → User/Profile mapping → protected Shop access → `returnTo` restoration | **BLOCKED / NOT TESTED** | Cannot execute real interactive Google login because Chrome remote debugging (`chrome://inspect/#remote-debugging`) is inactive and Render/Vercel production deployment has not yet promoted this branch. |
| **D. Email/Password + Send Email Hook Root-Cause Fix** | Signup, Email verification, Resend verification, Login, Reset password, Reauthentication, User/Profile mapping | **FAIL (Live Hook Blocked Before Deploy) / PASS (Local Logic & Webhook Fix)** | **Critical Finding:** Live `POST /api/v1/auth/signup` against `urzdpqitwtliccgjrufh.supabase.co` failed (`400`, `"Failed to reach hook after maximum retries"` in `5224ms`). Live inspection proved `SEND_EMAIL_HOOK_SECRET` uses Supabase format `v1,whsec_<base64>`, whereas live `webhook-verifier.js` on `api.wynkie.in` (`main`) only stripped `whsec_`, causing HTTP `401` on all Supabase Send Email Hook requests. Fixed locally in [webhook-verifier.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/modules/webhooks/webhook-verifier.js) (`decodeSigningSecret` strips `v1,` + `whsec_`). Local `SUPABASE_SERVICE_ROLE_KEY` in `backend/.env` is also a 30-char invalid key (`Invalid API key` from Admin API), blocking non-hook admin confirmation locally. `POST /api/v1/auth/resend-verification` returned HTTP `200`, and full password login / refresh rotation / `confirmPasswordReset` (revoking sessions) / `password/change` / `logout` pass in mocked & integration tests (`8/8` in `wynkie-auth-otp-flow.test.js`, `81/81` in `test:mod1`, `68/68` in `test:mod13`). |
| **E. Interactive Chrome Browser E2E Walkthrough** | Real Chrome E2E covering login, refresh, close/reopen, token refresh, logout, reauthentication | **NOT TESTED / BLOCKED** | Chrome DevTools remote debugging was inactive (`DevToolsActivePort` missing). |
| **F. Git Hygiene & Scoped Branch Commit** | Inspect uncommitted auth work, exclude secrets, commit cleanly to `chore/phase6-functional-stabilization` without merging/deploying | **PASS** | Committed cleanly at `8997a6b4e3db9c1b93a0a91de17c3d4203801673` (`20` files); `shop/.env.local` ignored; zero merge/push/deploy executed. |
| **Monorepo Regression & Build** | Prisma validate, all portal unit suites, and Shop production build | **PASS** | `prisma:validate` PASS; `CI=true npm test` PASS (`backend` `683/683`, `marketing` `5/5`, `shop` `18` files / `107/107`, `vendor` `5/5`, `admin` `5/5`, `delivery` `11/11`); `test:auth-flow` `8/8`; `test:mod1` `81/81`; `test:mod13` `68/68`; `npm --prefix shop run build` built cleanly in `3.71s`. |

---

## 2. Authoritative Session & Storage Architecture (Part A Audit)

The pre-review state had a **dual refresh-token authority hazard**: `@supabase/supabase-js` defaulted to `localStorage` (`sb-*-auth-token`) with `autoRefreshToken: true` alongside Express's `HttpOnly` cookie (`wynkie_rt`), risking refresh-token rotation collisions during OAuth sessions. This review resolved that conflict into a **single authoritative refresh architecture**:

1. **Supabase Client Storage Implementation (`shop/src/lib/supabaseClient.js`):**
   - Uses custom `createPkceEphemeralStorage()` adapter with `persistSession: true`, `autoRefreshToken: false`, `detectSessionInUrl: true`, and `flowType: 'pkce'`.
   - **ONLY** keys ending in `-code-verifier` use `window.sessionStorage` (needed solely so the PKCE `code_verifier` survives the top-level redirect to `accounts.google.com` and back in the same tab, disappearing when the tab closes).
   - All other Supabase keys (such as `sb-*-auth-token`) are stored strictly inside an in-memory JavaScript `Map` (`ephemeralSessionStore`), never written to `localStorage` or `sessionStorage`, and cleared immediately by `clearSupabaseEphemeralStorage()` once `/auth/session/bootstrap` seals `wynkie_rt` (or upon recovery completion / logout).
   - Startup loading and `setAuthToken()` also actively scrub legacy `wynkie_auth_token` and `sb-*-auth-token` entries from `localStorage`.

2. **Whether Access Tokens Are Persisted:**
   - **No.** Active access JWTs reside **only in JavaScript memory** (`activeAuthToken` in `shop/src/services/api/apiClient.js`). `wynkie_guest_cart_token` in `localStorage` is solely for unauthenticated cart continuity and carries no identity or auth privilege.

3. **Whether Supabase Refresh Tokens Are Persisted in Browser JS Storage:**
   - **No.** Neither `localStorage` nor `sessionStorage` stores any Supabase `refresh_token` or `access_token`. After Google OAuth PKCE exchange (`/auth/callback`) or recovery completion, `bootstrapSession()` hands the `refresh_token` to Express `/api/v1/auth/session/bootstrap`, receives the sealed `HttpOnly` cookie, calls `supabase.auth.signOut({ scope: 'local' })`, and clears `ephemeralSessionStore`.

4. **What `wynkie_rt` Contains (`backend/src/modules/auth/sessionCookie.js`):**
   - AES-256-GCM authenticated ciphertext (`v1.<12B iv>.<16B authTag>.<ciphertext>` base64url) sealing `{ sid, rt, uid }`:
     - `sid`: PostgreSQL `AuthSession.id` (application device session UUID)
     - `rt`: Supabase Auth rotating `refresh_token`
     - `uid`: Canonical internal `User.id`
   - Encryption key derived via SHA-256 (`wynkie-refresh-cookie-v1:<SESSION_COOKIE_SECRET || INTERNAL_SYSTEM_KEY || SUPABASE_JWT_SECRET>`).
   - **Cookie Attributes:**
     - `httpOnly: true` (inaccessible to client JS / XSS)
     - `path: '/api/v1/auth'` (never transmitted on non-auth endpoints such as products, cart, or orders)
     - `secure: true` + `sameSite: 'none'` for HTTPS/production (`x-forwarded-proto: https` / `https://` origin); `secure: false` + `sameSite: 'lax'` strictly for local HTTP `localhost` / `127.0.0.1`
     - `maxAge`: `Math.min(remainingSessionTtlMs, 30 * 24 * 60 * 60 * 1000)` (up to **2,592,000,000 ms = 30 days ≥ 7 days**)

5. **Authoritative Refresh Service:**
   - **Express Backend (`POST /api/v1/auth/refresh` + `AuthService.refreshSession` + `SessionService`)** is the **sole authoritative refresh service**. Browser `authService.refreshSession()` calls `POST /api/v1/auth/refresh` (`credentials: 'include'`) exclusively — the redundant browser `supabase.auth.refreshSession()` path was removed.

6. **How Token Rotation Works:**
   - On page reload (memory empty) or mid-session HTTP `401`, `POST /api/v1/auth/refresh` unseals `wynkie_rt`, calls `sessionService.validateSession(sid)` (verifies `isRevoked === false`, `expiresAt > now`, `session.userId === uid` without extending the 30-day ceiling), exchanges `rt` upstream via `supabaseAnon.auth.refreshSession({ refresh_token: rt })`, receives a new short-lived access JWT and rotated `newRefreshToken`, re-seals `{ sid, rt: newRefreshToken, uid }` into `Set-Cookie: wynkie_rt` capped at remaining `session.expiresAt`, and strips `_refreshToken` from JSON responses.

7. **What Logout Revokes:**
   - `POST /api/v1/auth/logout` accepts either an authenticated Bearer JWT **or** an active `wynkie_rt` cookie (`optionalAuth` + `readRefreshCookie` — allowing logout even if the short-lived memory JWT already expired while still returning `401` if neither exists), sets `AuthSession.isRevoked = true` in PostgreSQL, clears any cached in-memory rotation state, clears `wynkie_rt`, best-effort revokes upstream Supabase session via `supabaseAdmin.auth.admin.signOut(accessToken, 'local')` when admin client is configured, and broadcasts `{ type: 'LOGOUT' }` across open tabs via `BroadcastChannel('wynkie_auth_sync')`.
   - `authenticate.js` checks `AuthSession.isRevoked` on every API call via `findOrCreateByProviderSession`, immediately denying even unexpired access JWTs (`401 SESSION_REVOKED`).
   - `POST /api/v1/auth/logout-all` revokes all active `AuthSession` rows for the user (`revokeAllUserSessions`) and clears `wynkie_rt`. `confirmPasswordReset` also revokes all existing sessions (`PASSWORD_RESET`).

8. **Multi-Tab Refresh Race Prevention:**
   - **Frontend (`apiClient.js` & `authService.js`):** All calls to `authService.refreshSession()` (startup restore + `401` retry) execute through `runSerializedSessionRefresh()`, using in-tab `activeRefreshPromise` coalescing plus `navigator.locks.request('wynkie_auth_refresh', ...)` cross-tab serialization (without nested lock acquisition). After `/auth/refresh` completes, the winning tab updates `wynkie_rt` cookie and broadcasts `{ type: 'TOKEN_REFRESHED', token, user }` via in-memory `BroadcastChannel('wynkie_auth_sync')`; waiting tabs adopt the freshly broadcast JWT without issuing a duplicate `/auth/refresh` request.
   - **Backend (`AuthService.refreshSession`):** Validates `AuthSession` first on every request, coalesces simultaneous in-flight requests sharing `(sessionId, sha256(refreshToken))` via `_pendingRefreshByKey`, and keeps a 5-second `_recentRotationCache` (explicitly evicted on logout/revocation/password-reset) so duplicate pre-cookie race requests never burn a single-use Supabase refresh token. Verified by unit test (`upstreamRefreshCount === 1` across concurrent `Promise.all([refreshSession, refreshSession])`).

---

## 3. Live Diagnostics & Remaining External Blockers (Parts B–E)

### 3.1 Live Supabase & Render Observations (2026-11-12)
1. **Google OAuth Provider Status:** `GET https://urzdpqitwtliccgjrufh.supabase.co/auth/v1/settings` returned HTTP `200`:
   - `external.google: true`
   - `external.email: true`
   - `external.phone: false`
   - `mailer_autoconfirm: false`
2. **Production Render Deployment Lag:** `GET https://api.wynkie.in/health` returned `200`, while `GET https://api.wynkie.in/api/v1/auth/providers` returned `404` because `api.wynkie.in` runs `main`, which does not yet include this branch's auth/webhook commits.
3. **Live Signup Send Email Hook Bug Diagnosed & Fixed Locally:**
   - Calling `POST /api/v1/auth/signup` against live `urzdpqitwtliccgjrufh.supabase.co` failed (`400`, `"Failed to reach hook after maximum retries"` in `5224ms`).
   - `POST https://api.wynkie.in/webhooks/supabase/auth-email` returned `401` on unsigned requests. Inspecting `backend/.env` metadata confirmed `SEND_EMAIL_HOOK_SECRET` uses Supabase's literal format `v1,whsec_<base64>`, whereas [webhook-verifier.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/modules/webhooks/webhook-verifier.js) previously only stripped `whsec_`, causing HMAC verification to reject real Supabase Send Email Hook deliveries with `401`!
   - **Fixed in commit `8997a6b`:** `decodeSigningSecret` now strips both `v1,` and `whsec_` prefixes cleanly.
4. **Local `backend/.env` Admin Key Note:** `SUPABASE_SERVICE_ROLE_KEY` in local `backend/.env` is 30 characters and returned `Invalid API key` on `supabaseAdmin.auth.admin.createUser` (kept non-secret, unmodified).
5. **Chrome DevTools Inactive:** `~/Library/Application Support/Google/Chrome/DevToolsActivePort` missing (`NO_CHROME_DEVTOOLS_PORT`).

### 3.2 Manual Checklist to Complete Live E2E After Promotion
1. **Promote & Deploy Verified Branch:** Review, merge `chore/phase6-functional-stabilization` → `main`, and verify Render (`api.wynkie.in`) + Vercel (`shop.wynkie.in`) finish deploying so `webhook-verifier.js` (`v1,whsec_` fix), `/api/v1/auth/providers`, `/api/v1/auth/refresh`, `/api/v1/auth/resend-verification`, and `wynkie_rt` cookies go live.
2. **Verify Google Cloud + Supabase Redirect URLs & Session Policy:**
   - Google Cloud Authorized Redirect URI: `https://urzdpqitwtliccgjrufh.supabase.co/auth/v1/callback`
   - Supabase **Authentication → URL Configuration**:
     - Site URL: `https://shop.wynkie.in`
     - Redirect URLs: `https://shop.wynkie.in/auth/callback`, `https://shop.wynkie.in/reset-password`, `http://localhost:3000/auth/callback`, `http://localhost:3000/reset-password`
   - Supabase **Authentication → Sessions**: confirm inactivity timeout is ≥ `7 days` (or disabled) and timebox lifetime is ≥ `7 days` (recommended `30 days` / `720 hours` matching PostgreSQL `AuthSession`) with refresh token rotation enabled.
3. **Run Interactive Chrome E2E (Parts C, D, E):**
   - Enable Chrome remote debugging (`chrome://inspect/#remote-debugging`), then run live browser verification on `shop.wynkie.in` (and `localhost:3000`):
     - Real Google OAuth click → callback PKCE exchange → `/auth/session/bootstrap` → profile hydration → protected route & `returnTo` restoration → zero `localStorage` tokens.
     - Real Email/Password signup → confirmation email (via fixed Send Email Hook) → verification → resend verification → sign in → browser refresh + close/reopen session persistence → token refresh (`POST /api/v1/auth/refresh`) → password reset → reauthentication → logout & post-logout rejection.

---

## 4. Verification Record (After Final Code Edits)

- `npm --prefix backend run prisma:validate` → **PASS** (`schema.prisma is valid`)
- `CI=true npm test` → **PASS** (`0` failures, `0` skipped: `backend` `683/683`, `marketing` `5/5`, `shop` `18` files / `107/107`, `vendor` `5/5`, `admin` `5/5`, `delivery` `11/11`)
- `npm --prefix backend run test:auth-flow` → **PASS** (`8/8`, `0` failed, `0` skipped)
- `npm --prefix backend run test:mod1` → **PASS** (`81/81`, `0` failed, `0` skipped)
- `npm --prefix backend run test:mod13` → **PASS** (`68/68`, `0` failed, `0` skipped)
- `npm --prefix shop run build` → **PASS** (`2222 modules transformed`, built in `3.71s`)
