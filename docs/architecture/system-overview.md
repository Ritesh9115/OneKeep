# ONE KEEP — System Architecture Overview

This document outlines the architectural topology, service boundaries, technology choices, and integration standards for ONE KEEP.

---

## 1. System Topology

ONE KEEP is designed as a **high-throughput, modular monolith** written in Node.js (JavaScript/Express) and backed by PostgreSQL (targeted for AWS RDS with the PostGIS spatial extension).

```
+----------------------------------------------------------------------------------+
|                                CLIENT APPLICATIONS                               |
|                                                                                  |
|   +--------------------------+                 +-----------------------------+   |
|   |   React Web Application  |                 |    Mobile Apps (iOS/Android)|   |
|   |   (Customer & Vendor UI) |                 |    (Customer & Vendor Apps) |   |
|   +--------------------------+                 +-----------------------------+   |
+----------------------------------------------------------------------------------+
                                        │
                                        │ HTTPS / JSON REST API
                                        ▼
+----------------------------------------------------------------------------------+
|                     EXPRESS API GATEWAY & ROUTING BOUNDARY                       |
|                                                                                  |
|  - CORS & Rate Limiting                                                          |
|  - Authentication Middleware (JWT / Session Verification)                        |
|  - RBAC & Branch-Scope Authorization (Compiled Permission Allowlist)             |
|  - Request Validation & Payload Sanitization (Zod / Joi)                         |
+----------------------------------------------------------------------------------+
                                        │
                                        ▼
+----------------------------------------------------------------------------------+
|                            MODULAR MONOLITH CORE                                 |
|                                                                                  |
|  +--------------------+  +--------------------+  +----------------------------+  |
|  |   Identity & Auth  |  | Vendor & Branches  |  |    Catalog & Listings      |  |
|  +--------------------+  +--------------------+  +----------------------------+  |
|  +--------------------+  +--------------------+  +----------------------------+  |
|  | Media & Deduplication | Inventory & POS    |  | Geolocation / Discovery    |  |
|  +--------------------+  +--------------------+  +----------------------------+  |
|  +--------------------+  +--------------------+  +----------------------------+  |
|  | Commerce (Part 2)  |  | Verticals (Part 3) |  | Community & AI (Part 4)    |  |
|  +--------------------+  +--------------------+  +----------------------------+  |
+----------------------------------------------------------------------------------+
                                        │
                                        │ Domain Service / Repository Boundary
                                        ▼
+----------------------------------------------------------------------------------+
|                           DATA ACCESS LAYER (REPOSITORIES)                       |
|                                                                                  |
|  - Domain Repositories (`UserRepository`, `CatalogRepository`, `InventoryRepo`)  |
|  - PostGIS Spatial Adapter (`SpatialRepository` for parameterized ST_DWithin)    |
|  - Concurrency Lock Managers (Row-level pessimistic locking & atomic updates)    |
+----------------------------------------------------------------------------------+
                         │                                 │
                         ▼                                 ▼
+---------------------------------------+      +-----------------------------------+
|          PRISMA ORM ENGINE            |      |      AWS S3 + CLOUDFRONT CDN      |
|  (Type-safe relational access)        |      |  (Object storage for media assets |
+---------------------------------------+      |   and generated image derivatives)|
                         │                     +-----------------------------------+
                         ▼
+----------------------------------------------------------------------------------+
|                       POSTGRESQL (AWS RDS + POSTGIS)                             |
|                                                                                  |
|  - 38 Core Part 1 Normalized Relational Tables                                   |
|  - GiST Spatial Indexes for Nearby Branch / Listing Discovery                    |
|  - Strict Check Constraints & Relational Foreign Keys                            |
|  - Read-Replicas for High-Volume Discovery Search Queries                        |
+----------------------------------------------------------------------------------+
```

---

## 2. Core Architectural Principles

### 2.1 Unified API Boundary for Web and Mobile
Both the React web application and future mobile applications (iOS/Android) connect to the identical Express REST API endpoints. Business rules, validation logic, permission checks, stock availability equations, and price calculations are 100% centralized within the backend monolith. No client application executes standalone business logic.

### 2.2 Data Access Layer (Repository Pattern)
To ensure long-term maintainability and isolate the application from ORM-specific limitations:
- **No Direct Prisma Queries in Controllers**: Route handlers call domain services or repositories.
- **Repository Encapsulation**: Relational operations are handled by typed Prisma repositories. Complex geospatial operations, atomic inventory updates, and analytical aggregations are executed via dedicated repository methods utilizing parameterized SQL (`prisma.$queryRaw` / `$executeRaw`) with strict input sanitization.
- **Transaction Safety**: Multi-table mutations (e.g. inventory movements, checkout reservations, bulk imports) execute inside Prisma interactive transactions (`prisma.$transaction`).

