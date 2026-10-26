---
name: one-keep-database-engineering
description: Design, implement, review, test, and maintain the ONE KEEP PostgreSQL and Prisma database, including schema changes, migrations, geospatial queries, data integrity, and synchronized engineering documentation across all four roadmap parts.
---

# ONE KEEP Database Engineering Skill

## 1. Mission

Maintain one coherent, production-oriented database for ONE KEEP, a local-commerce platform supporting products, restaurants, services, rentals, vendor branches, inventory, bookings, payments, delivery, finance, community, AI, and support.

Optimize for data integrity, security, understandable design, maintainability, safe evolution, and reasonable development/AI cost. Avoid both missing business requirements and unnecessary abstractions.

Technology decisions:
- Backend: Node.js, Express, JavaScript.
- Frontend: React.
- Database: PostgreSQL, planned for AWS RDS.
- ORM: Prisma.
- Architecture: modular monolith.
- Web and mobile clients use the same backend API and business rules.
- Geolocation and nearby discovery are core requirements.
- Database access must remain isolated from controllers and business workflows.

Do not change the agreed stack or architectural decisions without documenting the reason and requesting approval when the change is material.

## 2. When to activate

Use this skill when:
- Adding, changing, or reviewing Prisma models or PostgreSQL schema.
- Creating or reviewing database migrations, indexes, constraints, seed data, or triggers.
- Implementing database repositories or parameterized SQL, including PostGIS queries.
- Working on any database roadmap part.
- Updating ERDs, table inventories, data dictionaries, coverage matrices, or database ADRs.
- Investigating data integrity, concurrency, migration, or database performance issues.

## 3. Mandatory pre-flight workflow

Before changing files:

1. Read the root `AGENTS.md`.
2. Read `docs/database/README.md` and `docs/database/roadmap.md`.
3. Read `docs/database/table-inventory.md` and `docs/database/schema-coverage-matrix.md`.
4. Read `docs/database/assumptions-open-questions.md` and relevant ADRs.
5. Inspect the existing Prisma schema, relevant migrations, and only the files necessary for the current task.
6. Confirm the current task's roadmap part and identify existing dependencies.
7. Inspect the installed Prisma version, package manager, scripts, and available validation commands.
8. Identify the database target before running commands. Never assume that an environment is disposable or local.

Do not rescan unrelated modules without a reason. Search for existing models, repository methods, naming conventions, and reusable utilities before creating new ones.

If documentation conflicts with the implemented code, report the discrepancy, inspect relevant evidence, and reconcile the documentation deliberately. Do not silently assume that either source is always correct.

## 4. Four-part roadmap

Maintain one evolving database, not four separate schemas.

- Part 1: identity, authentication, permissions, vendors, branches, geolocation, categories, catalogue, media, inventory, reservations, transfers, and imports.
- Part 2: carts, checkout, orders, payment events, refunds, returns, delivery, invoices, commission, ledger, settlements, and payouts.
- Part 3: restaurant workflows, service bookings, rental assets and deposits, subscriptions, verified leads, and advertising.
- Part 4: social features, messaging, reviews, group shopping, AI history, support, notifications, moderation, audit, and trending.

The complete roadmap must remain visible in the table inventory. Only the current part receives detailed implementation unless the task explicitly authorizes more.

For every future table, mark its status as planned or tentative. Do not represent planned tables as implemented, invent unnecessary columns prematurely, or create duplicate models when later parts are added.

## 5. Schema modeling standards

### Naming
- PostgreSQL physical tables and columns use consistent `snake_case`.
- Prisma models use `PascalCase`.
- Prisma fields use `camelCase`.
- Use `@@map` and `@map` where required by the chosen physical naming convention.
- Follow the repository's established naming style unless an approved ADR changes it.

### Keys and relationships
- Use UUID primary keys unless a documented use case justifies another strategy.
- Define foreign keys and explicit delete/update behavior.
- Prefer `RESTRICT` or `NO ACTION` for important historical, financial, and inventory records where deletion could damage integrity.
- Use `CASCADE` only for genuinely owned child data whose lifecycle should follow its parent.
- Add appropriate indexes for foreign keys and important query patterns.
- Use unique constraints for real business invariants, including carefully scoped vendor, branch, SKU, and identifier uniqueness.
- Avoid unvalidated polymorphic references where real foreign keys or a clear alternative can be used.

