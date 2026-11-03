# ADR 0017: Categories, Catalogue, Listings, Media Pipeline, Geospatial & AI Search

## Status
Approved

## Context
Following the successful implementation of Part 1 (database foundation, restricted `onekeep_app` role, PostGIS discovery, and RLS), Part 2 (Supabase authentication, multi-device sessions, TOTP MFA, and address privacy), and Part 3 (canonical user profiles, platform RBAC, progressive vendor onboarding, branch scheduling, and statutory compliance), Part 4 establishes the commercial foundation of ONE KEEP:

1. **Taxonomy & Hierarchy**: A flexible, dynamic category tree that structures diverse vertical offerings (Retail, Groceries, Food, Services, Rentals) without arbitrary deep nesting that impairs mobile discovery.
2. **Canonical Catalogue vs. Vendor Listings Separation**: Strict separation between the universal platform catalog (`catalog_products`, `catalog_variants`, `brands`) and vendor offers (`vendor_listings`, `listing_variants`). Vendors sell against canonical items or create independent localized listings.
3. **Pricing Integrity Invariant**: The fundamental Indian consumer protection and legal standard: `sellingPrice <= MRP` (Maximum Retail Price) and `sellingPrice > 0`.
4. **Publication Eligibility Gate**: Unverified vendors, suspended vendors, incomplete listings missing mandatory category attributes, listings without sellable variants, or listings without media photos must be blocked from publishing to the public storefront.
5. **Media Pipeline & Deduplication**: High-resolution image ingestion with exact cryptographic SHA-256 deduplication (preventing duplicate cloud storage costs), dimension confirmation, and automated responsive derivative generation (`THUMBNAIL`, `WEBP`).
6. **Geospatial Proximity Discovery**: Customer location-based branch discovery using PostGIS ellipsoidal geography (`ST_DWithin`, `ST_Distance`), excluding active scheduled closures, and masking street addresses when pickup is disabled.
7. **AI Semantic Natural Language Search**: Parsing natural language consumer queries (e.g. "organic green tea under 500"), extracting numerical price ceilings, identifying category and brand entities, and logging queries for relevance tuning.

---

## Architectural Decisions

### 1. Category Hierarchy & Max Depth 3 Constraint
- **Structure**: Root categories (Depth 1), Subcategories (Depth 2), and Leaf categories (Depth 3).
- **Depth Invariant**: Attempting to create a 4th-level category (`calculatedDepth = parent.depth + 1 > 3`) throws `400 BAD_REQUEST` with error code `VALIDATION_ERROR`.
- **Attribute Inheritance**: Categories define dynamic schema definitions (`category_attribute_definitions`) with data types (`TEXT`, `NUMBER`, `BOOLEAN`, `OPTIONS`), mandatory flags (`isRequired`), and filterable flags (`isFilterEnabled`).
- **Tree API**: `GET /api/v1/categories` builds a clean recursive tree structure in memory with nested `children: []`.

### 2. Canonical Product & Brand Management
- **Canonical Products**: Managed by Core Admin (`catalog_products`). Linked to category and brand, maintaining universal canonical metadata.
- **Product Identifiers**: Barcode standards (`GTIN`, `EAN`, `UPC`, `ISBN`, `BARCODE`) are validated at insertion and linked to either canonical variants or vendor listing variants via `product_identifiers`.
- **Slug Uniqueness**: Brands and canonical products enforce unique URL slugs.

### 3. Vendor Listings & Pricing Invariants
- **Vendor Listings (`vendor_listings`)**: Scoped to `vendor_id`. Created initially in `DRAFT` status.
- **Pricing Invariant**:
  - `sellingPrice <= mrp` is strictly enforced on variant creation and updates.
  - `sellingPrice > 0` is strictly enforced.
  - Violations immediately throw `400 BAD_REQUEST` (`VALIDATION_ERROR`).
- **Dynamic Attribute Values (`listing_attribute_values`)**: Vendor listings capture category-specific attributes (`valueText`, `valueNumber`, `valueBoolean`, `valueJson`) adhering to parent category attribute definitions.

### 4. Publication Eligibility Gate
A listing cannot be published (`listingStatus = 'PUBLISHED'`) unless it passes the multi-rule evaluation gate:
1. **Vendor Active Status**: Vendor must have `status === 'ACTIVE'`. Unverified (`PENDING_VERIFICATION`), draft, or suspended vendors are blocked.
2. **Variant Presence**: Listing must contain at least one active variant (`variants.filter(v => v.isActive).length > 0`).
3. **Pricing Integrity**: All active variants must have `0 < sellingPrice <= mrp`.
4. **Mandatory Category Attributes**: Every category attribute definition with `isRequired === true` must have an associated `listing_attribute_values` record.
5. **Media Asset Presence**: Listing must have at least one media asset (either directly linked via `listing_media` or inherited from canonical product `catalog_product_media`).
Violations return `422 Unprocessable Entity` with an itemized `issues: []` array.

