# WYNKIE — Phase 0–6 Staging Setup, Database & Verification Runbook

**Target Branch:** `staging/phase0-6-verification`  
**Isolation Guards:** [stagingGuards.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/config/stagingGuards.js) | [env.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/config/env.js)  
**Environment Template:** [backend/.env.staging.example](file:///Users/riteshsharma/Coding/onekeep%20local/backend/.env.staging.example)

> [!CAUTION]
> Never reuse production Supabase (`urzdpqitwtliccgjrufh`), legacy shared project refs (`wvsytgquphupjitscwoe`), production Upstash Redis (`wynkie:prod:`), production Cloudinary folders (`wynkie-prod`), or production secrets in staging. Do not merge, commit, push, or deploy staging changes to `main` until all live staging checks pass and explicit authorization is granted.

---

## 1. Staging Region & Topology Decision

Current production infrastructure runs across two AWS regions:
- **Render Web Service & Workers**: Singapore (`ap-southeast-1` / Render `region: singapore`)
- **Supabase PostgreSQL**: Tokyo (`ap-northeast-1`)

For initial Phase 0–6 staging verification:
- Provision the **Render staging backend** in **Singapore** (`region: singapore`).
- Provision the **Supabase staging project** in **Tokyo (`ap-northeast-1`)**.

**Rationale**: Reproducing the exact cross-region Render Singapore <-> Supabase Tokyo topology ensures staging latency profiles, connection pool contention, and Auth/RBAC CTE savings faithfully mirror current production behavior. Hosting staging Supabase in Singapore (`ap-southeast-1`) or Mumbai (`ap-south-1`) would artificially hide cross-region RTT and is **not** an equivalent baseline; co-located Singapore/Mumbai layouts must only be evaluated later as separate future architecture experiments.

---

## 2. Environment Variables & Validation Rules

When `NODE_ENV=staging`, [validateEnv()](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/config/env.js#L38-L70) and [getPrismaClient()](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/infrastructure/prisma/client.js#L34-L38) synchronously execute `validateStagingIsolation(process.env)` and terminate startup with `StagingIsolationError` on any violation.

| Variable | Validation / Guard Rule | Value Source |
| :--- | :--- | :--- |
| `NODE_ENV` | Must be `staging` (explicitly overrides Dockerfile default `ENV NODE_ENV=production`). | Render Staging env config / `.env.staging` |
| `EXPECTED_STAGING_SUPABASE_REF` | Strongly recommended. Matched case-insensitively against both `SUPABASE_URL` and `DATABASE_URL`. | Staging Supabase (`ap-northeast-1`) -> Settings -> General -> Reference ID |
| `DATABASE_URL` | Required. **Supabase Shared Session Pooler on port `5432`** (`aws-0-ap-northeast-1.pooler.supabase.com:5432`) with `?sslmode=require`. Must NOT contain `wvsytgquphupjitscwoe` or `urzdpqitwtliccgjrufh`. | Staging Supabase -> Connect -> Session Pooler (`:5432`) |
| `DIRECT_URL` | Must NOT contain `wvsytgquphupjitscwoe` or `urzdpqitwtliccgjrufh`. Only use `db.<staging-ref>.supabase.co:5432` from runners with confirmed IPv6 connectivity or paid Supabase IPv4 add-on; otherwise point to the Session Pooler (`:5432`). | Staging Supabase -> Connect -> Direct (IPv6) or Session Pooler (`:5432`) |
| `SUPABASE_URL` | Required. `https://<staging-ref>.supabase.co`; must NOT contain production refs. | Staging Supabase Project Settings -> API |
| `SUPABASE_ANON_KEY` | Required non-empty staging anon key. | Staging Supabase Project Settings -> API Keys |
| `SUPABASE_SERVICE_ROLE_KEY` | Required non-empty staging service role key. | Staging Supabase Project Settings -> API Keys |
| `SUPABASE_JWT_SECRET` | HS256 secret (only needed for legacy verification tests; runtime Auth uses ES256/JWKS). | Staging Supabase Project Settings -> API -> JWT Secret |
| `REDIS_URL` | Isolated Upstash/Redis **TCP `rediss://`** endpoint ([redis.client.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/infrastructure/cache/redis.client.js#L30-L47) uses `ioredis` with `lazyConnect: true`, NOT REST URLs). | Dedicated Staging Upstash Redis (`rediss://...`) |
| `REDIS_KEY_PREFIX` | Required. Must start with `wynkie:staging:` or `staging:`; rejects `wynkie:prod:` and `prod:`. Set to `wynkie:staging:`. | Staging operational convention |
| `SESSION_COOKIE_SECRET` | New staging-only random secret (`openssl rand -hex 32`) sealing `wynkie_rt` HttpOnly cookies in [sessionCookie.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/modules/auth/sessionCookie.js#L14-L24). | Locally generated random secret |
| `INTERNAL_SYSTEM_KEY` | New staging-only 32+ char secret (never copy production value). | Locally generated random secret |
| `OUTBOX_WORKER_SECRET` | New staging-only 32+ char secret authenticating outbox worker calls. | Locally generated random secret |
| `CLOUDINARY_UPLOAD_FOLDER` | Required. Must be `wynkie-staging` or `wynkie-staging/<subpath>`; rejects `wynkie-prod` and `prod`. | Cloudinary staging folder |
| `CASHFREE_ENV` | Required. Must be `sandbox` or `test` (`production` rejected). | Cashfree Developer Sandbox |
| `DEMO_MODE` | Must **not** equal `'true'` (keep `'false'`). | Staging config |
| `CORS_ALLOWED_ORIGINS` | Must include staging/local origin (`staging.shop.wynkie.in`, `localhost`, or `127.0.0.1`) whenever origins are listed; rejects prod-only `https://shop.wynkie.in`. | Staging frontend domain (`https://staging.shop.wynkie.in`) |
| `EMBEDDING_DIMENSION` | Canonical variable consumed by [embedding-provider.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/infrastructure/ai/embedding-provider.js#L98-L107). Must be **`1536`**. | Fixed pgvector schema requirement |

Generate fresh staging secrets locally (without printing them to logs or committing them):
```bash
openssl rand -hex 32
```

---

## 3. Supabase Connection Compatibility & Connectivity Preflight

### 3.1 Prisma 7, Driver Adapter & Pooler Mechanics
Inspection of [backend/prisma.config.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/prisma.config.js), [backend/src/infrastructure/prisma/client.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/infrastructure/prisma/client.js), and [backend/src/infrastructure/database/databaseConfig.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/infrastructure/database/databaseConfig.js) confirms:
- **Prisma 7 CLI Configuration (`prisma.config.js`)**: Defines `datasource: { url: process.env.DATABASE_URL || ... }`. Prisma CLI (`prisma migrate status`, `prisma migrate deploy`) connects via **`DATABASE_URL`**, not `DIRECT_URL`.
- **Runtime Driver Adapter (`client.js` & `databaseConfig.js`)**: Uses `@prisma/adapter-pg` (`PrismaPg`) wrapping a hardened `pg.Pool`:
  - `*.pooler.supabase.com:5432` -> `SUPABASE_POOLER` (**Session Pooler**, `DEFAULT_SESSION_POOLER_MAX = 5`, supports prepared statements, session variables, advisory locks, and Prisma migrations).
  - `*.pooler.supabase.com:6543` -> `SUPABASE_SHARED_POOLER` (PgBouncer Transaction Mode — **do not use** for Prisma Migrate or prepared-statement/session-state assumptions).
  - `db.<ref>.supabase.co:5432` -> `SUPABASE_DIRECT` (**IPv6-only by default** on Supabase unless the paid IPv4 add-on is enabled).
- **Render IPv4 Compatibility**: Render containers cannot be assumed to have IPv6 routing to `db.<ref>.supabase.co`. Therefore:
  - Set **`DATABASE_URL`** to the **Supabase Shared Session Pooler on port `5432`** (`aws-0-ap-northeast-1.pooler.supabase.com:5432`) for both runtime traffic and Prisma CLI migrations.
  - Use **`DIRECT_URL`** (`db.<staging-ref>.supabase.co:5432`) **only** from a network with confirmed IPv6 connectivity (or enabled IPv4 add-on); otherwise keep `DIRECT_URL` set to the IPv4-reachable Session Pooler (`:5432`) fallback.

### 3.2 Mandatory Pre-Migration Connectivity & Identity Preflight
Before running `prisma migrate deploy` or any database script on staging, execute this read-only preflight check. It resolves DNS, tests TCP connectivity, executes `SELECT 1`, verifies connected database identity against `EXPECTED_STAGING_SUPABASE_REF`, and **aborts non-zero on any mismatch** without leaking secrets:

```bash
set -a; source backend/.env.staging; set +a
node - <<'EOF'
const dns = require('dns').promises;
const net = require('net');
const { Client } = require('pg');
const { validateStagingIsolation, KNOWN_PRODUCTION_PROJECT_REFS } = require('./backend/src/config/stagingGuards');

(async () => {
  // 1. Validate staging env guards & require EXPECTED_STAGING_SUPABASE_REF
  const guard = validateStagingIsolation(process.env);
  if (!guard.stagingRef) {
    throw new Error('EXPECTED_STAGING_SUPABASE_REF must be set before running staging migrations');
  }

  const parsed = new URL(process.env.DATABASE_URL);
  const host = parsed.hostname;
  const port = parseInt(parsed.port || '5432', 10);
  const poolUser = parsed.username || '';

  for (const prodRef of KNOWN_PRODUCTION_PROJECT_REFS) {
    if (host.includes(prodRef) || poolUser.includes(prodRef)) {
      throw new Error(`ABORT: Refusing connection containing production ref ${prodRef}`);
    }
  }
  if (!host.includes(guard.stagingRef) && !poolUser.includes(guard.stagingRef)) {
    throw new Error(`ABORT: Target DATABASE_URL host/user does not match EXPECTED_STAGING_SUPABASE_REF (${guard.stagingRef})`);
  }

  // 2. Resolve hostname
  const resolved = await dns.lookup(host, { all: true });
  console.log('1. DNS resolved:', host, resolved.map((r) => `${r.address} (IPv${r.family})`).join(', '));

  // 3. Verify raw TCP connectivity
  await new Promise((resolve, reject) => {
    const sock = net.createConnection({ host, port, timeout: 8000 }, () => {
      sock.end();
      resolve();
    });
    sock.on('timeout', () => { sock.destroy(); reject(new Error(`TCP timeout to ${host}:${port}`)); });
    sock.on('error', reject);
  });
  console.log(`2. TCP connected: ${host}:${port}`);

  // 4. Read-only SELECT 1 & project/database identity check
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false' },
  });
  try {
    await client.connect();
    const res = await client.query('SELECT 1 AS ok, current_database() AS db, current_user AS usr');
    const row = res.rows[0];
    if (!row || row.ok !== 1) throw new Error('SELECT 1 did not return ok=1');
    if (KNOWN_PRODUCTION_PROJECT_REFS.some((ref) => String(row.usr).includes(ref))) {
      throw new Error('ABORT: Connected PostgreSQL role matches a production project ref!');
    }
    if (!String(row.usr).includes(guard.stagingRef) && !host.includes(guard.stagingRef)) {
      throw new Error(`ABORT: Connected identity (${row.usr}) could not be matched to staging ref ${guard.stagingRef}`);
    }
    console.log('3. Read-only SELECT 1 & identity verified:', { ok: row.ok, db: row.db, usr: row.usr, expectedRef: guard.stagingRef });
  } finally {
    await client.end().catch(() => {});
  }
})().catch((err) => {
  console.error('PREFLIGHT FAILED:', err.message);
  process.exit(1);
});
EOF
```

---

## 4. Canonical Embedding Environment Variable & Dimensionality (`1536`)

During audit review, a legacy root `.env` discrepancy showed `153` alongside references to `AI_EMBEDDING_DIMENSION` vs `EMBEDDING_DIMENSION`. Code and schema inspection across the repository establishes:

1. **Canonical Variable (`EMBEDDING_DIMENSION`)**: [embedding-provider.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/infrastructure/ai/embedding-provider.js#L98) reads `process.env.EMBEDDING_DIMENSION` (fallback `DEFAULT_DIMENSION = 1536`). `AI_EMBEDDING_DIMENSION` is **not** read anywhere in `backend/src/`, `backend/prisma/`, or `backend/tests/`, and `backend/src/config/env.js` does not override or alias `EMBEDDING_DIMENSION`.
2. **Hard Runtime Invariant (`1536` Only)**: [embedding-provider.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/infrastructure/ai/embedding-provider.js#L105-L107) throws `Invalid embedding dimension: <n>. ONE KEEP pgvector schema strictly requires 1536.` if `this.dimension !== 1536` (observed earlier when a truncated `153` value crashed `ai-search.routes.js` module loading).
3. **Database & Prisma Schema Alignment**:
   - [20261102060000_part4_pgvector_content_embeddings/migration.sql](file:///Users/riteshsharma/Coding/onekeep%20local/backend/prisma/migrations/20261102060000_part4_pgvector_content_embeddings/migration.sql#L15-L25) creates `content_embeddings.embedding vector(1536)` with HNSW cosine index `vector_cosine_ops`.
   - [20261102070000_part4_embedding_space_consistency/migration.sql](file:///Users/riteshsharma/Coding/onekeep%20local/backend/prisma/migrations/20261102070000_part4_embedding_space_consistency/migration.sql#L8-L10) sets `dimension INTEGER NOT NULL DEFAULT 1536`.
   - [backend/prisma/schema.prisma](file:///Users/riteshsharma/Coding/onekeep%20local/backend/prisma/schema.prisma#L3420-L3437) defines `ContentEmbedding.dimension @default(1536)` and `embedding Unsupported("vector(1536)")?`.
   - [VectorSearchRepository.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/repositories/VectorSearchRepository.js#L76-L88) upserts `dimension` and casts `${vectorSql}::vector`, while [vector similarity search](file:///Users/riteshsharma/Coding/onekeep%20local/backend/src/repositories/VectorSearchRepository.js#L262-L305) filters `ce.dimension = ${targetSpace.dimension}` (`1536`).

**Staging Setting**: Always set `EMBEDDING_DIMENSION="1536"` (with `EMBEDDING_PROVIDER="GEMINI"` and `GEMINI_EMBEDDING_MODEL="gemini-embedding-2"`). Do **not** alter production `.env` or vector column definitions.

---

## 5. Database Extensions, Migration Order & Bootstrap Script Safety

### 5.1 Required PostgreSQL Extensions
Across [backend/prisma/migrations/](file:///Users/riteshsharma/Coding/onekeep%20local/backend/prisma/migrations/), the schema requires **7 PostgreSQL extensions**:

| Extension | Introduced In | Usage |
| :--- | :--- | :--- |
| `uuid-ossp` | `0_init/migration.sql` | UUID generation helpers |
| `pgcrypto` | `0_init/migration.sql` | `gen_random_uuid()` & crypto primitives |
| `postgis` | `0_init/migration.sql` | `geography(Point, 4326)`, `geography(Polygon, 4326)`, triggers (`ST_SetSRID`, `ST_MakePoint`), `ST_DWithin` / `ST_Distance` |
| `btree_gist` | `20261028120000_part3_verticals_monetization/migration.sql` | Exclusion constraints on rental bookings |
| `vector` (`pgvector`) | `20261102060000_part4_pgvector_content_embeddings/migration.sql` | `vector(1536)` + `hnsw (embedding vector_cosine_ops)` |
| `pg_trgm` | `20261102080000_part4_search_extensions_and_lexical/migration.sql` | Trigram similarity search indexes |
| `unaccent` | `20261102080000_part4_search_extensions_and_lexical/migration.sql` | Accent-insensitive full-text lexical search |

### 5.2 Exact Chronological Migration Sequence (32 Migrations)
1. `0_init`
2. `20261027150000_part2_commerce_orders_ledger`
3. `20261027160000_part2_remediation_integrity_and_ledger`
4. `20261028120000_part3_verticals_monetization`
5. `20261028160000_part4_community_social_reviews_messaging_ai`
6. `20261101160000_part2_platform_districts_and_security`
7. `20261101180000_part2_final_acceptance_patch`
8. `20261101230000_part2_address_policy_separation`
9. `20261102000000_part3_users_rbac_vendors_branches_compliance`
10. `20261102020000_part3_compliance_governance_and_hours_integrity`
11. `20261102040000_part3_carry_forward_audit_rls_and_matrix`
12. `20261102060000_part4_pgvector_content_embeddings`
13. `20261102070000_part4_embedding_space_consistency`
14. `20261102080000_part4_search_extensions_and_lexical`
15. `20261102200000_part5_inventory_transfers_and_pos`
16. `20261103020000_part6_carts_checkout_and_orders`
17. `20261103030000_part6_digital_pod_dynamic_qr`
18. `20261103040000_part6_1_cashfree_easy_split`
19. `20261103050000_part7_finance_invoices_settlements`
20. `20261103060000_part7_acceptance_audit_enhancements`
21. `20261103170000_part8_delivery_shipments_3pl_logistics`
22. `20261103210000_part9_restaurant_menus_and_kot`
23. `20261104030000_part13_notifications_outbox_system_ops`
24. `20261104050000_part12_unified_moderation_and_branch_scoping`
25. `20261104060000_part12_moderation_truncate_and_privilege_protection`
26. `20261105200000_part14_stories_ephemeral_media`
27. `20261106030000_part14_post_bookmarks`
28. `20261111020000_add_delivered_at_to_conversation_messages`
29. `20261111120000_add_user_follow_status_and_privacy`
30. `20261111200000_add_pinned_and_likes_to_post_comments`
31. `20261111220000_phase6_blocks_archive_coupons_applications`
32. `20261111223000_phase6_order_status_constraints`

### 5.3 Fresh Database Bootstrap Script Safety Audit (`backend/scripts/bootstrap-fresh-database.js`)
Full line-by-line inspection of [bootstrap-fresh-database.js](file:///Users/riteshsharma/Coding/onekeep%20local/backend/scripts/bootstrap-fresh-database.js#L1-L125):
- **Destructive / Drop / Reset SQL**: **None**. Zero `DROP`, `TRUNCATE`, `DELETE`, or `ALTER TABLE` schema/table mutations exist.
- **Additive Extension DDL (L26–L32)**: Runs `CREATE EXTENSION IF NOT EXISTS` for `uuid-ossp`, `pgcrypto`, `postgis`, `vector`, and `pg_trgm` (note: `btree_gist` and `unaccent` are created later by migrations `20261028120000` and `20261102080000`).
- **Role & Default Privilege Mutations (L36–L52)**:
  - Creates PostgreSQL role `onekeep_app` (`NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`) if absent.
  - Executes `GRANT onekeep_app TO postgres`, `GRANT USAGE ON SCHEMA public TO onekeep_app`, and `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ... TO onekeep_app` for tables (`SELECT, INSERT, UPDATE, DELETE`), sequences (`USAGE, SELECT`), and functions (`EXECUTE`).
- **Function Creation / Replacement & Execute Grants (L55–L113)**:
  - Runs `CREATE OR REPLACE FUNCTION` for 5 `SECURITY INVOKER` context helpers in `public`: `current_app_user_id()`, `current_app_vendor_id()`, `current_app_branch_id()`, `current_app_user_role()`, and `current_app_district_code()`.
  - Runs `REVOKE ALL ... FROM PUBLIC` and `GRANT EXECUTE ... TO onekeep_app, postgres` on all 5 functions.
- **Safety Guardrails (Hardened)**:
  - Never falls back to default `.env` or `backend/.env`; loads only `backend/.env.staging` when present.
  - Requires `NODE_ENV=staging`, `validateStagingIsolation()`, `EXPECTED_STAGING_SUPABASE_REF`, `ALLOW_FRESH_STAGING_BOOTSTRAP=true`, and matching `CONFIRM_STAGING_SUPABASE_REF`.
  - Scans DB/Supabase/Redis config for production refs/hosts, prints only sanitized host/port/db/user metadata, and runs a read-only check rejecting any DB with `_prisma_migrations` or existing non-system application tables before running SQL.

```bash
# Run ONLY after Section 3.2 preflight confirms isolated staging identity:
set -a; source backend/.env.staging; set +a
ALLOW_FRESH_STAGING_BOOTSTRAP=true \
CONFIRM_STAGING_SUPABASE_REF="$EXPECTED_STAGING_SUPABASE_REF" \
  node backend/scripts/bootstrap-fresh-database.js
npx --prefix backend prisma validate --config=backend/prisma.config.js
npx --prefix backend prisma migrate deploy --config=backend/prisma.config.js
npx --prefix backend prisma migrate status --config=backend/prisma.config.js
```

---

## 6. Render Staging Service Plan (Separate From Production)

- Keep existing production services (`wynkie-api`, `wynkie-outbox-worker`, `wynkie-reaper-worker` on branch `main` in [render.yaml](file:///Users/riteshsharma/Coding/onekeep%20local/render.yaml)) completely untouched.
- When authorized, create a dedicated staging web service in Render Dashboard:
  - **Name**: `wynkie-api-staging` (separate staging domain e.g. `https://staging-api.wynkie.in`)
  - **Branch**: `staging/phase0-6-verification` (`autoDeploy: false` recommended)
  - **Runtime / Build**: Docker, `dockerfilePath: backend/Dockerfile`, `dockerContext: .`
  - **Region**: `singapore` (matching production Render while connecting to staging Supabase `ap-northeast-1` Tokyo)
  - **Health Check Path**: `/api/v1/health`
  - **Required Environment Overrides**:
    - `NODE_ENV=staging` (mandatory to override Dockerfile `ENV NODE_ENV=production`)
    - `PORT=10000`, `APP_ROLE=api`, `TRUST_PROXY=1`
    - `DATABASE_URL` = Staging Supabase Tokyo Session Pooler (`:5432`)
    - `DIRECT_URL` = Staging Supabase Tokyo Session Pooler (`:5432`) unless IPv6/IPv4 direct connectivity is confirmed
    - `EXPECTED_STAGING_SUPABASE_REF`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` (staging project only)
    - `REDIS_URL` (staging TCP `rediss://`), `REDIS_KEY_PREFIX=wynkie:staging:`
    - `SESSION_COOKIE_SECRET`, `INTERNAL_SYSTEM_KEY`, `OUTBOX_WORKER_SECRET` (fresh random staging secrets)
    - `CLOUDINARY_UPLOAD_FOLDER=wynkie-staging`, `CASHFREE_ENV=sandbox`, `DEMO_MODE=false`, `EMBEDDING_DIMENSION=1536`
    - `CORS_ALLOWED_ORIGINS=https://staging.shop.wynkie.in,http://localhost:5173`

---

## 7. Isolated Staging Integration Verification Plan

All checks below use **synthetic test data and dedicated staging accounts only** after Section 3.2 preflight succeeds:

1. **Automated Unit & Phase 0–6 Regression**:
   ```bash
   npm --prefix backend run test:platform
   cd backend && node --test \
     tests/phase1-auth-rbac-consolidation.test.js \
     tests/phase2-cart-optimization.test.js \
     tests/phase3-messaging-unread-count.test.js \
     tests/phase6-compression-and-headers.test.js \
     tests/phase6-messaging-e2e.test.js \
     tests/part12-branch-conversation-auth.test.js \
     tests/staging-guards.test.js
   npm --prefix shop run test
   ```
2. **Live Staging Database Concurrency, Integration & RLS**:
   *(Only override `DATABASE_URL` with direct `db.<staging-ref>.supabase.co` if Section 3.2 TCP preflight passes against that IPv6/IPv4 host; otherwise run pooler-compatible concurrency checks first.)*
   ```bash
   set -a; source backend/.env.staging; set +a
   cd backend && RUN_LIVE_DB_TESTS=true node --test tests/auth-session-concurrency.integration.test.js
   # When IPv6 or IPv4 direct endpoint is reachable for suites requiring `.includes('supabase.co')`:
   cd backend && DATABASE_URL="$DIRECT_URL" npm run test:integration
   cd backend && DATABASE_URL="$DIRECT_URL" npm run test:rls
   ```
3. **Live Staging API Smoke Checks (`STAGING_API_URL`)**:
   - Auth/RBAC CTE & Refresh: `POST /api/v1/auth/session/bootstrap`, `GET /api/v1/auth/me` (verify single CTE `Server-Timing` without PII/SQL), `POST /api/v1/auth/refresh` (verify cookie rotation & old token revocation).
   - Cart Inventory Batching: `POST /api/v1/cart/items` + `GET /api/v1/cart` (verify batched inventory hydration).
   - Messaging Unread Counts & Branch Isolation: verify `?scope=customer`, `?vendorId=<stagingVendorId>` (omitted `scope`), `?scope=all` (excluding `ARCHIVED`), `403` for cross-vendor `vendorId`, and `400` for incompatible `?scope=customer&vendorId=<id>`.
   - Stories, Categories & Listings Cache Headers: verify `GET /api/v1/stories`, `GET /api/v1/categories/tree` (`Cache-Control: public, max-age=60, stale-while-revalidate=300`), and `GET /api/v1/listings`.
   - Redis & Rate Limiting: confirm live connection under `wynkie:staging:` prefix and `429` enforcement on rate-limited endpoints.
   - Compression & `Vary`:
     ```bash
     curl -sI -H "Accept-Encoding: gzip" "$STAGING_API_URL/api/v1/listings"
     curl -sI "$STAGING_API_URL/api/v1/health"
     ```
