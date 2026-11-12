# WYNKIE — Staging Environment Isolation & Startup Guards Specification

**Branch:** `chore/phase6-functional-stabilization`  
**Target Environments:** `staging.shop.wynkie.in` & `staging-api.wynkie.in`  
**Status:** IMPLEMENTED & TESTED (`backend/src/config/stagingGuards.js`, `backend/tests/staging-guards.test.js`)  
**Verdict:** Complete physical and logical isolation from production resources.

---

## 1. Executive Summary & Purpose

To guarantee zero accidental data corruption, cross-environment bleed, queue collision, or production billing operations during staging deployments and QA test cycles, WYNKIE implements **programmatic startup isolation guards**.

These guards execute synchronously during the backend startup lifecycle:
1. **Express Server Startup (`backend/src/server.js`)**: Executed via `config.validateEnv()` before `app.listen()` binds to any port.
2. **Prisma Client Factory (`backend/src/infrastructure/prisma/client.js`)**: Executed inside `getPrismaClient()` before any PostgreSQL connection pool or client is instantiated.
3. **Background Worker Daemons (`outboxWorker.js`, `reservationReaper.js`)**: Executed on worker instantiation, preventing worker poll loops from connecting if configured with production credentials.

If ANY guard fails, the process immediately throws `StagingIsolationError` and terminates (`process.exit(1)`).

---

## 2. Programmatic Isolation Guard Architecture

```mermaid
flowchart TD
    Start["Process Boot\n(API Server or Background Worker)"] --> CheckEnv{"NODE_ENV === 'staging'?"}
    CheckEnv -- No --> RunStandardEnv["Standard validateEnv()"]
    CheckEnv -- Yes --> StagingGuard["validateStagingIsolation(process.env)"]

    subgraph Guards ["Staging Isolation Validation Matrix"]
        StagingGuard --> G1["1. Mandatory Variables Check\n(DATABASE_URL, SUPABASE_URL, KEYS, REDIS, CLOUDINARY, CASHFREE)"]
        StagingGuard --> G2["2. Production Credential Denylist\n(Reject wvsytgquphupjitscwoe & urzdpqitwtliccgjrufh)"]
        StagingGuard --> G3["3. Staging Project Ref Match\n(Compare against EXPECTED_STAGING_SUPABASE_REF)"]
        StagingGuard --> G4["4. Redis Namespace Guard\n(Must start with wynkie:staging:)"]
        StagingGuard --> G5["5. Storage Sandbox Guard\n(Must be wynkie-staging)"]
        StagingGuard --> G6["6. Payment Sandbox Guard\n(CASHFREE_ENV === 'sandbox')"]
        StagingGuard --> G7["7. CORS Origin Guard\n(Reject prod shop.wynkie.in without staging)"]
    end

    G1 & G2 & G3 & G4 & G5 & G6 & G7 --> AnyViolations{"Any Violations\nDetected?"}
    AnyViolations -- Yes --> ThrowError["Throw StagingIsolationError\nLog Clean Violations List\nprocess.exit(1)"]
    AnyViolations -- No --> AllowBoot["Allow Connection Pool & Sockets to Open"]
```

---

## 3. Detailed Guard Specifications

### 3.1 Production Credential Denylist
The guard maintains a hardcoded, un-bypassable list of known production and legacy database/identity references:
- `wvsytgquphupjitscwoe` (Legacy dev / shared pooler host ref)
- `urzdpqitwtliccgjrufh` (Live production Supabase Auth project ref)

**Validation Logic**:
```javascript
for (const prodRef of KNOWN_PRODUCTION_PROJECT_REFS) {
  if (databaseUrl.toLowerCase().includes(prodRef)) {
    violations.push(`DATABASE_URL contains forbidden production project reference: '${prodRef}'`);
  }
  if (directUrl.toLowerCase().includes(prodRef)) {
    violations.push(`DIRECT_URL contains forbidden production project reference: '${prodRef}'`);
  }
  if (supabaseUrl.toLowerCase().includes(prodRef)) {
    violations.push(`SUPABASE_URL contains forbidden production project reference: '${prodRef}'`);
  }
}
```

### 3.2 Expected Staging Supabase Project Reference
Operators can supply an explicit project reference flag in the deployment environment:
`EXPECTED_STAGING_SUPABASE_REF=<staging-ref>`

When supplied:
- `SUPABASE_URL` must contain `<staging-ref>` (e.g. `https://<staging-ref>.supabase.co`).
- `DATABASE_URL` must contain `<staging-ref>` (e.g. `postgresql://postgres.<staging-ref>:password@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres` or `db.<staging-ref>.supabase.co`).
- If either string does not contain the expected reference, startup fails closed.

### 3.3 Redis Namespace Isolation
- **Production Prefix**: `wynkie:prod:` (or un-prefixed).
- **Mandatory Staging Prefix**: Must start with `wynkie:staging:` or `staging:`.
- **Validation**:
  - If `REDIS_KEY_PREFIX` starts with `wynkie:prod:` or `prod:`, fail startup.
  - If `REDIS_KEY_PREFIX` is not set or does not start with `wynkie:staging:`, fail startup.

### 3.4 Media & Storage Sandbox Isolation
- **Production Folder**: `wynkie-prod` (or root `/`).
- **Mandatory Staging Folder**: Must be `wynkie-staging` or `wynkie-staging/*`.
- **Validation**:
  - If `CLOUDINARY_UPLOAD_FOLDER` is `wynkie-prod` or `prod`, fail startup.
  - If `CLOUDINARY_UPLOAD_FOLDER` is anything other than `wynkie-staging`, fail startup.

