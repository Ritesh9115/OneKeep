# WYNKIE — Hyperlocal Social-Commerce Multi-Portal Monorepo

Enterprise-grade hyperlocal social-commerce web platform combining Instagram-inspired reels/stories, Blinkit-inspired local shopping, multi-vendor unified cart, and Cashfree dynamic digital POD.

---

## 1. Repository Architecture & Multi-Domain Topology

```
WYNKIE/
│
├── backend/                   → api.wynkie.in (Express Modular Monolith, PostgreSQL, Redis, Port 4000)
│   ├── src/
│   ├── prisma/
│   ├── tests/
│   ├── scripts/
│   └── package.json
│
├── marketing/                 → wynkie.in (Public Marketing & Merchant Acquisition, Port 3001)
│   ├── src/
│   ├── public/
│   └── package.json
│
├── shop/                      → shop.wynkie.in (Consumer Social-Commerce Web Application, Port 3000)
│   ├── src/
│   ├── public/
│   └── package.json
│
├── vendor/                    → vendor.wynkie.in (Merchant Partner Operations & Order Queue, Port 3002)
│   ├── src/
│   ├── public/
│   └── package.json
│
├── admin/                     → admin.wynkie.in (Core Superadmin & District Governance Console, Port 3003)
│   ├── src/
│   ├── public/
│   └── package.json
│
├── delivery/                  → delivery.wynkie.in (Dedicated Delivery Partner Field App, Port 3004)
│   ├── src/
│   ├── public/
│   └── package.json
│
├── docs/                      # Architecture Decision Records (ADRs) & Engineering Reports
├── .github/                   # CI/CD Workflows
├── package.json               # Root Monorepo Orchestration & Workspace Scripts
├── package-lock.json
├── README.md
└── .gitignore
```

---

## 2. Platform Domain Mapping

| Application | Target Domain | Local Port | Tech Stack | Audience & Primary Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **`marketing/`** | `https://wynkie.in` | `:3001` | React 19, JS (ES6+), Vite, Tailwind | Public marketing, 5-in-1 overview, merchant registration, trust & safety. |
| **`shop/`** | `https://shop.wynkie.in` | `:3000` | React 19, JS (ES6+), Vite, TanStack Query | Hyperlocal shopping, vertical video reels with floating product cards, DMs, unified cart. |
| **`vendor/`** | `https://vendor.wynkie.in` | `:3002` | React 19, JS (ES6+), Vite, Tailwind | Merchant partners, live order processing queue, branch stock control, Cashfree POD QR. |
| **`admin/`** | `https://admin.wynkie.in` | `:3003` | React 19, JS (ES6+), Vite, Tailwind | Superadmin telemetry, district merchant compliance KYC, dispute arbitration, customer care. |
| **`delivery/`** | `https://partner.wynkie.in` | `:3004` | React 19, JS (ES6+), Vite, Tailwind | Dedicated delivery partner app, field operations, live GPS map route, Cashfree dynamic POD QR, OTP verification, earnings & SOS. |
| **`backend/`** | `https://api.wynkie.in` | `:4000` | Node.js, Express, Prisma, PostgreSQL, Redis | REST API, SSE real-time events, TLS pool, double-entry financial ledger. |

---

## 3. Technology & Architecture Rules

- **Zero TypeScript**: 100% pure JavaScript (ES6+) and JSX across all frontends (`marketing/`, `shop/`, `vendor/`, `admin/`, `delivery/`).
- **Notification Invariant**: Notifications strictly located in the Home screen header top bar (`shop/`); exactly 0 bottom navigation tabs for notifications.
- **5 Persistent Mobile Bottom Tabs**: Home, Reels, DMs, Cart, Profile.
- **Wireframe Compliance**: Reels vertical video loop with partially overlapping floating related-product cards and in-reel Quick-View Bottom Sheet.
- **Cashfree Digital POD**: Dynamic UPI QR generated at doorstep; physical cash handling is strictly prohibited.

---

## 4. Development & Orchestration Commands

All sub-projects are orchestrated from the monorepo root:

```bash
# Run Dev Servers
npm run dev:backend       # Backend API server on http://localhost:4000
npm run dev:shop          # Customer Social-Commerce App on http://localhost:3000
npm run dev:marketing     # Public Marketing Site on http://localhost:3001
npm run dev:vendor        # Vendor Partner Hub on http://localhost:3002
npm run dev:admin         # Admin Console on http://localhost:3003
npm run dev:delivery      # Delivery Partner App on http://localhost:3004

# Run Automated Test Suites (verified counts)
npm --prefix backend run test:platform  # 893 backend platform tests
npm run test:shop                      # 135 shop application tests (Vitest)
npm run test:marketing                 # 6 Vitest + 32 Node marketing tests
npm run test:vendor                    # 46 vendor portal tests (Vitest)
npm run test:admin                     # 23 admin console tests (Vitest)
npm run test:delivery                  # 26 delivery partner tests (Vitest)
npm --prefix backend run test:search-eval  # 3 hybrid search benchmark tests

# Build Production Bundles
npm run build:shop        # Build production bundle for shop.wynkie.in
npm run build:marketing   # Build production bundle for wynkie.in
npm run build:vendor      # Build production bundle for vendor.wynkie.in
npm run build:admin       # Build production bundle for admin.wynkie.in
npm run build:delivery    # Build production bundle for partner.wynkie.in
npm run build             # Build all 5 frontend applications
```

---

## 5. Documentation & Engineering References

- **Two-Domain & Multi-Portal Handover Report:** [`docs/reports/two-domain-platform-handover.md`](docs/reports/two-domain-platform-handover.md)
- **Table Inventory:** [`docs/database/table-inventory.md`](docs/database/table-inventory.md)
- **Data Dictionary:** [`docs/database/data-dictionary/`](docs/database/data-dictionary/)
- **API Catalog:** [`docs/api/api-catalog.md`](docs/api/api-catalog.md)
- **Architecture Guidelines:** [`AGENTS.md`](AGENTS.md)
