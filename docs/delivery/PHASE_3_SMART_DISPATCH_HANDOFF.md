# WYNKIE Smart Delivery — Phase 3 Architecture & Handoff

## 1. Architecture Overview
Phase 3 adds intelligent order batching, real road-network routing (OSRM), bounded deterministic route optimization, partner recommendation, and atomic PostgreSQL batch assignment on top of Phase 1.1 and Phase 2 without weakening any security invariant.

- **Batching & H3 Engine:** `backend/src/modules/delivery/batchingEngine.js`
- **Route Optimizer:** `backend/src/modules/delivery/routeOptimizer.js`
- **Routing Provider Interface & OSRM Adapter:** `backend/src/infrastructure/routing/`
- **Orchestration Service:** `backend/src/services/SmartDispatchService.js`
- **Atomic Repository:** `backend/src/repositories/DeliveryBatchRepository.js`
- **Configuration:** `backend/src/modules/delivery/smartDispatchConfig.js`

## 2. Database Models & Relationships
Migration: `backend/prisma/migrations/20261214020000_delivery_phase3_smart_dispatch_batches/migration.sql`

- **`delivery_batches` (`DeliveryBatch`)**: Stores `batch_number`, `branch_id`, `district_id`, `assigned_partner_id`, `created_by_user_id`, `status` (`ASSIGNED | ACCEPTED | IN_PROGRESS | COMPLETED | CANCELLED`), `delivery_type`, `routing_provider`, `routing_profile`, `routing_version`, `h3_resolution`, `total_distance_meters`, `total_duration_seconds`, individual baseline & savings metrics, `route_geometry` (GeoJSON LineString), `plan_snapshot` (includes `planHash`), `idempotency_key`, and lifecycle timestamps.
- **`delivery_batch_tasks` (`DeliveryBatchTask`)**: Normalized join table linking `batch_id` and `delivery_task_id` with `stop_sequence` (`1..5`), `leg_distance_meters`, `leg_duration_seconds`, `estimated_arrival_at`, `membership_status` (`ACTIVE | COMPLETED | REMOVED | CANCELLED`), `is_active`, and `h3_cell`.
- **Database-Level Invariant:** Partial unique index `uq_dbt_active_task ON delivery_batch_tasks(delivery_task_id) WHERE is_active = true` guarantees a delivery task cannot belong to more than one active batch simultaneously.

## 3. Batch Lifecycle & Eligibility Rules
- Only `WYNKIE_FLEET` tasks with no assigned rider, dispatchable status (`ASSIGNED`/`PENDING`), `VendorOrder.fulfillmentStatus === 'READY_FOR_PICKUP'`, active `VendorBranch`, valid pickup & drop coordinates, and no active batch membership enter smart batches.
- Tasks in a batch share the **same pickup branch** and **same `deliveryType`** (`STANDARD` or `EXPRESS`). Maximum batch size is **5** (matching the 5-task active partner cap).
- Individual tasks retain their own `taskStatus`, `otpHash`, and Digital POD verification. A batch becomes `COMPLETED` only when all active tasks in the batch reach `DELIVERED`.

## 4. H3 Grouping & Route Optimization
- `h3-js` (`latLngToCell`, `gridDisk`) groups drop-off points coarsely at configurable resolution (default `8`, neighbor ring `1`), followed by exact Haversine cluster radius filtering (`DELIVERY_MAX_DROP_CLUSTER_RADIUS_KM`, default `5.0 km`).
- **Route Optimizer (`optimizeStopSequence`):** Evaluates all permutations (`n!`, max `5! = 120`) using the OSRM duration matrix starting from the fixed pickup branch (index 0) and selects the lowest-duration valid sequence, computing exact individual-vs-batch savings.
- **Future OR-Tools Path:** `optimizeStopSequence` sits behind a pure function boundary taking `(durationsSeconds, distancesMeters, stopCount)` and returning `{ orderedStopIndices, legs, totalDistanceMeters, totalDurationSeconds }`, allowing drop-in replacement by an OR-Tools solver if `maxBatchSize` expands beyond 5.

