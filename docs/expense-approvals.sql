CREATE TABLE IF NOT EXISTS expense_approval_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "hotelId" varchar NOT NULL,
  "sourceType" varchar NOT NULL,
  "sourceId" varchar NOT NULL,
  "sourceEventId" varchar,
  "departmentKey" varchar,
  "approvalType" varchar NOT NULL DEFAULT 'mixed',
  status varchar NOT NULL DEFAULT 'pending',
  amount numeric(14,2) NOT NULL DEFAULT 0,
  currency varchar NOT NULL DEFAULT 'VND',
  reason text,
  "requestedByUserId" varchar,
  "requestedByName" varchar,
  "approvedByUserId" varchar,
  "approvedByName" varchar,
  "approvedAt" timestamptz,
  "rejectedByUserId" varchar,
  "rejectedByName" varchar,
  "rejectedAt" timestamptz,
  "rejectedReason" text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  "approvalPolicy" jsonb NOT NULL DEFAULT '{}'::jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS expense_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "hotelId" varchar NOT NULL,
  "sourceType" varchar NOT NULL,
  "sourceId" varchar NOT NULL,
  "sourceEventId" varchar,
  "approvalRequestId" varchar,
  "departmentKey" varchar,
  category varchar NOT NULL DEFAULT 'other',
  "itemName" varchar NOT NULL,
  quantity numeric(12,2) NOT NULL DEFAULT 1,
  "unitCost" numeric(14,2) NOT NULL DEFAULT 0,
  amount numeric(14,2) NOT NULL DEFAULT 0,
  currency varchar NOT NULL DEFAULT 'VND',
  status varchar NOT NULL DEFAULT 'draft',
  "requestedByUserId" varchar,
  "requestedByName" varchar,
  "approvedByUserId" varchar,
  "approvedByName" varchar,
  "approvedAt" timestamptz,
  "rejectedByUserId" varchar,
  "rejectedByName" varchar,
  "rejectedAt" timestamptz,
  "rejectedReason" varchar,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expense_records_hotel_source ON expense_records ("hotelId", "sourceType", "sourceId");
CREATE INDEX IF NOT EXISTS idx_expense_records_status ON expense_records (status);
CREATE INDEX IF NOT EXISTS idx_expense_approvals_hotel_source ON expense_approval_requests ("hotelId", "sourceType", "sourceId");
CREATE INDEX IF NOT EXISTS idx_expense_approvals_status ON expense_approval_requests (status);
