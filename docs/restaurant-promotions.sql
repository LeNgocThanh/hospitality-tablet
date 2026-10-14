CREATE TABLE IF NOT EXISTS "food_promotion_rules" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "hotelId" varchar NOT NULL,
  "code" varchar NOT NULL,
  "name" jsonb NOT NULL DEFAULT '{}',
  "description" text,
  "media" jsonb NOT NULL DEFAULT '[]',
  "enabled" boolean NOT NULL DEFAULT true,
  "autoApply" boolean NOT NULL DEFAULT false,
  "discountType" varchar NOT NULL DEFAULT 'percent',
  "applyMode" varchar NOT NULL DEFAULT 'order',
  "discountValue" numeric(14,2) NOT NULL DEFAULT 0,
  "maxDiscount" numeric(14,2) NOT NULL DEFAULT 0,
  "minSubtotal" numeric(14,2) NOT NULL DEFAULT 0,
  "stackable" boolean NOT NULL DEFAULT false,
  "stackGroup" varchar,
  "limits" jsonb NOT NULL DEFAULT '{}',
  "usageCount" int NOT NULL DEFAULT 0,
  "budgetUsed" numeric(14,2) NOT NULL DEFAULT 0,
  "startsAt" timestamptz,
  "endsAt" timestamptz,
  "schedule" jsonb NOT NULL DEFAULT '{}',
  "scope" jsonb NOT NULL DEFAULT '{}',
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "priority" int NOT NULL DEFAULT 100,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_food_promotion_rules_hotelId" ON "food_promotion_rules" ("hotelId");
CREATE INDEX IF NOT EXISTS "IDX_food_promotion_rules_code" ON "food_promotion_rules" ("code");

ALTER TABLE "food_promotion_rules"
ADD COLUMN IF NOT EXISTS "media" jsonb NOT NULL DEFAULT '[]';

ALTER TABLE "food_promotion_rules"
ADD COLUMN IF NOT EXISTS "applyMode" varchar NOT NULL DEFAULT 'order',
ADD COLUMN IF NOT EXISTS "stackable" boolean NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "stackGroup" varchar,
ADD COLUMN IF NOT EXISTS "limits" jsonb NOT NULL DEFAULT '{}',
ADD COLUMN IF NOT EXISTS "usageCount" int NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "budgetUsed" numeric(14,2) NOT NULL DEFAULT 0;
