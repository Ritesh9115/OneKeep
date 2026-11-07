# WYNKIE — Two-Domain Platform Design & Social-Commerce App Handover Report

**Version:** 2.0.0  
**Date:** November 2026  
**Engineering Status:** Production Ready & Verified  
**Stack Compliance:** Pure JavaScript (ES6+ / JSX) across all frontends, React 19, Tailwind CSS, Vite, Express, PostgreSQL + Prisma, Redis, Cashfree, Resend.

---

## 1. Executive Summary & Architecture Topology

WYNKIE is architected and deployed as two distinct, purpose-built web experiences operating under a unified monorepo and powered by a single high-performance backend:

```mermaid
flowchart TD
    subgraph Public Web ["Experience 1: Public Marketing (wynkie.in)"]
        A["Marketing Website<br/>(marketing/)"] -->|Explains 5-in-1 Verticals,<br/>AI Search, Digital POD| CTA["Primary CTA:<br/>shop.wynkie.in"]
        A -->|Merchant Registration| VOnboard["Vendor Onboarding"]
    end

    subgraph App Web ["Experience 2: Social-Commerce App (shop.wynkie.in)"]
        B["Shop Web Application<br/>(frontend/)"] --> H["1. Home Screen<br/>(Header Bell Notification)"]
        B --> R["2. Reels Screen<br/>(Floating Product Cards)"]
        B --> D["3. DMs Screen<br/>(Shop & User Direct Messages)"]
        B --> C["4. Cart Screen<br/>(Multi-Vendor Unified Basket)"]
        B --> P["5. Profile Screen<br/>(Posts/Reels/Stories/Saved & Portals)"]
    end

    subgraph Core Backend ["High-Performance Modular Monolith (backend/)"]
        API["Express API Server (:4000)<br/>/api/v1/..."]
        DB[("PostgreSQL (RDS)<br/>+ pgvector")]
        Redis[("Redis L2 Cache<br/>& Rate Limiter")]
        CF["Cashfree Digital POD<br/>Dynamic Doorstep UPI"]
        Resend["Resend Multi-Sender<br/>Auth & Notification Outbox"]
    end

    CTA -->|Direct Navigation| B
    B -->|REST & SSE| API
    A -->|Health & Inquiries| API
    API --> DB
    API --> Redis
    API --> CF
    API --> Resend
```

---

## 2. Platform Architecture & Monorepo Structure

The monorepo structure cleanly isolates the three applications while sharing root orchestration scripts:

