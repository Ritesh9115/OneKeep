-- =========================================================================
-- ONE KEEP Migration: Part 4 Semantic Vector Search & Content Embeddings
-- =========================================================================

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.content_embeddings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type VARCHAR(50) NOT NULL,
    entity_id UUID NOT NULL,
    content_text TEXT NOT NULL,
    content_sha256 VARCHAR(64) NOT NULL,
    model_name VARCHAR(100) NOT NULL,
    model_version VARCHAR(50) NOT NULL DEFAULT 'v1',
    embedding vector(1536),
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_content_embeddings_entity_model UNIQUE (entity_type, entity_id, model_name)
);

CREATE INDEX IF NOT EXISTS idx_content_embeddings_entity 
    ON public.content_embeddings (entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_content_embeddings_vector 
    ON public.content_embeddings USING hnsw (embedding vector_cosine_ops);

-- Grant permissions to restricted application runtime role
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.content_embeddings TO onekeep_app;

-- Enable Row Level Security
ALTER TABLE public.content_embeddings ENABLE ROW LEVEL SECURITY;

-- 1. Public Read Policy: Allow reading embeddings of active canonical products and published listings
CREATE POLICY ce_select_public ON public.content_embeddings
    FOR SELECT TO onekeep_app
    USING (
      (entity_type = 'CATALOG_PRODUCT' AND EXISTS (
        SELECT 1 FROM public.catalog_products cp WHERE cp.id = entity_id AND cp.is_active = true
      ))
      OR
      (entity_type = 'VENDOR_LISTING' AND EXISTS (
        SELECT 1 FROM public.vendor_listings vl WHERE vl.id = entity_id AND vl.listing_status = 'PUBLISHED'
      ))
      OR
      current_app_user_role() = 'CORE_ADMIN'
    );

-- 2. Modify Policy: Restricted to Core Admin and System Background Processes
CREATE POLICY ce_modify_admin ON public.content_embeddings
    FOR ALL TO onekeep_app
    USING (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM'))
    WITH CHECK (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM'));

