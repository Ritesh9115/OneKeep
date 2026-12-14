# WYNKIE Smart Delivery — Phase 1 Complete Architecture Inventory

**Baseline Commit:** `9d37de2bcd0e1f9cb43544cc50b39a718b68c0a4` (`main`)

---

## 1. Entity Relationship & Ownership Overview

```mermaid
erDiagram
    User ||--o| Employee : "has workforce record (DELIVERY_PARTNER)"
    User ||--o{ UserPlatformRole : "holds platform roles (RIDER / DELIVERY_AGENT / DELIVERY_PARTNER)"
    User ||--o{ DeliveryPartnerApplication : "submits partner application"
    User ||--o{ DeliveryTask : "assignedRider (assigned_rider_id)"
    CustomerOrder ||--o{ VendorOrder : "splits into branch suborders"
    CustomerOrder ||--o{ DoorstepPodQr : "parent order POD QR"
    VendorOrder ||--o{ Shipment : "generates parcel shipments"
    VendorOrder ||--o{ DeliveryTask : "links to delivery tasks"
    VendorOrder ||--o{ DoorstepPodQr : "suborder dynamic UPI QR"
    Shipment ||--o{ DeliveryTask : "dispatches tasks"
    DeliveryTask ||--o{ DeliveryTrackingEvent : "records GPS & status events"
    VendorBranch ||--o{ DeliveryTask : "pickup branch origin"
    Vendor ||--o{ DeliveryFeeRule : "optional vendor fee rules"
    VendorBranch ||--o{ DeliveryFeeRule : "optional branch fee rules"
```

*Missing Entities Needed in Phases 2–4*: `DeliveryPartnerProfile` (KYC/status/activation/vehicle/bank/training/rating aggregates), `DeliveryPartnerDocument` (private media references + expiry + admin review), `DeliveryBatch` & `DeliveryBatchStop` (multi-shop/multi-drop smart batching), `DeliveryZoneCell` (H3 hex index mappings + partner primary zone assignments), `PartnerLocationPing` / throttled trip breadcrumb archive, `DeliveryPartnerLedgerEntry` / `PartnerPayoutRequest`, `DeliveryRating` (3-way feedback), and `DeliverySupportTicket` / `PartnerSosAlert`.

---

## 2. Delivery Frontend Workspace (`delivery/` -> `partner.wynkie.in`)

