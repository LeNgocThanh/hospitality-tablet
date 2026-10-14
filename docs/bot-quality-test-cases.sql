CREATE TABLE IF NOT EXISTS bot_quality_test_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "hotelId" varchar NOT NULL,
  name varchar NULL,
  source varchar NOT NULL DEFAULT 'manual',
  "sourceId" varchar NULL,
  lang varchar NOT NULL DEFAULT 'vi',
  question text NOT NULL,
  "expectedSource" varchar NULL,
  "expectedAnswer" text NULL,
  "expectedKeywords" jsonb NOT NULL DEFAULT '[]'::jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  enabled boolean NOT NULL DEFAULT true,
  "lastStatus" varchar NULL,
  "lastResult" jsonb NULL,
  "lastRunAt" timestamptz NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bot_quality_test_cases_hotel_enabled
  ON bot_quality_test_cases ("hotelId", enabled);
