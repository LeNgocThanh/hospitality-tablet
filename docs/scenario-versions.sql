CREATE TABLE IF NOT EXISTS "scenario_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "scenarioId" varchar NOT NULL,
  "hotelId" varchar NOT NULL,
  "scenarioName" varchar NOT NULL,
  "versionNo" integer NOT NULL,
  "source" varchar NOT NULL DEFAULT 'manual',
  "snapshot" jsonb NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_scenario_versions_scenario_created"
  ON "scenario_versions" ("scenarioId", "createdAt");

CREATE INDEX IF NOT EXISTS "IDX_scenario_versions_hotel_created"
  ON "scenario_versions" ("hotelId", "createdAt");
