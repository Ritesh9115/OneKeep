# ADR 0002: Geospatial PostGIS and Prisma Strategy

## Status
Accepted

## Context
Nearby discovery, distance filtering, and service radius verification are foundational capabilities of ONE KEEP. PostgreSQL with PostGIS provides spatial capabilities. However, Prisma ORM has known limitations with native spatial types (often labeling them `Unsupported("geography")`), which can complicate Prisma Client code generation and standard CRUD operations.

## Decision
1. **Spatial Representation Standard**:
   - Geolocation is standardized on WGS 84 (EPSG:4326).
   - In PostgreSQL, coordinates are represented as PostGIS `geography(Point, 4326)`.
   - PostGIS functions strictly follow `(longitude, latitude)` coordinate order: `ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography`.
2. **Dual-Column Architecture**:
   - In `vendor_branches` and `user_addresses`, standard numeric `latitude` and `longitude` columns are maintained as `DECIMAL(10, 7)`.
   - The PostgreSQL migration creates the PostGIS column `location_geog geography(Point, 4326)`.
   - An automatic PostgreSQL trigger `trg_sync_vendor_branch_location_geog` automatically synchronizes `location_geog` whenever `latitude` or `longitude` is inserted or updated.
   - A GiST index (`USING GIST (location_geog)`) is created directly in PostgreSQL for spatial acceleration.
3. **Repository Encapsulation**:
   - Standard CRUD operations (reading branch details, editing operating hours) use Prisma Client without encountering type incompatibilities.
   - Spatial searches (e.g. "Find all branches within 10km of user point (lat, lon)") are strictly encapsulated inside `SpatialRepository` using parameterized raw SQL queries (`prisma.$queryRaw` with `ST_DWithin` and `ST_Distance`).
   - Raw spatial SQL is strictly prohibited from spreading into controllers or domain handlers.

## Alternatives Considered
- *Haversine formula in pure SQL*: Avoids PostGIS extension, but cannot utilize GiST spatial bounding box tree indexes, resulting in slow table scans as the branch catalog grows to tens of thousands of locations.
- *Pure Prisma `Unsupported("geography")`*: Causes Prisma client code generation friction, requiring complex raw SQL casting on every basic fetch and mutation.

## Consequences
- **Positive**: Blazing fast sub-10ms spatial searches via GiST indexing, 100% type-safe Prisma CRUD for standard fields, seamless developer experience without ORM conflicts.
- **Negative**: Requires maintaining a trigger and dual representation in PostgreSQL migration DDL.
