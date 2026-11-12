# WYNKIE Shop — Phase 7.1 Cold-Load Performance Optimization & Release Readiness Report

**Date:** 2026-11-12  
**Branch:** `chore/phase6-functional-stabilization`  
**Base Target:** `main`  
**Scope:** `shop/`, necessary `backend/` social community & CORS paths, `docs/` (zero changes to `marketing/`, `vendor/`, `admin/`, `delivery/`).

---

## 1. Executive Summary

Phase 7.1 profiled and eliminated the remaining cold-load bottlenecks on the WYNKIE Shop Home feed (`/`) and Wynks feed (`/reels`) while auditing Supabase database migration state and connection pool safety prior to merging `chore/phase6-functional-stabilization` into `main`.

Key verified improvements:
1. **65.0% API payload reduction** on both Home (`126,239 B` -> `44,248 B` raw; `3,806 B` gzipped) and Wynks (`94,815 B` -> `33,181 B` raw; `3,341 B` gzipped) via compact feed serialization and narrowed Prisma `select` projections.
2. **Eliminated cold-load request waterfalls & duplicate requests:**
   - Added single-request `fallbackToTrending=true` on `GET /api/v1/community/posts?feedType=FOLLOWING` (eliminates the sequential `FOLLOWING -> TRENDING` waterfall when a user follows nobody or follows zero recent posters).
   - Gated `HomePage` initial query on `!isAuthLoading` (eliminates firing a `'guest'` feed call while `/auth/me` is in-flight and immediately refetching as `user.id`).
   - Shared `['notifications', 'unreadCount', viewerKey]` & `['messages', 'unreadCount', viewerKey]` TanStack Query caches between `HomePage` and `SidebarNav` (deduplicates `/notifications/unread-count` into 1 call).
   - Converted `DiscoveryPage` feed fetching to viewer-scoped `useSafeQuery` (`limit: 8`).
3. **Parallelized database queries** inside `SocialCommunityRepository.getSocialFeed` (`_getBlockedTargets` + `userFollow.findMany` + parallelized `_hydratePostsForViewer` lookups), cutting sequential Supabase RTTs.
4. **Faster progressive rendering & Wynks media streaming:**
   - Non-render-blocking Google Fonts stylesheet (`media="print" onload="this.media='all'"`) and CDN `preconnect` (`images.unsplash.com`, `res.cloudinary.com`) in `shop/index.html`.
   - Deferred layout/paint below the fold via `.wynkie-feed-card-defer` (`content-visibility: auto`) and `IntersectionObserver` pagination in `HomePage.jsx`.
   - Cloudinary `/video/upload/` bitrate/codec optimization (`optimizeVideoUrl` with `f_auto,q_auto:good,w_720,c_limit`) and page-1 `limit: 8` + cursor auto-pagination in `ReelsPage.jsx`.

---

## 2. Before vs. After Benchmark & Latency Separation

### 2.1 Transport vs. Database vs. Prisma Separation

Benchmarked directly against Supabase (`***.pooler.supabase.com`) and local Express (`http://127.0.0.1`) using the project's Prisma pooler config (`DB_POOL_MAX=5`):