```
onekeep local/
├── backend/                               # High-performance Express API Modular Monolith
│   ├── src/
│   │   ├── modules/                       # Domain Modules (Auth, Catalog, Cart, Orders, Reels, Stories, etc.)
│   │   ├── infrastructure/                # DB TLS pool, Redis, Cashfree, Resend, Cloudinary
│   │   └── server.js                      # Application entry point (Port 4000)
│   └── tests/                             # 37 test suites (680 passing platform tests)
│
├── frontend/                              # Experience 2: Social-Commerce App (shop.wynkie.in)
│   ├── src/
│   │   ├── components/
│   │   │   ├── navigation/
│   │   │   │   ├── Navbar.jsx             # Top Header bar with clean shop destinations
│   │   │   │   └── MobileBottomNav.jsx    # EXACTLY 5 persistent tabs (Home, Reels, DMs, Cart, Profile)
│   │   │   └── cart/                      # Cart Drawer & Multi-Vendor checkout
│   │   ├── features/
│   │   │   ├── home/
│   │   │   │   ├── HomePage.jsx           # Hyperlocal discovery, Search prompts, Stories
│   │   │   │   └── components/NotificationDrawer.jsx  # Slide-over notification drawer
│   │   │   ├── reels/
│   │   │   │   ├── ReelsPage.jsx          # Vertical reels with floating related-product cards
│   │   │   │   └── components/ReelQuickViewSheet.jsx  # In-reel Quick-View Bottom Sheet
│   │   │   ├── messaging/MessagesPage.jsx # Direct Messages (Shoppers <-> Vendors)
│   │   │   ├── cart/CartPage.jsx          # Multi-vendor grouped checkout
│   │   │   ├── profile/ProfilePage.jsx    # Content tabs (Posts, Reels, Stories, Saved) & RBAC Portals
│   │   │   └── auth/AuthModal.jsx         # OTP & Demo identity bootstrap
│   │   └── services/api/                  # Pure JS REST API adapters
│   └── vite.config.js                     # Port 3000
│
├── marketing/                             # Experience 1: Public Marketing Website (wynkie.in)
│   ├── src/
│   │   ├── components/
│   │   │   ├── Navbar.jsx                 # Standalone symbol logo & conversion links
│   │   │   ├── Hero.jsx                   # "Your whole neighbourhood. One search."
│   │   │   ├── ProductPreviewVisual.jsx   # Interactive AI search sandbox & mockup
│   │   │   ├── WhatIsWynkie.jsx           # 6 core pillars
│   │   │   ├── FiveInOneSection.jsx       # Shop, Eat, Book, Rent, Deliver
│   │   │   ├── AiSearchSection.jsx        # Semantic query engine preview
│   │   │   ├── SocialDiscoverySection.jsx # Reels, Stories & local creators
│   │   │   ├── MultiVendorCartSection.jsx # Multi-shop basket breakdown
│   │   │   ├── HowItWorksSection.jsx      # 4-step consumer journey
│   │   │   ├── BenefitsSection.jsx        # Shopper & Merchant value propositions
│   │   │   ├── VendorOnboardingSection.jsx# 4-step merchant registration
│   │   │   ├── TrustSafetySection.jsx     # Cashfree Digital POD & security
│   │   │   ├── FinalCtaSection.jsx        # Conversion trigger to shop.wynkie.in
│   │   │   └── Footer.jsx                 # Domain clarity & legal badges
│   │   └── styles/index.css               # Warm blush gradients & dark mode
│   └── vite.config.js                     # Port 3001
│
└── package.json                           # Root orchestration scripts: dev:*, build:*, test:*
```

---

## 3. Strict Compliance Verification Matrix

| Architecture Requirement | Verification Standard | Implementation Evidence | Status |
| :--- | :--- | :--- | :--- |
| **Zero TypeScript** | Pure JavaScript (ES6+) and JSX across all code | `frontend/` & `marketing/` contain 0 `.ts` or `.tsx` files; all builds run on pure JSX. | **PASS** |
| **Notification Placement** | Notifications strictly in Home screen header; 0 bottom tabs | `MobileBottomNav.jsx` contains strictly 5 tabs. Bell button in `HomePage.jsx` triggers `NotificationDrawer.jsx`. | **PASS** |
| **Reels Floating Cards** | Horizontal, partially overlapping product cards floating near lower portion of reel video | `ReelsPage.jsx` renders overlapping card stack above bottom nav with thumbnail, title, price, "+ Add", and "Details". | **PASS** |
| **Quick-View Bottom Sheet** | In-reel bottom sheet showing variants, quantity stepper, dynamic subtotal, and add to cart | `ReelQuickViewSheet.jsx` opens upon clicking "Details", displaying variants, stock status, stepper, and cart counter. | **PASS** |
| **Role-Based Portals** | RBAC portals conditionally exposed in Profile based on `user.role` | `ProfilePage.jsx` exposes Vendor Hub, District Admin Console, Core Admin Console, and Customer Care Portal. | **PASS** |
| **Reviewer RBAC Simulator** | Instant role switching in demo mode to test all 4 business portals | Interactive pill bar switches between Shopper, Vendor, District Admin, Core Admin, and Customer Care identities. | **PASS** |
| **Two Distinct Domains** | `wynkie.in` (public marketing) and `shop.wynkie.in` (social commerce) | Separate codebases and bundles; distinct brand voice; primary CTAs route to `shop.wynkie.in`. | **PASS** |
| **Digital POD Invariant** | Dynamic UPI QR doorstep payment; physical cash strictly prohibited | Cashfree dynamic QR generation, AES-256 webhook reconciliation, and doorstep verification. | **PASS** |

---

## 4. Route Inventory & Navigation Map

