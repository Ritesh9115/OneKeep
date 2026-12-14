# WYNKIE Smart Delivery — Phase 4A Live Tracking & Fleet Telemetry Report

## 1. Implemented Capabilities
- **Partner Foreground GPS Telemetry (`POST /api/v1/delivery/rider/location`):** Self-only ownership (`_assertSelfRiderAvailabilityAccess`), `assertStrictPartnerKycEligibility`, accuracy gate (`<= 500m`), timestamp freshness (`<= 120s` old, `<= 30s` future), server-side 8s throttle (`rider:location:throttle:<id>`), and Redis TTLs (`rider:presence:<id>` 180s, `rider:location:<id>` 120s) with immediate cleanup on offline.
- **Real OSRM Route & ETA (`GET /api/v1/delivery/tasks/:id/route`):** Uses configured `OSRM_BASE_URL` with `[lon, lat]` ordering, fails safely with `503 ROUTING_PROVIDER_UNAVAILABLE` if unconfigured/down, and never substitutes straight-line distance as road distance.
- **Privacy-Safe Customer Tracking (`GET /api/v1/delivery/tracking/:trackingNumber` & `shop/` `LiveTrackingPanel`):** Exposes coarse ~1.1 km neighborhood coordinates (`approximateLatitude`/`approximateLongitude` rounded to 2 decimal places) only when active and fresh, `gpsStatus` (`LIVE` | `STALE` | `OFFLINE` | `UNAVAILABLE` | `COMPLETED`), courier first name only, milestone timeline, and OSRM ETA. Never exposes exact customer street, phone, or unrestricted partner GPS.
- **Partner Portal (`delivery/src/features/routes/RouteMapPanel.jsx`):** Removed simulated fallback hubs in live mode; uses foreground browser geolocation (`watchPosition` + `getCurrentPosition`), throttled backend pings, real OSRM route SVG, and honest `LIVE`/`STALE`/`DENIED`/`UNAVAILABLE`/`OFFLINE` states.
- **Vendor Dispatch Integration (`vendor/src/pages/OrdersPage.jsx`):** Added "Request WYNKIE Delivery" trigger for `READY_FOR_PICKUP` orders (`POST /api/v1/delivery/tasks/dispatch`) with duplicate-click protection.
- **Admin Live Fleet Monitoring (`GET /api/v1/admin/intelligence/delivery/fleet` & `admin/src/pages/DeliveryOperationsPage.jsx`):** Geo-scoped (`CORE_ADMIN`, `REGIONAL_ADMIN`, `DISTRICT_ADMIN`) live online/offline, GPS freshness, active task, and active batch monitoring.

## 2. Known Limitations (Honest Browser/PWA Scope)
- Browser/PWA geolocation operates only while the app is in the foreground; background GPS requires a native mobile wrapper.
- Public customer ETA uses OSRM when `OSRM_BASE_URL` is configured, falling back to `SCHEDULED_FALLBACK` (`estimatedDeliveryAt`) when OSRM is unconfigured/unavailable.