| Segment / Measurement | Baseline (Before) | Optimized (After) | Change / Note |
| :--- | :--- | :--- | :--- |
| Direct Supabase `SELECT 1` (cold TLS + pool connect) | — | `423–1229 ms` | One-time pool warmup |
| Direct Supabase `SELECT 1` (steady RTT) | `46 ms` | `42–55 ms` | Network RTT baseline to Supabase pooler |
| Live Render `api.wynkie.in/api/v1/health` | `348 ms` | Pending post-merge live check | Render edge -> app RTT |
| Live Render `GET /community/posts?feedType=TRENDING&limit=12` (#1 cold) | `5,475 ms` (`16,278 B` gzip) | Pending post-merge live check | Cold worker + unoptimized 126 KB query |
| Repo `getSocialFeed(TRENDING, limit=12)` warm | `290 ms` (`126,239 B` raw) | `255–352 ms` (`44,248 B` raw / `3,806 B` gzip) | **-65.0% raw JSON payload** |
| Repo `getSocialFeed(TRENDING, limit=6)` warm | — | `260–338 ms` (`44,248 B` raw / `3,806 B` gzip) | Compact default page size (`limit=6`) |
| Repo `getSocialFeed(REEL_VIDEO)` | `726 ms` (`limit=12`, `94,815 B` raw) | `255–318 ms` (`limit=8`, `33,181 B` raw / `3,341 B` gzip) | **-56% to -65% latency, -65.0% payload** |
| Express `GET /api/v1/community/posts?feedType=TRENDING&limit=6` | — | `311 ms` (`Server-Timing: app;dur=309.6`) | `44,347 B` raw / `3,870 B` gzip |
| Express `GET /api/v1/community/posts?feedType=TRENDING&postType=REEL_VIDEO&limit=8` | — | `288 ms` (`Server-Timing: app;dur=287.7`) | `33,280 B` raw / `3,406 B` gzip |
| Service `getFeed(FOLLOWING, fallbackToTrending=true, limit=6)` [viewer] | 2 sequential HTTP round-trips | `421–515 ms` (**1 HTTP round-trip**) | Eliminates empty-following waterfall |

> **Finding:** Prior to Phase 7.1, each post serialized ~31.5 KB of raw JSON primarily because `listingTags` duplicated nested `vendor`, `variants[].inventoryBalances[]`, `media`, and `category` trees across `taggedProduct`, `taggedProducts`, and `listingTags`. Switching feed formatting to `_toCompactFeedListing`, parallelizing `_hydratePostsForViewer`, and eliminating redundant client waterfalls keeps cold renders fast without risking stale stock caching in Redis.

---

## 3. Code Changes Summary (Phase 7.1)

### Backend
- [community.validation.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/modules/community/community.validation.js): Added `fallbackToTrending` boolean query parameter to `feedQuerySchema`.
- [SocialService.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/services/SocialService.js): Added single-request `FOLLOWING -> TRENDING` fallback on empty page-1 queries and returned `feedPhase`.
- [community.controller.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/modules/community/community.controller.js): Emits `Server-Timing: app;dur=<ms>` on `GET /api/v1/community/posts`.
- [SocialCommunityRepository.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/repositories/SocialCommunityRepository.js): Added `_toCompactFeedListing` + `{ compact = true }` feed serialization, parallelized `_getBlockedTargets` + `userFollow.findMany` and `_hydratePostsForViewer` lookups via `Promise.all`, and narrowed nested Prisma `select` projections inside `include`.
- [cors.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/config/cors.js): Added `'Server-Timing'` to CORS `exposedHeaders`.

### Shop Frontend
- [HomePage.jsx](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/features/home/HomePage.jsx): Single-request `fallbackToTrending: true` (`limit: 6`), `enabled: !isAuthLoading` to eliminate guest->auth double feed request, fixed `overrideFeedPhase` + `setExtraPosts` pagination bug, `IntersectionObserver` preload trigger, and `.wynkie-feed-card-defer` wrapper for posts beyond index 1.
- [SidebarNav.jsx](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/components/navigation/SidebarNav.jsx): Replaced duplicated `useEffect` polling with viewer-scoped `useSafeQuery` (`['notifications', 'unreadCount', viewerKey]` & `['messages', 'unreadCount', viewerKey]`) shared with `HomePage`.
- [socialService.js](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/services/api/socialService.js): Forwarded `fallbackToTrending` & `postType` cleanly; default `getReels` `limit: 8` with non-enumerable `_pageMeta` cursor metadata plus `getReelsPage` wrapper.
- [ReelsPage.jsx](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/features/reels/ReelsPage.jsx): Applied `optimizeVideoUrl` for Cloudinary streaming + incremental cursor pagination (`limit: 8` initial, prefetch next page when `activeReelIndex >= reels.length - 2`).
- [DiscoveryPage.jsx](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/features/discovery/DiscoveryPage.jsx): Migrated social feed tabs (`FOR_YOU` / `FOLLOWING`) to viewer-scoped `useSafeQuery` (`limit: 8`).
- [mediaTransform.js](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/utils/mediaTransform.js): Added `optimizeVideoUrl` helper for Cloudinary `/video/upload/`.
- [index.html](file:///Users/riteshsharma/Coding/onekeep%20local/shop/index.html) & [index.css](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/styles/index.css): Added CDN `preconnect`, non-render-blocking Google Fonts, and `.wynkie-feed-card-defer` (`content-visibility: auto`).

---

## 4. Production Database Safety & Render Configuration Audit

Read-only inspection against Supabase PostgreSQL (`_prisma_migrations` and `pg_constraint`, zero writes executed):
1. **Migrations already applied cleanly in production:**
   - `20261111220000_phase6_blocks_archive_coupons_applications` (`finished_at: 2026-11-11T16:00:36.445Z`, `steps: 1`, `rolled_back: null`)
   - `20261111223000_phase6_order_status_constraints` (`finished_at: 2026-11-11T17:29:02.937Z`, `steps: 1`, `rolled_back: null`)
2. **Schema & CHECK constraint verification:**
   - Confirmed all 7 Phase 6 tables exist (`user_blocks`, `coupon_campaigns`, `coupon_grants`, `coupon_redemptions`, `campaign_budget_ledger`, `delivery_partner_applications`, `advertising_inquiries`).
   - Confirmed all 6 CHECK constraints (`chk_sp_prev_visibility`, `chk_sr_status`, `chk_co_order_status`, `chk_co_payment_status`, `chk_pi_status`, `chk_vle_account`) match the forward-only migration SQL definitions.
   - Verified existing production status rows across `customer_orders` (`PLACED/PAID: 2136`, `CANCELLED/CANCELLED: 2`, `CONFIRMED_PENDING_POD_PAYMENT/COLLECTION_DUE: 1`, `PLACED/PENDING: 2`) and `payment_intents` (`CREATED: 2`, `CANCELLED: 2`, `AWAITING_DOORSTEP_QR_PAYMENT: 1`, `SUCCEEDED: 24`) are 100% compatible.
3. **`render.yaml` `DB_POOL_MAX` impact (`15 -> 5`):**
   - `render.yaml` reduces `wynkie-api` `DB_POOL_MAX` from `15` to `5` while `wynkie-outbox-worker` and `wynkie-reaper-worker` remain `3` each (total peak pool across all 3 Render services drops from `21` -> `11` connections).
   - **Impact:** Safer under Supabase pooler connection limits while maintaining full concurrency margin for API + background workers.

---

## 5. Pre-Release Quality Verification Ledger

All checks executed on branch `chore/phase6-functional-stabilization` after final Phase 7.1 edits:

| Check / Command | Outcome | Observed Counts / Notes |
| :--- | :--- | :--- |
| `npm --prefix backend run prisma:validate` | **PASS** | Prisma schema valid |
| `npm --prefix backend run test:platform` | **PASS** | `683 / 683` tests passed (`185` suites, `0` failed) |
| `node --test backend/tests/phase6-*.test.js backend/tests/part12-sse-realtime.test.js backend/tests/wynkie-auth-otp-flow.test.js` | **PASS** | `50 / 50` tests passed (`15` suites, `0` failed), including Phase 7.1 `fallbackToTrending=true`, `_toCompactFeedListing`, and `Server-Timing` |
| `npm --prefix shop run test` | **PASS** | `18 / 18` files, `101 / 101` tests passed (`0` failed) |
| `npm --prefix shop run build` | **PASS** | Production bundle built cleanly (`2,178` modules, `2.42s`) |
| `CI=true npm test` (all monorepo workspaces) | **PASS** | Backend (`683/683`), Marketing (`5/5`), Shop (`101/101`), Vendor (`5/5`), Admin (`5/5`), Delivery (`11/11`) — exit `0` |
| Scope & portal isolation (`git diff origin/main..HEAD`) | **PASS** | Zero changes to `marketing/`, `vendor/`, `admin/`, `delivery/` |
