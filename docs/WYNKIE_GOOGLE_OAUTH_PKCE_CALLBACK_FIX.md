# WYNKIE — Production Google OAuth PKCE Callback Fix Report

**Date:** 2026-11-12  
**Branch:** `chore/phase6-functional-stabilization`  
**Scope:** `shop/` client authentication & PKCE callback handling (no changes to `marketing/`, `vendor/`, `admin/`, `delivery/`, or database schema)  

---

## 1. Exact Root Cause & Failing Lifecycle Step

After returning from Google OAuth to `https://shop.wynkie.in/auth/callback?returnTo=%2F&code=...`, Supabase threw:

> `PKCE code verifier not found in storage. This can happen if the auth flow was initiated in a different browser or device, or if the storage was cleared.`

### Root Cause Breakdown

1. **Primary Failure — `detectSessionInUrl: true` Double Code Exchange in `@supabase/auth-js` (`2.118.0`):**
   - `shop/src/lib/supabaseClient.js` previously initialized `createClient(..., { auth: { detectSessionInUrl: true, flowType: 'pkce', ... } })`.
   - When Google redirected back to `https://shop.wynkie.in/auth/callback?code=...`, `AuthCallbackPage` mounted and called `getSupabaseClient()`, constructing `GoTrueClient`.
   - Inside `new GoTrueClient()` constructor (`node_modules/@supabase/auth-js/dist/module/GoTrueClient.js`), `this.initialize()` ran immediately because `skipAutoInitialize` is false.
   - Because `detectSessionInUrl: true` was enabled, `_initialize()` detected `params.code` via `_isPKCECallback(params)` -> called `_getSessionFromURL(params, 'pkce')` -> executed `_exchangeCodeForSession(params.code)` in the background.
   - Inside `_exchangeCodeForSession()`, Supabase exchanged `(auth_code, code_verifier)` against `/auth/v1/token?grant_type=pkce` and **immediately deleted the stored verifier** via `removePKCEVerifier(this.storage, this.storageKey, flowId)`, removing:
     - `sb-urzdpqitwtliccgjrufh-auth-token-code-verifier`
     - `sb-urzdpqitwtliccgjrufh-auth-token-flow-<flowId>-code-verifier`
     - `sb-urzdpqitwtliccgjrufh-auth-token-flows-code-verifier`
   - Simultaneously, `shop/src/features/auth/AuthCallbackPage.jsx` explicitly read `searchParams.get('code')` and called `await supabase.auth.exchangeCodeForSession(code)`.
   - `GoTrueClient.exchangeCodeForSession()` awaits `this.initializePromise` first and then executes `this._exchangeCodeForSession(code)` **a second time**. On the second call, `retrievePKCEVerifier()` found `null` in `sessionStorage` and threw `AuthPKCECodeVerifierMissingError`.

2. **Secondary Races & Hygiene Gaps Found During Trace:**
   - **React `<React.StrictMode>` & unstable `login` identity (`AuthCallbackPage.jsx` + `AuthContext.jsx`):** `useEffect` depended on `login`, whose identity changed during `AuthContext` state transitions, and even when deduplicating `exchangeCodeForSession(code)`, both mounts could proceed to `await login(...)` and trigger duplicate `/api/v1/auth/session/bootstrap` calls.
   - **`AuthContext.restoreSession()` clobbering race:** An unauthenticated initial `/auth/refresh` returning `401` on `/auth/callback` did not check `getAuthToken()` before calling `setUser(null)`.
   - **Double redirect in `authService.signInWithGoogle()`:** Calling `supabase.auth.signInWithOAuth(...)` without `skipBrowserRedirect: true` triggered `window.location.assign(url)` inside `GoTrueClient._handleProviderSignIn`, followed by a second `window.location.assign(data.url)` in `authService.js`.
   - **Unanchored legacy storage cleanup regexes:** `supabaseClient.js` (`localStorage` module-load cleanup) and `apiClient.js` (`scrubLegacyAuthStorage`) used `/^sb-.*-auth-token/` without end-anchoring, which would also match `-code-verifier` suffixes if ever inspected in `localStorage`.

---

## 2. Files Changed

