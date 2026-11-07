-- ONE KEEP: Enable Full Text Search & Trigram Extensions for Hybrid Retrieval
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- Trigram index on vendor_listings.title for typo-tolerant fuzzy search
CREATE INDEX IF NOT EXISTS idx_vendor_listings_title_trgm 
  ON public.vendor_listings USING gin (title gin_trgm_ops);

-- GIN Index on vendor_listings Full Text Search (title, description)
CREATE INDEX IF NOT EXISTS idx_vendor_listings_fts 
  ON public.vendor_listings USING gin (to_tsvector('simple', title || ' ' || COALESCE(description, '')));

