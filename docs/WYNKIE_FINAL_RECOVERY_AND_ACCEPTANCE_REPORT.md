# WYNKIE — Final Recovery, Backend Reconnection & Functional Acceptance Report

**Branch:** `chore/phase6-functional-stabilization`  
**Commits Prior to Report:** `d3fe5f9`, `89ff281`, `f1d7a85`  
**Scope Modified:** `shop/`, `backend/`, `docs/database/`, `render.yaml`, `docs/WYNKIE_FINAL_RECOVERY_AND_ACCEPTANCE_REPORT.md`  
**Untouched Workspaces Verified Passing:** `marketing/`, `vendor/`, `admin/`, `delivery/`  
**Live Deployment / `main` Merge:** Not performed (deferred per instructions)

---

## 1. Executive Summary & Overall Readiness

| Area | Status | Notes / Evidence |
| :--- | :--- | :--- |
| Backend Connectivity, Health & Readiness | **PASS** | Local Express server + Supabase PostgreSQL Session Pooler (`maxConnections: 5`) + Upstash Redis readiness returned HTTP `200` (`READY`); live production `api.wynkie.in/api/v1/health`, `/readiness`, and `shop.wynkie.in/api/v1/health` returned `200`. |
| Phone OTP Authentication & Session Persistence | **PASS** | Verified end-to-end in real Chrome (`http://localhost:3000/login` -> Dev OTP hint Fill -> `/`) and reload persistence across `/profile`, `/`, `/messages`, and `/settings`. |
| Google OAuth Login & Signup | **BLOCKED** | Backend `GET /api/v1/auth/providers` returns `200` with dynamic Supabase check, but target Supabase project (`urzdpqitwtliccgjrufh.supabase.co`) has `external.google: false` and `SUPABASE_SERVICE_ROLE_KEY` is not set (`hasServiceRoleKey: false`). Clicking `Continue with Google` shows an honest inline unavailable message instead of triggering a broken external OAuth redirect. |
| Customer Profile & Vendor Storefront Profiles | **PASS** | `/profile` (`Pooja Verma`, `@pooja_verma_p6`, `2 Posts`, `2 Followers`, `3 Following`) persists across reload; `/shops/theobroma-bakery-cafe` renders store identity, `Artisanal Country Sourdough Loaf`, `Belgian Chocolate Truffle Cake (500g)`, and opens scrollable `ProductDetailModal` (`body` overflow locked). `UserRepository.getUserPublicProfile` invalid `isActive` filter fixed. |
| Home Feed, Social Actions & Post Lifecycle | **PASS** | Fixed React StrictMode shared-Set race condition in `shop/src/features/home/HomePage.jsx` (`feedRequestIdRef`). Verified Like (`Unlike`), Bookmark (`Remove Bookmark`), Comment persistence across full page reload, and `CreateModal` post creation -> `Archive` -> `Archive and Trash` -> trash cleanup. |
| Wynks (`/reels`) Commerce & Playback | **PASS** | Fixed `apiClient.js` `AbortError` -> `TIMEOUT` misclassification and `ReelsPage.jsx` abort guard so StrictMode cancellations no longer render `"Couldn't load Wynks"`. Verified mute toggle, caption `More`/`Less`, click-to-pause hiding linked product tiles, `Wynk options` modal (`Share`, `Copy link`, `Hide product suggestions`, `Report`, `Block creator`), and quick-add to cart. |
| Store-to-DM & Direct Messaging + SSE | **PASS** | Fixed missing `SSEManager.unregisterUserClient` method (`backend/src/infrastructure/realtime/sseManager.js`) that caused `uncaughtException` on client disconnect, plus `MessagesPage.jsx` `resolvingKeyRef` StrictMode cleanup trap that stalled `/messages?vendorId=...`. Verified Store-to-DM redirect to `/messages/:id`, `"Live"` indicator, message send, and reload persistence. |
| Cart, Coupons, Checkout, POD Order & Cancel | **PASS** | Fixed `PaymentIntent` status `'AWAITING_DOORSTEP_QR_PAYMENT'` (respecting `@db.VarChar(30)` & `chk_pi_status`) in `payment.service.js`, and invalid `listingType` select in `order.service.js`. Verified `WYNKIE20` coupon (`-₹119.80`), `/checkout`, Digital POD placement (`Total ₹508.20`), `/orders/:id` render, and pre-acceptance cancellation cleanup (`CANCELLED`). |
| Settings, Addresses, Privacy & Theme Toggle | **PASS** | Verified `/settings` (`Account`, `Addresses`, `Privacy` tabs) and Dark/Light theme logo & token switch in Chrome. |
| Live Cashfree Hosted Checkout Page | **NOT TESTED** | Cashfree sandbox credentials are configured (`hasCashfreeAppId: true`, `hasCashfreeSecret: true`, `cashfreeEnv: "sandbox"`), and gateway/webhook unit suites pass, but completing an interactive hosted Cashfree payment page in Chrome was not executed. |

---

## 2. Critical Bugs Diagnosed & Fixed During Recovery

