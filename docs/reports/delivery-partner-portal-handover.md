# WYNKIE — Delivery Partner Application & Local Port Resolution Handover

**Project:** WYNKIE Hyperlocal Social-Commerce Multi-Portal Monorepo  
**Target Domain:** `https://delivery.wynkie.in`  
**Local Development Port:** `http://localhost:3004` (Dedicated Delivery Partner Field App)  
**Verification Date:** November 8, 2026  
**Status:** **PRODUCTION READY — ALL PORTS OPERATIONAL (3000, 3001, 3002, 3003, 3004, 4000)**

---

## 1. Executive Summary & Deliverables

This milestone resolves two primary engineering objectives:

1. **Resolution of Local Ports 3000 & 3001:**
   - Identified root cause: Stale Node/Vite processes lingering from earlier background tasks, lack of `strictPort: true` across frontend Vite configurations causing silent port escalation, and missing explicit `host: '0.0.0.0'` network bindings.
   - Fixed Vite configurations across all frontend applications (`shop/`, `marketing/`, `vendor/`, `admin/`, `delivery/`) with explicit port assignment, `strictPort: true`, `host: '0.0.0.0'`, and reverse proxy to backend port `4000`.
   - Verified active listening sockets on all 6 ports simultaneously with HTTP 200 responses.

2. **Creation of Independent Dedicated Delivery Partner Application (`delivery/`):**
   - Built a mobile-first, field-operations web application targeted at `delivery.wynkie.in` (Port `3004`).
   - Pure React 19 + pure ES6+ JavaScript + JSX + Tailwind CSS + Lucide React (Zero TypeScript).
   - Dedicated Delivery Partner Authentication and session handling (`RIDER` / `DELIVERY_AGENT` platform roles).
   - Live Delivery State Machine: `ASSIGNED` ➔ `ACCEPTED` ➔ `AT_PICKUP` ➔ `PICKED_UP` (strictly gated by vendor `READY_FOR_PICKUP`) ➔ `OUT_FOR_DELIVERY` ➔ Digital POD Dynamic UPI QR ➔ OTP Handover Proof ➔ `DELIVERED` (or Refusal / Exception).
   - Strict adherence to business rules: Digital POD requires Cashfree dynamic UPI QR; physical cash is strictly prohibited; rider cannot manually mark orders paid.

---

## 2. Six-Project Monorepo Topology & Port Mapping

```
WYNKIE/
│
├── backend/                   → api.wynkie.in (Express Modular Monolith, PostgreSQL, Redis, Port 4000)
│   ├── src/modules/delivery/  # Delivery task lifecycle, OTP verification, fee engine
│   ├── src/services/          # DeliveryService, PaymentService, OrderService
│   ├── src/repositories/      # DeliveryTaskRepository, ShipmentRepository
│   └── tests/                 # 680 platform unit & domain tests
│
├── marketing/                 → wynkie.in (Public Marketing & Merchant Acquisition, Port 3001)
│   ├── src/                   # Hero, 5-in-1 Verticals, Social-Commerce, Merchant Acquisition
│   └── vite.config.js         # strictPort: true, port: 3001, host: 0.0.0.0
│
├── shop/                      → shop.wynkie.in (Consumer Social-Commerce Web Application, Port 3000)
│   ├── src/                   # Vertical video reels, floating cards, multi-vendor cart, DMs
│   └── vite.config.js         # strictPort: true, port: 3000, host: 0.0.0.0
│
├── vendor/                    → vendor.wynkie.in (Merchant Partner Operations & Order Queue, Port 3002)
│   ├── src/                   # Live order processing, branch inventory, Cashfree POD QR
│   └── vite.config.js         # strictPort: true, port: 3002, host: 0.0.0.0
│
├── admin/                     → admin.wynkie.in (Core Superadmin & District Governance, Port 3003)
│   ├── src/                   # System telemetry, KYC queue, dispute arbitration, refunds
│   └── vite.config.js         # strictPort: true, port: 3003, host: 0.0.0.0
│
├── delivery/                  → delivery.wynkie.in (Delivery Partner Field App, Port 3004)
│   ├── src/                   # Tasks queue, live GPS route, dynamic UPI QR, OTP verification
│   └── vite.config.js         # strictPort: true, port: 3004, host: 0.0.0.0
│
├── docs/deploy/               # Nginx virtual host configurations
└── package.json               # Monorepo root workspace orchestration
```

