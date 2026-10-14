-- Migrate service_registry text columns to JSONB localized fields.
-- Run on PostgreSQL only. Safe to execute after backup.

ALTER TABLE service_registries
  ALTER COLUMN name TYPE jsonb USING to_jsonb(name),
  ALTER COLUMN description TYPE jsonb USING CASE
    WHEN description IS NULL THEN NULL
    ELSE to_jsonb(description)
  END,
  ALTER COLUMN fallback_text TYPE jsonb USING CASE
    WHEN fallback_text IS NULL THEN NULL
    ELSE to_jsonb(fallback_text)
  END;

-- Optional: backfill missing fallback locales if needed.
-- UPDATE service_registries
-- SET name = jsonb_build_object('vi', name->>'vi', 'en', COALESCE(name->>'en', name->>'vi'))
-- WHERE jsonb_typeof(name) = 'object';
