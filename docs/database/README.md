# ONE KEEP — Database Documentation Guide

This directory contains the complete, authoritative documentation, architecture blueprints, data dictionaries, and entity-relationship models for the ONE KEEP PostgreSQL database.

---

## 1. Document Index & Navigation

To locate the exact context you need without scanning every document, follow this directory index:

| If you need to know... | Consult this document | Purpose & Content |
|---|---|---|
| **Roadmap & Phasing** | [`docs/database/roadmap.md`](file:///Users/riteshsharma/Coding/onekeep%20local/docs/database/roadmap.md) | High-level 4-part database rollout plan, module dependencies, and readiness gates. |
| **Complete Table Inventory** | [`docs/database/table-inventory.md`](file:///Users/riteshsharma/Coding/onekeep%20local/docs/database/table-inventory.md) | The single authoritative registry of all tables across Parts 1–4, showing module, status, and responsibilities. |
| **Requirements Coverage** | [`docs/database/schema-coverage-matrix.md`](file:///Users/riteshsharma/Coding/onekeep%20local/docs/database/schema-coverage-matrix.md) | Direct traceability matrix mapping confirmed business rules to schema tables, constraints, indexes, and code boundaries. |
| **Assumptions & Open Items** | [`docs/database/assumptions-open-questions.md`](file:///Users/riteshsharma/Coding/onekeep%20local/docs/database/assumptions-open-questions.md) | Log of open tax/operational questions, default assumptions, and deferred capabilities. |
| **Part 1 Data Dictionary** | [`docs/database/data-dictionary/part-1.md`](file:///Users/riteshsharma/Coding/onekeep%20local/docs/database/data-dictionary/part-1.md) | Column-by-column specification for all 38 implemented Part 1 tables with types, nullability, defaults, keys, and indexes. |
| **System-Wide ERD** | [`docs/database/erd/full-domain-overview.mmd`](file:///Users/riteshsharma/Coding/onekeep%20local/docs/database/erd/full-domain-overview.mmd) | High-level Mermaid diagram visualizing major domain relationships across Parts 1 to 4. |
| **Part 1 Detailed ERD** | [`docs/database/erd/part-1-foundation.mmd`](file:///Users/riteshsharma/Coding/onekeep%20local/docs/database/erd/part-1-foundation.mmd) | Detailed Mermaid entity-relationship diagram with primary/foreign keys for Part 1 foundation tables. |
| **Architectural Decisions (ADRs)** | [`docs/decisions/`](file:///Users/riteshsharma/Coding/onekeep%20local/docs/decisions/) | Formal Architecture Decision Records (ADR-001 through ADR-007) explaining trade-offs and rationale. |
| **Prisma Schema** | [`prisma/schema.prisma`](file:///Users/riteshsharma/Coding/onekeep%20local/prisma/schema.prisma) | Executable Prisma schema for Part 1 models with explicit physical column mappings. |
| **Migrations** | [`prisma/migrations/`](file:///Users/riteshsharma/Coding/onekeep%20local/prisma/migrations/) | Version-controlled DDL migrations including custom PostgreSQL extensions, PostGIS, and CHECK constraints. |

---

## 2. Reading Protocol for Future AI Agents & Engineers
1. **Never guess column names or table relationships**: Always refer to `table-inventory.md` and `data-dictionary/part-1.md`.
2. **Never create redundant tables**: If a table is already marked as `planned` in `table-inventory.md`, implement that table when building the relevant phase rather than inventing an alternative.
3. **Respect constraints**: Every business rule in `schema-coverage-matrix.md` has an assigned enforcement tier (Database CHECK constraint, Unique Index, Transaction Isolation, or Domain Service). Do not weaken database-level constraints.
