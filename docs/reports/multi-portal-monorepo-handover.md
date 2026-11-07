# WYNKIE — Multi-Portal Monorepo Architecture & Domain Handover Report

**Version:** 3.0.0  
**Date:** November 2026  
**Engineering Status:** Complete & Verified Across All 5 Sub-Projects  
**Stack Compliance:** Pure JavaScript (ES6+ / JSX) across all web portals (0 TypeScript), React 19, Tailwind CSS, Vite, Express, Prisma, PostgreSQL + pgvector, Redis, Cashfree, Resend.

---

## 1. Monorepo Directory Structure & Domain Architecture

```
WYNKIE/
│
├── backend/                   → api.wynkie.in (Port 4000)
│   ├── src/                   # 13 Domain Modules (Auth, Catalog, Cart, Orders, Social, etc.)
│   ├── prisma/                # PostgreSQL Schema & Forward Migrations
│   ├── tests/                 # 37 Automated Platform Regression Suites (680 tests)
│   ├── scripts/               # Maintenance, Seed & Operational Scripts
│   └── package.json           # Backend Dependencies & Configuration
│
├── marketing/                 → wynkie.in (Port 3001)
│   ├── src/                   # Public Landing, 5-in-1 Verticals, Interactive AI Simulator
│   ├── public/                # Favicon, Brand Symbols & Media Artwork
│   └── package.json           # Marketing ESM Configuration & Vitest
│
├── shop/                      → shop.wynkie.in (Port 3000)
│   ├── src/                   # Consumer Social Commerce, Reels, Stories, DMs, Unified Cart
│   ├── public/                # Web App Manifest & Static Assets
│   └── package.json           # Shop ESM Configuration & TanStack Query
│
├── vendor/                    → vendor.wynkie.in (Port 3002)
│   ├── src/                   # Merchant Operations, Live Orders Queue, Branch Stock, Cashfree POD QR
│   ├── public/                # Vendor Portal Assets
│   └── package.json           # Vendor ESM Configuration
│
├── admin/                     → admin.wynkie.in (Port 3003)
│   ├── src/                   # Superadmin Telemetry, District Compliance KYC, Customer Care Desk
│   ├── public/                # Admin Console Assets
│   └── package.json           # Admin ESM Configuration
│
├── docs/                      # Comprehensive Architecture, Database, & API Documentation
├── .github/                   # GitHub Actions CI Workflow for all 5 Applications
├── package.json               # Root Monorepo Orchestration Scripts
├── package-lock.json          # Root Dependency Lockfile
├── README.md                  # Developer Guide & Portal Mapping
└── .gitignore                 # Monorepo Ignore Rules
```

---

## 2. Multi-Portal Domain Specification & Operational Scope

| Sub-Project | Canonical Domain | Port | Audience | Core Capabilities |
| :--- | :--- | :--- | :--- | :--- |
| **`marketing/`** | `https://wynkie.in` | `:3001` | Public Visitors & Prospective Merchants | Platform explanation, 5-in-1 verticals (Shop, Eat, Book, Rent, Deliver), interactive conversational search simulator, merchant partner onboarding funnel, Cashfree digital POD safety assurances. |
| **`shop/`** | `https://shop.wynkie.in` | `:3000` | Local Shoppers & Consumers | Full-screen vertical video reels with floating related-product cards, quick-view bottom sheets, 24h stories, direct messaging, multi-vendor unified cart, delivery tracking, and header-only notifications drawer. |
| **`vendor/`** | `https://vendor.wynkie.in` | `:3002` | Merchant Partners & Store Staff | Live incoming orders processing queue (Accept -> Prepare -> Ready -> Dispatched), real-time branch stock balance controls, dynamic Cashfree UPI QR generator for doorstep delivery, daily T+1 settlement ledger. |
| **`admin/`** | `https://admin.wynkie.in` | `:3003` | Core Platform Admins & District Officers | Real-time system telemetry (PostgreSQL pool, Redis L2, Cashfree gateway, Resend email), double-entry ledger audits, district merchant KYC compliance approval queue, dispute arbitration, and customer care instant refund dispatcher. |
| **`backend/`** | `https://api.wynkie.in` | `:4000` | Universal API Monolith | High-performance modular monolith providing REST APIs, SSE real-time streams, PostGIS spatial queries, atomic cart reservations, and double-entry financial ledger accounting. |

---

## 3. Strict Compliance Matrix

| Requirement | Implementation Detail | Status |
| :--- | :--- | :--- |
| **Monorepo Directory Matching** | Exact structure matching: `backend/`, `marketing/`, `shop/`, `vendor/`, `admin/`, `docs/`, `.github/`, `package.json`, `package-lock.json`, `README.md`, `.gitignore`. | **PASS** |
| **Pure JavaScript (Zero TypeScript)** | 100% pure ES6+ JavaScript and JSX across all 4 frontend portals. 0 `.ts` or `.tsx` files. | **PASS** |
| **Notification Placement Invariant** | Exactly 0 bottom navigation tabs for notifications. Notifications live exclusively in the Home header top app bar of `shop/`. | **PASS** |
| **Reels Floating Cards** | Partially overlapping, horizontal related-product cards floating near bottom of reels above navigation bar, connected to Quick-View Bottom Sheet. | **PASS** |
| **Dedicated Vendor Portal** | Complete standalone web app in `vendor/` for merchant partner order processing, branch catalog, and dynamic POD QR. | **PASS** |
| **Dedicated Admin Console** | Complete standalone web app in `admin/` for Superadmin telemetry, district KYC compliance, and customer care escalations. | **PASS** |
| **Cashfree Digital POD** | Doorstep dynamic UPI QR generation, webhook listener, zero physical cash handling. | **PASS** |

