# ADR 0005: Media Asset Pipeline, Content Hashing, and Deduplication

## Status
Accepted

## Context
In a local commerce platform, thousands of vendors upload identical product photos (e.g. manufacturer packaging for FMCG items). Storing multiple identical binaries in AWS S3 and generating redundant derivatives wastes storage cost, increases CDN cache misses, and bloats backup sizes. Conversely, automatically merging visually similar images without vendor consent risks displaying incorrect product details.

## Decision
1. **Object Storage Decoupling**:
   - PostgreSQL never stores binary blobs. It stores S3 bucket names, S3 keys, MIME types, file sizes, dimensions, and cryptographic hashes in `media_assets`.
2. **Exact Duplicate Deduplication via SHA-256**:
   - During upload, the server calculates the SHA-256 checksum (`content_sha256`) of the file buffer.
   - If an existing record in `media_assets` matches `content_sha256`, the file upload to S3 is skipped, and the existing `media_assets.id` is linked to the requesting vendor's listing (`listing_media`) or catalog product (`catalog_product_media`).
3. **Perceptual Hashing for Similarity Flagging (No Auto-Merge)**:
   - For image files, a perceptual hash (`perceptual_hash` using dHash or pHash) is computed and stored.
   - When a newly uploaded image is perceptually similar to an existing verified image, the system flags it for administrative/vendor review.
   - Visually similar images MUST NEVER be merged automatically without human confirmation.
4. **Provenance Separation**:
   - Canonical catalog images (`catalog_product_media`) and vendor-specific photos (`listing_media`) are tracked in separate relational join tables, preserving clear provenance.

## Alternatives Considered
- *Vendor-isolated S3 directories without deduplication*: Simple, but multiplies storage costs 20x–50x for popular packaged goods.
- *Automatic AI visual merging*: High risk of false positives (e.g. confusing 200ml vs 500ml packaging variants of the same brand).

## Consequences
- **Positive**: Drastically reduced AWS S3 storage and CloudFront bandwidth costs, clean audit trail of who uploaded what, zero risk of accidental photo merging.
- **Negative**: Requires computing SHA-256 on every upload stream; negligible CPU impact given standard image sizes.
