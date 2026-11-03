# 0022. Delivery, Shipments & 3PL Logistics Architecture (Part 8 / MOD-08)

Date: 2026-11-03  
Status: Accepted  
Context: WYNKIE Part 8 Last-Mile Delivery, Courier Shipments, Provider-Neutral 3PL Adapters & Handover Proof (MOD-08)  

---

## 1. Context & Business Need

Following Part 6 (Carts, Checkout & Orders), Part 6.1 (Cashfree Payment Gateway & Easy Split), and Part 7 (Finance, Tax Invoices & Settlements), WYNKIE requires a scalable, provider-neutral delivery and shipment subsystem.

WYNKIE operates as a local and intercity marketplace connecting customers, local vendor branches, internal riders, and third-party logistics (3PL) carriers. The delivery subsystem must satisfy the following core requirements:
1. **Shipments & Parcel Packaging**: Creating and managing shipments tied directly to vendor suborders with parcel dimensions, weights, carrier codes, and printable carrier shipping labels.
2. **Provider-Neutral 3PL Logistics Architecture**: Abstracting courier and hyperlocal on-demand dispatchers (Shadowfax, Dunzo, Shiprocket, and in-house WYNKIE Fleet) behind a unified adapter interface (`ILogisticsProvider`).
3. **Dispatch & Task Lifecycle**: Managing delivery tasks with valid state machine progressions (`ASSIGNED` -> `ACCEPTED` -> `PICKED_UP` -> `IN_TRANSIT` -> `OUT_FOR_DELIVERY` -> `DELIVERED`), terminal state protections, and GPS coordinate tracking.
4. **Rider Assignment & Capacity Controls**: Enforcing rider role validation (`DELIVERY_AGENT`, `RIDER`), active task capacity limits (maximum 5 concurrent active tasks), and tracking reassignment history.
5. **Cryptographic Delivery OTP**: 6-digit cryptographic handover OTP generated using high-entropy random generation and verified using HMAC-SHA256 constant-time comparison. Plaintext OTP is never stored in the database. Rate-limited via Redis (maximum 5 attempts with fail-closed production enforcement).
6. **Delivery OTP vs Dynamic UPI QR Independence (Digital POD)**: Strict separation of physical handover proof (Delivery OTP) from payment collection proof (Dynamic UPI QR). For Digital POD orders, both conditions must be verified before the suborder transitions to `DELIVERED`.
7. **PostGIS Delivery Fee Engine**: Real-time delivery fee calculation using PostGIS `ST_Distance` on WGS 84 ellipsoidal geography (`vendor_branches.location_geog`), hierarchical fee rule matching (Branch-specific -> Vendor-specific -> Platform default), distance bands (0-3km, 3-7km, etc.), surge multipliers, and free delivery thresholds.
8. **Carrier Tracking Webhooks & Milestone Audit**: Ingesting carrier webhooks with HMAC signature verification, payload normalization, and duplicate deduplication via `delivery_tracking_events.provider_event_id`.
9. **Part 7 Financial Integration**: Authoritative stamping of UTC `return_deadline_at` on `OrderPolicySnapshot` when an order reaches `DELIVERED`, preserving cooling-off periods for settlement aggregation.
10. **Customer & Rider Privacy Protection**: Projecting public tracking queries into privacy-safe DTOs that strip exact customer street addresses (showing only city/postal code) and private rider phone numbers.

---

## 2. Decision Log & Architectural Invariants

### Decision 1: Provider-Neutral 3PL Logistics Abstraction (DEC-08-01)
- All delivery carriers and internal fleet dispatchers implement the `ILogisticsProvider` interface:
  - `checkServiceability({ pickupLocation, dropLocation, deliveryType })`
  - `createShipment(params)`
  - `generateLabel(params)`
  - `getTracking(params)`
  - `cancelShipment(params)`
  - `verifyWebhookSignature({ headers, rawBody, payload })`
  - `normalizeWebhookPayload(payload)`
- Integrated adapters include:
  - `MockLogisticsAdapter`: Deterministic testing, local development, and internal fleet operations.
  - `ShadowfaxAdapter`: Hyperlocal on-demand last-mile delivery.
  - `DunzoAdapter`: Dunzo for Business (D4B) task dispatch.
  - `ShiprocketAdapter`: Pan-India courier aggregation (Delhivery, BlueDart, DTDC).
