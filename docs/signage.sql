CREATE TABLE IF NOT EXISTS "signage_content" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "hotelId" varchar NOT NULL,
  "title" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "mediaType" text NOT NULL DEFAULT 'image',
  "mediaUrl" varchar NOT NULL,
  "thumbnailUrl" varchar NULL,
  "durationSeconds" integer NOT NULL DEFAULT 10,
  "priority" integer NOT NULL DEFAULT 0,
  "enabled" boolean NOT NULL DEFAULT true,
  "startsAt" timestamptz NULL,
  "endsAt" timestamptz NULL,
  "schedule" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "cta" jsonb NULL,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_signage_content_hotel_enabled_priority"
ON "signage_content" ("hotelId", "enabled", "priority");

UPDATE "hotels"
SET "settings" = jsonb_set(
  COALESCE("settings", '{}'::jsonb),
  '{signage}',
  COALESCE("settings"->'signage', '{"idleTimeoutSeconds":60}'::jsonb),
  true
)
WHERE "settings"->'signage' IS NULL;