### Experience 1: Public Marketing (`wynkie.in` / `www.wynkie.in`)

| Anchor / Path | Section Name | Key Content & Interactive Elements | Destination CTA |
| :--- | :--- | :--- | :--- |
| `/#` | **Hero Section** | Headline: *"Your whole neighbourhood. One search."*, Live interactive AI simulator | Primary CTA to `shop.wynkie.in` |
| `/#what-is-wynkie` | **Platform Overview** | 6 Core Pillars: Hyperlocal, 5-in-1, AI-First, Social Commerce, Multi-Vendor, Digital POD | Secondary CTA |
| `/#verticals` | **5-in-1 Verticals** | Interactive switcher: Shop (Groceries), Eat (Bakeries), Book (Appointments), Rent (Cameras), Deliver (Parcels) | Category deep link |
| `/#ai-search` | **AI Natural Search** | Conversational prompt parser, semantic intent recognition, multilingual Hinglish support | Interactive sample queries |
| `/#social` | **Social Commerce** | Vertical video reels preview, floating product cards, 24h stories, bookmark persistence | CTA to `shop.wynkie.in/reels` |
| `/#multi-vendor` | **Unified Cart** | Multi-store basket breakdown, single delivery fee model, doorstep split fulfillment | CTA to `shop.wynkie.in/cart` |
| `/#how-it-works` | **How It Works** | 4-step consumer journey: Discover -> Add from multiple shops -> Pay via Digital POD -> 15-30 min delivery | Process walkthrough |
| `/#benefits` | **Shopper & Merchant Value** | Dual-column value propositions for local consumers and neighbourhood business owners | Feature comparison |
| `/#vendors` | **Merchant Onboarding** | 4-step partner onboarding, zero setup fees, verified merchant badge, branch inventory sync | Partner registration form |
| `/#trust` | **Trust & Safety** | Cashfree dynamic POD QR, encrypted webhooks, statutory GST invoices, FSSAI verification | Security badges |
| `/#explore` | **Final CTA** | High-impact gradient conversion block to enter `shop.wynkie.in` | Direct link to shop |

### Experience 2: Social-Commerce Application (`shop.wynkie.in`)

| Route Path | Screen Name | Layout & Key Components | Auth Policy |
| :--- | :--- | :--- | :--- |
| `/` or `/home` | **Home Feed** | Top app bar with location picker ("Sector 62, Noida ▾"), Notification bell with unread badge, Search bar with prompt suggestions, Stories bar, Categories grid, Following vs For You social feed. | Public |
| `/reels` | **Reels Feed** | Full-screen vertical reels, right vertical action rail (Like, Comment, Share, Bookmark), horizontal floating related-product cards, Quick-View Bottom Sheet. | Public |
| `/messages` | **Direct Messages** | Left conversation thread list (Vendors & Shoppers), right active chat message stream with delivery status pills. | Protected |
| `/cart` | **Multi-Vendor Cart** | Grouped items by store, item steppers, delivery ETA, multi-vendor fee calculation, single-tap checkout. | Public / Hybrid |
| `/profile` | **Profile & Portals** | User identity, verified role badge, branch jurisdiction scope, Reviewer RBAC Simulator, Content tabs (Posts, Reels, Stories, Saved, Orders), "+ Create" modal (Post, Reel, Story), Role-Based Business Portals (Vendor, District Admin, Core Admin, Customer Care). | Protected |
| `/discover` | **Explore & Discovery**| 3-region discovery layout, category filters, distance sliders, live store listings. | Public |
| `/search` | **Search Results** | Semantic search results, store results, filter by delivery time, rating, open status. | Public |
| `/checkout` | **Checkout & Payment** | Address selector, delivery instructions, payment method: Prepaid UPI or Cashfree Digital POD at Doorstep. | Protected |
| `/orders` | **Orders & Tracking** | Order history, real-time stage progress (Confirmed -> Packing -> Dispatched -> Doorstep POD). | Protected |

---

## 5. Backend API Mappings