### 3.5 Payment Gateway Isolation
- **Live Cashfree**: `production` / `PROD`
- **Mandatory Staging Setting**: `sandbox` or `test`
- **Validation**:
  - If `CASHFREE_ENV !== 'sandbox'` and `CASHFREE_ENV !== 'test'`, fail startup.

### 3.6 Frontend & CORS Allowlist
- In staging, `CORS_ALLOWED_ORIGINS` must include `https://staging.shop.wynkie.in` (and optional `http://localhost:5173` for local development against staging API).
- If `CORS_ALLOWED_ORIGINS` points exclusively to `https://shop.wynkie.in`, startup fails closed to prevent staging API from accepting production traffic.

---

## 4. Worker Lifecycle & Duplicate Execution Protection

The WYNKIE staging deployment maintains two dedicated worker daemons running as separate Render Worker services:
1. `wynkie-outbox-worker-staging`: Polls and processes `notification_outbox` events.
2. `wynkie-reaper-worker-staging`: Periodically frees expired stock reservations.

### 4.1 Why Workers Must Not Be Consolidated into API Container
Consolidating workers into the Express API container was evaluated and rejected for the following architectural reasons:
1. **Event Loop Starvation**: Outbox message serialization, PDF invoice generation, and template rendering block the single Node.js event loop, increasing HTTP p99 latencies for customer storefront browsing.
2. **Crash Domain Separation**: An out-of-memory error or unhandled rejection in batch email processing will crash the API container and sever active customer checkouts.
3. **Production Topology Parity**: Production runs workers as independent Render background workers. Testing a consolidated topology in staging introduces behavior divergence and invalidates staging load testing.
4. **Independent Scaling & CPU Budgets**: Worker batch sizes and poll intervals can be tuned without modifying API container resource quotas.

### 4.2 Duplicate Execution & Concurrency Guarantees
- **Outbox Worker**:
  - Uses `SELECT ... FOR UPDATE SKIP LOCKED` inside a PostgreSQL transaction to lock pending events. Multiple worker replicas can run simultaneously without claiming the same event.
  - Crashed worker recovery: Workers periodically scan for events claimed by workers where `claimed_at < NOW() - INTERVAL '5 minutes'` and reset their status to `PENDING`.
  - Exponential backoff: Failed dispatches increment `retry_count` and set `next_retry_at` with exponential backoff (up to 5 retries).
- **Reservation Reaper**:
  - Executes atomic PostgreSQL conditional updates:
    ```sql
    UPDATE stock_reservations
    SET status = 'EXPIRED', updated_at = NOW()
    WHERE status = 'PENDING' AND expires_at < NOW()
    RETURNING id, listing_variant_id, quantity;
    ```
  - Corresponding `inventory_balances` are incremented within the same atomic transaction, ensuring inventory is never released twice.

### 4.3 Graceful Shutdown Lifecycle
Both worker daemons listen for `SIGINT` and `SIGTERM` signals emitted by Render during zero-downtime deploys:
1. Worker sets `isRunning = false` and `isStopping = true`.
2. Worker waits for current in-flight batch dispatch to complete (bounded by a 5-second drain window).
3. Database connections in Prisma pool are cleanly disconnected (`await prisma.$disconnect()`).
4. Worker exits cleanly with code `0`.

---

## 5. Verification Test Suite

The staging isolation guards are verified by an automated unit test suite in `backend/tests/staging-guards.test.js` (16 test cases):

| Test Case | Scenario | Expected Outcome | Status |
|---|---|---|---|
| `1` | Valid staging configuration | Passes cleanly (`valid: true`) | **PASS** |
| `2` | Configured `EXPECTED_STAGING_SUPABASE_REF` matches | Passes cleanly | **PASS** |
| `3` | `EXPECTED_STAGING_SUPABASE_REF` mismatch | Throws `StagingIsolationError` | **PASS** |
| `4` | `DATABASE_URL` contains `wvsytgquphupjitscwoe` | Throws `StagingIsolationError` | **PASS** |
| `5` | `DIRECT_URL` contains `wvsytgquphupjitscwoe` | Throws `StagingIsolationError` | **PASS** |
| `6` | `SUPABASE_URL` contains `wvsytgquphupjitscwoe` | Throws `StagingIsolationError` | **PASS** |
| `7` | `DATABASE_URL` contains `urzdpqitwtliccgjrufh` | Throws `StagingIsolationError` | **PASS** |
| `8` | `DIRECT_URL` contains `urzdpqitwtliccgjrufh` | Throws `StagingIsolationError` | **PASS** |
| `9` | `SUPABASE_URL` contains `urzdpqitwtliccgjrufh` | Throws `StagingIsolationError` | **PASS** |
| `10` | `REDIS_KEY_PREFIX` set to `wynkie:prod:` | Throws `StagingIsolationError` | **PASS** |
| `11` | `REDIS_KEY_PREFIX` missing `wynkie:staging:` prefix | Throws `StagingIsolationError` | **PASS** |
| `12` | `CLOUDINARY_UPLOAD_FOLDER` set to `wynkie-prod` | Throws `StagingIsolationError` | **PASS** |
| `13` | `CASHFREE_ENV` set to `production` | Throws `StagingIsolationError` | **PASS** |
| `14` | `DEMO_MODE` enabled in staging | Throws `StagingIsolationError` | **PASS** |
| `15` | Mandatory staging credentials missing | Throws `StagingIsolationError` | **PASS** |
| `16` | `CORS_ALLOWED_ORIGINS` targets prod without staging | Throws `StagingIsolationError` | **PASS** |

Run command:
```bash
node --test backend/tests/staging-guards.test.js
```
Result: **16/16 passed (0 failed, 3ms duration).**
