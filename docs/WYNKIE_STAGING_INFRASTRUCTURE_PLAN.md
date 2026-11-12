# WYNKIE — Dedicated Staging Infrastructure Provisioning Plan

**Branch:** `chore/phase6-functional-stabilization`  
**Current Verified Commit:** `7e6ccc645479606d2aee0c9a41b5ceb8c4c3b7ae`  
**Target Environments:** `staging.shop.wynkie.in` & `staging-api.wynkie.in`  
**Document Purpose:** Complete, production-grade staging infrastructure specification guaranteeing 100% physical and logical isolation from production.

---

## 1. Staging Architecture Overview

```mermaid
flowchart TD
    subgraph Users ["Client & Browser Layer"]
        Browser["End User Browser / QA Tester"]
    end

    subgraph Staging_Frontend ["Staging Frontend (Vercel)"]
        ShopStaging["staging.shop.wynkie.in\n(Vercel Preview / Staging)"]
    end

    subgraph Staging_Backend ["Staging Backend (Render)"]
        ApiStaging["staging-api.wynkie.in\n(Render Web Service: wynkie-api-staging)"]
        OutboxStaging["wynkie-outbox-worker-staging\n(Render Worker Daemon)"]
        ReaperStaging["wynkie-reaper-worker-staging\n(Render Worker Daemon)"]
    end

    subgraph Staging_Data ["Staging Data & Identity (Isolated)"]
        SupaStaging["Dedicated Staging Supabase Project\n(Auth & User Broker: staging-ref)"]
        DbStaging["Staging PostgreSQL (AWS RDS / Supabase Pooler)\nExtensions: PostGIS, pgvector, pg_trgm"]
        RedisStaging["Staging Redis (Upstash / Render Redis)\nPrefix: wynkie:staging:"]
        CloudinaryStaging["Cloudinary Storage\nFolder: wynkie-staging"]
    end

    Browser -->|HTTPS| ShopStaging
    Browser -->|Google OAuth Redirect| SupaStaging
    ShopStaging -->|API Calls (CORS: staging.shop.wynkie.in)| ApiStaging
    SupaStaging -->|OAuth Code Exchange / JWKS| ApiStaging
    ApiStaging -->|Prisma Pool: max 5| DbStaging
    ApiStaging -->|Rate Limits & Cache| RedisStaging
    ApiStaging -->|Signed Media Uploads| CloudinaryStaging
    OutboxStaging -->|Transactional Outbox Events (FOR UPDATE SKIP LOCKED)| DbStaging
    ReaperStaging -->|5-min Stock Reservation Expiry Sweeps| DbStaging
```

---

## 2. Programmatic Startup Isolation Guards