- No hardcoded 3PL vendor lock-in. Carriers are resolved dynamically via `getLogisticsAdapter(carrierCode)`.

### Decision 2: Delivery OTP vs Dynamic UPI QR Independence (DEC-08-02)
- Handover proof and payment proof represent two distinct operational guarantees:
  - **Delivery OTP**: Verifies that the physical goods were transferred to the authorized customer.
  - **Dynamic UPI QR**: Verifies that funds were settled into the payment gateway.
- For prepaid orders (`paymentStatus === 'PAID'`), OTP verification immediately marks the delivery task and vendor order as `DELIVERED`.
- For Digital POD orders (`paymentMethod === 'DIGITAL_POD'`), verifying OTP prior to payment confirmation transitions the delivery task to `HANDOVER_VERIFIED_PAYMENT_PENDING`. The suborder is **not** marked `DELIVERED` until the Cashfree payment webhook confirms successful UPI QR capture.

### Decision 3: Cryptographic Delivery OTP Security & Rate Limiting (DEC-08-03)
- Plaintext 6-digit OTPs are **never stored** in PostgreSQL.
- The server stores only HMAC-SHA256 hexadecimal hashes keyed with `process.env.DELIVERY_OTP_SECRET`.
- Verification uses `crypto.timingSafeEqual` to guard against side-channel timing attacks.
- Attempt counting and locking:
  - A maximum of 5 failed verification attempts are permitted per delivery task.
  - In production (`NODE_ENV === 'production'`), Redis rate limiting is fail-closed: if Redis is unavailable, verification is blocked to protect against brute-force attacks.
  - In development/test environments, graceful fallback to database attempt counters is maintained.

### Decision 4: Concurrency-Safe Rider Capacity & Reassignment Auditing (DEC-08-04)
- Riders must hold the `DELIVERY_AGENT` or `RIDER` platform user role.
- Active workload limit: A rider cannot be assigned more than 5 active non-terminal tasks (`taskStatus NOT IN ('DELIVERED', 'CANCELLED', 'FAILED')`).
- Concurrency safety: Assignment is serialized both in-process via an async mutex per rider and in PostgreSQL via row-level locking (`SELECT id FROM users WHERE id = :riderId::uuid FOR UPDATE`) inside an explicit transaction, eliminating race conditions under concurrent requests.
- If an already assigned task is reassigned to another rider, `reassignment_count` is incremented and an audit event (`RIDER_REASSIGNED`) is logged with the assigning user ID.

### Decision 5: Vendor Readiness Separation & Lifecycle Invariants (DEC-08-05)
- Dispatching a delivery task must **never** prematurely force the vendor suborder to `READY_FOR_PICKUP`.
- Vendor preparation and rider pickup are independent:
  - Task dispatch registers the task in `ASSIGNED` status while the suborder remains in its vendor-managed state (`ACCEPTED` or `PREPARING`).
  - The rider is strictly prevented from transitioning the task to `PICKED_UP` until the merchant explicitly marks the suborder `READY_FOR_PICKUP`.
  - Detailed vendor branch pickup instructions remain masked (`isReadyForPickup: false`) until the merchant confirms packing readiness.
- Status skipping is strictly prohibited: transitions directly from `ASSIGNED` or `ACCEPTED` to `DELIVERED` are rejected; every delivery must proceed through `PICKED_UP` and `OUT_FOR_DELIVERY`.
- Doorstep OTP verification is prohibited until the package is `OUT_FOR_DELIVERY` (or `IN_TRANSIT`).

### Decision 6: PostGIS Geodesic Distance & Hierarchical Fee Rules (DEC-08-06)
- Distance is computed via PostGIS `ST_Distance` on WGS 84 geography, representing geodesic straight-line distance (not driving road routing).
- Default launch pricing is chargeable; no default platform-wide free delivery promotion is active.
- Drop locations outside `b.delivery_radius_km` are rejected as unserviceable.
- Delivery fee rules (`delivery_fee_rules`) resolve hierarchically:
  1. Branch-specific rule (`branch_id = :branchId`)
  2. Vendor-specific rule (`vendor_id = :vendorId AND branch_id IS NULL`)
  3. Platform default rule (`vendor_id IS NULL AND branch_id IS NULL`)
