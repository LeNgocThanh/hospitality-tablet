-- Maintenance Knowledge Capture tables
-- Dùng cho môi trường không bật TypeORM synchronize.

CREATE TABLE IF NOT EXISTS maintenance_knowledge_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "hotelId" varchar NOT NULL,
  "sourceTicketId" uuid NOT NULL,
  "categoryId" uuid NULL,
  status varchar NOT NULL DEFAULT 'draft',
  title jsonb NOT NULL DEFAULT '{}'::jsonb,
  "problemSummary" text NULL,
  symptoms jsonb NOT NULL DEFAULT '[]'::jsonb,
  "rootCause" text NULL,
  "diagnosisSteps" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "solutionSteps" jsonb NOT NULL DEFAULT '[]'::jsonb,
  checklist jsonb NOT NULL DEFAULT '[]'::jsonb,
  tools jsonb NOT NULL DEFAULT '[]'::jsonb,
  materials jsonb NOT NULL DEFAULT '[]'::jsonb,
  "safetyNotes" text NULL,
  "estimatedTimeMinutes" integer NULL,
  "costRange" jsonb NOT NULL DEFAULT '{}'::jsonb,
  applicability jsonb NOT NULL DEFAULT '{}'::jsonb,
  "sourceSnapshot" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "llmGenerated" boolean NOT NULL DEFAULT false,
  "createdBy" varchar NULL,
  "reviewedBy" varchar NULL,
  "reviewedAt" timestamptz NULL,
  "publishedAt" timestamptz NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_maintenance_knowledge_cases_hotel
  ON maintenance_knowledge_cases ("hotelId");

CREATE INDEX IF NOT EXISTS idx_maintenance_knowledge_cases_source_ticket
  ON maintenance_knowledge_cases ("sourceTicketId");

CREATE INDEX IF NOT EXISTS idx_maintenance_knowledge_cases_category
  ON maintenance_knowledge_cases ("categoryId");

CREATE INDEX IF NOT EXISTS idx_maintenance_knowledge_cases_status
  ON maintenance_knowledge_cases (status);

CREATE TABLE IF NOT EXISTS maintenance_knowledge_publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "caseId" uuid NOT NULL,
  "hotelId" varchar NOT NULL,
  "targetType" varchar NOT NULL,
  "targetId" varchar NULL,
  status varchar NOT NULL DEFAULT 'published',
  "payloadSnapshot" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "publishedBy" varchar NULL,
  "publishedAt" timestamptz NOT NULL DEFAULT now(),
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_maintenance_knowledge_publications_case
  ON maintenance_knowledge_publications ("caseId");

CREATE INDEX IF NOT EXISTS idx_maintenance_knowledge_publications_hotel
  ON maintenance_knowledge_publications ("hotelId");