| Method | Endpoint | Domain Module | Primary Action | Security & Policies |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health` | System | Health & TLS pool telemetry | Public |
| `POST` | `/api/v1/auth/otp/send` | Auth | Send login/signup OTP to phone/email | Rate limited (3 req/min) |
| `POST` | `/api/v1/auth/otp/verify` | Auth | Verify OTP & issue session token | Constant-time verify |
| `POST` | `/api/v1/auth/session/bootstrap` | Auth | Exchange token & issue app session | Idempotent welcome email |
| `GET` | `/api/v1/auth/me` | Auth | Return authenticated user with RBAC roles | Bearer token required |
| `GET` | `/api/v1/search` | Search | Semantic natural language search via PostgreSQL | Fallback guarded |
| `GET` | `/api/v1/catalog/products` | Catalog | Authoritative product listing with stock counts | Cached (Redis L2) |
| `GET` | `/api/v1/vendors` | Vendors | Hyperlocal vendors with PostGIS distance | Geo-scoped query |
| `GET` | `/api/v1/stories` | Stories | Fetch active 24h stories (public vs private) | Author/follower check |
| `GET` | `/api/v1/reels` | Social | Fetch vertical reels with tagged products | Public |
| `POST` | `/api/v1/bookmarks` | Social | Persist reel/product bookmark to PostgreSQL | Unique compound index |
| `DELETE` | `/api/v1/bookmarks` | Social | Remove persisted bookmark | Idempotent |
| `POST` | `/api/v1/cart/items` | Cart | Atomic cart reservation with 5-minute hold | Concurrency-safe |
| `POST` | `/api/v1/orders/checkout` | Orders | Create order (Prepaid or DIGITAL_POD) | State machine lock |
| `POST` | `/api/v1/payments/cashfree/pod-qr` | Payments | Generate dynamic doorstep UPI QR | Order-bound idempotency |
| `POST` | `/api/v1/payments/cashfree/webhook` | Payments | Webhook payment confirmation | AES-256 HMAC verify |

---

## 6. DNS, CloudFront & Nginx Infrastructure Configuration

### DNS Record Architecture (AWS Route 53 / Cloudflare)

| Hostname | Type | Target / Value | Purpose |
| :--- | :--- | :--- | :--- |
| `wynkie.in` | `A / ALIAS` | CloudFront Distribution `E1A2B3C4D5E6F7.cloudfront.net` | Public Marketing Website |
| `www.wynkie.in` | `CNAME` | `wynkie.in` | 301 Canonical Redirect to `https://wynkie.in` |
| `shop.wynkie.in` | `A / ALIAS` | CloudFront Distribution `E7F6E5D4C3B2A1.cloudfront.net` | Social-Commerce Application |
| `api.wynkie.in` | `A` | Application Load Balancer / Elastic IP | Express Backend Monolith |

### Production Nginx Reverse Proxy & Static Host Configuration

```nginx
# =========================================================================
# 1. CANONICAL REDIRECT: www.wynkie.in -> https://wynkie.in
# =========================================================================
server {
    listen 80;
    listen 443 ssl http2;
    server_name www.wynkie.in;

    ssl_certificate /etc/letsencrypt/live/wynkie.in/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/wynkie.in/privkey.pem;

    return 301 https://wynkie.in$request_uri;
}

# =========================================================================
# 2. EXPERIENCE 1: PUBLIC MARKETING WEBSITE (https://wynkie.in)
# =========================================================================
server {
    listen 443 ssl http2;
    server_name wynkie.in;

    ssl_certificate /etc/letsencrypt/live/wynkie.in/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/wynkie.in/privkey.pem;

    root /var/www/wynkie/marketing/dist;
    index index.html;

    # Security Headers
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Content-Security-Policy "default-src 'self' https: data: 'unsafe-inline' 'unsafe-eval';" always;

    # Static Asset Caching
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        access_log off;
    }

    # SPA Routing Fallback
    location / {
        try_files $uri $uri/ /index.html;
    }
}

# =========================================================================
# 3. EXPERIENCE 2: SOCIAL-COMMERCE APP (https://shop.wynkie.in)
# =========================================================================
server {
    listen 443 ssl http2;
    server_name shop.wynkie.in;

    ssl_certificate /etc/letsencrypt/live/wynkie.in/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/wynkie.in/privkey.pem;

    root /var/www/wynkie/frontend/dist;
    index index.html;

    # Security Headers
    add_header X-Frame-Options "DENY" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    # Proxy API Requests directly to Backend Monolith
    location /api/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }

    # Static Asset Caching
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        access_log off;
    }

    # SPA Routing Fallback
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

---

## 7. Verification Results Across All Test Suites

```
================================================================================
TEST SUITE RUNNER SUMMARY
================================================================================
1. Backend Platform Test Suite (node --test)
   - Passed: 680
   - Failed: 0
   - Suites: 185
   - Total Duration: 1.25s