1. **SSE Client Disconnect Server Crash (`backend/src/infrastructure/realtime/sseManager.js`)**
   - `registerUserClient` registered `req.on('close', () => this.unregisterUserClient(userContext.id, clientId))`, while `unregisterUserClient` did not exist on `SSEManager`. Any browser navigation/reload closing the SSE connection threw `TypeError: this.unregisterUserClient is not a function` and crashed the Node process.
   - Added shared `_unregisterClientFromMap(clientMap, targetKey, clientId)` used by both `unregisterConversationClient` and `unregisterUserClient`, plus regression test coverage in `backend/tests/phase6-social-lifecycle-blocks.test.js`.
2. **React StrictMode Race Conditions in Shop (`shop/src/services/api/apiClient.js`, `ReelsPage.jsx`, `HomePage.jsx`, `MessagesPage.jsx`)**
   - `apiClient.js` converted caller-aborted `AbortError` requests into `ApiError('Request timed out or was cancelled', 'TIMEOUT', 408)`, causing `ReelsPage` to display `"Couldn't load Wynks"` on StrictMode remounts. Preserved `AbortError` when `fetchOptions.signal?.aborted` is true and guarded `ReelsPage` state updates on aborted calls.
   - `HomePage.jsx` cleared and mutated a shared `seenPostIdsRef.current` across overlapping initial fetches, allowing the second fetch to deduplicate out every post into `[]`. Added `feedRequestIdRef` supersession tracking and local `Set` deduplication.
   - `MessagesPage.jsx` set `resolvingKeyRef.current = requestKey` without clearing it on effect cleanup, causing the second StrictMode mount to skip execution and leave the UI stuck on `"Opening store conversation..."`. Cleared `resolvingKeyRef.current` in cleanup when cancelled.
3. **Shop JSX Build Blocker (`shop/src/features/profile/components/UnifiedProfileView.jsx`)**
   - Removed duplicate unclosed toast `<div className="fixed top-5 ...">` wrapper so `vite build` compiles cleanly.
4. **Backend Prisma & Constraint Mismatches (`UserRepository.js`, `payment.service.js`, `order.service.js`)**
   - Replaced invalid `vendor: { isActive: true, verificationStatus: 'VERIFIED' }` in `UserRepository.getUserPublicProfile` with valid schema filters (`status: 'ACTIVE'` and verified/approved check).
   - Updated `DIGITAL_POD` `PaymentIntent` initial status in `payment.service.js` to `'AWAITING_DOORSTEP_QR_PAYMENT'` (satisfies both `@db.VarChar(30)` and PostgreSQL `chk_pi_status`).
   - Replaced non-existent `VendorListing.listingType` select in `order.service.js` with `catalogProduct: { select: { verticalType: true } }`.
5. **Auth Provider Capabilities & Pooler Hardening (`auth.routes.js`, `auth.controller.js`, `auth.service.js`, `authService.js`, `databaseConfig.js`, `render.yaml`)**
   - Added public `GET /api/v1/auth/providers` endpoint caching Supabase `/auth/v1/settings` capability flags without exposing secrets, wired into Shop `LoginPage.jsx`, `AuthModal.jsx`, and `AuthCallbackPage.jsx`.
   - Set `DEFAULT_SESSION_POOLER_MAX` to `5` in `databaseConfig.js` and updated `render.yaml` `DB_POOL_MAX` from `"15"` to `"5"`.
6. **Dead Code Removal**
   - Deleted unused `shop/src/config/demoData.js` (0 references across `shop/`).

---

## 3. Automated Test, Build & Validation Results (Latest Final Runs)

| Check | Result | Scope & Counts |
| :--- | :--- | :--- |
| Prisma Schema Validate (`npx prisma validate --config=backend/prisma.config.js --schema=backend/prisma/schema.prisma`) | **PASS** | Schema valid, `0` errors. |
| Root Monorepo Test Suite (`CI=true npm test`) | **PASS** | `backend` `test:platform`: `683/683` passed (`0` failed); `marketing`: `1` file, `5/5` passed; `shop`: `17` files, `93/93` passed; `vendor`: `1` file, `5/5` passed; `admin`: `1` file, `5/5` passed; `delivery`: `1` file, `11/11` passed. |
| Backend Core Suite (`npm --prefix "backend" run test`) | **PASS** | `35` suites, `115/115` tests passed (`0` failed). |
| Backend Phase 6, Auth, TLS, Cashfree & SSE Targeted Suites (`node --test ...`) | **PASS** | `39` suites across 10 test files, `136/136` tests passed (`0` failed). |
| Shop Production Build (`CI=true npm --prefix "shop" run build`) | **PASS** | Vite `6.4.6` transformed `2176` modules cleanly in `2.49s`. |

---

## 4. Known External Blockers / Prerequisites for Production Promotion

1. **Enable Google OAuth in Supabase Dashboard:** In the target Supabase project auth settings, configure Google Client ID & Secret so `/auth/v1/settings` returns `external.google: true`; once enabled, `GET /api/v1/auth/providers` and Shop Google OAuth buttons will activate automatically within the 60s cache TTL.
2. **Do Not Merge or Deploy Yet:** Changes remain isolated on `chore/phase6-functional-stabilization` for PR review before merging into `main` or deploying to Render/Vercel.

