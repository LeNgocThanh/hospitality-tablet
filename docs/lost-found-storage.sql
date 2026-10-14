CREATE TABLE IF NOT EXISTS lost_found_storage_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "hotelId" varchar NOT NULL,
  code varchar NOT NULL,
  name jsonb NOT NULL DEFAULT '{}',
  "locationText" varchar NULL,
  "departmentKey" varchar NULL,
  "managerName" varchar NULL,
  enabled boolean NOT NULL DEFAULT true,
  metadata jsonb NOT NULL DEFAULT '{}',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lost_found_storage_locations_hotel
  ON lost_found_storage_locations ("hotelId");

CREATE INDEX IF NOT EXISTS idx_lost_found_storage_locations_code
  ON lost_found_storage_locations (code);

ALTER TABLE lost_found_cases
  ADD COLUMN IF NOT EXISTS "storageStatus" varchar NOT NULL DEFAULT 'not_stored',
  ADD COLUMN IF NOT EXISTS "storageLocationId" varchar NULL,
  ADD COLUMN IF NOT EXISTS "storageCode" varchar NULL,
  ADD COLUMN IF NOT EXISTS "storageSlot" varchar NULL,
  ADD COLUMN IF NOT EXISTS "storageNote" text NULL,
  ADD COLUMN IF NOT EXISTS "storedAt" timestamptz NULL,
  ADD COLUMN IF NOT EXISTS "storedByUserId" varchar NULL,
  ADD COLUMN IF NOT EXISTS "storedByName" varchar NULL,
  ADD COLUMN IF NOT EXISTS "releasedAt" timestamptz NULL,
  ADD COLUMN IF NOT EXISTS "releasedByName" varchar NULL;

CREATE INDEX IF NOT EXISTS idx_lost_found_cases_storage_status
  ON lost_found_cases ("storageStatus");

CREATE INDEX IF NOT EXISTS idx_lost_found_cases_storage_location
  ON lost_found_cases ("storageLocationId");
