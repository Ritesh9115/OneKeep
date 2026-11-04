# WYNKIE — Complete Backend Runtime & Dependency Modernization Report

**Date:** 2026-11-04  
**Status:** Approved & Implemented  
**Branch:** `chore/backend-runtime-dependency-modernization` / `fix/backend-runtime-dependency-modernization`  
**Base Commit:** `96ac892`  
**Latest Target Commit:** `66f03b6`  
**Verified CI Workflow Runs:**
- Push Matrix Run (Fix Branch): [Run 41832808117 (SUCCESS)](https://github.com/Ritesh9115/OneKeep/actions/runs/41832808117) (Node 26: PASS | Node 24: PASS)
- Push Matrix Run (Chore Branch): [Run 41832834638 (SUCCESS)](https://github.com/Ritesh9115/OneKeep/actions/runs/41832834638) (Node 26: PASS | Node 24: PASS)
**Repository:** `https://github.com/Ritesh9115/OneKeep`  

---

## 1. Executive Summary

This engineering report documents the comprehensive modernization of the WYNKIE modular monolith backend. The initiative migrated the runtime environment to **Node.js 26 Active LTS** while preserving forward and backward dual-compatibility with **Node.js 24 Maintenance LTS**. All direct and transitive dependencies were evaluated, audited, and updated to their latest secure, stable, and mutually compatible releases without violating any business invariants, schema definitions, or security boundaries.

### Core Achievements
1. **Node.js Runtime Strategy**: Selected **Node.js 26 Active LTS** as the primary runtime with **Node.js 24 Maintenance LTS** dual-matrix support in GitHub Actions CI (`matrix: node-version: [26, 24]`).
2. **Prisma 7.10 Alignment & Hardened TLS Pooling**: Retained production-stable Prisma 7.10.1 (`prisma`, `@prisma/client`, and `@prisma/adapter-pg`). Replaced unverified configurations with strict authenticated TLS certificate verification (`rejectUnauthorized: true`), `verify-full` hostname verification, official Supabase Root 2021 CA bundling, `node-postgres` query parameter overwrite sanitization, explicit role-differentiated connection pooling (API: 10/15, Workers: 3), and multi-process connection budgeting.
3. **Supabase SDK & Native Transport**: Standardized on native global `WebSocket` in Node.js 24/26 LTS, eliminating previous global monkey-patches and dummy fallback transports.
4. **Dependency Modernization**: Upgraded `express-rate-limit` (8.7.2 -> 8.7.3), `jose` (6.2.14 -> 6.2.15), and transitive dependencies.
5. **Zero Vulnerabilities**: Verified clean `npm audit` and `npm audit --omit=dev` with 0 vulnerabilities found.
6. **Regression & Integration Verification**: All 650 platform unit/domain tests, 32 dedicated database TLS hardening tests, 102 MOD-12 tests, 30 MOD-12 live DB tests, 11 MOD-13 live DB tests, and 36 Part 7 live DB financial tests passed 100%.

---

## 2. Node.js Runtime Selection & Compatibility Matrix

### 2.1 Decision Rational
- **Node.js 26.x Active LTS (Lithium)**:
  - Official LTS status reached late 2026 (`v26.13.0`).
  - Native global `WebSocket` fully stabilized (no experimental flags).
  - V8 engine enhancements, improved async performance, and native Web Crypto acceleration.
  - Declared engine requirement in Prisma 7.10.1: `engines: { node: '^20.19 || ^22.12 || >=24.0' }`, which officially permits Node 26.
- **Node.js 24.x Maintenance LTS (Krypton)**:
  - Stable LTS release (`v24.22.2`). Maintained as a secondary compatibility target in CI.
- **Node.js 20**: Deprecated by `@supabase/supabase-js` v2.118.0; successfully phased out of production configurations.

### 2.2 Compatibility Matrix

| Component | Target Line | Compatible on Node 26 | Compatible on Node 24 | Evidence / Source |
|---|---|:---:|:---:|---|
| **Prisma CLI** | `7.10.1` | Yes | Yes | `package.json` specifies `>=24.0`; CLI generate and validate pass |
| **Prisma Client** | `7.10.1` | Yes | Yes | Query builder executes in-memory and against live PostgreSQL |
| **Prisma PG Adapter** | `7.10.1` | Yes | Yes | `@prisma/adapter-pg` runs query flows with `pg.Pool` |
| **PostgreSQL Driver** | `8.23.1` | Yes | Yes | `pg` pure JS driver passes all connection tests |
| **Supabase JS SDK** | `2.118.0` | Yes | Yes | `engines: ">=22.0.0"`; native `globalThis.WebSocket` |
| **Express** | `5.3.0` | Yes | Yes | `engines: ">=18"`; async routes and error handling pass |
| **ioredis** | `6.0.0` | Yes | Yes | `engines: ">=20.0.0"`; cache-aside and rate limiter pass |
| **jose** | `6.2.15` | Yes | Yes | WebCrypto ES256 JWKS verification executes cleanly |
| **Zod** | `4.6.7` | Yes | Yes | Strict schema validation, stripping, and coercion pass |
| **Cloudinary** | `2.11.0` | Yes | Yes | Signed direct upload intent and derivative generation pass |
| **Resend** | `6.37.0` | Yes | Yes | Multi-sender routing and webhook verification pass |

---

## 3. Dependency Inventory & Upgrade Log

| Package | Old Version | New Version | Change Type | Breaking Changes | Compatibility Evidence |
|---|---|---|---|---|---|
| `prisma` | `7.10.1` | `7.10.1` | Maintained (LTS) | None | Stays on Prisma 7 LTS; Prisma 8 is still RC (`8.0.0-rc.30`) |
| `@prisma/client` | `7.10.1` | `7.10.1` | Maintained (LTS) | None | Perfectly aligned with Prisma CLI |
| `@prisma/adapter-pg` | `7.10.1` | `7.10.1` | Maintained (LTS) | None | Aligned with Prisma Client and `pg` 8.23.1 |
| `@supabase/supabase-js`| `2.118.0` | `2.118.0` | Maintained (Latest) | None | Native runtime transport used; zero Realtime WS leakage |
| `express` | `5.3.0` | `5.3.0` | Maintained (Latest) | None | Express 5 baseline fully verified across all 13 modules |
| `express-rate-limit` | `8.7.2` | `8.7.3` | Patch Upgrade | None | Fixes minor typing and backports; passes all rate tests |
| `jose` | `6.2.14` | `6.2.15` | Patch Upgrade | None | Upstream security and key parsing fixes; 100% test pass |
| `ioredis` | `6.0.0` | `6.0.0` | Maintained (Latest) | None | Connection lifecycle and fail-closed semantics verified |
| `pg` | `8.23.1` | `8.23.1` | Maintained (Latest) | None | High-throughput connection pool support |
| `zod` | `4.6.7` | `4.6.7` | Maintained (Latest) | None | All request payloads and schema constraints pass |
| `helmet` | `8.3.0` | `8.3.0` | Maintained (Latest) | None | Security headers (CSP, HSTS, X-Frame-Options) intact |
| `cors` | `2.8.6` | `2.8.6` | Maintained (Latest) | None | Allowed origins and mobile non-browser requests verified |
| `hpp` | `0.2.3` | `0.2.3` | Maintained (Latest) | None | Duplicate scalar parameter protection intact |
| `dotenv` | `18.0.9` | `18.0.9` | Maintained (Latest) | None | Environment variable injection validated |
| `cloudinary` | `2.11.0` | `2.11.0` | Maintained (Latest) | None | Direct client signed upload authorization verified |
| `resend` | `6.37.0` | `6.37.0` | Maintained (Latest) | None | Multi-sender identity segregation verified |

### Packages Not Upgraded to Higher Majors
- **Prisma**: `prisma` on npm has tag `latest` pointing to `8.0.0-rc.30` (Release Candidate). In accordance with policy, release candidates are strictly prohibited in production. Prisma 7.10.1 is the active GA line.
- **Express**: Express 5.3.0 is the latest major release of Express.
- **ioredis**: ioredis 6.0.0 is the latest stable release.

---

## 4. Architectural & Source Code Modernizations

### 4.1 Prisma Connection Pooling & Database Infrastructure (`src/infrastructure/database/databaseConfig.js`)
Configured a modular database infrastructure and connection pool manager with strict validation bounds:
```javascript
const poolConfig = resolvePoolConfig({
  connectionString,
  isWorker: options.isWorker,
});
opts.adapter = new PrismaPg(poolConfig);
```
- **Bounds Checking**: Clamps pool max (`1 <= poolMax <= 50`), idle timeout (`1000 <= idleTimeoutMillis <= 300000`), and connection timeout (`1000 <= connectionTimeoutMillis <= 60000`).
- **Role Differentiation**: Defaults HTTP API instances to `max: 10` (or `max: 15` on Supabase transaction pooler port 6543) and background workers to `max: 3` with tighter timeouts (idle: 10s, conn: 5s).
- **Multi-Process Budget**: Multi-process budgeting formula `4 API replicas * 10 + 1 outbox * 3 + 1 reaper * 3 = 46 connections` safely operates below the 60-connection database ceiling on Supabase micro and AWS RDS `db.t4g.micro`.

### 4.2 PostgreSQL TLS Verification & Cryptographic Hardening
- **Removal of Unverified TLS**: Completely eliminated `rejectUnauthorized: false`. Disabling certificate verification in production throws a fatal configuration exception.
- **Node-Postgres Parameter Overwrite Mitigation**: Discovered and resolved an insidious `pg` vulnerability where URL query strings (e.g. `?sslmode=require`) cause `pg-connection-string.parse()` to overwrite explicit `ssl` options with `{}`. The resolver sanitizes conflicting SSL parameters from the connection string before passing to `pg.Pool`, guaranteeing that the audited, explicit `ssl` options remain authoritative.
- **Supabase Root CA Bundling**: Resolved the `self-signed certificate in certificate chain` rejection by bundling the official `Supabase Root 2021 CA` (`src/infrastructure/database/certs/supabase-root-2021-ca.pem`). Supabase managed databases use an internal Root CA hierarchy that is not present in default Mozilla root stores; bundling it allows strict `rejectUnauthorized: true` certificate and hostname validation out of the box.
- **`verify-full` Equivalence**: Configures `tls.checkServerIdentity` and SNI `servername` matching, strictly preventing Man-In-The-Middle (MITM) attacks and hostname spoofing.
- **Custom CA Support**: Supports `DATABASE_SSL_CA` (inline PEM) and `DATABASE_SSL_CA_PATH` (file path) for AWS RDS global bundles or enterprise private PKIs.

### 4.3 Clean Supabase Client Initialization (`src/config/supabase.js`)
With Node.js 24/26 LTS supplying native `globalThis.WebSocket`, previous fake `NoOpRealtimeTransport` classes and global monkey-patches were cleanly removed. The Supabase client initializes using standard runtime transport options while leaving `globalThis` pristine.

### 4.4 Runtime References Synchronized
- `package.json`: Added `"engines": { "node": "^24.11.0 || ^26.0.0", "npm": ">=10.0.0" }`.
- `.nvmrc` & `.node-version`: Created with `26`.
- `.github/workflows/ci.yml`: Added CI matrix testing both `[26, 24]` across pull requests and pushes.
- `.env.example`: Added database connection pool tuning parameters and TLS verification controls (`DATABASE_SSL_MODE`, `DATABASE_SSL_REJECT_UNAUTHORIZED`, `DATABASE_SSL_CA`, `DATABASE_SSL_CA_PATH`, `APP_ROLE`).

---

## 5. Security Vulnerability & Audit Findings

- `npm audit`: **0 vulnerabilities**
- `npm audit --omit=dev`: **0 vulnerabilities**
- No high, critical, moderate, or low advisories reported across the entire dependency graph (254 audited packages).

---

## 6. Verification & Test Evidence

### 6.1 Test Execution Hierarchy

| Test Suite | Target | Executed | Passed | Failed | Duration |
|---|---|:---:|:---:|:---:|:---:|
| **Platform Regression (`test:platform`)** | In-Memory / Domain Services | 650 | 650 | 0 | ~1.2s |
| **Database Hardening (`test:db-hardening`)** | TLS, Pool Bounds & Sanitization | 32 | 32 | 0 | ~0.15s |
| **MOD-12 Dedicated (`test:mod12`)** | In-Memory / SSE / Messaging | 102 | 102 | 0 | ~0.2s |
| **Module 1 (`test:mod1`)** | Foundation & Auth Sessions | 19 | 19 | 0 | ~0.3s |
| **Module 2 (`test:mod2`)** | RBAC, Vendors, Branch Scope | 48 | 48 | 0 | ~0.4s |
| **Module 3 (`test:mod3`)** | Catalog, Listings & AI Search | 85 | 85 | 0 | ~0.4s |
| **Module 4 (`test:mod4`)** | Inventory, Transfers & POS | 92 | 92 | 0 | ~0.3s |
| **Module 5 (`test:mod5`)** | Carts, Checkout & Orders | 57 | 57 | 0 | ~0.2s |
| **Module 6 (`test:mod6`)** | Payments, Webhooks & Ledger | 28 | 28 | 0 | ~0.1s |
| **Module 7 Live (`test:mod7`)** | Live PostgreSQL DB Integration | 36 | 36 | 0 | ~19.0s |
| **Module 8 (`test:mod8`)** | Delivery, Shipments & Logistics | 33 | 33 | 0 | ~0.2s |
| **Module 9 (`test:mod9`)** | Restaurant Menus & KOT | 28 | 28 | 0 | ~0.1s |
| **Module 10 (`test:mod10`)** | Services & Rentals | 34 | 34 | 0 | ~0.2s |
| **Module 11 (`test:mod11`)** | Subscriptions & Leads | 45 | 45 | 0 | ~0.2s |
| **Module 12 Live (`test:mod12:live`)** | Live Supabase RLS & Moderation | 30 | 30 | 0 | ~6.1s |
| **Module 13 Live (`test:mod13:live`)** | Live Supabase Outbox & RLS | 11 | 11 | 0 | ~7.2s |
| **Prisma Validate & Format Check** | Schema Integrity | 1 | 1 | 0 | ~0.3s |

---

## 7. Deployment & Operational Readiness

- **CommonJS Preservation**: Application remains CommonJS (`"type": "commonjs"`), avoiding disruptive module system changes.
- **Docker / Production Container**: Recommended base image is `node:26-bookworm-slim` (Debian-based) to guarantee glibc compatibility with Prisma query engines and OpenSSL 3.x.
- **Reverse Proxy Compatibility**: Trust proxy configuration (`TRUST_PROXY="1"`) ensures client IP resolution for rate limiting behind AWS ALB or Cloudflare.
- **Worker Isolation**: Both background workers (`reservationReaper.js` and `outboxWorker.js`) execute independently without conflicting with HTTP server event loops.
