# ONE KEEP — Continuous Integration (CI) & Testing Guide

**Version:** 1.0  
**Status:** Approved  
**Date:** 2026-11-04  
**Applies to:** GitHub Actions CI, Local Development, Release Quality Gates  

---

## 1. Overview & Architecture Invariant

ONE KEEP enforces automated verification of the modular monolith across all 13 modules using GitHub Actions. To ensure rapid feedback and deterministic builds, the core platform test suite (**650 unit and domain tests**) executes cleanly in under **1.5 seconds** without external network dependencies.

```
+-----------------------------------------------------------------------------------+
|                        GitHub Actions CI Workflow Matrix                          |
|                                                                                   |
|  Matrix: [Node 26 (Active LTS), Node 24 (Maintenance LTS)]                        |
|                                                                                   |
|  1. Checkout -> 2. Setup Node -> 3. npm ci -> 4. prisma generate -> 5. Sanity     |
|                                                                                   |
|  6. prisma validate/format -> 7. Core Platform Tests (618) -> 8. MOD-12 Tests     |
+-----------------------------------------------------------------------------------+
```

---

## 2. Prisma Client Generation in CI & Local Environments

### 2.1 Why Prisma Client Generation is Mandatory
`@prisma/client` is a thin runtime wrapper. The actual TypeScript and JavaScript query builder definitions, model delegates, and database client engines are dynamically compiled into `node_modules/.prisma/client/` during the `prisma generate` lifecycle.
- **The Issue**: In a fresh CI runner or clean checkout, `npm ci` installs the package dependencies, but the generated artifacts in `node_modules/.prisma/client/default.js` do **not** exist until explicitly generated.
- **Failure Symptom**: Importing the backend application (`src/app.js` or `src/infrastructure/prisma/client.js`) without generating client causes Node.js module resolution to fail:
  ```
  Error: Cannot find module '.prisma/client/default'
  ```

### 2.2 When Generation Must Run
1. **In CI Pipelines**: Immediately after `npm ci` and before executing any tests or importing application modules.
2. **In Local Development**: Automatically triggered via `npm run postinstall` when running `npm install` or `npm ci`, or explicitly via `npm run prisma:generate`.
3. **After Schema Modifications**: Any change to `prisma/schema.prisma` requires `npx prisma generate` before running tests.

### 2.3 Schema & Config Location
- **Schema Path**: `prisma/schema.prisma`
- **Config Path**: `prisma.config.js`
- **Generation Command**:
  ```bash
  npx prisma generate --schema=prisma/schema.prisma
  ```
- **Offline Safety**: Prisma Client generation does **not** connect to the database. It only parses `prisma/schema.prisma` and writes the generated JavaScript client files to `node_modules/.prisma/client`. Safe placeholder values in `DATABASE_URL` are sufficient for generation.

---

## 3. Node.js Runtime & Real-Time Architecture

### 3.1 Application Runtime Version (Node.js 26 Active LTS & Node.js 24 Dual Matrix)
- **Primary Runtime (Node.js 26 Active LTS)**: Specified in `.nvmrc`, `.node-version`, and tested in CI.
- **Dual Compatibility Target (Node.js 24 Maintenance LTS)**: Officially verified in CI matrix (`matrix: node-version: [26, 24]`).
- **Engine Range**: Declared in `package.json` as `"node": "^24.11.0 || ^26.0.0"`.
- **Compatibility Audit**:
  - `@prisma/client` 7.10.1 declares `engines: { node: '^20.19 || ^22.12 || >=24.0' }`, offering official forward support for Node 24 and Node 26.
  - `@supabase/supabase-js` (v2.118.0) specifies `engines: { node: '>=22.0.0' }` and operates seamlessly with native global WebSocket in Node 24/26.
  - All core dependencies (`express` 5.3, `ioredis` 6.0, `jose` 6.2.15, `pg` 8.23.1, `express-rate-limit` 8.7.3, `zod` 4.6.7) are verified 100% compatible.

