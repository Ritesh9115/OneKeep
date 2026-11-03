# 0027. Notifications, Outbox & System Ops (Part 13 / MOD-13)

Date: 2026-11-04  
Status: Accepted  
Context: WYNKIE Part 13 Notifications, Outbox & System Ops (MOD-13)

---

## 1. Context & Business Need

Following Part 12 (Social Feed, Reviews & Messaging), WYNKIE implements Part 13 of the 13-part backend roadmap: **MOD-13 — Notifications, Outbox & System Ops**.

MOD-13 delivers the enterprise notification backbone, asynchronous event publishing, guaranteed transactional delivery, and operational diagnostics for the entire platform across three core domains:
1. **In-App User Notifications**: Recipient-isolated notification inbox, unread filtering, cursor pagination, authoritative badge counts, atomic mark-all-read, and dismiss operations.
2. **Notification Preferences**: Granular channel (`IN_APP`, `EMAIL`, `SMS`, `PUSH`) and category (`ORDERS`, `DELIVERIES`, `BOOKINGS`, `PAYMENTS`, `MARKETING`, `ACCOUNT`) delivery preferences with statutory/security protection.
3. **Transactional Outbox & System Operations**: High-throughput, concurrency-safe asynchronous event dispatcher using PostgreSQL `FOR UPDATE SKIP LOCKED`, exponential backoff retries, dead-letter queue management, multi-sender Resend email dispatch, and operational queue diagnostics.

---

## 2. Decision Log & Architectural Invariants

### Decision 1: Schema Foundation & Production RLS Refinement (DEC-13-01)
- **Database Reuse**: Reuses physical PostgreSQL tables created in Part 4:
  - `user_notifications`: Recipient-isolated notification inbox with read state and foreign keys to `users`.
  - `notification_preferences`: Channel and category delivery preference toggles scoped by `user_id`.
  - `transactional_outbox_events`: Immutable business event queue with idempotency keys, payload, attempt counters, and status lifecycle.
- **Migration `20261104030000_part13_notifications_outbox_system_ops`**:
  - Adds index `idx_toe_stale_claim` on `transactional_outbox_events(status, claimed_at)` to support high-performance crashed-worker claim recovery.
  - Adds RLS policy `transactional_outbox_events_insert` on `transactional_outbox_events` allowing business transactions running under the operational role `onekeep_app` to enqueue events with `status = 'PENDING'`.
  - Preserves asymmetric queue isolation: `SELECT`, `UPDATE`, and `DELETE` on `transactional_outbox_events` remain strictly restricted to `SYSTEM_WORKER` and `CORE_ADMIN` roles, preventing unauthorized inspection by customers or vendors.

### Decision 2: In-App User Notifications & Strict Ownership (DEC-13-02)
- **Multi-Tenant & User Privacy**: Notifications are strictly scoped to `recipient_user_id`. RLS policies and application-layer repository queries ensure zero cross-user leakage.
- **Authoritative Badge Counts**: `GET /api/v1/notifications/unread-count` returns exact unread counts without loading full message payloads.
- **Atomic Batch Mutation**: `POST /api/v1/notifications/mark-all-read` uses `updateMany` scoped to `recipientUserId` and `isRead: false`, updating read states atomically in a single round-trip.
- **Tombstone/Dismiss Independence**: Dismissing an in-app notification (`DELETE /api/v1/notifications/:id`) removes the user-facing alert without altering the underlying outbox event or business transaction ledgers.

### Decision 3: Granular Preferences & Critical Security Alert Invariant (DEC-13-03)
- **Default-Enabled Matrix**: If a user has not explicitly configured a channel/category preference, the system dynamically defaults `isEnabled: true`.
- **Critical Alert Protection**: Users are legally and architecturally prohibited from disabling critical security, account, or statutory notices (e.g. `AUTH_OTP_GENERATED`, `ACCOUNT_PASSWORD_CHANGED`, `ACCOUNT_SECURITY_ALERT`, `PAYMENT_DISPUTE_FILED`).
- **Server-Side Enforcement**: `PUT /api/v1/notifications/preferences` explicitly validates requests against `isCriticalEvent()`. Any attempt to disable the `ACCOUNT` category on essential delivery channels (`EMAIL`, `IN_APP`) is rejected with `400 Bad Request`. Furthermore, the background worker daemon forces delivery for critical event types regardless of stored database opt-outs.