| File Path | Responsibility | Existing API Calls | Status | Dependencies & Future Relevance |
|---|---|---|---|---|
| `delivery/vercel.json` | Vite SPA routing + `/api/:path*` proxy to `https://api.wynkie.in/api/:path*`, `noindex`, `DENY` framing | Proxies `/api/*` | **Implemented** | Target domain updates to `partner.wynkie.in` in Vercel/DNS. |
| `delivery/vite.config.js` | Dev server on port `3004`, `/api` -> `http://localhost:4000`, Vitest `jsdom` | Local dev proxy | **Implemented** | Reused directly across Phases 2–4. |
| `delivery/index.html` | HTML shell, Google Fonts (`Outfit`, `Plus Jakarta Sans`), title & meta | N/A | **Partially implemented** | References `/assets/favicon.svg`, which is **missing** in `delivery/public/assets/`. |
| `delivery/tailwind.config.js` | Tailwind config (`#FF5722`, `#FF8A65`, `#1E1E24`, `#FFF8F6`, `Outfit`, `Plus Jakarta Sans`) | N/A | **Implemented** | Reused; align dark palette variables in `index.css`. |
| `delivery/src/styles/index.css` | CSS theme tokens (`--bg-main`, `--bg-card`, `--bg-secondary`, `--border-line`, etc.) | N/A | **Partially implemented** | Dark surfaces (`#121216`, `#1B1B22`, `#24242E`) slightly differ from official `#121212`/`#1C1C1C`/`#262626`/`#383838`; misses `--border-color` alias used by `DeliveryAuthPanel.jsx`. |
| `delivery/public/assets/*` | Legacy PNG logos + mascot loader MP4/posters | Static assets | **Incomplete** | Missing `wynkie-logo-light.webp`, `wynkie-logo-dark.webp`, and `favicon.svg` used by `vendor/` and `admin/`. |
| `delivery/src/App.jsx` | Root shell, auth bootstrap, theme sync, desktop/mobile tabs, task state handler | `bootstrapDeliverySession`, `deliveryApi.getTasks`, `updateAvailability`, `updateStatus` | **Partially implemented** | No onboarding/pending-KYC gate, hardcoded `unreadCount={2}`, optimistic status updates lack error rollback. |
| `delivery/src/services/api/deliveryApi.js` | In-memory token, refresh-cookie rotation, `/api/v1/auth/*`, `/api/v1/delivery/*` | `/auth/login`, `/auth/refresh`, `/auth/me`, `/auth/sessions`, `/auth/password/*`, `/delivery/*` | **Partially implemented** | Hardcoded `DEMO_RIDERS`, `INITIAL_DELIVERY_TASKS`, default Noida coords `{28.628, 77.3649}` in `updateStatus`/`updateAvailability`, missing partner application/KYC/location/earnings endpoints. |
| `delivery/src/components/DeliveryAuthPanel.jsx` | Rider email/password login, forgot password, OTP reset UI | `/auth/login`, `/auth/password/reset-request`, `/auth/password/reset-confirm` | **Backend integrated** | Missing `"Apply as a Delivery Partner"` CTA/signup flow, OAuth callback route, and `Logo.jsx` branding. Uses undefined `--border-color`. |
| `delivery/src/components/Navbar.jsx` | Top header, ONLINE/OFFLINE button, notification trigger, theme toggle, rider pill | Via `App.jsx` | **Partially implemented** | Crashes if `rider` lacks `serviceArea`/`fullName`; shows generic `<Bike />` icon instead of `WYNKIE` logo. |
| `delivery/src/features/dashboard/DeliveryDashboard.jsx` | KPI cards, status filter pills, task feed, POD/OTP/Exception modal orchestration | Via `App.jsx` | **Partially implemented** | Computes payout from mocked `rider.todayEarnings`; triggers `PAYMENT_CONFIRMED` and `OTP_VERIFIED` via `updateStatus` instead of `verifyOtp` / payment polling. |
| `delivery/src/features/tasks/TaskCard.jsx` | Task card, readiness gating UI, status transition buttons, unmasked phone links | Via `DeliveryDashboard.jsx` | **Partially implemented** | Uses `AT_PICKUP` (not in backend `updateTaskStatusSchema`), unmasked `tel:${task.customer.phone}`, no multi-stop batch support. |
| `delivery/src/features/tasks/OtpModal.jsx` | 6-digit OTP entry modal | None (local check only) | **Broken / Mocked** | Validates client-side against `task.otp || '123456'` and displays `task.otp`; never calls `deliveryApi.verifyOtp`. |
| `delivery/src/features/tasks/DigitalPodQrModal.jsx` | Doorstep UPI QR collection modal | None (static SVG + timeout) | **Broken / Mocked** | Renders hardcoded SVG QR; never calls `deliveryApi.generatePodQr`; `"Confirm Webhook Payment Received"` calls fake callback. |
| `delivery/src/features/tasks/ExceptionModal.jsx` | Delivery failure / exception reason modal | Via `DeliveryDashboard.jsx` | **Partially implemented** | Calls `updateStatus('FAILED', ...)` after hardcoded 600ms timeout; lacks photo proof upload or SOS escalation. |
| `delivery/src/features/routes/RouteMapPanel.jsx` | Geolocation prompt, hub selector, fake route line card, Google Maps link | `navigator.geolocation` only | **UI only / Mocked** | No Leaflet, no OSM tiles, no OSRM routing, no backend GPS ping dispatch; hardcodes `0.8 km` / `1.6 km` UI graphics. |
| `delivery/src/features/history/DeliveryHistory.jsx` | Cycle earnings & completed tasks view | Uses `tasks` + `rider` | **UI only / Mocked** | Hardcodes `rider.todayEarnings * 7.5`, `rider.todayTrips * 8`, `₹118`, `ICICI A/C ending in 4102`. |
| `delivery/src/features/profile/RiderProfile.jsx` | Rider info, compliance card, demo switcher, active sessions card, SOS `tel:` link | `listSessions`, `revokeSession` | **Partially implemented** | Hardcodes KYC verified status and `"Valid till 2031"`; shows `"Switch Demo Rider"` unconditionally; crashes if `rider` is null. |
| `delivery/src/features/notifications/NotificationsDrawer.jsx` | Slide-over notification drawer | None | **UI only / Mocked** | Static array `NOTIFICATIONS` (`Sharma Electronics`, `Theobroma`, etc.), not wired to `/api/v1/notifications`. |