### Active Port Allocation Matrix

| Application | Target Production Domain | Local Dev Port | PID | Process State | HTTP Status |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **`shop/`** | `https://shop.wynkie.in` | `:3000` | `2229` | `LISTEN (IPv4)` | `HTTP 200 OK` |
| **`marketing/`** | `https://wynkie.in` | `:3001` | `2257` | `LISTEN (IPv4)` | `HTTP 200 OK` |
| **`vendor/`** | `https://vendor.wynkie.in` | `:3002` | `2302` | `LISTEN (IPv4)` | `HTTP 200 OK` |
| **`admin/`** | `https://admin.wynkie.in` | `:3003` | `2331` | `LISTEN (IPv4)` | `HTTP 200 OK` |
| **`delivery/`** | `https://delivery.wynkie.in` | `:3004` | `2360` | `LISTEN (IPv4)` | `HTTP 200 OK` |
| **`backend/`** | `https://api.wynkie.in` | `:4000` | `2206` | `LISTEN (IPv6)` | `HTTP 200 OK` |

---

## 3. Port 3000 & 3001 Root Cause Analysis & Resolution

### Root Cause Diagnosis

1. **Stale Process Retention:** Earlier background Vite processes from previous sessions remained bound to ports `3001`, `3002`, and `3003`.
2. **Missing `strictPort` Guardrail:** Without `strictPort: true`, Vite silently incremented ports (e.g., trying 3001, finding it busy, and opening 3002 or 5173 without failing fast).
3. **IPv4 vs IPv6 Localhost Binding:** Unspecified `host` configurations defaulted to `localhost` (resolving strictly to IPv6 `::1`), which caused connection refused errors when clients connected over IPv4 `127.0.0.1`.

### Implemented Fix

Updated every frontend `vite.config.js` (`shop/`, `marketing/`, `vendor/`, `admin/`, `delivery/`):
```javascript
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3004, // 3000 for shop, 3001 for marketing, 3002 for vendor, 3003 for admin
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
        secure: false,
      },
    },
  },
});
```

---

## 4. Delivery Partner Application Architecture (`delivery/`)

### Application Directory Structure

```text
delivery/
├── public/
│   ├── assets/                # Shared WYNKIE logos, icons, favicons
│   └── extract.html
├── src/
│   ├── components/
│   │   └── Navbar.jsx         # Field header, availability toggle, unread alerts, theme switch
│   ├── features/
│   │   ├── dashboard/
│   │   │   └── DeliveryDashboard.jsx # KPI cards (Earnings, Active Runs, Pending Pickup, Trips)
│   │   ├── tasks/
│   │   │   ├── TaskCard.jsx   # Order context, vendor/customer details, state machine buttons
│   │   │   ├── DigitalPodQrModal.jsx # Cashfree dynamic UPI QR with cash prohibition warning
│   │   │   ├── OtpModal.jsx   # 6-digit cryptographic handover OTP verification modal
│   │   │   └── ExceptionModal.jsx # Delivery refusal / damaged goods reporting
│   │   ├── routes/
│   │   │   └── RouteMapPanel.jsx # Live GPS radar, waypoints (Rider -> Vendor -> Customer), Turn-by-Turn
│   │   ├── history/
│   │   │   └── DeliveryHistory.jsx # Settled earnings, fulfilled run log, bi-weekly breakdown
│   │   ├── profile/
│   │   │   └── RiderProfile.jsx # KYC badge, DL & Insurance status, SOS hotline, demo switcher
│   │   └── notifications/
│   │       └── NotificationsDrawer.jsx # Operational dispatch alerts, packaging alerts
│   ├── services/
│   │   └── api/
│   │       └── deliveryApi.js # Shared backend delivery endpoints & offline resilience
│   ├── styles/
│   │   └── index.css          # Brand color tokens, high-contrast operational badges, dark theme
│   ├── test/
│   │   ├── setup.js
│   │   └── delivery.test.jsx  # 8 comprehensive Vitest integration tests
│   ├── App.jsx                # Responsive dual-column desktop / 4-tab mobile operations container
│   └── main.jsx
├── index.html
├── package.json
├── vite.config.js
├── tailwind.config.js
└── postcss.config.js
```