### Decision 4: Concurrency-Safe Transactional Outbox Pattern (DEC-13-04)
- **Atomic Enqueue**: Outbox events are enqueued inside the *same* database transaction as the business operation (`OrderRepository`, `PaymentRepository`, `DeliveryTaskRepository`, `ServiceBookingRepository`). If the business operation rolls back, the outbox event is rolled back atomically, preventing ghost notifications.
- **Idempotency Protection**: Unique index `uq_toe_idempotency` on `idempotency_key` guarantees that duplicated business requests (e.g., retried API calls or webhook replays) result in exactly one outbox event.
- **Concurrency-Safe Claiming**: Background workers claim pending batches using PostgreSQL row-level locking:
  ```sql
  SELECT id FROM transactional_outbox_events
  WHERE status = 'PENDING' AND next_retry_at <= NOW()
  ORDER BY created_at ASC
  LIMIT $batchSize
  FOR UPDATE SKIP LOCKED;
  ```
  Claimed events transition immediately to `PROCESSING` with `claimed_by = $workerId` and `claimed_at = NOW()`, eliminating duplicate dispatch across parallel worker instances.
- **Exponential Backoff & Dead-Letter Queue (DLQ)**:
  - Transient delivery errors record `attempt_count = attempt_count + 1`, `last_error = $message`, and set `next_retry_at = NOW() + (delay * 2^attempts)`.
  - When `attempt_count >= max_attempts` (default: 5), the event automatically transitions to `DEAD_LETTER` status for administrative inspection.
- **Stale Claim Recovery**: If a worker node crashes mid-flight, events remaining in `PROCESSING` status beyond the lease duration (5 minutes) are automatically reset to `PENDING` by active workers.

### Decision 5: Multi-Sender Resend Email Dispatch Architecture (DEC-13-05)
- **Centralized Infrastructure**: Built upon `src/infrastructure/email/email.service.js` utilizing the official Resend SDK.
- **Sender Separation**: Dispatches updates through dedicated sender identities:
  - Account/Security/Transactions: `Wynkie Updates <updates@wynkie.in>`
  - Authentication/OTP: `Wynkie <no-reply@wynkie.in>`
  - Customer Support: `Wynkie Support <support@wynkie.in>`
- **Provider Transparency**: SMS and PUSH notification adapters are documented as `NOT_CONFIGURED` without mock illusions.

### Decision 6: System Operations, Diagnostics & Dead-Letter Replay (DEC-13-06)
- **Metrics Endpoint (`API-NOT-11`)**: `GET /api/v1/system/outbox/metrics` provides infrastructure diagnostics strictly to `CORE_ADMIN`, returning count breakdowns across all statuses and oldest pending event lag in seconds.
- **Dead-Letter Replay (`API-NOT-12`)**: `POST /api/v1/system/outbox/replay` allows operators to safely replay resolved `DEAD_LETTER` events back to `PENDING` with reset attempt counts.

---

## 3. Verified Implementations & Test Coverage

- **Database Migration**: `prisma/migrations/20261104030000_part13_notifications_outbox_system_ops/migration.sql` deployed to live Supabase PostgreSQL.
- **Unit & Integration Suite**: `tests/part13-notifications-outbox-system-ops.test.js` — 22 passing tests covering in-app notifications, preferences, outbox claiming, stale claim recovery, worker dispatch, and 100-parallel-op concurrency stress tests.
- **Live Supabase Security Suite**: `tests/part13-security-rls.test.js` — 11 passing tests under the restricted `onekeep_app` role verifying tenant isolation, cross-user write shields, and asymmetric outbox permissions.
- **Regression Suite**: 103 passing tests across Parts 10, 11, 12, and 13.

