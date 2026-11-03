# ADR 0015: Authentication, Canonical Identity, Session Lifecycle, and Privileged MFA

## Status
**ACCEPTED** (Backend Implementation Part 2)

---

## 1. Context & Architectural Problem

ONE KEEP is a multi-vendor local commerce and vertical discovery platform built as a modular monolith in Node.js, Express, and PostgreSQL 17 (Supabase development target) using Prisma ORM.

The platform requires robust authentication and authorization across multiple user types:
1. **Public/Anonymous Users**: Browsing active catalog items, public branch locations, and community posts.
2. **Customers**: Managing delivery addresses, shopping carts, checkout sessions, orders, and reviews.
3. **Vendor Staff/Owners**: Managing listings, branches, inventory balances, and order fulfillment scoped strictly to their vendor and assigned branches.
4. **Platform Administrators**:
   - `CORE_ADMIN`: Platform-wide administrative capabilities, audit log review, and emergency interventions.
   - `DISTRICT_ADMIN`: Regional administration strictly scoped to assigned geographical jurisdictions.
   - `CUSTOMER_CARE`: Customer dispute resolution and support operations.

Previous database audits identified several security imperatives:
- **Canonical District Governance (DEC-34)**: A physical `platform_districts` reference table was needed to enforce foreign key integrity on `vendor_branches(district_jurisdiction_code)` and `user_platform_roles(district_jurisdiction_code)` with fail-closed access for unmapped branches.
- **Customer Address Privacy**: Core Admin access to customer delivery address books must be strictly purpose-bound, with vendors receiving 0 access to the customer address book (using frozen order delivery snapshots instead).
- **Identity Provider Strategy**: Avoid fragmented, insecure custom password or plaintext OTP storage by utilizing Supabase Auth as the authoritative external Identity Provider while maintaining internal application authorization and device session tracking.

---

## 2. Architectural Decisions

### 2.1 Supabase Auth as Authoritative Identity Provider
- **External Identity Provider**: Supabase Auth handles Google OAuth 2.0, Phone OTP, and Email authentication flows. Email delivery is configured through Resend via Supabase SMTP.
- **Zero In-House Credential Storage**: Plaintext passwords, plaintext OTPs, and external access tokens are never persisted in the application database.
- **Cryptographic Token Verification via JWKS & ES256**:
  - The live Supabase development project signs JWTs using asymmetric **`ES256` (ECDSA P-256 / SHA-256)** with key ID `eb0e1f41-a8dd-4a22-b6c4-a8b1af2593f9` exposed via JWKS (`/.well-known/jwks.json`).
  - Incoming Bearer JWTs are verified using `jose` with `createRemoteJWKSet` supporting automatic unknown-`kid` refresh, local key caching, and seamless signing-key rotation.
  - **Explicit JWKS Cache & Timeout Configuration**:
    - `cacheMaxAge`: 10 minutes (`600,000ms`) maximum TTL for cached keys.
    - `cooldownDuration`: 30 seconds (`30,000ms`) rate-limiting cooldown between fetches triggered by unknown `kid`.
    - `timeoutDuration`: 5 seconds (`5,000ms`) network timeout to abort hung JWKS fetches.
  - **Emergency Revoked-KID Denylist & Upstream Supabase Cache Limitations**:
    - *Upstream Limitation*: Supabase GoTrue serves `/.well-known/jwks.json` behind Cloudflare CDN edge infrastructure with upstream `Cache-Control` headers. When a signing key is rotated or compromised, intermediate edge proxies and client caches may continue serving or accepting cached keys until TTL expiration.
    - *Mitigation*: ONE KEEP implements an application-level emergency revocation denylist (`isKidRevoked`, `addRevokedKid`, and `REVOKED_JWKS_KIDS` environment variable). Any token signed with a revoked `kid` is rejected immediately with `401 Unauthorized` (`TOKEN_INVALID`) at the header inspection phase before cryptographic signature verification or remote JWKS resolution is initiated.
  - **Mandatory Project URL & Issuer in Production**:
    - In production (`NODE_ENV === 'production'`), `SUPABASE_URL` or `SUPABASE_ISSUER` is strictly mandatory.
    - Development project URL fallback (`https://wvsytgquphupjitscwoe.supabase.co`) is strictly forbidden in production and immediately throws a configuration error (`CONFIG_ERROR`).
  - **Exact Project Issuer Verification**: Verification strictly enforces exact matching against the authoritative project issuer. Loose issuer arrays and unverified wildcard domains are strictly disallowed.
  - **Production ES256 Enforcement**: In production (`NODE_ENV === 'production'`), only asymmetric `ES256` via JWKS is permitted. HS256 fallback cannot be activated under any circumstance in production (strictly throws `401 Unauthorized`).
  - **Cache Invalidation & Fail-Closed Resiliency**: `clearJwksCache()` evicts cached keys upon revocation. When the JWKS endpoint is unreachable or encounters network timeout, token verification fails closed safely, never bypassing verification or trusting stale revoked keys.
  - Fallback to HMAC `HS256` with timing-safe comparison (`crypto.timingSafeEqual`) is isolated strictly to non-production testing.

