ALTER TABLE maintenance_tickets
  ADD COLUMN IF NOT EXISTS "inspectedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "repairStartedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "repairedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "verifiedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "approvalStatus" varchar,
  ADD COLUMN IF NOT EXISTS "materials" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "laborItems" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "costSummary" jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "checklistState" jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE maintenance_ticket_events
  ADD COLUMN IF NOT EXISTS "stage" varchar,
  ADD COLUMN IF NOT EXISTS "attachments" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "materials" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "laborItems" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "cost" jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "approval" jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "checklist" jsonb NOT NULL DEFAULT '{}'::jsonb;