### Types and precision
- Monetary values use PostgreSQL numeric/decimal types, never floating-point types. Choose precision and scale based on expected values and documented currency requirements.
- Quantities use integer types for indivisible units and decimal/numeric types for fractional units such as weight or volume. Define unit-of-measure semantics explicitly.
- Use timezone-aware timestamps for events and business times where appropriate.
- Define currency explicitly for persisted monetary values or snapshots.
- Use enums for genuinely stable state sets and reference tables for values that need database-managed administration.
- Do not add `created_at`, `updated_at`, or soft-delete fields mechanically to every table. Choose fields according to lifecycle and audit requirements.

### Separation of concepts
- Canonical catalogue products, vendor listings, sellable variants, branch inventory, and media assets are separate concepts.
- Customer identity, vendor membership, vendor profile, branch, and platform administration are separate concepts.
- Saved addresses, branch locations, coverage areas, and temporary GPS query coordinates are separate concepts.
- Do not place every business vertical into one giant table full of unrelated nullable columns.
- Use JSONB only for genuinely dynamic attributes or external payloads, with validation and indexing decisions documented.

## 6. Geolocation and PostGIS

Nearby discovery is a core product requirement. Evaluate and document the appropriate PostgreSQL spatial design, targeting PostGIS where supported by the deployment environment.

Before implementation:
1. Verify PostgreSQL/PostGIS availability for the intended AWS RDS configuration.
2. Verify the installed Prisma version's support and limitations for spatial field types.
3. Decide how spatial values are represented in the Prisma schema and migrations.
4. Isolate spatial queries and writes behind a dedicated repository/adapter.
5. Use parameterized SQL for raw spatial operations.
6. Add appropriate GiST or other spatial indexes and validate the intended query patterns.

Do not automatically store latitude, longitude, and a spatial point as three independently writable sources of truth. If numeric coordinates are duplicated for ORM compatibility or API needs, document why and enforce a single write path plus reliable synchronization.

Document SRID, coordinate order, units, nullability, invalid-coordinate handling, distance semantics, and fallback behavior. Distinguish straight-line distance from road travel distance.

Never spread raw PostGIS SQL across controllers or unrelated business modules.

## 7. Data integrity and business rules

For every important rule, identify where it is enforced:
- Database constraint or foreign key.
- Unique/index constraint.
- Atomic SQL statement or transaction.
- Application/domain validation.
- Scheduled job or external-provider reconciliation.
- Operational/manual review process.

Critical areas include:
- Vendor and branch authorization boundaries.
- Category hierarchy limited to three levels.
- Listing publication requirements.
- Shared online/offline inventory.
- Inventory movements and reservations.
- Concurrent stock updates and prevention of overselling.
- Payment and webhook idempotency.
- Partial fulfilment, refunds, returns, and commission adjustments.
- Rental booking conflicts, deposits, and disputes.
- Immutable or auditable financial and inventory history.

Do not rely on a simple read-then-write sequence for concurrency-sensitive operations.

Do not assume a database CHECK constraint can enforce a rule that depends on other rows, multiple tables, or changing external state. Choose an appropriate transaction, unique/exclusion constraint, trigger, or application-level state transition and document the trade-off.

Do not use mutable balance fields as the sole source of truth for financial ledgers. Corrections to historical records should use approved reversal/compensation workflows where appropriate.

## 8. Security and privacy

- Never store plaintext passwords, OTPs, or refresh/session tokens when a secure hash or equivalent protection is appropriate.
- Define expiry, attempt limits, purpose, and consumption rules for OTP challenges.
- Protect sensitive personal information and document access, retention, and deletion expectations.
- Enforce recognized permission keys and authorization in the backend, even when role assignments are database-managed.
- Scope vendor staff access to permitted vendors and branches.
- Never assume that frontend restrictions provide security.
- Do not expose secrets, connection strings, OTPs, tokens, or sensitive customer data in logs or generated documentation.
- Do not seed real customer, payment, or vendor personal data.