### 2.2 Canonical Internal Identity (`public.users`)
- **1:1 Identity Mapping**: Every Supabase Auth user (`sub` claim) maps directly to a primary key UUID in `public.users(id)`.
- **Idempotent User Bootstrap**: When a verified token presents a Supabase UUID not yet recorded in the application database, `UserRepository.bootstrapUserFromAuth()` idempotently provisions the user account, associated `user_profiles` record, and `auth_identities` link inside a single database transaction.
- **Account Lifecycle Enforcement**: User accounts maintain `isActive` (boolean) and `isSuspended` (boolean) flags. Deactivated or suspended accounts are rejected with `403 Forbidden` (`USER_SUSPENDED` / `USER_INACTIVE`) before executing application business logic.
- **User Duality**: A single canonical user identity can act as a customer and, upon administrative or vendor approval, as a vendor member (`vendor_memberships`). Roles and permissions are resolved dynamically from database records.

### 2.3 Application Device Session Registry (`auth_sessions`)
- **Multi-Device Session Registry**: Users can maintain concurrent active sessions across mobile and desktop devices.
- **Provider vs Application Session Separation & Correct Naming**:
  - The external identity provider session (`session_id` from verified Supabase JWT) is tracked in `auth_sessions.supabase_session_id`.
  - Misleading `refresh_token_hash` field has been removed from both PostgreSQL and Prisma models. The verified `supabase_session_id` has a database UNIQUE constraint (`uq_auth_sessions_supabase_session_id`).
  - **Idempotent Session Bootstrap**: `findOrCreateByProviderSession` idempotently provisions or returns sessions, handling concurrent race conditions (P2002) gracefully.
- **Strict 30-Day Absolute Lifetime**:
  - All application sessions have a non-extendable 30-day absolute ceiling established at creation (`expiresAt = createdAt + 30 days`).
  - Subsequent requests and token refreshes update `lastActivityAt` for telemetry but NEVER extend `expiresAt`. Once 30 days elapse, the session is expired (`SESSION_EXPIRED`).
  - Inactivity timeout for customers and vendors is disabled.
- **Immediate Access Revocation**:
  - `POST /api/v1/auth/logout`: Marks the current device session as revoked (`is_revoked = true`, `revocation_reason = 'USER_LOGOUT'`).
  - `DELETE /api/v1/auth/sessions/:sessionId`: Allows users to revoke specific devices from their security dashboard.
  - `POST /api/v1/auth/logout-all`: Revokes all active sessions for the user across all devices.
  - Revoked sessions are immediately rejected on subsequent requests (`401 Unauthorized`, `SESSION_REVOKED`).

### 2.4 Privileged Account TOTP MFA Enforcement (`aal2`)
- **Authenticator Assurance Levels (AAL)**:
  - Standard customer and staff operations operate at `aal1` (single-factor authentication).
  - Privileged administrative roles (`CORE_ADMIN`, `DISTRICT_ADMIN`, `CUSTOMER_CARE`) and high-risk financial operations strictly require `aal2` (Time-based One-Time Password / TOTP multi-factor authentication).
- **Middleware Enforcement**: The `requireMfa()` middleware inspects the verified `aal` claim. If an account with a privileged role presents an `aal1` token, the request is immediately denied with `403 Forbidden` (`MFA_REQUIRED`), directing the client to complete TOTP verification.

