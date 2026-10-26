# ONE KEEP — AI Agent Guidelines & Architecture Invariants

This file contains non-negotiable architectural principles, database rules, security invariants, and operational guidelines for all AI agents working on ONE KEEP.

---

## 1. System & Architecture Constraints
- **Stack**: Node.js, Express, PostgreSQL (AWS RDS target), Prisma ORM, React frontend.
- **Topology**: Modular monolith. Web and mobile clients interact via the exact same backend API and business rule validations.
- **Data Access Boundary**: Direct Prisma client access is strictly forbidden in HTTP controllers/route handlers. All database operations must be encapsulated within repository/data-access classes under `src/repositories/` or module-specific domain repositories.
- **Geospatial Processing**: Geolocation and nearby discovery are core capabilities. PostGIS queries (`ST_DWithin`, `ST_Distance`) must be encapsulated within spatial repository adapters; do not scatter raw spatial SQL across modules.
- **No Unapproved Stack Changes**: Never swap databases, ORMs, or core frameworks without documenting a blocker and requesting an explicit architectural decision.

---

## 2. Database & Data Modeling Invariants
- **Physical Schema Conventions**:
  - PostgreSQL physical tables and columns must use lowercase `snake_case`.
  - Prisma models use `PascalCase` with `@@map("table_name")`.
  - Prisma fields use `camelCase` with `@map("column_name")`.
- **Identity & Keys**:
  - Standard primary keys use UUIDs (v7 preferred for sequential b-tree indexing, generated via application or `gen_random_uuid()` / `uuid_generate_v4()`).
  - No synthetic surrogate keys without unique business constraints where required.
- **Financial & Quantity Precision**:
  - Currency/money amounts MUST use `Decimal(12, 2)` (or PostgreSQL `numeric(12, 2)`). Floating point (`Float`/`Double`) is STRICTLY PROHIBITED for monetary figures.
  - Inventory and physical quantities MUST use `Decimal(12, 3)` to support fractional/weighted units (e.g. grocery items sold in kg/grams) as well as discrete items.
- **Timestamps**:
  - All timestamps MUST be timezone-aware (`timestamptz` in PostgreSQL, `DateTime @db.Timestamptz(6)` in Prisma).
  - Business event ledgers are immutable (`created_at` only, no mutable `updated_at`).
- **Domain Separation**:
  - Canonical catalog products (`catalog_products`) are strictly separate from vendor offers (`vendor_listings`), and vendor listings are strictly separate from physical branch inventory balances (`inventory_balances`).
  - Customer saved addresses are strictly separate from ephemeral current/GPS locations.

---

## 3. Security, Authentication & Multi-Tenancy
- **Secrets & Credentials**:
  - NEVER output, print, or commit connection strings, API tokens, JWT secrets, or environment credentials.
  - One Keep uses Google OAuth and Phone OTP. Plaintext OTPs MUST NEVER be stored. Store only salted cryptographic hashes with expiration and strict attempt limits (max 3–5 attempts).
- **Multi-Tenant Isolation**:
  - One Keep uses a shared database with row-level tenant identification (`vendor_id`).
  - Every vendor-facing query must be explicitly scoped by `vendor_id`.
  - Staff permissions must be verified against the backend's recognized permission allowlist and scoped to permitted branch locations (`vendor_member_branch_scopes`).
- **Session Security**:
  - Sessions store cryptographic refresh-token hashes, expiration timestamps, and revocation flags.

---

## 4. Concurrency, Inventory & Stock Integrity
- **Overselling Prevention**:
  - Concurrency-safe atomic reservations must be used. Simple "read-then-write" balance checking is forbidden for checkouts.
  - Checkout reservations lock stock for a strict 5-minute time-to-live (`expires_at = now() + interval '5 minutes'`).
  - Balance constraints (`on_hand_qty >= reserved_qty` and `on_hand_qty >= 0`) must be enforced at both the database level (CHECK constraints) and transaction level.
- **Audit Ledger**:
  - Every inventory balance change must produce an immutable entry in `inventory_movements`.

---

## 5. Migration & Production Safety Standards
- **Safe Migrations Only**:
  - All database changes must be version-controlled through Prisma migrations.
  - Never execute destructive operations: `prisma migrate reset`, `db push --force-reset`, `DROP TABLE`, or `DROP DATABASE` are completely forbidden on shared/production environments.
  - Migrations must be forward-only and additive. Breaking schema changes require expand-and-contract dual-write phases.
- **Local Testing**:
  - Validate schema changes locally with `prisma validate` and `prisma format`.
  - Integration checks must target verified local disposable development environments only.

---

## 6. Documentation & AI Task Protocol
- Before altering schemas or adding tables:
  1. Consult `docs/database/table-inventory.md` and `docs/database/schema-coverage-matrix.md`.
  2. Adhere to established ADRs in `docs/decisions/`.
  3. If modifying or introducing a table, immediately update the Table Inventory, Schema Coverage Matrix, and Data Dictionary (`docs/database/data-dictionary/part-1.md`).
- Follow the workflow defined in `.agents/skills/one-keep-database-engineering/SKILL.md`.