---

## 3. Backend Delivery, Partner, Order & Spatial Modules

| File Path | Responsibility | Existing APIs / Methods | DB Relations / Models | Status | Phase 2–4 Notes |
|---|---|---|---|---|---|
| `backend/src/modules/delivery/delivery.routes.js` | Mounts `/api/v1/delivery/*` with auth/role/rate-limit middleware | `/tasks/dispatch`, `/tasks`, `/tasks/:id`, `/tasks/:id/assign`, `/tasks/:id/status`, `/tasks/:id/verify-otp`, `/tasks/:id/pod-qr`, `/rider/availability`, `/tracking/:trackingNumber`, `/webhooks/:carrier`, `/fee-rules`, `/quote` | Uses `req.auth` | **Partially implemented (Security bug)** | `/rider/availability` missing role/ownership checks; `requireDeliveryActor` omits `DELIVERY_PARTNER`. |
| `backend/src/modules/delivery/delivery.controller.js` | Request validation & actor extraction for delivery ops | 14 handlers mapped to `DeliveryService` | N/A | **Partially implemented** | Lines 127 & 149 allow `req.body.riderId` / `req.query.riderId` override; role check ignores `DELIVERY_PARTNER`. |
| `backend/src/modules/delivery/delivery.validation.js` | Zod schemas for shipments, dispatch, status, OTP, assign, fee rules, quotes | `createShipmentSchema`, `dispatchDeliveryTaskSchema`, `updateTaskStatusSchema`, `verifyOtpSchema`, `assignRiderSchema`, `createFeeRuleSchema`, `deliveryQuoteSchema` | N/A | **Partially implemented** | `updateTaskStatusSchema` allows `'DELIVERED'` directly and misses `'AT_PICKUP'` / `'PENDING_ASSIGNMENT'` / `'RETURNED_TO_BRANCH'`. `createShipmentSchema` missing `.strict()`. |
| `backend/src/modules/delivery/shipment.routes.js` & `shipment.controller.js` | Mounts `/api/v1/shipments` for Vendor/Admin | `POST /`, `GET /:id`, `GET /:id/label` | `Shipment`, `VendorOrder` | **Backend integrated** | Only vendor-initiated; no auto-creation from `OrderService`. |
| `backend/src/services/DeliveryService.js` | Core orchestration: shipments, task dispatch, HMAC OTP, POD QR bridge, Redis availability, 3PL webhooks, PostGIS quotes | `createShipment`, `dispatchDeliveryTask`, `listDeliveryTasks`, `generateTaskPodQr`, `updateRiderAvailability`, `getRiderAvailability`, `assignRiderToTask`, `updateDeliveryTaskStatus`, `verifyDeliveryOtp`, `getPublicTracking`, `handleCarrierWebhook`, `calculateDeliveryQuote` | `Shipment`, `DeliveryTask`, `DeliveryTrackingEvent`, `VendorOrder`, `DeliveryFeeRule`, Redis (`rider:availability:*`, `delivery:otp:attempts:*`), Resend `sendDeliveryOtpEmail` | **Partially implemented** | Multi-table updates not wrapped in a single `$transaction`; fallback `otpSecret` string; direct `/status` -> `DELIVERED` bypasses OTP/POD guard; no KYC/activation check. |
| `backend/src/repositories/DeliveryTaskRepository.js` | DB access for `delivery_tasks` & `delivery_tracking_events`, TX outbox emission | `createDeliveryTask`, `getDeliveryTaskById`, `updateDeliveryTaskStatus`, `assignRider`, `verifyOtp`, `recordTrackingEvent` | `DeliveryTask`, `DeliveryTrackingEvent`, `User`, `TransactionalOutboxEvent` | **Partially implemented** | `validTransitions` conflicts with PG `chk_dt_status`; `assignRider` checks `User.role` (`DELIVERY_AGENT`/`RIDER`) instead of Partner KYC/Employee activation; uses in-memory mutex + PG `FOR UPDATE`. |
| `backend/src/repositories/ShipmentRepository.js` | CRUD for `shipments` | `createShipment`, `getShipmentById`, `getShipmentByTrackingNumber`, `updateShipmentStatus`, `setLabelUrl` | `Shipment`, `VendorOrder`, `DeliveryTask` | **Backend integrated** | Solid foundation for Phase 3/4. |
| `backend/src/repositories/DeliveryFeeRuleRepository.js` | Hierarchical distance-band & surge pricing rules | `createRule`, `listRules`, `findMatchingRule`, `computeFee` | `DeliveryFeeRule`, `Vendor`, `VendorBranch` | **Backend integrated** | Used by `SpatialRepository`; missing rule delete/update UI in Admin. |
| `backend/src/repositories/SpatialRepository.js` | PostGIS `ST_DWithin` & `ST_Distance` geospatial queries & quotes | `findNearbyBranches`, `verifyDeliveryCoverage`, `calculateDeliveryQuote` | `vendor_branches.location_geog`, `vendors`, `branch_temporary_closures` | **Backend integrated** | Reused directly; future Phase 3 will layer H3 + OSRM road distance on top of PostGIS. |
| `backend/src/services/FulfilmentService.js` & `FulfilmentRepository.js` | Earlier Part 2 3PL dispatch/tracking service | `dispatchWithDeliveryPartner`, `ingestTrackingEvent`, `createShipmentWithDeliveryTask` | `Shipment`, `DeliveryTask`, `DeliveryTrackingEvent`, `VendorOrder` | **Overlapping / Legacy** | Duplicates `DeliveryService`/`DeliveryTaskRepository` and violates ADR 0022 readiness invariant by setting `READY_FOR_PICKUP` on dispatch. Should be consolidated/deprecated. |
| `backend/src/infrastructure/logistics/*` | `ILogisticsProvider`, `MockLogisticsAdapter`, `ShadowfaxAdapter`, `DunzoAdapter`, `ShiprocketAdapter` | Adapter contract methods | N/A | **Mocked / Stubbed** | 3PL adapters generate synthetic IDs/URLs rather than real API calls; useful contract for Phase 4. |
| `backend/src/modules/partners/*` & `PartnerApplicationRepository.js` | `/api/v1/partner-applications` summary, delivery applications, advertising inquiries | `GET /summary`, `GET/POST /delivery`, `GET/POST /advertising` | `DeliveryPartnerApplication`, `AdvertisingInquiry`, `VendorMembership`, `UserPlatformRole` | **Partially implemented** | Only basic application fields; no KYC documents, no vehicle/bank/background/training lifecycle, no `partner.wynkie.in` onboarding flow. |
| `backend/src/repositories/AdminDeliveryControlRepository.js` | Admin Delivery applications list/review & ops dashboard + KPIs | `listDeliveryApplications`, `reviewDeliveryApplication`, `getDeliveryOperationsDashboard` | `DeliveryPartnerApplication`, `DeliveryTask`, `Employee`, `EmployeeAssignment`, `SecurityAuditLog` | **Partially implemented (Disconnected)** | Approving `DeliveryPartnerApplication` requires `districtId`, sets `status='APPROVED'`, logs audit event, but **does not** create `Employee` (`DELIVERY_PARTNER`) or `UserPlatformRole`, nor support `CHANGES_REQUESTED`, KYC doc review, or H3/zone assignment. |
| `backend/src/modules/orders/order.service.js` & `OrderRepository.js` | Customer/Vendor order lifecycle, COD prohibition, 3PL boundary enforcement, return window stamping | `getCustomerOrderById`, `updateFulfillmentStatus`, `transitionVendorOrderStatus` | `CustomerOrder`, `VendorOrder`, `OrderItem`, `OrderStatusHistory`, `OrderPolicySnapshot` | **Backend integrated (Integration gaps)** | Exposes unmasked `driverPhone` to customer; no auto-dispatch on `READY_FOR_PICKUP`; `VendorOrder.fulfillmentStatus` lacks `PACKED` stage. |
| `backend/src/modules/payments/payment.service.js` & `cashfree.adapter.js` | Cashfree PG `2023-08-01`, Dynamic UPI POD QR, Easy Split, HMAC webhooks, Split refunds | `initiatePayment`, `verifyPayment`, `generatePodQrForSuborder`, `verifyWebhookSignature`, `processWebhook` | `PaymentIntent`, `PaymentAllocation`, `DoorstepPodQr`, `VendorLedgerEntry`, `WebhookEvent` | **Backend integrated** | Ready for reuse in Phase 4 Prepaid/POD. Cashfree Payouts live disbursement gated by `CASHFREE_PAYOUTS_CONTRACT_ENABLED` in `SettlementService.js:242`. |
| `backend/src/workers/outboxWorker.js` & `reservationReaper.js` | Async outbox event dispatcher (`DELIVERY_*`) & 5-min stock reservation expiry reaper | `pollCycle`, `claimOutboxEvents` (`FOR UPDATE SKIP LOCKED`) | `TransactionalOutboxEvent`, `UserNotification` | **Backend integrated** | Outbox events `DELIVERY_ASSIGNED/PICKED_UP/OUT_FOR_DELIVERY/DELIVERED` already registered in `notificationEvents.js`; new batch hold/SLA workers needed for Phase 3. |

