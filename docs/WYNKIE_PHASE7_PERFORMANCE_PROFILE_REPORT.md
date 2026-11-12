# WYNKIE SHOP — Phase 7 Performance & Instagram-Inspired Profile UI Report

**Date:** 2026-11-12  
**Branch:** `chore/phase6-functional-stabilization`  
**Scope:** `shop/` customer portal + static `.webp` brand assets in `shop/public/assets/` (`marketing/`, `vendor/`, `admin/`, `delivery/`, backend schemas, auth/checkout/messaging/privacy logic untouched).

---

## 1. Top 3 Performance Bottlenecks Identified & Resolved

1. **Oversized PNG Brand & Image Payloads (~1.4 MB wasted per cold load)**
   - **Before:** Brand wordmarks (`wynkie-logo-light.png` 367 KB, `wynkie-logo-dark.png` 367 KB), mascot runner sprites (`wynkie-mascot-sprite-light.png` 1.1 MB, `wynkie-mascot-sprite-dark.png` 1.1 MB), and `wynkie-favicon` (`Bubbly Orange-Yellow W Logo.png` 439 KB) accounted for `1.4 MB` in Chrome DevTools `ImageDelivery` waste and inflated LCP element render delay (`2,177 ms` on Home cold cache; `3,493 ms` on Wynks cold cache). Tagged product thumbnails (`34x34`) downloaded `w=800` images.
   - **Fix:** Generated optimized WebP assets via `cwebp` (`wynkie-logo-*.webp` 2.6–2.7 KB, `wynkie-mascot-sprite-*.webp` 102–114 KB, `wynkie-mascot-*.webp` 24–26 KB, `wynkie-favicon.webp` 1.1 KB) wired through `branding.js` and `shop/index.html`. Added [mediaTransform.js](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/utils/mediaTransform.js) (`optimizeImageUrl`, `buildImageSrcSet`, `extractPostPosterUrl`) and upgraded `SafeImage` in [ProductPlaceholder.jsx](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/components/ui/ProductPlaceholder.jsx) with width-appropriate `src`, responsive `srcSet`/`sizes`, `loading="lazy"` + `decoding="async"` by default, and `loading="eager"` + `decoding="sync"` + `fetchPriority="high"` for LCP priority images.

2. **Simultaneous Video Loading & Missing Metadata Posters on Wynks / Feed**
   - **Before:** All visible and offscreen `<video>` elements fetched simultaneously with `poster: ""` (ignoring `mediaMetadata.thumbnailUrl` when `mediaAsset.thumbnailUrl` held a video file), showing blank black frames with no retry UI when remote media failed (`ERR_BLOCKED_BY_ORB`).
   - **Fix:**
     - [ReelsPage.jsx](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/features/reels/ReelsPage.jsx): Windowed loading (`activeIndex` = `preload="auto"`, adjacent `±1` = `preload="metadata"` unless `saveData`, far slides = detached `src` & `preload="none"`), `prefersReducedMotion()` awareness, WebP `w=720` poster extraction, and actionable `"Video unavailable · Tap to retry"` recovery overlay over the crisp poster.
     - [SocialPostCard.jsx](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/features/discovery/components/SocialPostCard.jsx): Viewport `IntersectionObserver` defers `<video>` mounting until near viewport (rendering the crisp WebP poster offscreen), honors `saveData`, and displays `"Video preview unavailable"` + `Retry video` over the poster on failure.

3. **Duplicate Initial API/SSE Requests & Zero Cross-Route Query Caching**
   - **Before:** Navigating between Home, Wynks, Search, Personal Profile, and Vendor Storefronts re-fetched all API calls from scratch (`domComplete` waiting on un-cached requests, duplicate `/api/v1/stories` x2, `/api/v1/community/posts` x2, `/api/v1/notifications/unread-count` x3, `/api/v1/messaging/sse-token` x3 + 2 SSE streams).
   - **Fix:** Added viewer-scoped TanStack Query client [queryClient.js](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/lib/queryClient.js) (`appQueryClient`, `useSafeQuery`, `clearViewerQueryCache`) wired into [App.jsx](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/App.jsx) and [AuthContext.jsx](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/context/AuthContext.jsx) (clearing all cached queries on login/signup/logout). Migrated stories, home feed, notifications, search, reels, and profile/storefront queries while keeping live cart/pricing (`ProductDetailPage` `staleTime: 0`) and checkout fresh, and consolidated notifications SSE into `SidebarNav` via `wynkie:notifications-updated`.

---

## 2. Chrome DevTools Measured Results (Before vs. After)

Measured against local `http://localhost:3000` proxied to local backend (`localhost:4000`, Supabase PostgreSQL) with signed-in user Pooja Verma (`@pooja_verma_p6`):

