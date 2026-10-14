CREATE TABLE IF NOT EXISTS "mini_app_catalogs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "appKey" varchar NOT NULL UNIQUE,
  "name" jsonb NOT NULL DEFAULT '{}',
  "description" jsonb,
  "icon" varchar,
  "route" varchar,
  "url" varchar,
  "launchMode" varchar NOT NULL DEFAULT 'iframe',
  "allowedOrigins" jsonb NOT NULL DEFAULT '[]',
  "groupKey" varchar NOT NULL DEFAULT 'guest_app',
  "enabled" boolean NOT NULL DEFAULT true,
  "priority" integer NOT NULL DEFAULT 0,
  "statusDomain" varchar NOT NULL DEFAULT 'mini_app',
  "statusWorkflowKey" varchar,
  "departmentKey" varchar,
  "departmentKeys" jsonb NOT NULL DEFAULT '[]',
  "sla" jsonb NOT NULL DEFAULT '{}',
  "notificationRules" jsonb NOT NULL DEFAULT '{}',
  "permissions" jsonb NOT NULL DEFAULT '{}',
  "requiredScopes" jsonb NOT NULL DEFAULT '{}',
  "contextSchema" jsonb NOT NULL DEFAULT '{}',
  "eventSchema" jsonb NOT NULL DEFAULT '{}',
  "inboxMapping" jsonb NOT NULL DEFAULT '{}',
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_mini_app_catalogs_groupKey" ON "mini_app_catalogs" ("groupKey");

ALTER TABLE "mini_app_catalogs"
  ADD COLUMN IF NOT EXISTS "launchMode" varchar NOT NULL DEFAULT 'iframe',
  ADD COLUMN IF NOT EXISTS "allowedOrigins" jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS "requiredScopes" jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS "contextSchema" jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS "eventSchema" jsonb NOT NULL DEFAULT '{}';

INSERT INTO "mini_app_catalogs" (
  "appKey", "name", "description", "icon", "route", "url", "launchMode", "allowedOrigins", "groupKey", "enabled", "priority",
  "statusDomain", "statusWorkflowKey", "departmentKey", "departmentKeys",
  "sla", "notificationRules", "permissions", "requiredScopes", "contextSchema", "eventSchema", "inboxMapping", "metadata"
) VALUES (
  'food_order',
  '{"vi":"Đặt món","en":"Food order"}'::jsonb,
  '{"vi":"Mini app đặt món theo bàn, phòng hoặc khách online.","en":"Food ordering mini app for table, room or online guests."}'::jsonb,
  '🍽️',
  '',
  'http://localhost:5175',
  'iframe',
  '["http://localhost:5175"]'::jsonb,
  'restaurant',
  true,
  100,
  'food_order',
  'food_order',
  'restaurant',
  '["restaurant"]'::jsonb,
  '{"submitted":{"responseDueMin":3},"accepted":{"nextStepDueMin":5},"preparing":{"nextStepDueMin":20},"ready":{"nextStepDueMin":5},"served":{"paymentReminderMin":30}}'::jsonb,
  '{"events":["order.created","order.status_changed","payment.created"],"channels":["telegram"],"escalation":{"overdueMin":5}}'::jsonb,
  '{"guestScopes":["miniapp:food_order:create","miniapp:food_order:read"],"staffScopes":["miniapp:food_order:read","miniapp:food_order:status:update"],"adminScopes":["miniapp:food_order:manage","miniapp:food_order:payment:update"]}'::jsonb,
  '{"guest":["miniapp:food_order:create","miniapp:food_order:read"],"staff":["miniapp:food_order:read","miniapp:food_order:status:update"],"admin":["miniapp:food_order:manage","miniapp:food_order:payment:update"]}'::jsonb,
  '{"required":["hotelId","apiKeyId","sessionId","preferredLang"],"optional":["roomNumber","tableCode","displayLabel"]}'::jsonb,
  '{"events":["miniapp.opened","food_order.submitted","food_order.cancelled","food_order.payment_required","food_order.completed"]}'::jsonb,
  '{"source":"food_orders","sourceApiKeyPath":"metadata.sourceApiKeyId","sessionPath":"metadata.sessionId","statusPath":"status","paymentStatusPath":"paymentStatus"}'::jsonb,
  '{"appType":"restaurant","supportsGuestCancel":true,"supportsBill":true}'::jsonb
) ON CONFLICT ("appKey") DO NOTHING;

UPDATE "mini_app_catalogs"
SET
  "route" = '',
  "url" = COALESCE(NULLIF("url", ''), 'http://localhost:5175'),
  "launchMode" = COALESCE(NULLIF("launchMode", ''), 'iframe'),
  "allowedOrigins" = CASE WHEN jsonb_array_length(COALESCE("allowedOrigins", '[]'::jsonb)) = 0 THEN '["http://localhost:5175"]'::jsonb ELSE "allowedOrigins" END,
  "requiredScopes" = CASE WHEN COALESCE("requiredScopes", '{}'::jsonb) = '{}'::jsonb THEN '{"guest":["miniapp:food_order:create","miniapp:food_order:read"],"staff":["miniapp:food_order:read","miniapp:food_order:status:update"],"admin":["miniapp:food_order:manage","miniapp:food_order:payment:update"]}'::jsonb ELSE "requiredScopes" END,
  "contextSchema" = CASE WHEN COALESCE("contextSchema", '{}'::jsonb) = '{}'::jsonb THEN '{"required":["hotelId","apiKeyId","sessionId","preferredLang"],"optional":["roomNumber","tableCode","displayLabel"]}'::jsonb ELSE "contextSchema" END,
  "eventSchema" = CASE WHEN COALESCE("eventSchema", '{}'::jsonb) = '{}'::jsonb THEN '{"events":["miniapp.opened","food_order.submitted","food_order.cancelled","food_order.payment_required","food_order.completed"]}'::jsonb ELSE "eventSchema" END
WHERE "appKey" = 'food_order' AND "route" = '/food-order';

UPDATE "mini_app_catalogs"
SET
  "launchMode" = COALESCE(NULLIF("launchMode", ''), 'iframe'),
  "allowedOrigins" = CASE WHEN jsonb_array_length(COALESCE("allowedOrigins", '[]'::jsonb)) = 0 THEN '["http://localhost:5175"]'::jsonb ELSE "allowedOrigins" END,
  "requiredScopes" = CASE WHEN COALESCE("requiredScopes", '{}'::jsonb) = '{}'::jsonb THEN '{"guest":["miniapp:food_order:create","miniapp:food_order:read"],"staff":["miniapp:food_order:read","miniapp:food_order:status:update"],"admin":["miniapp:food_order:manage","miniapp:food_order:payment:update"]}'::jsonb ELSE "requiredScopes" END,
  "contextSchema" = CASE WHEN COALESCE("contextSchema", '{}'::jsonb) = '{}'::jsonb THEN '{"required":["hotelId","apiKeyId","sessionId","preferredLang"],"optional":["roomNumber","tableCode","displayLabel"]}'::jsonb ELSE "contextSchema" END,
  "eventSchema" = CASE WHEN COALESCE("eventSchema", '{}'::jsonb) = '{}'::jsonb THEN '{"events":["miniapp.opened","food_order.submitted","food_order.cancelled","food_order.payment_required","food_order.completed"]}'::jsonb ELSE "eventSchema" END
WHERE "appKey" = 'food_order';
