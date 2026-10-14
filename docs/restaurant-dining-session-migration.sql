CREATE TABLE IF NOT EXISTS "dining_sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "hotelId" varchar NOT NULL,
  "sessionCode" varchar NOT NULL,
  "status" varchar NOT NULL DEFAULT 'open',
  "paymentStatus" varchar NOT NULL DEFAULT 'unpaid',
  "source" varchar NOT NULL DEFAULT 'table',
  "tableCode" varchar,
  "roomNumber" varchar,
  "guestName" varchar,
  "guestPhone" varchar,
  "sourceApiKeyId" varchar,
  "sourceSessionId" varchar,
  "subtotal" numeric(14,2) NOT NULL DEFAULT 0,
  "discountTotal" numeric(14,2) NOT NULL DEFAULT 0,
  "total" numeric(14,2) NOT NULL DEFAULT 0,
  "paidTotal" numeric(14,2) NOT NULL DEFAULT 0,
  "currency" varchar NOT NULL DEFAULT 'VND',
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "dining_payments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "hotelId" varchar NOT NULL,
  "diningSessionId" uuid NOT NULL,
  "amount" numeric(14,2) NOT NULL DEFAULT 0,
  "currency" varchar NOT NULL DEFAULT 'VND',
  "method" varchar NOT NULL DEFAULT 'cash',
  "reference" varchar,
  "note" text,
  "actor" varchar,
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "dining_session_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "hotelId" varchar NOT NULL,
  "diningSessionId" uuid NOT NULL,
  "event" varchar NOT NULL,
  "payload" jsonb NOT NULL DEFAULT '{}',
  "actor" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE "food_orders"
ADD COLUMN IF NOT EXISTS "diningSessionId" uuid;

CREATE INDEX IF NOT EXISTS "idx_dining_sessions_hotel" ON "dining_sessions" ("hotelId");
CREATE INDEX IF NOT EXISTS "idx_dining_sessions_code" ON "dining_sessions" ("sessionCode");
CREATE INDEX IF NOT EXISTS "idx_dining_sessions_table" ON "dining_sessions" ("tableCode");
CREATE INDEX IF NOT EXISTS "idx_dining_sessions_api_key" ON "dining_sessions" ("sourceApiKeyId");
CREATE INDEX IF NOT EXISTS "idx_dining_sessions_session" ON "dining_sessions" ("sourceSessionId");
CREATE INDEX IF NOT EXISTS "idx_dining_payments_session" ON "dining_payments" ("diningSessionId");
CREATE INDEX IF NOT EXISTS "idx_dining_events_session" ON "dining_session_events" ("diningSessionId");
CREATE INDEX IF NOT EXISTS "idx_food_orders_dining_session" ON "food_orders" ("diningSessionId");