| Route | Metric | Before (Baseline) | After Optimization | Delta |
| :--- | :--- | :--- | :--- | :--- |
| Home `/` (Cold cache) | ImageDelivery Waste | `1.4 MB` | `65.2 kB` | **-95.3%** |
| Home `/` (Cold cache) | Element Render Delay | `2,177 ms` | `59 ms` | **-97.3%** |
| Home `/` (Cold cache) | RenderBlocking FCP Savings | `105 ms` | `140 ms` (fonts CSS) | Font CSS |
| Home `/` (Cold cache) | Duplicate `/stories`, `/posts`, SSE | `x2`, `x2`, `x3` token / `x2` SSE | `x1`, `x1`, `x1` token / `x1` SSE | Eliminated |
| Home `/` (Cold cache) | CLS | `0.00` | `0.00` | Preserved |
| Home `/` (Warm cache) | Element Render Delay | `1,669 ms` | `59 ms` | **-96.5%** |
| Home `/` (Warm cache) | ImageDelivery Waste | Flagged | `0 B` (no warning) | **-100%** |
| Wynks `/reels` (Cold) | LCP | `3,841 ms` | `3,325 ms` | **-13.4%** |
| Wynks `/reels` (Cold) | Element Render Delay | `3,493 ms` | `68 ms` | **-98.1%** |
| Wynks `/reels` (Cold) | ImageDelivery Waste | `1.4 MB` | `65.2 kB` | **-95.3%** |
| Profile `/profile` (Cold) | ImageDelivery Waste / Render Delay | `1.4 MB` / unoptimized | `65.2 kB` / `43 ms` | **-95.3%** |
| Storefront `/shops/theobroma-bakery-cafe` | ImageDelivery Waste / Render Delay | `1.4 MB` / unoptimized | `52.4 kB` / `38 ms` | **-96.3%** |

> [!NOTE]
> Total Cold LCP on Home (`/`: `4,969 ms`, Load delay `4,905 ms`) reflects network RTT to the remote Supabase database before the dynamic feed post JSON arrives to mount post 1's hero image; once fetched, frontend download + decode + paint completes in `2 ms + 59 ms`. In Chrome DevTools warm SPA navigation (`Home -> Profile -> Home`), cached routes render immediately without waiting on API round-trips.

---

## 3. Instagram-Inspired Profile Header UI Polish

Rebuilt **only the Profile Header UI** and optimized grid image delivery in [UnifiedProfileView.jsx](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/features/profile/components/UnifiedProfileView.jsx):
- **Top Identity Bar:** `@username` / `@slug` (with private lock icon when private or store icon + verified badge for vendors) on the left; `Archive and Trash` & `Settings` icon buttons for owners or `MoreHorizontal` overflow menu (Copy link / Report / Block) for visitors on the right.
- **Avatar & Compact Clickable Stats:** Signature orange/amber gradient avatar ring left (`priority`, `w=192` WebP) paired with compact (`max-w-md`) clickable metrics (`Posts`/`Followers`/`Following` for personal; `Listings`/`Wynks`/`Followers`/`Rating` for vendors).
- **Bio & Action Row:** Bold display name, subtle category pill for vendors (`RESTAURANT`), clean bio & location/hours, and balanced equal-height (`h-9`) single-line CTA rows (`Edit Profile`, `Share Profile`, `Orders` for owners; `Follow` / `Following` / `Requested`, `Message`, `Share` for visitors).
- **Real-Data-Only Highlights & Exact Tabs:** Highlights render only when `profile.highlights` contains real entries. Preserved exact tab sets (`POSTS | WYNKS | SAVED` for personal — no Orders tab; `LISTINGS | POSTS | WYNKS | SAVED(owner)` for vendors) and upgraded post/wynk/saved grid thumbnails to extract WebP poster URLs cleanly (`extractPostPosterUrl` + `w=240/480` `srcSet`).

### Responsive Verification (`scrollWidth <= innerWidth`)
Tested in Chrome DevTools across Personal `/profile` and Vendor `/shops/theobroma-bakery-cafe` in both light and dark WYNKIE themes:
- `320px`: `scrollWidth: 320` (`overflowX: false`)
- `360px`: `scrollWidth: 360` (`overflowX: false`)
- `390px`: `scrollWidth: 390` (`overflowX: false`)
- `430px`: `scrollWidth: 430` (`overflowX: false`)
- `768px`: `scrollWidth: 768` (`overflowX: false`)
- `1024px`: `scrollWidth: 1018` (`overflowX: false`)
- `1440px`: `scrollWidth: 1440` (`overflowX: false`)

---

## 4. Verification Results

- `npm --prefix shop run test`: **18 passed (18 files) / 99 passed (99 tests)** — includes new [phase7-performance-profile.test.jsx](file:///Users/riteshsharma/Coding/onekeep%20local/shop/src/test/phase7-performance-profile.test.jsx) (6 tests covering `mediaTransform`, `SafeImage` loading/priority, `ReelsPage` windowed preloading & error recovery overlay, `clearViewerQueryCache` isolation, and Personal & Vendor Instagram header layouts).
- `npm --prefix shop run build`: **Succeeded (`0` errors, built in `2.04s`)**.
- `npm test` (monorepo sequential run across `backend`, `marketing`, `shop`, `vendor`, `admin`, `delivery`): **Exit code `0` (all suites passed: `shop` 18/18 files 99/99 tests, `marketing` 5/5, `vendor` 5/5, `admin` 5/5, `delivery` 11/11, `backend` 37 platform test files exited 0)**.

