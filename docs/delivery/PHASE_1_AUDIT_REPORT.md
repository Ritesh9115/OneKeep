# WYNKIE Smart Delivery — Phase 1 Complete Architecture Audit Report

**Audit Date:** 2026-12-13  
**Repository:** `Ritesh9115/OneKeep`  
**Branch:** `main`  
**Baseline Commit SHA:** `9d37de2bcd0e1f9cb43544cc50b39a718b68c0a4`  
**Status of Phase 1 + Phase 1.1:** **STABILIZATION COMPLETE (LOCAL CODE & UNIT SUITES PASSING; CI DISPOSABLE PG PENDING)** *(All Critical Phase 1 security defects [Findings #1–#8] and the missing `marketing` `three@0.185.1` package were resolved in Phase 1.1; backend platform suite passes **863/863**, delivery Vitest **24/24**, marketing tests **6/6 + 32/32**. Forward-only migration `20261213160000_delivery_task_status_constraint_sync` is prepared, while live PostgreSQL execution remains `BLOCKED` locally because `docker`/`psql` are unavailable and production DB writes are prohibited).*

---

## 1. Executive Summary

WYNKIE already has a solid architectural nucleus for last-mile delivery (`backend/src/modules/delivery/`, `backend/src/services/DeliveryService.js`, `Shipment` / `DeliveryTask` / `DeliveryTrackingEvent` / `DeliveryFeeRule` / `DeliveryPartnerApplication` models, `SpatialRepository` PostGIS distance calculation, Cashfree Dynamic POD QR + HMAC webhooks, and a React 19 + Vite + Tailwind `delivery/` app).

However, **end-to-end delivery operations are currently fragmented and only partially wired**:

1. **Canonical Domain Drift (`delivery.wynkie.in` vs `partner.wynkie.in`)**: CORS (`backend/src/config/cors.js`), env defaults (`backend/src/config/env.js`, `.env.production.example`), Auth SSO (`backend/src/modules/auth/auth.service.js`, `auth.controller.js`), and Marketing CTAs (`shop.wynkie.in/settings?section=partner`) do not yet point to `https://partner.wynkie.in`.
2. **Delivery Partner Onboarding, KYC & Activation Gate Disconnect**: `DeliveryPartnerApplication` collects only basic profile fields (`fullName`, `phoneNumber`, `city`, `vehicleType`, `drivingLicenseNumber`, `serviceArea`, `availabilityType`), with **no** DOB, PAN, bank account, RC/insurance/PUC uploads, background verification, road-safety training/assessment, or Admin KYC document review. Approving an application in `AdminDeliveryControlRepository.reviewDeliveryApplication` marks `status = 'APPROVED'` but does **not** provision an `Employee` (`DELIVERY_PARTNER`), `EmployeeAssignment`, or `UserPlatformRole` (`DELIVERY_AGENT`/`RIDER`/`DELIVERY_PARTNER`), nor does `DeliveryTaskRepository.assignRider` verify KYC/training/activation gates.
3. **Database `CHECK` Constraint Drift (`chk_dt_status`)**: The database constraint `chk_dt_status` in `backend/prisma/migrations/20261027150000_part2_commerce_orders_ledger/migration.sql` only permits `('ASSIGNED', 'DRIVER_ACCEPTED', 'ARRIVED_AT_STORE', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED')`, whereas `DeliveryTaskRepository`, `delivery.validation.js`, `AdminDeliveryControlRepository`, and `delivery/` UI actively use `'ACCEPTED'`, `'OUT_FOR_DELIVERY'`, `'HANDOVER_VERIFIED_PAYMENT_PENDING'`, `'EXCEPTION'`, `'FAILED'`, `'PENDING_ASSIGNMENT'`, `'AT_PICKUP'`, and `'RETURNED_TO_BRANCH'`.
4. **Delivery Partner UI (`delivery/`) Contains Critical Mocked Flows & Security Bypasses**:
   - `OtpModal.jsx` validates OTPs **client-side** against `task.otp || '123456'` and exposes `task.otp` in UI text instead of calling `POST /api/v1/delivery/tasks/:id/verify-otp`.
   - `DigitalPodQrModal.jsx` renders a hardcoded static SVG QR instead of calling `POST /api/v1/delivery/tasks/:id/pod-qr`, and lets a rider click `"Confirm Webhook Payment Received"` which calls `PATCH /status` with `PAYMENT_CONFIRMED` (blocked on backend schema validation, broken on live API).
   - `RouteMapPanel.jsx` is a simulated SVG hub view using static Mumbai/Delhi-NCR hub coordinates and links out to `google.com/maps`; Leaflet, OpenStreetMap, H3, OSRM, and OR-Tools are not yet implemented.
   - `NotificationsDrawer.jsx` and `DeliveryHistory.jsx` display hardcoded mock arrays/math (`todayEarnings * 7.5`, `ICICI A/C ending in 4102`), and `RiderProfile.jsx` hardcodes `"KYC Verified Delivery Partner"`, `"Valid till 2031"`, and exposes `"Switch Demo Rider"` unconditionally.
5. **High-Severity Backend RBAC & PII Issues**:
   - `POST/GET /api/v1/delivery/rider/availability` lacks a rider/partner role guard and allows passing arbitrary `req.body.riderId` / `req.query.riderId` for non-rider users (IDOR + missing KYC activation gate).
   - `PATCH /api/v1/delivery/tasks/:id/status` permits `ASSIGNED -> PICKED_UP` and `OUT_FOR_DELIVERY -> DELIVERED` status transitions in `DeliveryTaskRepository` without checking `isOtpVerified` / Digital POD settlement when invoked directly by a vendor or admin via `/status` (bypassing `verify-otp`).
   - `OrderService.getCustomerOrderById` exposes unmasked `driverPhone` (`dt.driverPhone`), and `TaskCard.jsx` exposes raw `tel:${task.customer.phone}`.
6. **Smart Batching & Hexagonal Zones**: Zero implementation exists yet for multi-stop delivery batches (`DeliveryBatch`, batch hold windows, compatibility rules, vehicle capacities), Uber H3 zone partitioning, OSRM routing matrices, or OR-Tools VRP optimization.

---

## 2. Repository & Git Baseline

- **Working Directory:** `/Users/riteshsharma/Coding/onekeep local`
- **Active Branch:** `main`
- **Commit SHA at Audit Start:** `9d37de2bcd0e1f9cb43544cc50b39a718b68c0a4`
- **Working Tree at Audit Start:** Clean (`git status --short` returned empty).
- **Workspaces (`package.json`):** `backend`, `marketing`, `shop` (`frontend` symlink -> `shop`), `vendor`, `admin`, `delivery`.
- **Target Canonical Domains:**
  - Marketing: `https://wynkie.in`
  - Customer Shop: `https://shop.wynkie.in`
  - Vendor Hub: `https://vendor.wynkie.in`
  - Admin Console: `https://admin.wynkie.in`
  - Delivery Partner Portal: `https://partner.wynkie.in` *(replacing legacy `delivery.wynkie.in`)*
  - API: `https://api.wynkie.in`

---

## 3. Classification of Existing Delivery Capabilities

| Area / Feature | Classification | Evidence & Notes |
|---|---|---|
| Prisma Delivery Models (`Shipment`, `DeliveryTask`, `DeliveryTrackingEvent`, `DeliveryFeeRule`, `DeliveryPartnerApplication`, `DoorstepPodQr`) | **Backend integrated (partial schema)** | Present in `backend/prisma/schema.prisma`, but `chk_dt_status` is out of sync with `DeliveryTaskRepository` and `AdminDeliveryControlRepository`. Missing partner KYC/document/vehicle/zone/batch/earnings/SOS tables. |
| Cryptographic Delivery OTP & Redis Brute-Force Guard | **Backend integrated** | `DeliveryService.verifyDeliveryOtp` + `DeliveryTaskRepository.verifyOtp` use HMAC-SHA256 (`DELIVERY_OTP_SECRET`), `crypto.timingSafeEqual`, max 5 attempts, and fail-closed Redis in production. |
| Cashfree Prepaid Checkout & Dynamic POD QR | **Backend integrated** | `CashfreeAdapter` (`apiVersion=2023-08-01`), `PaymentService.generatePodQrForSuborder`, HMAC-SHA256 webhook verification, and `DeliveryService.verifyDeliveryOtp` OTP/POD independence implemented. Frontend `delivery/` modal does not call `pod-qr`. |
| PostGIS Geospatial Radius & Distance-Band Quotes | **Backend integrated** | `SpatialRepository` (`ST_DWithin`, `ST_Distance` on `vendor_branches.location_geog`) + `DeliveryFeeRuleRepository` (Branch > Vendor > Platform fallback) + `POST /api/v1/delivery/quote`. |
| 3PL Logistics Adapter Pattern | **Partially implemented / Mocked** | `ILogisticsProvider` with `MockLogisticsAdapter`, `ShadowfaxAdapter`, `DunzoAdapter`, `ShiprocketAdapter`. External adapters return simulated mock URLs/tracking IDs without live HTTP calls. |
| Partner Auth Bootstrap & Password Recovery (`delivery/`) | **Backend integrated** | `bootstrapDeliverySession`, `refreshDeliveryToken` (`wynkie_rt`), `DeliveryAuthPanel.jsx` login/forgot/reset against `/api/v1/auth/*`. Portal CORS & SSO default still point to `delivery.wynkie.in`. |
| Delivery Task Lifecycle UI (`delivery/`) | **Partially implemented** | Renders task list/filters and transitions via `deliveryApi.updateStatus`, but optimistic updates have no rollback on failure, and `AT_PICKUP` is used by UI even though backend validation enum expects `ACCEPTED`/`PICKED_UP`/`IN_TRANSIT`/`OUT_FOR_DELIVERY`. |
| Delivery Doorstep OTP & POD QR UI (`OtpModal`, `DigitalPodQrModal`) | **Broken / UI only (mocked)** | `OtpModal` validates locally against `task.otp || '123456'` and displays `task.otp`; `DigitalPodQrModal` displays a static inline SVG instead of calling `deliveryApi.generatePodQr`. |
| Rider Profile, Earnings History & Notifications (`delivery/`) | **UI only / mocked** | `RiderProfile.jsx`, `DeliveryHistory.jsx`, `NotificationsDrawer.jsx` show hardcoded KPIs, payouts, license expiry (`Valid till 2031`), bank info (`ICICI A/C ending in 4102`), and static notification items. |
| Partner Application & KYC Onboarding | **Partially implemented (basic only)** | Only `POST /api/v1/partner-applications/delivery` (via Shop `PartnerSection.jsx`) exists with basic text fields. No partner portal onboarding, no document uploads, no PAN/bank/vehicle KYC, no training/agreement. |
| Admin Delivery Queue & Operations (`AdminDeliveryControlRepository` + `DeliveryOperationsPage.jsx`) | **Partially implemented** | Admin lists/approves/rejects `DeliveryPartnerApplication` and views task summary counts. Approval does **not** provision an `Employee` (`DELIVERY_PARTNER`), KYC verification, or `UserPlatformRole`. `REGIONAL_ADMIN` lacks branch-level regional task filtering gaps? (Actually `AdminDeliveryControlRepository` filters `branch.district.regionId`, which requires `VendorBranch.districtId` to be populated!). |
| Maps, Routing, H3 Zones & Smart Batching | **Missing** | `RouteMapPanel.jsx` is a simulated graphic. Leaflet, OpenStreetMap tiles, Uber H3, OSRM routing, OR-Tools VRP batching, and adaptive live partner telemetry persistence are missing. |
| Shop Order Tracking & Partner Details | **Partially implemented** | `OrderDetailPage.jsx` shows shipments, tracking number, and external `trackingUrl` only. Missing 8-step customer delivery timeline, masked partner contact, live Leaflet tracking map, and ETA. |
| Vendor Dispatch & Readiness Bridge | **Partially implemented** | `OrdersPage.jsx` transitions order states (`ACCEPTED -> PREPARING -> READY_FOR_PICKUP -> IN_TRANSIT`) and self-delivery POD QR, but never triggers `POST /api/v1/shipments` or `POST /api/v1/delivery/tasks/dispatch`, and shows no assigned rider details. |
| Partner Earnings Ledger, 3-Way Ratings & Partner Support/SOS | **Missing** | Partner payout ledger (`payout_requests` is vendor-only), customer/vendor/partner 3-way delivery ratings, and dedicated Partner SOS/incident tickets do not exist. (`RiderProfile`/`RouteMapPanel` link to `tel:1800996543`). |

---

## 4. Critical Bugs, Security Findings & Architectural Risks

### High / Critical Security Findings
1. **IDOR & Unauthenticated-Role Access on `/api/v1/delivery/rider/availability`** (`backend/src/modules/delivery/delivery.routes.js:95-96`, `delivery.controller.js:125-156`):
   - Routes only enforce `authenticate, requireActiveUser`. No role check (`DELIVERY_PARTNER` / `DELIVERY_AGENT` / `RIDER`) and no active/KYC verification gate.
   - Any non-rider authenticated user can overwrite another user's Redis key `rider:availability:${req.body.riderId}`.
2. **Client-Side OTP Verification & Hardcoded `'123456'` Bypass in `delivery/`** (`delivery/src/features/tasks/OtpModal.jsx:20-28,86`, `DeliveryDashboard.jsx:188-190`):
   - `OtpModal` never calls `deliveryApi.verifyOtp`; instead it checks `otp.trim() === task.otp || otp.trim() === '123456'` and triggers `PATCH /status` with `OTP_VERIFIED` (which fails live backend Zod `updateTaskStatusSchema`).
3. **Fake POD Payment Confirmation in `delivery/`** (`delivery/src/features/tasks/DigitalPodQrModal.jsx:8-15,109`, `App.jsx:158-168`):
   - `"Confirm Webhook Payment Received"` does not poll payment status or call `deliveryApi.generatePodQr`; it calls `onUpdateTaskStatus(taskId, 'PAYMENT_CONFIRMED')`.
4. **Backend Direct `/status` Transition Bypass of OTP/POD Invariant** (`backend/src/repositories/DeliveryTaskRepository.js:276-283`, `delivery.validation.js:34`):
   - `updateTaskStatusSchema` allows `'DELIVERED'` directly via `PATCH /api/v1/delivery/tasks/:id/status`, and `DeliveryService.updateDeliveryTaskStatus` does not block `'DELIVERED'` when `isOtpVerified === false` or when Digital POD payment is unsettled. Only `verifyDeliveryOtp` checks Digital POD settlement.
5. **No Server-Side Activation Gate on Rider Assignment or Dispatch** (`backend/src/repositories/DeliveryTaskRepository.js:416-419`):
   - `assignRider` checks only `['DELIVERY_AGENT', 'RIDER', 'ADMIN', 'SUPER_ADMIN'].includes(rider.role)` (note: Phase 1 Workforce stores `DELIVERY_PARTNER` in `Employee.primaryRole` and RBAC uses `UserPlatformRole`, while `User.role` may remain `CUSTOMER`). It does **not** verify `Employee.status === 'ACTIVE'`, identity/vehicle KYC approval, background check, or training completion.
6. **Role Mismatch Between Admin Workforce (`DELIVERY_PARTNER`) & Delivery Module (`DELIVERY_AGENT` / `RIDER`)**:
   - `workforce.constants.js` defines `DELIVERY_PARTNER` (`Employee.primaryRole`), `PartnerApplicationRepository.getUserPartnerSummary` checks `['RIDER', 'DELIVERY_PARTNER']`, `delivery.routes.js` & `DeliveryService.js` check `['DELIVERY_AGENT', 'RIDER']`, and `DeliveryTaskRepository.assignRider` checks `User.role` (`['DELIVERY_AGENT', 'RIDER', 'ADMIN', 'SUPER_ADMIN']`). This breaks assignment and login for partners onboarded via Phase 1 Workforce or approved via Admin.
7. **Unmasked Partner Phone in Customer Order Response & Unmasked Customer Phone in Rider App**:
   - `OrderService.getCustomerOrderById` (`backend/src/modules/orders/order.service.js:536`) returns raw `driverPhone: dt.driverPhone` to Shop customers (while `getPublicTracking` masks it).
   - `TaskCard.jsx:131` exposes `tel:${task.customer.phone}` directly in the rider app.
8. **Hardcoded Fallback Secret in `DeliveryService.js:41`**:
   - `process.env.DELIVERY_OTP_SECRET || 'wynkie_delivery_otp_handover_secret_key'` has no production startup check refusing the fallback default.
9. **Duplicate Dispatch Paths (`DeliveryService` vs `FulfilmentService`)**:
   - `FulfilmentRepository.createShipmentWithDeliveryTask` + `FulfilmentService.dispatchWithDeliveryPartner` overlap with `DeliveryService.dispatchDeliveryTask` / `ShipmentRepository`, bypassing OTP generation and `vendorOrder.fulfillmentStatus` separation (ADR `0022` DEC-08-05 requires `dispatchDeliveryTask` NOT to force `READY_FOR_PICKUP`, whereas `FulfilmentService.js:74` forces `READY_FOR_PICKUP`).

### Operational & Schema Bugs Found
10. **PostgreSQL `chk_dt_status` Constraint Mismatch**: Any attempt in live PostgreSQL to save `ACCEPTED`, `OUT_FOR_DELIVERY`, `HANDOVER_VERIFIED_PAYMENT_PENDING`, `EXCEPTION`, `FAILED`, `AT_PICKUP`, or `PENDING_ASSIGNMENT` in `delivery_tasks.task_status` will fail with PostgreSQL `23514` check constraint violation (the exact class of bug fixed on `inventory_movements`/`vendor_ledger_entries` in commit `9d37de2`).
11. **Non-Atomic Task/Order/Shipment Updates in `DeliveryService`**: `updateDeliveryTaskStatus` and `verifyDeliveryOtp` execute `deliveryTaskRepo`, `shipmentRepo`, and `orderRepo` sequentially without wrapping all three in a single `this.prisma.$transaction(...)`.
12. **In-Memory Assignment Lock Only** (`DeliveryTaskRepository.js:17, 379`): `this._assignmentLocks` is per-process, while PostgreSQL uses `SELECT id FROM users WHERE id = $1::uuid FOR UPDATE` cleanly when running inside a PG transaction.

---

## 5. Verification Highlights & Immediate Recommendations

- **Safe Tests Executed**: `backend` `npm run test:platform` passed **854/854**, `delivery` Vitest passed **19/19** + build passed, `shop` Vitest passed **134/134** + build passed, `vendor` Vitest passed **45/45** + build passed, `admin` Vitest passed **21/21** + build passed.
- **Pre-Existing Failures Documented**: `marketing` node tests (7/7) and `marketing` Vite build fail because `three` (`three@0.185.1`) is missing in workspace `node_modules` (no installs run in Phase 1). `backend/tests/phase6-settings-partner-security.test.js` fails 1/5 subtests due to a stale `prisma.authSession.findFirst` mock.

### Phase 1 Recommendations Before Starting Phase 2
1. Unify canonical Delivery Partner identity on `User` + `UserPlatformRole` (`DELIVERY_PARTNER`, keeping `DELIVERY_AGENT`/`RIDER` aliases during transition) + dedicated Partner Profile/KYC/Vehicle/Bank models, instead of creating a parallel user table.
2. Cut canonical CORS, SSO (`DELIVERY_PORTAL_URL`), and Marketing CTAs over from `delivery.wynkie.in` / `shop.wynkie.in/settings?section=partner` to `https://partner.wynkie.in` during Phase 2.
3. Synchronize `chk_dt_status` (and new `vendor_orders.fulfillment_status` states if `PACKED` is introduced) via a forward-only Prisma migration tested against disposable PostgreSQL.
4. Close the `/rider/availability` IDOR, `DELIVERED` status-skipping bypass on `PATCH /tasks/:id/status`, `DeliveryOtp` secret enforcement in production, and client-side `OtpModal` / `DigitalPodQrModal` mocks early in Phase 2/3.
5. Align `delivery/` branding with official `admin/vendor` dark tokens (`#121212`, `#1C1C1C`, `#262626`, `#F5F5F5`, `#A3A3A3`, `#383838`), official `Logo.jsx` (`wynkie-logo-light.webp` / `wynkie-logo-dark.webp`), and `favicon.svg` (currently referenced by `delivery/index.html` but missing from `delivery/public/assets/`).