## 9. Migration safety

1. Inspect the existing schema and migration history before changing anything.
2. Use versioned Prisma migrations and reviewed custom SQL when needed.
3. Never silently rewrite an already-applied migration.
4. Prefer additive and backward-compatible migrations when existing deployments may be using the current schema.
5. Assess locks, data backfills, indexes, constraints, deployment order, and rollback/forward-recovery strategy.
6. Validate the migration against a local disposable database or approved test environment.
7. Never connect to, reset, drop, or seed production AWS RDS as part of an ordinary development task.

Do not assume that `prisma migrate dev` is safe merely because the command is familiar. Verify its target and expected behavior before running it. Avoid destructive reset commands and force-reset operations.

Use the installed Prisma version's documented workflow. A typical validation sequence may include:

```bash
npx prisma format
npx prisma validate
```

Use `migrate dev --create-only` when appropriate to generate a migration for review. Apply it only after confirming the target is a local/test database and the migration is safe. Do not run database commands when the target cannot be verified.

If the environment lacks a database or required extension, state exactly which checks were possible and which remain unverified.

## 10. Documentation is part of the implementation

Update only the relevant files, but never leave authoritative documentation knowingly stale.

- `docs/database/table-inventory.md`: table ownership, status, purpose, dependencies.
- `docs/database/schema-coverage-matrix.md`: requirement-to-schema/enforcement/test mapping.
- `docs/database/data-dictionary/part-N.md`: complete column-level documentation for implemented tables in the current part.
- `docs/database/erd/`: current diagrams matching the schema.
- `docs/database/assumptions-open-questions.md`: unresolved decisions and their impact.
- `docs/architecture/module-map.md`: module boundaries and dependencies where affected.
- `docs/product/business-rules.md`: confirmed rules and meaningful changes.
- `docs/decisions/`: ADRs for material design choices.

The documentation must distinguish confirmed, tentative, deferred, and unresolved decisions.

Do not create redundant documents that conflict with the existing source of truth. If a required file is missing, create it at the documented path and update the index.

## 11. Required review passes

Before completing a schema or migration task, perform three explicit reviews.

### Pass A — Completeness
- Does each in-scope business requirement map to the schema, a documented enforcement rule, or an explicit deferral?
- Are the required entities, relationships, columns, states, and lifecycle history present?
- Are planned tables clearly distinguished from implemented tables?

### Pass B — Integrity and security
- Can duplicates, invalid foreign keys, cross-vendor access, negative stock, inconsistent reservations, invalid transitions, or accidental data loss occur?
- Are concurrency-sensitive workflows safe?
- Are sensitive values appropriately protected?
- Are deletion, retention, audit, and compensation rules documented?

### Pass C — Operations and evolution
- Are indexes justified by expected queries?
- Are migrations safe for the intended environment?
- Are PostGIS and custom SQL dependencies documented?
- Will later roadmap parts integrate with the existing models without duplicate sources of truth?
- Are the documentation, coverage matrix, and ERDs synchronized?

Fix genuine defects before reporting completion. Summarize the findings and corrections; do not provide hidden chain-of-thought.

## 12. Definition of done

Do not declare a database task complete until:

- Schema and migration files are reviewed.
- Applicable Prisma format and validation checks have been run.
- Applicable local/test database migration checks have been run when available.
- The three review passes have been completed.
- Relevant documentation and coverage records are updated.
- All changed files are listed.
- Actual validation results are reported truthfully.
- Remaining risks, assumptions, deferred requirements, and the next step are explicit.

If validation cannot run, state why and mark the work as unverified rather than claiming success.

## 13. Final response format

Report:
1. Summary of what changed.
2. Tables and relationships added/modified.
3. Important constraints, indexes, and business-rule enforcement.
4. Files created/modified.
5. Commands/tests actually run and their results.
6. Migration and deployment risks.
7. Documentation updated.
8. Unresolved questions and deferred work.
9. Recommended next step.

Keep the response concise but complete. Do not claim that an entire roadmap part is finished when only its documentation or table inventory has been created.