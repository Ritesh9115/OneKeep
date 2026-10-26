# ADR 0001: Database Naming, Conventions, and Identity Strategy

## Status
Accepted

## Context
ONE KEEP requires a scalable, maintainable relational database architecture on PostgreSQL via Prisma ORM. A consistent physical and logical naming strategy, primary key generation scheme, and data type convention must be established across the entire platform.

## Decision
1. **Physical vs Logical Naming**:
   - Physical PostgreSQL table and column names must strictly follow lowercase `snake_case` (e.g. `catalog_products`, `on_hand_qty`).
   - Prisma models will use `PascalCase` mapped via `@@map("table_name")`.
   - Prisma fields will use `camelCase` mapped via `@map("column_name")`.
2. **Primary Key Strategy**:
   - All primary keys use UUIDs (`UUID`).
   - Standard generation uses PostgreSQL's native `gen_random_uuid()` (or application-level UUIDv7 for high-throughput time-ordered b-tree locality).
   - Auto-incrementing integers (`SERIAL` / `BIGSERIAL`) are rejected to prevent ID enumeration vulnerabilities and cross-tenant enumeration attacks.
3. **Monetary & Numerical Precision**:
   - Monetary values (prices, fees, taxes) strictly use PostgreSQL `numeric(12, 2)` (Prisma `Decimal(12, 2)`). Floating point types (`Float`, `Double`) are prohibited.
   - Physical inventory quantities use PostgreSQL `numeric(12, 3)` (Prisma `Decimal(12, 3)`) to provide native support for fractional weights (kg, g, L) as well as discrete units.
4. **Timestamps**:
   - All temporal columns use timezone-aware timestamps: `TIMESTAMPTZ` (Prisma `DateTime @db.Timestamptz(6)`).

## Alternatives Considered
- *Integer auto-increment (`BIGINT`)*: Fast b-tree indexing, but exposes sequential business volume and allows predictable enumeration attacks.
- *CUID2 / NanoID*: Application-only strings requiring `VARCHAR(30)` columns, consuming more index space than native 16-byte `UUID` types.

## Consequences
- **Positive**: Cryptographically secure identifiers, no cross-tenant ID leakage, zero float rounding errors in financial and inventory accounting, seamless interoperability across Node.js and PostgreSQL.
- **Negative**: UUID b-trees occupy more disk space than 64-bit integers; mitigated by SSD storage and index page clustering.
