# ONE KEEP — Continuous Integration (CI) & Testing Guide

**Version:** 1.0  
**Status:** Approved  
**Date:** 2026-11-04  
**Applies to:** GitHub Actions CI, Local Development, Release Quality Gates  

---

## 1. Overview & Architecture Invariant

ONE KEEP enforces automated verification of the modular monolith across all 13 modules using GitHub Actions. To ensure rapid feedback and deterministic builds, the core platform test suite (**618 unit and domain tests**) executes cleanly in under **1.5 seconds** without external network dependencies.

```
+-----------------------------------------------------------------------------------+
|                            GitHub Actions CI Workflow                             |
|                                                                                   |
|  1. Checkout -> 2. Node.js 22 -> 3. npm ci -> 4. prisma generate -> 5. Sanity     |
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

### 3.1 Application Runtime Version (Node.js 22 Active LTS)
- **Node.js 22.x (Active LTS)**: WYNKIE backend application and test suites are specified and validated for **Node.js 22 Active LTS** (`node-version: 22` in `actions/setup-node@v4`).
- **Compatibility Audit**:
  - `@supabase/supabase-js` (v2.118.0) deprecates Node.js <= 20 and explicitly recommends upgrading to Node.js 22+.
  - All core dependencies (`@prisma/client` 7.10, `express` 5.3, `ioredis` 6.0, `jose` 6.2, `pg` 8.23, `zod` 4.6) are verified 100% compatible with Node.js 22.
  - Node.js 22 includes stable global `WebSocket`, stabilized Web Streams, and native fetch without experimental flags.

### 3.2 WebSocket Architecture & Scoped Realtime Transport
- **Architectural Fact**: ONE KEEP backend relies exclusively on **Server-Sent Events (SSE)** via `sseManager.js` and Redis Pub/Sub for real-time customer-merchant messaging and live notifications (ADR 0028). The backend does **not** connect to or use Supabase Realtime WebSockets.
- **No Global Pollution**: Mutating `globalThis.WebSocket` (e.g., `globalThis.WebSocket = class MockWebSocket {}`) pollutes the runtime environment and masks subtle transport issues.
- **Scoped Configuration**: `src/config/supabase.js` configures the Supabase client options with a scoped, no-op transport:
  ```javascript
  const supabaseAnon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { transport: NoOpRealtimeTransport },
  });
  ```
  This cleanly bypasses unused Realtime transport initialization in the SDK while leaving `globalThis` completely pristine.
- **No Experimental Flags**: `NODE_OPTIONS="--experimental-websocket"` has been completely removed from the CI workflow as it is neither required nor masking any hidden incompatibilities.

### 3.3 GitHub Actions Internal JavaScript Runner
- **Node.js 24 Transition**: GitHub Actions runners are transitioning their internal execution engine for JavaScript actions from Node 20 to Node 24.
- **Action Deprecation Warning Mitigation**: To avoid runner deprecation warnings for actions that target Node 20 (`actions/checkout@v4`, `actions/setup-node@v4`), the CI workflow sets:
  ```yaml
  env:
    FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: true
  ```
- **Crucial Distinction**: `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24` only governs the GitHub runner's internal action execution process. The project's actual test execution and build processes run strictly on Node.js 22 Active LTS via `actions/setup-node@v4`.

### 3.4 Ubuntu Runner Compatibility
- **Runner**: `ubuntu-latest` (points to Ubuntu 24.04 LTS).
- **Future Migration**: Ubuntu 26.04 LTS migration is tracked for future LTS transitions; standard POSIX and Node.js primitives in ONE KEEP have no distribution-specific kernel dependencies.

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

# 5. Execute Platform Regression Suite (618 Unit & Domain Tests)
npm run test:platform

# 6. Execute MOD-12 Dedicated Test Suite (102 Tests)
npm run test:mod12
```

---

## 5. Test Suite Hierarchy

| Command | Scope | Target Environment | Duration |
|---|---|---|---|
| `npm run test:platform` | 618 Unit & Domain Tests | In-memory / Mock Prisma | ~1.2s |
| `npm run test:mod12` | 102 MOD-12 Tests | In-memory / Mock Prisma / Mock Redis | ~0.2s |
| `npm run test:mod1` to `test:mod13` | Per-module focused test suites | In-memory / Mock Prisma | < 1s each |
| `npm run test:rls` | Live PostgreSQL RLS policies | Live Supabase PostgreSQL | ~120s |
| `npm run test:all` | All 44 test files (795 total tests) | Mixed (Unit + Live DB) | ~180s |