### 2.5 Multi-Tenant RBAC & Scopes
- **Platform Roles & Permissions**: System permissions follow a strictly defined allowlist in `permissions` and `platform_role_permissions`.
- **Vendor Staff Scopes**: Staff permissions are verified against `vendor_roles` and scoped to authorized branches via `vendor_member_branch_scopes`.
- **District Jurisdictions**: District Admins are constrained strictly to their assigned `district_jurisdiction_code`.
- **Transaction-Local RLS Context**: The `withRlsContext()` utility applies session parameters (`app.current_user_id`, `app.current_vendor_id`, `app.current_branch_id`, `app.is_core_admin`, `app.current_district_jurisdiction_code`) with `is_local = true` so connection pooling never leaks tenant context.

### 2.6 Canonical District Jurisdictions (`platform_districts`)
- **Reference Table**: Physical table `platform_districts` (#109) with primary key `id` (UUID v7), unique `district_code`, `name`, `state`, `country_code`, PostGIS boundary polygon `boundary_polygon` (geometry MultiPolygon, 4326), and active flag `is_active`.
- **Spatial Indexing & Authoritative Source**:
  - Spatial GiST index `idx_platform_districts_boundary_polygon` created on `boundary_polygon`.
  - Authoritative source documented: Local Government Directory (LGD), Ministry of Panchayati Raj, Government of India (lgd.gov.in) and Survey of India (SOI) in EPSG:4326.
- **Foreign Key Integrity**: Added foreign keys with `ON DELETE RESTRICT`:
  - `vendor_branches(district_jurisdiction_code) REFERENCES platform_districts(district_code)` (`fk_vb_district_jurisdiction`)
  - `user_platform_roles(district_jurisdiction_code) REFERENCES platform_districts(district_code)` (`fk_upr_district_jurisdiction`)
- **Fail-Closed Isolation**: 487 Delhi Central and Mumbai South branches mapped to verified canonical district codes. 2 ambiguous branches (`city = 'C'`, `state = 'S'`) kept strictly `NULL` so they evaluate to `FALSE` under District Admin RLS policies, achieving complete fail-closed isolation.

### 2.7 Purpose-Bound Customer Address Privacy & Separated RLS Policies
- **Separation of Customer CRUD vs Core Admin SELECT-Only Policies**:
  - The previous unified `FOR ALL` policy on `public.user_addresses` has been replaced with two distinct, explicitly scoped PostgreSQL RLS policies:
    1. `user_addresses_customer_crud`:
       - Scope: `FOR ALL TO onekeep_app`
       - USING / WITH CHECK: `user_id = current_app_user_id()`
       - Grants the customer complete CRUD ownership over their own delivery addresses.
    2. `user_addresses_admin_select`:
       - Scope: `FOR SELECT TO onekeep_app`
       - USING: Core Admin purpose-bound predicate with exact equality allowlist and target user scope.
       - Strictly limited to `SELECT` operations.
- **Administrative Mutation Prohibition**:
  - Valid administrative purpose + target customer scope CANNOT authorize Core Admin `INSERT`, `UPDATE`, or `DELETE` through the address access policy.
  - Live PostgreSQL RLS verification proves:
    - `SELECT`: Returns target address record (1 row).
    - `UPDATE`: Affects 0 rows (blocked by RLS predicate).
    - `DELETE`: Affects 0 rows (blocked by RLS predicate).
    - `INSERT`: Rejects with error `42501: new row violates row-level security policy for table "user_addresses"`.
    - Address records remain 100% immutable against unauthorized administrative tampering.
  - Any administrative mutation requires a separate, explicit permission-controlled workflow and dedicated immutable audit trail.
- **Strict Exact-Equality RLS Predicate**: Core Admin access to `user_addresses` requires satisfying:
  1. `current_app_user_role() = 'CORE_ADMIN'`
  2. `current_setting('app.is_core_admin', true) = 'true'`
  3. `current_setting('app.address_access_purpose', true) IN ('FRAUD_INVESTIGATION', 'DISPUTE_RESOLUTION', 'STATUTORY_COMPLIANCE', 'SUPPORT_ESCALATION')`
  4. `current_setting('app.address_target_user_id', true) IS NOT NULL`
  5. `user_id = current_setting('app.address_target_user_id', true)::uuid`
- **Fail-Closed Guarantees**:
  - Exact equality allowlist strictly rejects suffix-containing (e.g. `DISPUTE_RESOLUTION_TICKET_104`), malformed (e.g. `FRAUD_INVESTIGATION_ATTEMPT`), and injected values (0 rows).
  - Valid purpose alone without target customer scope strictly returns 0 rows.
  - Customers, vendors, and District Admins attempting to pass purpose strings are strictly denied (0 rows).
  - Vendors have 0 read/write access to customer address books under all circumstances; delivery data is consumed exclusively via immutable `shipping_address_snapshot` objects on `vendor_orders`.

---

## 3. Implemented API Endpoints

| HTTP Method | Route | Auth Middleware | Description |
|---|---|---|---|
| `GET` | `/api/v1/auth/me` | `authenticate`, `requireActiveUser` | Retrieve current authenticated user profile, platform roles, vendor memberships, and active session summary. |
| `POST` | `/api/v1/auth/session/bootstrap` | `authRateLimiter`, `optionalAuth` | Exchange a verified Supabase JWT for an application session, recording device type, label, user-agent, and IP. |
| `GET` | `/api/v1/auth/sessions` | `authenticate`, `requireActiveUser` | List all active device sessions for the authenticated user (omits token hashes). |
| `DELETE` | `/api/v1/auth/sessions/:sessionId` | `authenticate`, `requireActiveUser`, `sensitiveActionRateLimiter` | Revoke a specific device session owned by the authenticated user. |
| `POST` | `/api/v1/auth/logout` | `authenticate` | Immediately revoke the current application session. |
| `POST` | `/api/v1/auth/logout-all` | `authenticate`, `sensitiveActionRateLimiter` | Immediately revoke all active sessions across all devices for the authenticated user. |

---

## 4. Verification & Testing Evidence

All requirements were verified against both the local test runner and the live Supabase development database:
1. **Part 2 Auth & Sessions Suite** (`node --test tests/part2-auth-sessions.test.js`):
   - **39 / 39 tests PASS (100% green)**.
   - Covers exact project issuer verification, mandatory production project URL/issuer enforcement, production ES256 enforcement (HS256 prohibited in production), explicit JWKS caching and timeout limits (`cacheMaxAge: 600000ms`, `cooldownDuration: 30000ms`, `timeoutDuration: 5000ms`), emergency revoked-`kid` denylist verification, signing-key cache invalidation upon revocation, unreachable JWKS safe fail-closed behavior, unique `supabase_session_id`, idempotent session bootstrap, 30-day absolute ceiling without activity extension, customer address privacy vectors with exact equality allowlist, TOTP MFA assurance levels, user duality, branch scopes, district scopes, and Express HTTP endpoints.
2. **Offline Unit Test Suite** (`npm test`):
   - **112 / 112 tests PASS across 35 test suites (100% green)**.
3. **Database Runtime Security & Tenant Isolation Suite** (`node --test tests/runtime-security-rls.test.js`):
   - **25 / 25 tests PASS against live Supabase PostgreSQL (100% green)**.
   - Verifies customer address CRUD vs Core Admin SELECT-only RLS separation, live mutation rejection (UPDATE: 0 rows, DELETE: 0 rows, INSERT: RLS violation), exact equality allowlist, suffix-containing purpose denial, malformed purpose denial, injection denial, district admin isolation, vendor isolation, and unprivileged runtime role guarantees.
4. **Real Supabase Integration Suite** (`npm run test:integration`):
   - **30 / 30 tests PASS against live Supabase PostgreSQL (100% green)**.
5. **Real Supabase Provider & Resend Verification Suite** (`node --test tests/supabase-provider-verification.test.js`):
   - **1 test PASS** (explicit mock segregation verification).
   - **5 tests cleanly reported as `NOT RUN — CREDENTIALS_UNAVAILABLE`** due to missing live secrets in environment (`SUPABASE_ANON_KEY`, `RESEND_API_KEY`). Mocked tests are never counted as live provider tests.

### Test Count Arithmetic Explanation
- Baseline arithmetic:
  - `npm test`: 112
  - `tests/part2-auth-sessions.test.js`: 39
  - `tests/supabase-provider-verification.test.js`: 1 PASS + 5 SKIPPED
  - `tests/runtime-security-rls.test.js`: 25
  - `npm run test:integration`: 30
  - Sum: 112 + 39 + 1 + 25 + 30 = **207 PASS + 5 SKIPPED**.
- **Final Verification**: **207 PASS + 5 SKIPPED, 0 FAILURES, 0 REGRESSIONS**.