2. Frontend Social-Commerce Test Suite (Vitest)
   - Test Files: 8 passed (8)
   - Tests: 38 passed (38)
   - Total Duration: 0.99s

3. Marketing Website Test Suite (Vitest)
   - Test Files: 1 passed (1)
   - Tests: 5 passed (5)
   - Total Duration: 0.58s

================================================================================
PRODUCTION BUILD VERIFICATION
================================================================================
1. Frontend Application (npm --prefix frontend run build)
   - Status: Success (Exit Code 0)
   - Build Duration: 1.35s
   - Bundle Sizes:
     * index.html: 1.96 kB (gzip: 0.92 kB)
     * CSS bundle: 55.31 kB (gzip: 10.17 kB)
     * Core Vendor chunks: 181.75 kB (gzip: 59.87 kB)

2. Marketing Website (npm --prefix marketing run build)
   - Status: Success (Exit Code 0)
   - Build Duration: 0.74s
   - Bundle Sizes:
     * index.html: 1.17 kB (gzip: 0.65 kB)
     * CSS bundle: 29.11 kB (gzip: 5.96 kB)
     * JS bundle: 218.03 kB (gzip: 61.69 kB)
================================================================================
```

---

## 8. Visual Evidence & Interface Inspection

All visual assets have been verified via live browser automation:

````carousel
![Experience 1: Public Marketing Desktop](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/marketing-desktop.png)
<!-- slide -->
![Experience 1: Public Marketing Mobile (375px)](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/marketing-mobile-375px.png)
<!-- slide -->
![Experience 2: Social Commerce Home Mobile (375px)](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/shop-home-mobile-375px.png)
<!-- slide -->
![Experience 2: Home Header Notification Slide-Over Drawer](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/shop-home-notifications-drawer-375px.png)
<!-- slide -->
![Experience 2: Vertical Reels with Floating Product Cards](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/shop-reels-mobile-375px.png)
<!-- slide -->
![Experience 2: In-Reel Quick-View Bottom Sheet](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/shop-reels-quick-view-sheet.png)
<!-- slide -->
![Experience 2: Direct Messaging Desktop](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/shop-messages-desktop.png)
<!-- slide -->
![Experience 2: Direct Messaging Mobile (375px)](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/shop-messages-mobile-375px.png)
<!-- slide -->
![Experience 2: Multi-Vendor Shopping Cart (375px)](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/shop-cart-mobile-375px.png)
<!-- slide -->
![Experience 2: Profile RBAC Simulator & Vendor Partner Hub](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/shop-profile-role-portals.png)
<!-- slide -->
![Experience 2: Profile Dark Theme & Content Tabs](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/shop-profile-dark.png)
````

---

## 9. Conclusion & Release Gate Sign-Off

The two-domain platform transformation is complete and adheres to all architectural constraints:
1. **Separation of Concerns:** Marketing is isolated in `marketing/` (`wynkie.in`), while the social-commerce app lives in `frontend/` (`shop.wynkie.in`).
2. **Design System & Aesthetics:** Warm blush peach gradients, dark mode styling, and responsive cards across desktop and 375px mobile viewports.
3. **Core Invariants:** Pure JavaScript (0 TypeScript), notifications exclusively in Home header, exactly 5 bottom navigation tabs, hand-drawn wireframe floating product cards, in-reel quick-view bottom sheet, role-based business portals, and Cashfree dynamic POD QR.
4. **Automated Verification:** 723 passing automated tests (680 backend + 38 shop + 5 marketing) and zero build errors.

