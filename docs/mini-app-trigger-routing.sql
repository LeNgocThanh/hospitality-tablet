-- Migration thêm trigger keyword và routing priority cho Mini App Catalog.
-- Chạy trên database dev/prod trước khi dùng UI cấu hình trigger mini-app.

ALTER TABLE "mini_app_catalogs"
  ADD COLUMN IF NOT EXISTS "triggerKeywords" jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE "mini_app_catalogs"
  ADD COLUMN IF NOT EXISTS "routingPriority" integer NOT NULL DEFAULT 1;

UPDATE "mini_app_catalogs"
SET
  "triggerKeywords" = '["đặt món","gọi món","đặt đồ ăn","order food","food order"]'::jsonb,
  "routingPriority" = COALESCE("routingPriority", 1)
WHERE "appKey" = 'food_order'
  AND ("triggerKeywords" IS NULL OR jsonb_array_length("triggerKeywords") = 0);
