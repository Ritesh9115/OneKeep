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