### Strict Business Rule Invariants Enforced

1. **Vendor Readiness Gating (`READY_FOR_PICKUP`):**
   - The rider cannot mark `PICKED_UP` or access pickup instructions until the merchant flags the order as `READY_FOR_PICKUP`.
   - UI reflects this via a locked badge: *"Awaiting vendor packaging completion. Package is not ready for pickup."*

2. **Digital POD Dynamic UPI QR Invariant:**
   - Physical cash is strictly forbidden.
   - Dynamic UPI QR is generated on-demand at customer doorstep via `POST /api/v1/delivery/tasks/:id/pod-qr`.
   - Payment confirmation requires server-to-server webhook verification. The rider cannot manually confirm payment.

3. **Handover Proof OTP Invariant:**
   - 6-digit OTP verification requires package to be `OUT_FOR_DELIVERY`.
   - If order is `DIGITAL_POD`, verifying OTP without payment holds order in `HANDOVER_VERIFIED_PAYMENT_PENDING`. It transitions to `DELIVERED` only when both OTP is verified and payment is settled.

4. **Multi-Tenant & Rider Isolation:**
   - Riders can only query tasks assigned directly to their `userId`. Attempts to access unassigned tasks or customer details return `403 Forbidden`.

---

## 5. Visual Evidence & Actual Browser Screenshots

### Delivery Partner Desktop Operations (`:3004`)
Dual-column operations view: Live Tasks feed on the left; Persistent Telemetry & GPS Route Map on the right.

![Delivery Desktop Dashboard](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/delivery-desktop.png)

---

### Delivery Partner Mobile View (375px)
Mobile-first field view with bottom navigation bar, high-contrast action buttons, and status filter pills.

![Delivery Mobile 375px](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/delivery-mobile-375px.png)

---

### Cashfree Dynamic UPI QR Modal (Digital POD)
Order-bound UPI QR code with 15-minute countdown, strict cash prohibition alert, and S2S webhook listener.

![Delivery Task POD QR Modal](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/delivery-task-pod-qr.png)

---

### Customer Handover OTP Verification Modal
6-digit PIN input with customer address confirmation, attempt limits, and backend proof generation.

![Delivery Task Handover OTP](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/delivery-task-otp-modal.png)

---

### GPS Live Route & Turn-by-Turn Waypoints
Interactive radar showing Rider GPS (28.628°N, 77.3649°E), Merchant Hub, Customer Dropoff, and Google Maps handoff.

![Delivery GPS Map Route](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/delivery-map-route.png)

---

### Delivery Partner Dark Mode Experience
High-contrast nighttime operational theme for safe courier road navigation.

![Delivery Dark Mode](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/delivery-dark.png)

---

### Port 3000 (Customer Social-Commerce Web App)
Verified running and accessible on port `3000`.

![Customer Shop App Port 3000](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/shop-port-3000.png)

---

### Port 3001 (Public Marketing Website)
Verified running and accessible on port `3001`.

![Public Marketing Site Port 3001](/Users/riteshsharma/.gemini/antigravity/brain/90523472-806d-4055-b4ec-aa987f8de21a/screenshots/marketing-port-3001.png)

---

## 6. Delivery Backend API Mapping