| File | Purpose of Change |
| --- | --- |
| `shop/src/lib/supabaseClient.js` | Set `detectSessionInUrl: false` on the PKCE Supabase client; export `isPkceVerifierStorageKey()` & `hasPersistedPkceVerifier()`; preserve `sessionStorage` fallback cleanly in `createPkceEphemeralStorage()`; anchor legacy `localStorage` cleanup regex to `/^sb-.*-auth-token(-user)?$/`. |
| `shop/src/features/auth/AuthCallbackPage.jsx` | Wrap PKCE code exchange + backend session bootstrap in module-level `runCallbackSingleFlight(flightKey, ...)` deduplication; stabilize `loginRef`/`navigateRef` so `useEffect` depends only on `queryString`; clean up failed OAuth state cleanly via `cleanupFailedOAuthState()`; provide actionable user-safe error messages without logging codes, verifiers, or tokens. |
| `shop/src/features/auth/ResetPasswordPage.jsx` | Explicitly handle `?code=...&type=recovery` when `detectSessionInUrl` is `false` so link-based recovery flows remain intact. |
| `shop/src/services/api/authService.js` | Pass `skipBrowserRedirect: true` to `supabase.auth.signInWithOAuth()` so PKCE verifier writes complete before a single `window.location.assign(data.url)` redirect. |
| `shop/src/services/api/apiClient.js` | Anchor `scrubLegacyAuthStorage()` regex to `/^sb-.*-auth-token(-user)?$/`. |
| `shop/src/context/AuthContext.jsx` | Guard `restoreSession()` error/logged-out path with `!getAuthToken()` so background `/auth/refresh` 401 never overwrites an active OAuth `login()`. |
| `shop/src/test/auth.test.jsx` | Added 6 real `@supabase/supabase-js` (`2.118.0`) PKCE storage, simulated full-page redirect, `React.StrictMode` + `AuthProvider` single-flight bootstrap, consent denial, failed bootstrap cleanup, and legacy cleanup regression tests. |

---

## 3. Before vs. After Callback Flow

### Before (Broken)
```text
/auth/callback?code=...
  ├── getSupabaseClient() -> new GoTrueClient({ detectSessionInUrl: true })
  │     └── auto _initialize() -> POST /token?grant_type=pkce -> DELETES -code-verifier
  └── AuthCallbackPage useEffect -> supabase.auth.exchangeCodeForSession(code)
        └── awaits initializePromise -> reads -code-verifier -> NULL
        └── THROWS: "PKCE code verifier not found in storage."
```

### After (Fixed)
```text
1. Login / Signup -> authService.signInWithGoogle()
   └── supabase.auth.signInWithOAuth({ skipBrowserRedirect: true })
   └── Writes sb-<ref>-auth-token*-code-verifier to sessionStorage
   └── Single window.location.assign(authorizeUrl) -> Google Consent -> /auth/callback?code=...

2. /auth/callback?code=...
   ├── getSupabaseClient() -> GoTrueClient({ detectSessionInUrl: false, flowType: 'pkce' })
   │     └── Does NOT auto-exchange or delete -code-verifier during startup
   ├── AuthContext.restoreSession() leaves sessionStorage PKCE keys untouched & checks !getAuthToken()
   └── AuthCallbackPage -> runCallbackSingleFlight('pkce:' + code)
         ├── Calls supabase.auth.exchangeCodeForSession(code) ONCE using persisted sessionStorage verifier
         ├── Calls login(accessToken, refreshToken) -> POST /api/v1/auth/session/bootstrap (sets wynkie_rt HttpOnly cookie)
         ├── bootstrapSession() calls supabase.auth.signOut({ scope: 'local' }) + clearSupabaseEphemeralStorage() ONLY after backend succeeds
         └── Navigates to sanitized returnTo destination
```

---

## 4. Verification & Test Results

All local verification commands executed cleanly after final code edits:

- `npm --prefix backend run prisma:validate`: **PASS** (`schema.prisma is valid`)
- `npm --prefix backend run prisma:format -- --check`: **PASS**
- `npm --prefix backend run test:auth-flow`: **PASS** (`8/8` passed, `0` failed, `0` skipped)
- `npm --prefix shop run test -- src/test/auth.test.jsx`: **PASS** (`16/16` passed, including real `@supabase/supabase-js` PKCE full-page redirect, `React.StrictMode` concurrency, and failure-cleanup tests)
- `npm --prefix shop run build`: **PASS** (`vite build`, 2222 modules transformed in `2.93s`)
- `CI=true npm test` (full monorepo suite): **PASS**
  - `backend` (`test:platform`): **683/683 passed**, `0` failed, `0` skipped
  - `marketing`: **5/5 passed** (`1` file)
  - `shop`: **113/113 passed** (`18` files)
  - `vendor`: **5/5 passed** (`1` file)
  - `admin`: **5/5 passed** (`1` file)
  - `delivery`: **11/11 passed** (`1` file)

---

## 5. Browser E2E Verification & Remaining Blockers

- **Hosted Browser Verification (`https://shop.wynkie.in/login`):** **BLOCKED / NOT TESTED**
  1. **Deployment Hold (per workflow constraint):** Per project release instructions, this fix is committed only to `chore/phase6-functional-stabilization` and has **not** yet been merged into `main` or deployed to `https://shop.wynkie.in` (production is still serving merge commit `4ec45c1`, prior to this PKCE callback fix).
  2. **Chrome Remote Debugging Inactive:** `/Users/riteshsharma/Library/Application Support/Google/Chrome/DevToolsActivePort` does not exist on the workstation, preventing browser automation from attaching to Chrome.

### Next Steps Requiring Explicit Approval
1. Approve merging `chore/phase6-functional-stabilization` -> `main` (triggering Vercel rollout for `shop.wynkie.in`).
2. Enable Chrome Remote Debugging (`chrome://inspect/#remote-debugging`) or run a manual Google OAuth login test on `https://shop.wynkie.in/login` to confirm end-to-end Google consent -> `/auth/callback` -> Shop Home -> page reload -> logout revocation.