## 5. Self-Hosted OSRM Configuration & Failure Handling
- `OSRM_BASE_URL` must point to a self-hosted OSRM instance (e.g., `http://osrm.internal:5000` loaded with India/region OSM extract via `osrm-routed --algorithm mld`). **Never** use `router.project-osrm.org` in production.
- Coordinates are sent strictly in `longitude,latitude` order to `/table/v1/{profile}/...` and `/route/v1/{profile}/...`.
- **Fail-Safe Behavior:** If OSRM is unconfigured, times out, or returns an error, smart batch preview/confirmation throws `503 ROUTING_PROVIDER_UNAVAILABLE` and **never** substitutes straight-line Haversine distance as driving distance. Manual individual dispatch continues working independently.

## 6. Environment Variables & Safe Defaults
| Variable | Default | Purpose |
|---|---|---|
| `DELIVERY_ROUTING_PROVIDER` | `osrm` | Active routing adapter |
| `OSRM_BASE_URL` | `""` (required for live routing) | Self-hosted OSRM base URL |
| `OSRM_ROUTING_PROFILE` | `driving` | OSRM routing profile |
| `OSRM_TIMEOUT_MS` | `5000` | HTTP request timeout |
| `OSRM_MAX_RETRIES` | `1` | Retry count on transient errors |
| `DELIVERY_MAX_BATCH_SIZE` | `5` | Max stops per batch (<= 5) |
| `DELIVERY_MAX_PARTNER_ACTIVE_TASKS` | `5` | Max concurrent active tasks per partner |
| `DELIVERY_H3_RESOLUTION` | `8` | H3 cell resolution |
| `DELIVERY_H3_NEIGHBOR_RING` | `1` | H3 `gridDisk` k-ring radius |
| `DELIVERY_MAX_DROP_CLUSTER_RADIUS_KM` | `5.0` | Max drop-off spread from cluster seed |
| `DELIVERY_MAX_PICKUP_TO_PARTNER_KM` | `8.0` | Max straight-line prefilter from partner to branch |
| `DELIVERY_PARTNER_PRESENCE_TTL_SECONDS` | `180` | Online heartbeat Redis TTL |
| `DELIVERY_PARTNER_GPS_FRESHNESS_SECONDS` | `120` | Ephemeral GPS location Redis TTL |

## 7. APIs & Authorization
- `POST /api/v1/delivery/dispatch/batches/preview` — `CORE_ADMIN`, `REGIONAL_ADMIN`, `DISTRICT_ADMIN`, or branch `VENDOR_OWNER`/`VENDOR_MANAGER`.
- `POST /api/v1/delivery/dispatch/batches/confirm` — Same dispatchers + `requireMfa` for platform admins; atomic PostgreSQL transaction (`SELECT ... FOR UPDATE` on partner + sorted tasks), idempotent via `idempotencyKey`.
- `GET /api/v1/delivery/dispatch/batches/:id` — Assigned partner (own batch only) or authorized geo/vendor dispatcher.
- `POST /api/v1/delivery/dispatch/batches/:id/cancel` — Authorized dispatcher + `requireMfa` for platform admins.
- `GET /api/v1/delivery/partner/batches/active` — Authenticated delivery partner self-service only.

## 8. GPS Freshness, Privacy & Security Invariants
- Presence (`rider:presence:<id>`, 180s TTL) and GPS (`rider:location:<id>`, 120s TTL) are ephemeral Redis keys cleared immediately when a partner goes offline. Stale/missing GPS excludes partners from smart recommendations and blocks confirmation (`409`).
- Public tracking (`/api/v1/delivery/tracking/:trackingNumber`) never exposes partner GPS or customer street addresses.
- `assertStrictPartnerKycEligibility` remains the sole authoritative eligibility gate.

## 9. Testing Strategy & Known Limitations
- **Unit tests:** `backend/tests/delivery-phase3-smart-dispatch.test.js`
- **Disposable PostgreSQL + Redis tests:** `backend/tests/phase3-delivery-smart-dispatch-postgres.integration.test.js` (uses deterministic OSRM HTTP fixture so CI never depends on an external OSRM server).
- **Frontend tests:** `admin/src/test/adminSmartDispatch.test.jsx`, `delivery/src/test/deliveryBatch.test.jsx`.
- **Known Limitations (Phase 3):** Single pickup branch per batch; partners must have 0 active tasks to receive a smart batch; vehicle-specific routing profiles require corresponding OSRM server profiles.