### 5. Media Pipeline & Deduplication
- **Pre-Signed Upload Intent**: Clients request an intent with `filename`, `mimeType`, `fileSizeBytes`, and client-computed `contentSha256`.
- **Exact Cryptographic Deduplication**:
  - If a media asset with identical `contentSha256` exists in `media_assets`, the server returns `uploadRequired: false`, returning the existing `mediaAsset.id` without creating duplicate S3 objects.
  - If new, generates deterministic key: `media/{YYYY-MM-DD}/{contentSha256}.{ext}`.
- **Upload Confirmation**: Client confirms upload with verified dimensions (`width`, `height`) and perceptual hash (`perceptualHash`).
- **Responsive Derivatives**: Persists derivative metadata for `THUMBNAIL` (200x200 WebP) and `WEBP` (optimized responsive image) in `media_derivatives`.
- **BigInt Serialization**: BigInt byte counters are serialized safely to numbers in API responses.

### 6. Geospatial Proximity Discovery
- **PostGIS Distance**: Evaluated using PostGIS `ST_DWithin` and `ST_Distance` on WGS 84 ellipsoidal geography (`b.location_geog`).
- **Exclusion of Closed Branches**: Excludes branches with `is_temporarily_closed = true` or matching an active interval in `branch_temporary_closures`.
- **Address Privacy Masking**: When a branch has `is_pickup_enabled = false` (e.g. cloud kitchen or fulfillment hub), street address lines (`address_line1`, `address_line2`) are masked to `null` and GPS coordinates are rounded to 2 decimal places in public discovery responses.