---

## 4. Portal Integrations Inventory

- **Marketing (`marketing/`)**: `src/earth/scene.js` / `homepage.js` / `earth/assets.test.js` still point partner/Apply CTAs to `https://shop.wynkie.in/settings?section=partner`. Must be updated (in later phase) to point Delivery Partner CTAs directly to `https://partner.wynkie.in`.
- **Shop (`shop/`)**:
  - `shop/src/features/settings/components/PartnerSection.jsx` + `shop/src/services/api/partnerService.js`: submits basic `DeliveryPartnerApplication` and performs `DELIVERY` portal SSO handoff.
  - `shop/src/features/orders/OrderDetailPage.jsx` + `shop/src/services/api/checkoutService.js`: shows shipment numbers, carrier codes, `trackingNumber`, and external `trackingUrl`; does not yet expose an 8-stage delivery tracker, Leaflet live map, masked partner contact, ETA, or verified rating card.
- **Vendor (`vendor/`)**:
  - `vendor/src/pages/OrdersPage.jsx` + `vendor/src/services/api/orderService.js`: manages `ACCEPTED -> PREPARING -> READY_FOR_PICKUP -> IN_TRANSIT` and generates POD QR for `MERCHANT_SELF_DELIVERY` only (correctly enforces 3PL boundary message). Currently has no `"Dispatch / Request WYNKIE Partner"` button, no assigned partner card, no pickup OTP/verification view, and no vendor-to-partner rating.
- **Admin (`admin/`)**:
  - `admin/src/pages/DeliveryOperationsPage.jsx`: shows 7 summary KPIs, simple `Approve`/`Reject` for `SUBMITTED` applications, and recent task list. Missing `CHANGES_REQUESTED`, detailed KYC/vehicle/bank/training document inspection drawer, partner suspension/reactivation, H3 zone/batch monitor, and SOS/ticket dispatch tools.
  - `admin/src/pages/HiringGeneratorPage.jsx` & `EmployeeRegistryPage.jsx`: already support hiring/managing `Employee` records with `primaryRole = 'DELIVERY_PARTNER'`. Phase 2 must unify `DeliveryPartnerApplication` approval with this `DELIVERY_PARTNER` workforce & RBAC pipeline cleanly.