---

## 4. Test Suite Execution & Verification Summary

```
================================================================================
MASTER MONOREPO TEST SUITE RUNNER SUMMARY (npm test)
================================================================================
1. Backend Platform Suite (node --test)
   - Tests Passed: 680
   - Tests Failed: 0
   - Test Suites: 185
   - Duration: 1.39s

2. Marketing Website Suite (Vitest)
   - Tests Passed: 5
   - Tests Failed: 0
   - Duration: 0.76s

3. Shop Web Application Suite (Vitest)
   - Tests Passed: 38
   - Tests Failed: 0
   - Test Files: 8
   - Duration: 0.83s

4. Vendor Partner Hub Suite (Vitest)
   - Tests Passed: 5
   - Tests Failed: 0
   - Duration: 0.54s

5. Admin Governance Console Suite (Vitest)
   - Tests Passed: 5
   - Tests Failed: 0
   - Duration: 0.47s
--------------------------------------------------------------------------------
TOTAL PLATFORM TESTS: 733 Passed | 0 Failed (100% Pass Rate)
================================================================================

================================================================================
PRODUCTION BUNDLE COMPILATION (npm run build)
================================================================================
1. Marketing Website (wynkie.in)     → dist/ built in 906ms (218 kB JS / 29 kB CSS)
2. Shop Application (shop.wynkie.in)  → dist/ built in 1.26s (181 kB vendor / 55 kB CSS)
3. Vendor Hub (vendor.wynkie.in)      → dist/ built in 739ms (177 kB JS / 17 kB CSS)
4. Admin Console (admin.wynkie.in)    → dist/ built in 757ms (174 kB JS / 14 kB CSS)
================================================================================
```

---

## 5. Visual QA Gallery Across All Portals

````carousel
![Marketing Website Desktop (wynkie.in)](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/marketing-desktop.png)
<!-- slide -->
![Shop Application Mobile Home (shop.wynkie.in)](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/shop-home-mobile-375px.png)
<!-- slide -->
![Shop In-Reel Floating Product Cards & Quick-View Sheet](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/shop-reels-quick-view-sheet.png)
<!-- slide -->
![Vendor Hub Desktop Dashboard (vendor.wynkie.in)](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/vendor-hub-desktop.png)
<!-- slide -->
![Vendor Hub Mobile (375px)](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/vendor-hub-mobile-375px.png)
<!-- slide -->
![Admin Console Superadmin Telemetry (admin.wynkie.in)](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/admin-console-desktop.png)
<!-- slide -->
![Admin Console District Governance & KYC Queue](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/admin-district-console.png)
<!-- slide -->
![Admin Console Customer Care & Instant Refund Desk](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/admin-customer-care.png)
<!-- slide -->
![Admin Console Dark Theme](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/admin-dark.png)
````

---

## 6. Nginx Multi-Domain Virtual Host Specifications

```nginx
# =========================================================================
# 1. MARKETING: https://wynkie.in
# =========================================================================
server {
    listen 443 ssl http2;
    server_name wynkie.in www.wynkie.in;
    root /var/www/wynkie/marketing/dist;
    index index.html;
    location / { try_files $uri $uri/ /index.html; }
}

# =========================================================================
# 2. SHOP: https://shop.wynkie.in
# =========================================================================
server {
    listen 443 ssl http2;
    server_name shop.wynkie.in;
    root /var/www/wynkie/shop/dist;
    index index.html;
    location /api/ { proxy_pass http://127.0.0.1:4000; }
    location / { try_files $uri $uri/ /index.html; }
}

# =========================================================================
# 3. VENDOR: https://vendor.wynkie.in
# =========================================================================
server {
    listen 443 ssl http2;
    server_name vendor.wynkie.in;
    root /var/www/wynkie/vendor/dist;
    index index.html;
    location /api/ { proxy_pass http://127.0.0.1:4000; }
    location / { try_files $uri $uri/ /index.html; }
}

# =========================================================================
# 4. ADMIN: https://admin.wynkie.in
# =========================================================================
server {
    listen 443 ssl http2;
    server_name admin.wynkie.in;
    root /var/www/wynkie/admin/dist;
    index index.html;
    location /api/ { proxy_pass http://127.0.0.1:4000; }
    location / { try_files $uri $uri/ /index.html; }
}

# =========================================================================
# 5. BACKEND API: https://api.wynkie.in
# =========================================================================
server {
    listen 443 ssl http2;
    server_name api.wynkie.in;
    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

