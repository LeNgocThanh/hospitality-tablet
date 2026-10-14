ALTER TABLE "maintenance_tickets"
  ADD COLUMN IF NOT EXISTS "responseDueAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "completionDueAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "respondedAt" timestamptz;

CREATE INDEX IF NOT EXISTS "IDX_maintenance_tickets_response_due"
  ON "maintenance_tickets" ("responseDueAt");

CREATE INDEX IF NOT EXISTS "IDX_maintenance_tickets_completion_due"
  ON "maintenance_tickets" ("completionDueAt");