### 2.3 Geolocation & Discovery Pipeline
- **Coordinate Standard**: WGS 84 (EPSG:4326), stored in PostgreSQL as `geography(Point, 4326)`.
- **Coordinate Order**: PostGIS functions use `ST_MakePoint(longitude, latitude)`.
- **Distance Calculations**: Uses Great-Circle ellipsoidal calculation via PostGIS `ST_Distance(geography, geography)` returning distances directly in meters.
- **Spatial Indexing**: Indexed with GiST on the geography column to guarantee sub-10ms bounding radius searches across hundreds of thousands of branches.
- **Dual Representation**: To maintain native Prisma schema compatibility without errors, branches store numeric `latitude` and `longitude` fields in standard decimal columns, while the database migration automatically maintains the PostGIS `geography` column and GiST index via trigger and migration DDL.

### 2.4 Media Processing & Content Storage
- Binary images are never stored in the database.
- Uploads hit AWS S3 with an immediate SHA-256 checksum calculation.
- The PostgreSQL `media_assets` table maintains the object key, bucket, MIME type, dimensions, and checksum.
- Pre-signed URLs are generated for uploads and private downloads, while public storefront assets are served through CloudFront CDN.

### 2.5 Multi-Tenant Logical Isolation
- The platform uses a single PostgreSQL database with logical tenant segregation.
- Every tenant-scoped entity (`vendor_branches`, `vendor_listings`, `inventory_balances`, `import_jobs`) carries a `vendor_id`.
- The authorization layer binds the authenticated user's session to their authorized `vendor_id` and permitted branch IDs, ensuring zero cross-tenant data leakage.

### 2.6 Identity, Authentication & Privileged Access Architecture (Part 2)
- **Supabase Auth as Identity Provider**: Supabase Auth handles Google OAuth 2.0, Phone OTP, and Email verification, avoiding in-house storage of plaintext credentials, passwords, or OTPs. Email delivery is managed by Resend via Supabase SMTP.
- **Canonical Internal Identity**: Each Supabase user UUID (`sub`) maps 1:1 with an immutable internal UUID in `public.users(id)`. When first observed, `UserRepository.bootstrapUserFromAuth` idempotently provisions the user, profile, and auth identity inside an atomic transaction.
- **Device Session Registry (`auth_sessions`)**: Users can maintain concurrent active sessions across devices. Raw session tokens are never stored in the database; only cryptographic SHA-256 hashes (`session_token_hash`) are persisted. Calling `logout` immediately sets `is_revoked = true`, instantly denying subsequent requests with `401 SESSION_REVOKED`.
- **Privileged Account TOTP MFA Enforcement (`aal2`)**: Administrative roles (`CORE_ADMIN`, `DISTRICT_ADMIN`, `CUSTOMER_CARE`) and high-risk operations strictly enforce Authenticator Assurance Level 2 (`aal2`). Tokens presenting `aal1` are rejected by `requireMfa()` with `403 MFA_REQUIRED`.
- **Canonical Administrative Districts (`platform_districts`)**: Administrative jurisdictions are managed through physical reference table `platform_districts` (#109) with PostGIS boundary polygons and GiST spatial indexes. Foreign keys with `ON DELETE RESTRICT` enforce referential integrity from `vendor_branches` and `user_platform_roles`. Unmapped branches evaluate to `FALSE` under District Admin RLS, guaranteeing complete fail-closed isolation.

### 2.7 Users, Progressive Onboarding, Branch Governance & Compliance (Part 3)
- **Progressive Vendor Onboarding**: Multi-stage vendor registration (`DRAFT` -> `PENDING_VERIFICATION` -> `ACTION_REQUIRED` / `ACTIVE` / `REJECTED`). Unverified vendors are strictly gated at the database transaction layer from transitioning to `ACTIVE` status without formal verification.
- **Single-Use Cryptographic Staff Invitations**: Inviting branch managers or staff generates a 32-byte cryptographic token. Only the SHA-256 hash (`invitation_token_hash`) is persisted in `vendor_memberships` with a 7-day TTL (`invitation_expires_at`). Consuming the invitation clears the token hash, preventing token reuse.
- **Physical Branch Scheduling & Overlap Prevention**: Branch operating hours strictly enforce interval ordering (`dayOfWeek` in 0..6, `openTime < closeTime`) and reject overlapping time windows on identical days. Validated IANA timezones (default `Asia/Kolkata`) govern scheduling across physical branches.
- **Indian Regulatory Compliance Adjudication**: Statutory business documents (GSTIN: 15-character regex, PAN: 10-character regex, FSSAI: 14-digit regex) undergo formal review (`VERIFIED`, `REJECTED`, `ACTION_REQUIRED`) by Core Admin with mandatory MFA.
- **Immutable Security Audit Ledger (`security_audit_logs`)**: All administrative actions, role assignments, user suspensions, and vendor state transitions produce immutable entries in `security_audit_logs`. The database role `onekeep_app` has insert and select privileges, with update and delete strictly revoked.
