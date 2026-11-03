-- =========================================================================
-- Migration: 20261102070000_part4_embedding_space_consistency
-- Adds provider and dimension columns to content_embeddings
-- Enforces provider-isolated embedding spaces and index filtering
-- =========================================================================

-- 1. Add provider and dimension columns with production defaults
ALTER TABLE public.content_embeddings 
  ADD COLUMN IF NOT EXISTS provider VARCHAR(50) NOT NULL DEFAULT 'OPENAI',
  ADD COLUMN IF NOT EXISTS dimension INTEGER NOT NULL DEFAULT 1536;

-- 2. Update unique constraint to encompass provider and model
ALTER TABLE public.content_embeddings 
  DROP CONSTRAINT IF EXISTS uq_content_embeddings_entity_model;

ALTER TABLE public.content_embeddings 
  DROP CONSTRAINT IF EXISTS uq_content_embeddings_entity_provider_model;

ALTER TABLE public.content_embeddings 
  ADD CONSTRAINT uq_content_embeddings_entity_provider_model 
  UNIQUE (entity_type, entity_id, provider, model_name);

-- 3. Composite index on embedding space identifiers to prevent cross-space scans
CREATE INDEX IF NOT EXISTS idx_content_embeddings_space 
  ON public.content_embeddings (provider, model_name, model_version, dimension);