### 3.2 Prisma 7 Driver Adapter, Hardened TLS & Explicit Connection Pooling
- **Explicit Pool Bounds & Role Allocation**: In `src/infrastructure/database/databaseConfig.js` and `src/infrastructure/prisma/client.js`, `@prisma/adapter-pg` is configured through a strictly validated pool resolver:
  - **HTTP API Instances**: Defaults to `max: 10` (or `max: 15` on Supabase Shared Pooler port 6543), `idleTimeoutMillis: 30000`, `connectionTimeoutMillis: 10000`.
  - **Background Workers (`outboxWorker`, `reservationReaper`)**: Differentiated via `APP_ROLE="worker"` or `{ isWorker: true }` with tight bounds: `max: 3`, `idleTimeoutMillis: 10000`, `connectionTimeoutMillis: 5000`.
  - **Hard Bounds Checking**: Clamps `DB_POOL_MAX` strictly between 1 and 50; validates and clamps idle and connection timeouts within safe thresholds.
  - **Multi-Process Budget Invariant**: Enforces total allocated connection budget across replicas: `4 API replicas * 10 + 1 outbox * 3 + 1 reaper * 3 = 46 <= 60 connections`, strictly preserving headrooms on Supabase micro and AWS RDS `db.t4g` tiers.
- **Strict TLS Certificate Verification & `verify-full` Equivalence**:
  - `rejectUnauthorized: false` is **strictly prohibited** in production.
  - Defaults to `rejectUnauthorized: true` with SNI `servername` matching and `tls.checkServerIdentity` enforcement.
  - Bundles the official `Supabase Root 2021 CA` for Supabase direct (`db.*.supabase.co`) and pooler (`*.pooler.supabase.com`) endpoints, resolving `self-signed certificate in certificate chain` while preserving complete cryptographic trust.
  - Supports user-supplied custom CAs via `DATABASE_SSL_CA` (inline PEM) and `DATABASE_SSL_CA_PATH` (file path).
  - Sanitizes connection strings to prevent `node-postgres` query parameter overwrites (strips `sslmode`, `sslrootcert`, etc. before passing to `pg.Pool` so explicit SSL configurations remain 100% authoritative).

### 3.3 WebSocket Architecture & Native Transport
- **Architectural Fact**: ONE KEEP backend relies exclusively on **Server-Sent Events (SSE)** via `sseManager.js` and Redis Pub/Sub for real-time customer-merchant messaging and live notifications (ADR 0028). The backend does **not** connect to or use Supabase Realtime WebSockets.
- **Native Runtime Transport**: With Node.js 24/26 LTS, native `globalThis.WebSocket` is built-in and stable. The Supabase SDK initializes cleanly using standard runtime transport without global monkey-patching or experimental flags.
- **Zero Experimental Flags**: `NODE_OPTIONS="--experimental-websocket"` has been completely removed.

### 3.4 GitHub Actions Internal JavaScript Runner
- **Node.js 24 Transition**: GitHub Actions runners use `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: true` to avoid action execution deprecation warnings.
- **Distinction**: `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24` governs GitHub's runner actions, while the test matrix executes under Node.js 26 and Node.js 24.

### 3.5 Ubuntu Runner Compatibility
- **Runner**: `ubuntu-latest` (points to Ubuntu 24.04 LTS).
- **Native Addons**: Zero C++ native binary addons exist; pure JavaScript and pre-compiled Rust engines guarantee complete musl/glibc cross-platform portability.

---

## 4. Local Reproduction & Verification Commands

Developers can reproduce the exact CI execution locally with these commands:

```bash
# 1. Clean install
npm ci

# 2. Generate Prisma client
npx prisma generate --schema=prisma/schema.prisma

# 3. Sanity check generated client resolution
node -e "require('@prisma/client'); require('./src/infrastructure/prisma/client'); console.log('Prisma Client OK');"

# 4. Validate schema and formatting
npx prisma validate
npx prisma format --check

# 5. Execute Dedicated Database TLS & Pool Hardening Suite (32 Tests)
npm run test:db-hardening

# 6. Execute Platform Regression Suite (650 Unit & Domain Tests)
npm run test:platform

# 7. Execute MOD-12 Dedicated Test Suite (102 Tests)
npm run test:mod12
```

---

## 5. Test Suite Hierarchy

| Command | Scope | Target Environment | Duration |
|---|---|---|---|
| `npm run test:db-hardening` | 32 TLS & Pool Hardening Tests | In-memory / Mock & Real TLS parser | ~0.15s |
| `npm run test:platform` | 650 Unit & Domain Tests | In-memory / Mock Prisma | ~1.2s |
| `npm run test:mod12` | 102 MOD-12 Tests | In-memory / Mock Prisma / Mock Redis | ~0.2s |
| `npm run test:mod1` to `test:mod13` | Per-module focused test suites | In-memory / Mock Prisma | < 1s each |
| `npm run test:rls` | Live PostgreSQL RLS policies | Live Supabase PostgreSQL | ~120s |
| `npm run test:all` | All 45 test files (827 total tests) | Mixed (Unit + Live DB) | ~180s |