- Fee rule creation is strictly restricted to platform administrators (`ADMIN`, `SUPER_ADMIN`).

### Decision 7: Carrier Webhook Idempotency & Signature Verification (DEC-08-07)
- Carrier webhooks require HMAC signature validation against carrier-specific webhook secrets.
- Deduplication is guaranteed via a composite unique index on `(delivery_task_id, provider_event_id)` in `delivery_tracking_events`. Duplicate events return HTTP 200 with `{ isDuplicate: true }` without mutating task state.
- Terminal state protection: Ingestion of delayed webhooks cannot regress a task in `DELIVERED` or `CANCELLED` status.

### Decision 8: Financial Integration & Cooling-Off Clock (DEC-08-08)
- Transitioning to `DELIVERED` executes `OrderRepository.transitionVendorOrderStatus({ newStatus: 'DELIVERED' })`.
- This stamps the immutable UTC timestamp `order_policy_snapshots.return_deadline_at = now() + return_window_minutes`.
- Repeated delivery webhook events or status updates do not alter this stamped deadline, ensuring that Part 7 settlement batch cooling-off rules remain deterministic.

---

## 3. Physical Schema Extensions

The following tables were additively extended in PostgreSQL and Prisma:
1. `shipments`: Added `carrier_code`, `tracking_number`, `label_url`, `external_shipment_id`, `picked_up_at`, `dimensions_length_cm`, `dimensions_width_cm`, `dimensions_height_cm`, `parcel_metadata`.
2. `delivery_tasks`: Added `vendor_order_id`, `delivery_type`, `assigned_rider_id`, `estimated_delivery_at`, `picked_up_at`, `delivered_at`, `otp_hash`, `otp_expires_at`, `is_otp_verified`, `otp_verified_at`, `otp_attempts`, `pickup_latitude`, `pickup_longitude`, `delivery_latitude`, `delivery_longitude`, `gps_accuracy_meters`, `gps_captured_at`, `failure_reason`, `exception_details`, `reassignment_count`.
3. `delivery_tracking_events`: Added `accuracy_meters`, `metadata`, unique index `(delivery_task_id, provider_event_id)`.
4. `delivery_fee_rules`: Added `delivery_type`, `surge_multiplier`, `effective_from`, `effective_until`, `created_by_user_id`.

---

## 4. Endpoint Specifications Mounted Under `/api/v1`

| Endpoint | Method | Role / Auth | Description |
|---|---|---|---|
| `/api/v1/shipments` | `POST` | Authenticated (Vendor/Admin) | Create shipment for a prepared vendor order |
| `/api/v1/shipments/:id` | `GET` | Authenticated (Scoped) | Retrieve shipment details with delivery tasks and milestones |
| `/api/v1/shipments/:id/label` | `GET` | Authenticated (Vendor/Admin) | Generate / retrieve carrier PDF shipping label URL |
| `/api/v1/delivery/tasks/dispatch` | `POST` | Authenticated (Vendor/Admin) | Dispatch delivery task, assign rider, generate delivery OTP |
| `/api/v1/delivery/tasks/:id` | `GET` | Authenticated (Scoped) | Get delivery task details, milestones, and rider info |
| `/api/v1/delivery/tasks/:id/assign` | `POST` | Authenticated (Admin/Vendor) | Assign or reassign rider with capacity validation |
| `/api/v1/delivery/tasks/:id/status` | `PATCH` | Authenticated (Rider/Admin) | Update task status with optional GPS coordinates |
| `/api/v1/delivery/tasks/:id/verify-otp` | `POST` | Authenticated (Rider/Admin) | Verify 6-digit delivery OTP at doorstep handover |
| `/api/v1/delivery/tracking/:trackingNumber` | `GET` | Public | Safe public tracking DTO (privacy minimized) |
| `/api/v1/delivery/webhooks/:carrier` | `POST` | Public (Signed) | Ingest 3PL carrier tracking webhooks with HMAC signature |
| `/api/v1/delivery/fee-rules` | `GET` | Authenticated | List active delivery fee rules |
| `/api/v1/delivery/fee-rules` | `POST` | Authenticated (Admin/Manager) | Create a delivery fee rule |
| `/api/v1/delivery/quote` | `POST` | Public / Authenticated | Calculate real-time delivery quote via PostGIS |