Before any network listener opens or database connection pool is created, the backend executes synchronous environment guards defined in `backend/src/config/stagingGuards.js` (see [WYNKIE_STAGING_ENVIRONMENT_GUARDS.md](file:///Users/riteshsharma/Coding/onekeep%20local/docs/WYNKIE_STAGING_ENVIRONMENT_GUARDS.md)).

When `NODE_ENV === 'staging'`, the process strictly asserts:
1. **Production Database Identity Denylist**:
   `DATABASE_URL` and `DIRECT_URL` must NEVER contain:
   - `wvsytgquphupjitscwoe` (Legacy dev / shared pooler host ref)
   - `urzdpqitwtliccgjrufh` (Live production Supabase project ref)
2. **Production Supabase Identity Denylist**:
   `SUPABASE_URL` and `SUPABASE_ISSUER` must NEVER contain `urzdpqitwtliccgjrufh` or `wvsytgquphupjitscwoe`.
3. **Expected Staging Project Match**:
   When `EXPECTED_STAGING_SUPABASE_REF` is supplied, both `SUPABASE_URL` and `DATABASE_URL` must match this exact identifier.
4. **Redis Namespace Guard**:
   `REDIS_KEY_PREFIX` must explicitly start with `wynkie:staging:` or `staging:` (strictly rejects `wynkie:prod:` or empty prefix).
5. **Storage Sandbox Guard**:
   `CLOUDINARY_UPLOAD_FOLDER` must be `wynkie-staging` (strictly rejects `wynkie-prod` or root).
6. **Payment Gateway Sandbox Guard**:
   `CASHFREE_ENV` must be `sandbox` or `test` (strictly rejects `production`).
7. **Frontend Origin Guard**:
   `CORS_ALLOWED_ORIGINS` must include `https://staging.shop.wynkie.in` (rejects production-only origins).
8. **Fail-Fast Enforcement**:
   Any missing mandatory variable or denylist match throws `StagingIsolationError` and aborts process startup immediately (`process.exit(1)`).

---

## 3. Supabase Staging Project Provisioning

### 3.1 Project Identification
- **Project Name**: `wynkie-staging`
- **Region**: `ap-south-1` (Mumbai) or `ap-southeast-1` (Singapore, co-located with Render backend)
- **Database Password**: High-entropy 32+ character random secret (stored in staging password manager).
- **Pricing Tier**: Free Tier ($0/mo, 500MB DB, 50k MAU) or Pro ($25/mo).

### 3.2 PostgreSQL Extensions Setup
Execute in Supabase Staging SQL Editor prior to running migrations:
```sql
-- Core Identity & Cryptography
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Spatial & Geospatial (Core Storefront Discovery)
CREATE EXTENSION IF NOT EXISTS "postgis";
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- AI Embeddings & Semantic Search
CREATE EXTENSION IF NOT EXISTS "vector";

-- Text & Lexical Search
CREATE EXTENSION IF NOT EXISTS "pg_trgm";
CREATE EXTENSION IF NOT EXISTS "unaccent";
```

### 3.3 Supabase Auth & Google OAuth Configuration
1. **Google Cloud Console (OAuth Credentials)**:
   - Create a dedicated OAuth 2.0 Client ID: `WYNKIE Staging Client`.
   - **Authorized JavaScript Origins**:
     - `https://staging.shop.wynkie.in`
     - `http://localhost:5173` (for local development against staging auth)
   - **Authorized Redirect URIs**:
     - `https://<staging-ref>.supabase.co/auth/v1/callback`
2. **Supabase Auth Dashboard Settings**:
   - Navigate to **Authentication -> Providers -> Google**:
     - Enable Google provider.
     - Paste Staging Client ID and Client Secret.
   - Navigate to **Authentication -> URL Configuration**:
     - **Site URL**: `https://staging.shop.wynkie.in`
     - **Redirect URLs (Allowlist)**:
       - `https://staging.shop.wynkie.in/**`
       - `https://staging.shop.wynkie.in/auth/callback`
       - `http://localhost:5173/**`
3. **Storage Buckets (Supabase Storage)**:
   - Create staging buckets if used: `avatars-staging`, `products-staging`. Set public read policy.

---

## 4. Hosting & Infrastructure Services

### 4.1 Vercel Frontend Configuration (`staging.shop.wynkie.in`)
- **Project**: Connect existing `wynkie-shop` repository on Vercel.
- **Environment**: Link Git branch `chore/phase6-functional-stabilization` as a dedicated Preview or Custom Environment.
- **Assigned Custom Domain**: `staging.shop.wynkie.in`
- **Build Settings**:
  - Framework: `Vite`
  - Root Directory: `shop`
  - Build Command: `npm run build`
  - Output Directory: `dist`
- **Environment Variables**:
  ```env
  VITE_API_BASE_URL=https://staging-api.wynkie.in/api/v1
  VITE_SUPABASE_URL=https://<staging-ref>.supabase.co
  VITE_SUPABASE_ANON_KEY=<staging-anon-key>
  ```
- **Vercel Rewrite Adjustment (`shop/vercel.staging.json` or Custom Headers)**:
  - Rewrites `/api/:path*` to `https://staging-api.wynkie.in/api/:path*`.

---

### 4.2 Render Staging Services (`render.staging.yaml`)

> [!IMPORTANT]
> **Worker Topology Decision**: Background workers MUST run in separate containers (`wynkie-outbox-worker-staging` and `wynkie-reaper-worker-staging`) and NOT be consolidated into the API container.
> 
> *Rationale*:
> 1. **Event Loop Latency**: Long-running email dispatch, PDF invoice generation, and batch outbox serialization block the Node.js event loop, degrading storefront HTTP p99 responsiveness.
> 2. **Process Isolation**: An unhandled exception or worker crash will not sever active customer checkout sessions.
> 3. **Production Parity**: Production runs discrete worker containers; staging must mirror production topology.

```yaml
# =========================================================================
# WYNKIE — Render Staging Infrastructure Blueprint
# Deploys isolated web API and worker daemons targeting branch: chore/phase6-functional-stabilization
# =========================================================================

services:
  # -------------------------------------------------------------------------
  # 1. Staging Monolithic Backend API Service (staging-api.wynkie.in)
  # -------------------------------------------------------------------------
  - type: web
    name: wynkie-api-staging
    runtime: docker
    dockerfilePath: backend/Dockerfile
    dockerContext: .
    plan: starter
    region: singapore
    branch: chore/phase6-functional-stabilization
    healthCheckPath: /api/v1/health
    envVars:
      - key: NODE_ENV
        value: staging
      - key: PORT
        value: 10000
      - key: APP_ROLE
        value: api
      - key: TRUST_PROXY
        value: "1"
      - key: EXPECTED_STAGING_SUPABASE_REF
        value: "<staging-ref>"
      - key: CORS_ALLOWED_ORIGINS
        value: https://staging.shop.wynkie.in,http://localhost:5173
      - key: DATABASE_URL
        sync: false # Set to STAGING_DATABASE_URL
      - key: DIRECT_URL
        sync: false # Set to STAGING_DIRECT_URL
      - key: DATABASE_SSL_MODE
        value: require
      - key: DATABASE_SSL_REJECT_UNAUTHORIZED
        value: "true"
      - key: DB_POOL_MAX
        value: "5"
      - key: SUPABASE_URL
        sync: false # Set to https://<staging-ref>.supabase.co
      - key: SUPABASE_ANON_KEY
        sync: false # Staging Anon Key
      - key: SUPABASE_SERVICE_ROLE_KEY
        sync: false # Staging Service Role Key
      - key: REDIS_URL
        sync: false # Staging Redis connection string
      - key: REDIS_KEY_PREFIX
        value: "wynkie:staging:"
      - key: CASHFREE_ENV
        value: sandbox
      - key: CASHFREE_APP_ID
        sync: false # Cashfree Sandbox App ID
      - key: CASHFREE_SECRET_KEY
        sync: false # Cashfree Sandbox Secret Key
      - key: CASHFREE_API_VERSION
        value: "2023-08-01"
      - key: CASHFREE_DIGITAL_POD_QR_ENABLED
        value: "true"
      - key: CASHFREE_EASY_SPLIT_ENABLED
        value: "false"
      - key: RESEND_API_KEY
        sync: false # Dedicated Staging Resend Key
      - key: RESEND_OTP_FROM_EMAIL
        value: "Wynkie Staging <no-reply@wynkie.in>"
      - key: RESEND_WELCOME_FROM_EMAIL
        value: "Wynkie Staging <welcome@wynkie.in>"
      - key: RESEND_UPDATES_FROM_EMAIL
        value: "Wynkie Updates <updates@wynkie.in>"
      - key: RESEND_SUPPORT_FROM_EMAIL
        value: "Wynkie Support <support@wynkie.in>"
      - key: RESEND_SUPPORT_REPLY_TO
        value: "support@wynkie.in"
      - key: CLOUDINARY_CLOUD_NAME
        sync: false
      - key: CLOUDINARY_API_KEY
        sync: false
      - key: CLOUDINARY_API_SECRET
        sync: false
      - key: CLOUDINARY_UPLOAD_FOLDER
        value: "wynkie-staging"
      - key: CLOUDINARY_SECURE
        value: "true"
      - key: GEMINI_API_KEY
        sync: false
      - key: EMBEDDING_PROVIDER
        value: GEMINI
      - key: GEMINI_EMBEDDING_MODEL
        value: "gemini-embedding-2"
      - key: GEMINI_GENERATIVE_MODEL
        value: "gemini-3.5-flash-lite"
      - key: GEMINI_GENERATIVE_FALLBACK_MODEL
        value: "gemini-3.8-flash"
      - key: INTERNAL_SYSTEM_KEY
        generateValue: true
      - key: OUTBOX_WORKER_SECRET
        generateValue: true

  # -------------------------------------------------------------------------
  # 2. Staging Transactional Outbox Worker
  # -------------------------------------------------------------------------
  - type: worker
    name: wynkie-outbox-worker-staging
    runtime: docker
    dockerfilePath: backend/Dockerfile
    dockerContext: .
    dockerCommand: node backend/src/workers/outboxWorker.js
    plan: starter
    region: singapore
    branch: chore/phase6-functional-stabilization
    envVars:
      - key: NODE_ENV
        value: staging
      - key: APP_ROLE
        value: worker
      - key: EXPECTED_STAGING_SUPABASE_REF
        value: "<staging-ref>"
      - key: DATABASE_URL
        sync: false
      - key: DATABASE_SSL_MODE
        value: require
      - key: DATABASE_SSL_REJECT_UNAUTHORIZED
        value: "true"
      - key: DB_POOL_MAX
        value: "3"
      - key: RESEND_API_KEY
        sync: false
      - key: OUTBOX_WORKER_SECRET
        sync: false

  # -------------------------------------------------------------------------
  # 3. Staging Stock Reservation Expiry Reaper Worker
  # -------------------------------------------------------------------------
  - type: worker
    name: wynkie-reaper-worker-staging
    runtime: docker
    dockerfilePath: backend/Dockerfile
    dockerContext: .
    dockerCommand: node backend/src/workers/reservationReaper.js
    plan: starter
    region: singapore
    branch: chore/phase6-functional-stabilization
    envVars:
      - key: NODE_ENV
        value: staging
      - key: APP_ROLE
        value: worker
      - key: EXPECTED_STAGING_SUPABASE_REF
        value: "<staging-ref>"
      - key: DATABASE_URL
        sync: false
      - key: DATABASE_SSL_MODE
        value: require
      - key: DATABASE_SSL_REJECT_UNAUTHORIZED
        value: "true"
      - key: DB_POOL_MAX
        value: "3"
      - key: REAPER_INTERVAL_MS
        value: "60000"
      - key: REAPER_BATCH_LIMIT
        value: "50"
```

---

## 5. Worker Lifecycle, Concurrency & Shutdown

### 5.1 Outbox Worker Lifecycle
- **Concurrency & Duplicate Execution**:
  Batches of pending outbox events are locked using `SELECT ... FOR UPDATE SKIP LOCKED`. If multiple worker instances run concurrently, no event is ever claimed or processed twice.
- **Stale Claim Recovery**:
  Every 60 seconds (`staleCheckIntervalMs`), the worker queries for events in `CLAIMED` status whose claim timestamp exceeds 5 minutes (`NOW() - INTERVAL '5 minutes'`). Stale events from crashed workers are automatically returned to `PENDING` status.
- **Retries & Backoff**:
  Transient failures (e.g. email provider network timeouts) trigger exponential backoff. Events are scheduled for retry with `retry_count` incremented up to a maximum limit before dead-letter marking.
- **Graceful Shutdown**:
  Listens for `SIGINT` and `SIGTERM`. In-flight batches are drained within a 5-second window before database disconnect and process exit.

### 5.2 Reservation Reaper Lifecycle
- **Scheduling**:
  Runs every 60 seconds (`REAPER_INTERVAL_MS=60000`) with a maximum batch limit of 50 (`REAPER_BATCH_LIMIT=50`).
- **Atomic Stock Release**:
  Executes an atomic conditional SQL update:
  ```sql
  UPDATE stock_reservations
  SET status = 'EXPIRED', updated_at = NOW()
  WHERE status = 'PENDING' AND expires_at < NOW()
  RETURNING id, listing_variant_id, quantity;
  ```
  Incrementing inventory balances occurs in the same transaction, preventing double-release races.
- **Graceful Shutdown**:
  Listens for `SIGINT` and `SIGTERM`. Clears `setInterval` timer, finishes any active sweep, disconnects Prisma, and exits with code `0`.

---

## 6. Redis & Storage Isolation

| Component | Production Configuration | Staging Configuration | Isolation Guarantee |
|---|---|---|---|
| **Redis Key Prefix** | `wynkie:prod:` | `wynkie:staging:` | Prevents staging cache entries or rate limits from colliding with production keys. |
| **Redis Instance** | Production Managed Redis | Upstash Free or Render Staging Redis | Separate network connection string. |
| **Cloudinary Folder** | `wynkie-prod` | `wynkie-staging` | Staging media uploads are sandboxed inside `wynkie-staging/*`. Production media cannot be overwritten. |
| **Resend Sender Names** | `Wynkie <no-reply@wynkie.in>` | `Wynkie Staging <no-reply@wynkie.in>` | Email headers clearly label staging test emails. |
| **Cashfree PG** | `sandbox` | `sandbox` | Uses sandbox test merchant keys; zero live banking transactions. |

---

## 7. Domain & DNS Configuration

| Subdomain | Type | Target Host / CNAME | Routing Purpose |
|---|---|---|---|
| `staging.shop.wynkie.in` | CNAME | `cname.vercel-dns.com` | Customer Shop Staging Web Application |
| `staging-api.wynkie.in` | CNAME | `wynkie-api-staging.onrender.com` | Express Backend Monolithic Staging API |

> [!WARNING]
> Do not alter root domain `@` or production records (`shop.wynkie.in`, `api.wynkie.in`). Only create dedicated subdomains prefixed with `staging`.

---

## 8. Database Migration & Seed Runbook

### 8.1 Full Migration Sequence (32 Migrations in Exact Chronological Order)
The Prisma migration directory (`backend/prisma/migrations/`) contains exactly **32 migration directories**. All 32 will be applied sequentially forward against the clean staging database:

```
1.  0_init
2.  20261027150000_part2_commerce_orders_ledger
3.  20261027160000_part2_remediation_integrity_and_ledger
4.  20261028120000_part3_verticals_monetization
5.  20261028160000_part4_community_social_reviews_messaging_ai
6.  20261101160000_part2_platform_districts_and_security
7.  20261101180000_part2_final_acceptance_patch
8.  20261101230000_part2_address_policy_separation
9.  20261102000000_part3_users_rbac_vendors_branches_compliance
10. 20261102020000_part3_compliance_governance_and_hours_integrity
11. 20261102040000_part3_carry_forward_audit_rls_and_matrix
12. 20261102060000_part4_pgvector_content_embeddings
13. 20261102070000_part4_embedding_space_consistency
14. 20261102080000_part4_search_extensions_and_lexical
15. 20261102200000_part5_inventory_transfers_and_pos
16. 20261103020000_part6_carts_checkout_and_orders
17. 20261103030000_part6_digital_pod_dynamic_qr
18. 20261103040000_part6_1_cashfree_easy_split
19. 20261103050000_part7_finance_invoices_settlements
20. 20261103060000_part7_acceptance_audit_enhancements
21. 20261103170000_part8_delivery_shipments_3pl_logistics
22. 20261103210000_part9_restaurant_menus_and_kot
23. 20261104030000_part13_notifications_outbox_system_ops
24. 20261104050000_part12_unified_moderation_and_branch_scoping
25. 20261104060000_part12_moderation_truncate_and_privilege_protection
26. 20261105200000_part14_stories_ephemeral_media
27. 20261106030000_part14_post_bookmarks
28. 20261111020000_add_delivered_at_to_conversation_messages
29. 20261111120000_add_user_follow_status_and_privacy
30. 20261111200000_add_pinned_and_likes_to_post_comments
31. 20261111220000_phase6_blocks_archive_coupons_applications
32. 20261111223000_phase6_order_status_constraints
```

*(Note: Prior draft references to "34 migrations" counted 2 auxiliary execution scripts in `backend/scripts/`; the canonical Prisma migration ledger contains exactly 32 migrations above).*

### 8.2 Database Seed File & Idempotency
- **File**: `backend/prisma/seed.js`
- **Package Script**: `npm run seed` (or `node backend/prisma/seed.js`)
- **Idempotency Guarantee**: All seed operations use Prisma `upsert` or `findFirst` checks.
  - 18 Reference permissions (`permissionKey`)
  - 4 Platform system roles (`roleCode`)
  - Platform role permission mappings
  - 4 Global vendor role templates (`OWNER`, `STORE_MANAGER`, `INVENTORY_STAFF`, `CASHIER_POS`)
  - Vendor role template permissions
  - 6 Foundational root categories (`slug`)
- Re-running `node backend/prisma/seed.js` multiple times produces zero duplicate rows and zero constraint errors.

### 8.3 Clean-Database Migration & Seed Acceptance Runbook
```bash
# Step 1: Pre-install extensions in Supabase SQL editor (see Section 3.2)

# Step 2: Export isolated staging database connection strings
export DATABASE_URL="postgresql://postgres.<staging-ref>:<password>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres"
export DIRECT_URL="postgresql://postgres:<password>@db.<staging-ref>.supabase.co:5432/postgres"
export EXPECTED_STAGING_SUPABASE_REF="<staging-ref>"

# Step 3: Validate schema integrity locally
npm --prefix backend run prisma:validate

# Step 4: Apply all 32 migrations cleanly to the staging database
npx --prefix backend prisma migrate deploy

# Step 5: Verify migration status
npx --prefix backend prisma migrate status

# Step 6: Execute idempotent foundational seed (Run 1)
npm --prefix backend run seed

# Step 7: Execute idempotent foundational seed (Run 2 - Idempotency Acceptance)
npm --prefix backend run seed
# Output must show:
# ✓ Seeded 18 reference permissions
# ✓ Seeded 4 platform roles
# ✓ Bound platform role permissions
# ✓ Seeded 4 global vendor role templates
# ✓ Bound vendor role template permissions
# ✓ Seeded 6 foundational root categories
# ✅ Foundational database seed completed successfully!
```

---

## 9. Verified Infrastructure Costs & Tier Limits

Pricing and resource limits verified against official platform documentation:

| Provider | Service | Tier / Plan | Monthly Cost (USD) | Status | Confirmed Official Limits & Caveats |
|---|---|---|---|---|---|
| **Render** | `wynkie-api-staging` | Starter | **$7.00** | **Confirmed** | 512MB RAM, 0.5 vCPU, continuous uptime, custom domains with free managed TLS. |
| **Render** | `wynkie-outbox-worker-staging` | Starter | **$7.00** | **Confirmed** | 512MB RAM, 0.5 vCPU, continuous uptime. Render Free tier does NOT support background workers. |
| **Render** | `wynkie-reaper-worker-staging` | Starter | **$7.00** | **Confirmed** | 512MB RAM, 0.5 vCPU, continuous uptime. |
| **Vercel** | `staging.shop.wynkie.in` | Hobby / Preview | **$0.00** | **Confirmed** | Included with Vercel account. 100GB bandwidth, automated SSL, unlimited preview deployments. |
| **Supabase** | `wynkie-staging` Database & Auth | Free Tier | **$0.00** | **Confirmed** | 500MB DB storage, 50,000 monthly active users, shared CPU. *Limitation*: Pauses after 1 week of inactivity (preventable via daily uptime pings). Optional Pro tier: $25.00/mo. |
| **Upstash** | Staging Redis Cache | Serverless Free | **$0.00** | **Confirmed** | 10,000 commands/day, 256MB storage, 1 database, max 100 concurrent connections, TLS enabled. |
| **Cloudinary** | Media Storage (`wynkie-staging`) | Free Tier | **$0.00** | **Confirmed** | 25 monthly credits shared across folders. Sandboxed under `wynkie-staging/*`. |
| **Cashfree** | Payment Gateway | Sandbox | **$0.00** | **Confirmed** | Zero fees for test/sandbox transactions. |
| **Resend** | Email Delivery | Free Tier | **$0.00** | **Confirmed** | 3,000 emails/month, 100 emails/day, verified domain. |
| **Total Staging Cost** | — | — | **$21.00 / month** | **Confirmed Baseline** | Covers 3 dedicated Render Starter containers ($7 x 3); $0 for all other services. |

---

## 10. Security & Isolation Checklist

Before initiating any HTTP requests or test executions against staging, confirm every item:

- [ ] Programmatic startup guards implemented and tested (`backend/src/config/stagingGuards.js`).
- [ ] `DATABASE_URL` matches `<staging-ref>` and is verified distinct from `wvsytgquphupjitscwoe` and `urzdpqitwtliccgjrufh`.
- [ ] `SUPABASE_URL` matches `<staging-ref>` and is verified distinct from `urzdpqitwtliccgjrufh` and `wvsytgquphupjitscwoe`.
- [ ] `REDIS_KEY_PREFIX` is set to `wynkie:staging:`.
- [ ] `CLOUDINARY_UPLOAD_FOLDER` is set to `wynkie-staging`.
- [ ] `CASHFREE_ENV` is set to `sandbox`.
- [ ] `CORS_ALLOWED_ORIGINS` includes `https://staging.shop.wynkie.in` and `http://localhost:5173`.
- [ ] Google OAuth Client ID in staging Supabase is created exclusively for staging redirect URIs.
- [ ] Clean staging database contains zero production customer records, addresses, or payment tokens.
- [ ] Production branch `main` remains untouched.

---

## 11. Staging Acceptance & Promotion Sequence

Once staging infrastructure is provisioned:

1. **Deploy Staging Services**:
   Deploy branch `chore/phase6-functional-stabilization` at verified commit `7e6ccc6` on Vercel and Render.
2. **Execute Database Setup**:
   Run `npx prisma migrate deploy` followed by `npm run seed` against the isolated staging database.
3. **Live Concurrency Test Suite**:
   - Send two simultaneous `POST /api/v1/auth/session/bootstrap` requests for a new user. Verify `users.length === 1`.
   - Send two simultaneous `POST /api/v1/auth/session/bootstrap` requests for an existing user. Verify `users.length === 1` and `auth_identities.length === 1`.
   - Send two concurrent session creations with identical `supabaseSessionId`. Verify identical session ID returned.
   - Send concurrent logout and bootstrap. Verify session remains revoked (`401 SESSION_REVOKED`).
4. **Live Google OAuth Verification**:
   - Complete Google OAuth consent at `staging.shop.wynkie.in/login`.
   - Verify redirect to `staging.shop.wynkie.in/auth/callback`.
   - Verify session bootstrap and 7-day persistent session cookie creation.
   - Refresh browser page: verify session remains authenticated.
   - Click Logout: verify session revoked and protected `/settings` redirects to login.
5. **Promotion to Production**:
   Only upon 100% success of the above steps, authorize merge of `chore/phase6-functional-stabilization` into `main`.