| HTTP Method | Backend Route | Controller Method | Role Authorization | Primary Function |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/delivery/tasks` | `DeliveryController.listTasks` | `RIDER`, `DELIVERY_AGENT`, `ADMIN` | List active tasks scoped strictly to authenticated rider. |
| `GET` | `/api/v1/delivery/tasks/:id` | `DeliveryController.getTask` | `RIDER`, `DELIVERY_AGENT`, `ADMIN`, `VENDOR` | Retrieve full delivery task details with events and gating flags. |
| `PATCH` | `/api/v1/delivery/tasks/:id/status` | `DeliveryController.updateTaskStatus` | `RIDER`, `DELIVERY_AGENT`, `ADMIN` | Transition delivery state machine with live GPS coordinates. |
| `POST` | `/api/v1/delivery/tasks/:id/verify-otp` | `DeliveryController.verifyOtp` | `RIDER`, `DELIVERY_AGENT` | Verify 6-digit customer handover OTP at doorstep. |
| `POST` | `/api/v1/delivery/tasks/:id/pod-qr` | `DeliveryController.generatePodQr` | `RIDER`, `DELIVERY_AGENT` | Issue Cashfree dynamic UPI QR for digital pay-on-delivery. |
| `POST` | `/api/v1/delivery/rider/availability` | `DeliveryController.updateRiderAvailability` | `RIDER`, `DELIVERY_AGENT` | Update rider online/offline telemetry and current GPS coordinates. |
| `GET` | `/api/v1/delivery/rider/availability` | `DeliveryController.getRiderAvailability` | `RIDER`, `DELIVERY_AGENT`, `ADMIN` | Retrieve live rider availability status and service area. |
| `GET` | `/api/v1/delivery/tracking/:trackingNumber`| `DeliveryController.getPublicTracking` | Public (Rate-limited) | Privacy-safe customer tracking DTO (masked rider phone/address). |

---

## 7. Production Virtual Host Configuration (`delivery.wynkie.in`)

Standalone virtual host configuration saved to [`docs/deploy/delivery.wynkie.in.conf`](file:///Users/riteshsharma/Coding/onekeep%20local/docs/deploy/delivery.wynkie.in.conf):

```nginx
# =========================================================================
# WYNKIE — Delivery Partner Virtual Host (delivery.wynkie.in)
# =========================================================================

server {
    listen 80;
    listen [::]:80;
    server_name delivery.wynkie.in;
    location / { return 301 https://delivery.wynkie.in$request_uri; }
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name delivery.wynkie.in;

    ssl_certificate /etc/letsencrypt/live/wynkie.in/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/wynkie.in/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;

    root /var/www/wynkie/delivery/dist;
    index index.html;

    # Security Headers
    add_header X-Frame-Options "DENY" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;

    # Aggressive Static Asset Caching
    location ~* \.(?:css|js|woff2?|svg|png|jpg|jpeg|gif|ico|webp)$ {
        expires 1y;
        add_header Cache-Control "public, max-age=31536000, immutable";
        access_log off;
    }

    # API Reverse Proxy
    location /api/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # SPA History API Fallback
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

---

## 8. Test Execution & Build Verification Summary

### Comprehensive Test Suite Results (`npm test`)

```text
✓ Backend Platform & Logistics Suite (node --test) : 680 passed (0 failed)
✓ Shop Social-Commerce Suite (Vitest)              :  38 passed (0 failed)
✓ Public Marketing Suite (Vitest)                  :   5 passed (0 failed)
✓ Vendor Partner Hub Suite (Vitest)                :   5 passed (0 failed)
✓ Admin Governance Console Suite (Vitest)          :   5 passed (0 failed)
✓ Delivery Partner App Suite (Vitest)              :   8 passed (0 failed)
---------------------------------------------------------------------------------
TOTAL PLATFORM TESTS PASSING                       : 741 PASSED (0 FAILED)
```

### Production Bundles Compilation (`npm run build`)

- `marketing/`: `dist/assets/index-Bo97dwe7.js` (218.03 kB, gzip: 61.69 kB) — Built in 906ms
- `shop/`: `dist/assets/index-DYMuASAw.js` (97.39 kB, gzip: 25.40 kB) — Built in 1.49s
- `vendor/`: `dist/assets/index-CwwWCo0G.js` (177.28 kB, gzip: 54.13 kB) — Built in 765ms
- `admin/`: `dist/assets/index-9iI1pqZ0.js` (174.73 kB, gzip: 53.12 kB) — Built in 769ms
- `delivery/`: `dist/assets/index-DiKkTPM1.js` (222.30 kB, gzip: 62.81 kB) — Built in 788ms