### 7. Semantic Vector Search & Hybrid Retrieval
- **pgvector Extension & `content_embeddings` Table (#110)**:
  - PostgreSQL extension `vector` (v0.8.2) enabled on remote Supabase PostgreSQL.
  - Forward-only migration `20261102060000_part4_pgvector_content_embeddings` creates table `content_embeddings` (Table #110, reconciling Table #109 `platform_districts`) storing 1536-dimensional embeddings (`vector(1536)`).
  - HNSW index created on `embedding vector_cosine_ops` (`m = 16`, `ef_construction = 64`) for fast nearest-neighbor retrieval.
  - Dedicated RLS policies established for restricted `onekeep_app` role.
- **Production Embedding Configuration & Strict Provider Segregation**:
  - `src/infrastructure/ai/embedding-provider.js` handles embedding generation.
  - Supports live OpenAI (`text-embedding-3-small`, dimensions: 1536) and Google Gemini (`text-embedding-004`, outputDimensionality: 1536) providers.
  - Symmetric 1536-dimensional vector space guarantees query-document embedding compatibility.
  - **No Deterministic Vectors in Production**: When `NODE_ENV === 'production'`, generating deterministic mock embeddings is strictly prohibited and throws an error if attempted.
  - **Safe Fallback**: If the live provider is unreachable in production, an operational error is raised, and `AiSearchService` safely catches it to fall back to structured SQL keyword/entity discovery without crashing or corrupting the vector database.
  - Computes `contentSha256` for deterministic staleness detection.
- **Hybrid Retrieval**:
  - `src/repositories/VectorSearchRepository.js` executes unified hybrid search combining semantic similarity (`1 - (embedding <=> query::vector)`), PostGIS ellipsoidal distance (`ST_DWithin`, `ST_Distance`), and structured price/category SQL filters with configurable scoring weights.

### 8. Category Governance & Audit Logging
- **Taxonomy Administration**: Core Admin creates, edits, soft-disables, and merges categories.
- **Deletion In-Use Protection**: Hard deletion is strictly blocked (`409 CONFLICT`) if the category has child categories, catalog products, or vendor listings.
- **Soft-Disable & Merging**: Disabling hides category from new listing creation while preserving existing listings. Merging re-links products, listings, and child categories to the target category before soft-disabling the source.
- **District Proposals & Vendor Requests**: District Admins can propose regional categories (`POST /api/v1/categories/proposals`), and vendors can request missing categories (`POST /api/v1/categories/requests`).
- **Audit Logging**: All governance actions emit immutable events to `security_audit_logs`.

### 9. Listing Lifecycle & Multi-Branch Architecture
- **Draft & Autosave**: `saveDraftListing` allows saving partial, incomplete listings without triggering publication gate validation.
- **Multi-Branch Association**: `associateListingBranches` verifies branch ownership and initializes `inventory_balances` for all variants across specified branches.
- **Branch-Specific Pricing**: `setBranchPricing` configures branch-level price overrides within variant attributes while enforcing `sellingPrice <= MRP` and `sellingPrice > 0`.
- **Material Edit Versioning**: Changes to category or title on published listings trigger re-review (`PENDING_APPROVAL`) and audit logs.
- **Pause & Resume**: Pausing a listing hides it from storefront discovery while strictly preserving existing active customer orders and stock reservations (`preservedCommitments: true`).
- **Soft Archive & Reactivation**: Archiving marks `listingStatus = 'ARCHIVED'`. Reactivation runs the pre-publication validation gate.

### 10. Media Security Pipeline
- **Tenant Authorization**: Private media (KYC, compliance evidence) is strictly isolated; cross-vendor access returns `403 FORBIDDEN`.
- **Deduplication Without Cross-Tenant Leakage**: Private documents are NEVER deduplicated across different vendors. Only public assets or same-vendor assets are deduplicated.
- **Signed URLs**: Generates PutObject pre-signed URLs (900s expiry) for uploads and GetObject pre-signed URLs (300s expiry) for private asset access.
- **Magic-Byte Signature Validation**: Inspects buffer magic bytes (JPEG, PNG, WebP, GIF, PDF) rather than trusting client-declared MIME headers.
- **Size & Dimension Limits**: Max 10MB for images, max 25MB for documents, 100x100 min to 8000x8000 max dimensions.
- **Privacy Hardening**: EXIF GPS metadata is automatically stripped from JPEG buffers.
- **Orphan Cleanup**: `cleanupExpiredUploadIntents` purges unconfirmed pending intents older than TTL.

### 11. Authoritative Compliance Gate in Publication
- Listing publication gate authoritatively invokes `evaluateVendorCompliance({ vendorId, prismaClient })` from Part 3.
- Blocks publication if vendor is not ACTIVE, is SUSPENDED, or has expired compliance documents.
- Evaluates category statutory requirements (e.g. verified, unexpired FSSAI for food/grocery; Drug License for pharmacy).
- Eliminates stale boolean bypasses (`isVerified = true` alone does not bypass compliance rules).

### 12. Product Identifier Check-Digit Validation
- Validates GS1 Modulo 10 check digit for GTIN-8, GTIN-12 (UPC-A), GTIN-13 (EAN-13), and GTIN-14.
- Validates Modulo 11 check digit for ISBN-10 (including 'X') and GS1 Modulo 10 for ISBN-13.
- Explicitly distinguishes generic internal store `BARCODE` from globally registered GS1 formats.

### 13. AI Embedding Provider Migration & Strict Space Isolation
- **Gemini Migration & Request Formatting**: Following Google's January 14, 2026 shutdown of `text-embedding-004`, ONE KEEP migrated Google embedding support to `gemini-embedding-2` with mandatory `output_dimensionality: 1536`. Implements Google's official asymmetric retrieval formatting (`task: search result | query: ${text}` for queries vs `title: ${title} | text: ${text}` for documents) without sending unsupported root `task_type` parameters.
- **Token Estimation & Devanagari Script Support**: Enforces safe 7,000 token ceiling (< 8,192 limit) using script-aware token estimation (Devanagari characters weighted at 1 token per 1.2 characters to prevent BPE token inflation) and binary-search word boundary truncation.
- **Retired Model Rejection**: Explicitly rejects deprecated models (`text-embedding-004`, `embedding-001`) at provider instantiation.
- **Strict Space Segregation**: Vectors from different providers (e.g. `OPENAI` vs `GEMINI`) or different models cannot be compared. Database schema adds `provider VARCHAR(50)` and `dimension INTEGER` to `content_embeddings`, enforcing unique constraint on `(entity_type, entity_id, provider, model_name)`.
- **Query & Storage Filtering**: Vector repository queries (`findSimilar`, `hybridSearch`) strictly filter by active provider, model name, and dimension.
- **Migration & Re-Embedding Path**: `reembedEntities` generates new embeddings under the target space without mutating existing embeddings. `purgeOldEmbeddingSpace` verifies 100% target coverage (`targetCount + excludedCount >= eligibleCount`, `pendingCount === 0`, `failedCount === 0`) before purging deprecated spaces.
- **Zero Synthetic Vectors in Production**: Prohibits mock vectors and requires live API keys when `NODE_ENV === 'production'`.
- **Credential Protection**: Redacts sensitive API keys (`sk-...`, `AIza...`) in error logs and diagnostics.

### 14. Hybrid Retrieval Architecture, Reciprocal Rank Fusion & Backend Security Hardening
- **Multi-Layered Retrieval**:
  - **Layer A (Exact Identifiers)**: Matches Barcode, GTIN-8/12/13/14, UPC, EAN, ISBN-10/13, and exact product titles via indexed B-tree lookups on `product_identifiers` and `vendor_listings.title`.
  - **Layer B (Lexical FTS & Trigram)**: Combines PostgreSQL Full-Text Search (`tsvector` over title and description with GIN index) and Trigram similarity (`pg_trgm` GIN index `gin_trgm_ops` on `title`). Seamlessly maps Hindi and Hinglish synonyms/transliterations (e.g. *chawal* -> rice, *doodh* -> milk, *atta* -> flour, *tel* -> oil) and typo tolerance.
  - **Layer C (Semantic Vector)**: Performs cosine distance retrieval (`<=>`) on 1536-dimensional embeddings (`gemini-embedding-2` or `text-embedding-3-small`) indexed with HNSW. Text normalization chunks catalogue descriptions to a token-aware 7,000 token ceiling at word boundaries.
  - **Layer D (Geospatial Discovery & Masking)**: PostGIS `ST_DWithin` branch proximity search, filtering by operating hours and active status, and applying postal privacy masks to customer GPS coordinates.
  - **Layer E (Reciprocal Rank Fusion - RRF with Exact Match Priority)**: Blends ranks using:
    $$Score(d) = \sum_{m} \frac{w_m}{k + \text{rank}_m(d)} + \text{exactBonus}$$
    where $k = 60$, $w_{exact} = 1.0$, $w_{lexical} = 0.6$, $w_{semantic} = 0.6$, and $\text{exactBonus} = 10.0$ for exact SKU/barcode matches. The final rank comparator prioritizes `isExactMatch: true` above all candidates, mathematically and algorithmically guaranteeing exact identifier matches cannot be demoted below lexical or semantic candidates.
- **Generative Query Understanding**:
  - Employs Google's latest `gemini-3.5-flash-lite` (primary) with `gemini-3.8-flash` (fallback) for ultra-low latency structured natural language query extraction (Hindi, English, Hinglish).
  - Validates output using strict Zod schemas against the authoritative category taxonomy.
  - Implements a deterministic fast-path for price ceilings (e.g. "under 500", "500 ke andar", "1000 se kam") and barcode patterns, bypassing LLM overhead for 90%+ of transactional queries.
- **Backend Security Middleware Hardening**:
  - **Zod Request Validation & Parameter Pollution Rejection**: Validates all query parameters and body schemas. Duplicate scalar query parameters (e.g. `?q=tea&q=coffee` or `?limit=10&limit=20`) are strictly rejected with HTTP 400 `VALIDATION_ERROR`, eliminating HTTP parameter pollution vectors.
  - **Helmet Security Headers**: Enforces `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `HSTS`.
  - **CORS Hardening**: Strict origin allowlist with support for native mobile apps (null/omitted `Origin` headers allowed; unauthorized browser origins blocked with 403).
  - **Rate Limiting**: Multi-tier rate limiting with `X-RateLimit-*` and `Retry-After` headers: general API limiter (300 req / 15 min), dedicated search limiter (60 req / min), and strict auth limiter (10 req / 15 min).
  - **Error Confidentiality**: Internal error details and stack traces are suppressed in production; sensitive credentials (OpenAI `sk-...`, Gemini `AIza...`) are automatically redacted in diagnostics and logs.

---

## Verification & Testing Evidence

1. **Part 4 Test Suite (`tests/part4-catalog-listings-search.test.js`)**:
   - 80 tests across 16 suites covering categories, depth limits, brands, canonical variants, check-digit validation, pricing invariants, publication gates, media security, PostGIS discovery, semantic vector search, category governance, listing lifecycle, production embedding configuration, retired model rejection, space isolation, re-embedding/purge safety, and Express APIs.
   - **Result**: `80 tests PASS, 0 FAIL, 0 SKIPPED`.
2. **Embedding Provider Live & Isolation Suite (`tests/embedding-provider-live.test.js`)**:
   - 12 tests validating live Gemini/OpenAI 1536-dim vectors (or clean `CREDENTIALS_UNAVAILABLE` skip), space incompatibility rejection, retired model rejection, production synthetic vector prohibition, key redaction, long content chunking, Hindi/Hinglish token ceiling bounding, Google retrieval query/document formatting, idempotent re-embedding, and safe purge verification with complete coverage enforcement.
   - **Result**: `10 tests PASS, 0 FAIL, 2 SKIPPED`.
3. **Backend Security Middleware Hardening Suite (`tests/security-middleware.test.js`)**:
   - 12 tests validating Zod parameter bounds, latitude/longitude bounds, autocomplete prefix validation, Helmet headers (CSP, Frameguard, nosniff, Referrer-Policy), CORS allowlist and mobile clients, Rate limiting (429 with Retry-After), HTTP 400 rejection of duplicate scalar query parameters, malformed JSON body handling (400), production stack trace suppression, and API key redaction.
   - **Result**: `12 tests PASS, 0 FAIL, 0 SKIPPED`.
4. **Search Evaluation & Benchmark Suite (`tests/search-evaluation.test.js`)**:
   - 3 tests benchmarked against a curated corpus and 205 realistic queries across 8 distinct query classes, with component latency tracking and deterministic exact identifier priority:
     - Exact Identifiers & SKUs (25 queries): Hybrid Recall@10 = 100.0%, 100% Rank 0 exact priority
     - Exact Titles & Brands (30 queries): Hybrid Recall@10 = 100.0%
     - Common Typos & Phonetic Misspellings (30 queries): Hybrid Recall@10 = 91.7%
     - Hindi / Hinglish Transliterations (30 queries): Hybrid Recall@10 = 100.0%
     - Price Ceilings & Intent (30 queries): Hybrid Recall@10 = 100.0%
     - Semantic & Conceptual Queries (30 queries): Hybrid Recall@10 = 91.1%
     - Ambiguous Queries (20 queries): Hybrid Recall@10 = 100.0%
     - Zero-Result Out-of-Catalog (10 queries): Isolated with 0.0% false positives
   - **Overall Quality Metrics**:
     - **Exact + Lexical**: Recall@10 = 96.50%, nDCG@10 = 93.92%
     - **Semantic Vector**: Recall@10 = 86.84%, nDCG@10 = 85.49%
     - **Hybrid Retrieval**: Recall@10 = **97.35%**, nDCG@10 = **95.29%**
   - **In-Process Micro-Benchmark Component Latency (Local CPU/Memory Execution)**:
     - Query Understanding (Regex): p50 = 0.003 ms, p95 = 0.005 ms
     - Exact + Lexical Retrieval: p50 = 0.033 ms, p95 = 0.043 ms
     - Semantic Vector Scoring: p50 = 0.111 ms, p95 = 0.124 ms
     - RRF Fusion & Exact Sort: p50 = 0.006 ms, p95 = 0.013 ms
     - Total In-Process Local Pipeline: p50 = 0.155 ms, p95 = 0.187 ms
   - **Remote Production Architectural Latency Projections (Target SLAs)**:
     - Fast Path (Exact/Cached): p50 = 15.0 ms, p95 = 35.0 ms
     - Standard Hybrid (Embedding + pgvector + RRF): p50 = 125.0 ms, p95 = 245.0 ms
     - Deep Generative (Gemini 3.5 + Embedding + pgvector): p50 = 295.0 ms, p95 = 490.0 ms
   - **Result**: `3 tests PASS, 0 FAIL, 0 SKIPPED`.
5. **Full Monolith Regression**:
   - `npm test` (Foundation & Domain Commerce): `112 PASS`.
   - `tests/part2-auth-sessions.test.js` (Auth, Sessions & MFA): `39 PASS`.
   - `tests/part3-users-rbac-vendors.test.js` (Users, RBAC, Vendors & Compliance): `42 PASS`.
   - `tests/part4-catalog-listings-search.test.js` (Categories, Catalogue, Listings, Media & AI Search): `80 PASS`.
   - `tests/embedding-provider-live.test.js` (Embedding Provider Verification): `10 PASS, 2 SKIPPED`.
   - `tests/security-middleware.test.js` (Security Middleware Hardening): `12 PASS`.
   - `tests/search-evaluation.test.js` (Search Evaluation Benchmark): `3 PASS`.
   - `tests/supabase-real-integration.test.js` (Remote PostgreSQL Integrity): `30 PASS`.
   - `tests/runtime-security-rls.test.js` (Live PostgreSQL RLS Isolation): `29 PASS`.
   - `tests/supabase-provider-verification.test.js` (Provider Segregation): `1 PASS, 5 SKIPPED`.
   - **Combined Monolith Total**: **358 tests PASS, 0 FAIL, 7 SKIPPED**.

