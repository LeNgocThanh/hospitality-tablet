-- Mini App Catalog v2
-- Bổ sung các cột phục vụ app mới ngoài food-order: launch UI, routing intent,
-- workflow, assignment, activity mapping, SLA escalation, payment và UI metadata.

ALTER TABLE "mini_app_catalogs"
  ADD COLUMN IF NOT EXISTS "openMode" varchar NOT NULL DEFAULT 'modal',
  ADD COLUMN IF NOT EXISTS "supportsIframe" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "intentKeys" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "fallbackText" jsonb,
  ADD COLUMN IF NOT EXISTS "assignmentMode" varchar NOT NULL DEFAULT 'pool',
  ADD COLUMN IF NOT EXISTS "defaultAssigneePolicy" jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "terminalStatuses" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "cancelableStatuses" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "paymentStatuses" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "escalationRules" jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "payment" jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "ui" jsonb NOT NULL DEFAULT '{}'::jsonb;

UPDATE "mini_app_catalogs"
SET
  "openMode" = COALESCE(NULLIF("openMode", ''), 'modal'),
  "supportsIframe" = COALESCE("supportsIframe", true),
  "intentKeys" = CASE WHEN jsonb_array_length(COALESCE("intentKeys", '[]'::jsonb)) = 0 THEN '["food_order","restaurant_order"]'::jsonb ELSE "intentKeys" END,
  "fallbackText" = COALESCE("fallbackText", '{"vi":"Hiện chưa mở được app đặt món. Quý khách vui lòng thử lại sau.","en":"Food ordering is not available right now. Please try again later."}'::jsonb),
  "assignmentMode" = COALESCE(NULLIF("assignmentMode", ''), 'pool'),
  "defaultAssigneePolicy" = CASE WHEN COALESCE("defaultAssigneePolicy", '{}'::jsonb) = '{}'::jsonb THEN '{"mode":"department_pool","departmentKeys":["restaurant"]}'::jsonb ELSE "defaultAssigneePolicy" END,
  "terminalStatuses" = CASE WHEN jsonb_array_length(COALESCE("terminalStatuses", '[]'::jsonb)) = 0 THEN '["completed","cancelled"]'::jsonb ELSE "terminalStatuses" END,
  "cancelableStatuses" = CASE WHEN jsonb_array_length(COALESCE("cancelableStatuses", '[]'::jsonb)) = 0 THEN '["submitted"]'::jsonb ELSE "cancelableStatuses" END,
  "paymentStatuses" = CASE WHEN jsonb_array_length(COALESCE("paymentStatuses", '[]'::jsonb)) = 0 THEN '["unpaid","partially_paid","paid","refunded","voided"]'::jsonb ELSE "paymentStatuses" END,
  "escalationRules" = CASE WHEN COALESCE("escalationRules", '{}'::jsonb) = '{}'::jsonb THEN '{"unassigned":{"afterMin":3,"notifyDepartments":["restaurant"]},"overdue":{"afterMin":5,"notifyDepartments":["restaurant","frontdesk"]}}'::jsonb ELSE "escalationRules" END,
  "payment" = CASE WHEN COALESCE("payment", '{}'::jsonb) = '{}'::jsonb THEN '{"enabled":true,"targetType":"dining_session","supportsVietQR":true,"manualFallback":true,"currency":"VND"}'::jsonb ELSE "payment" END,
  "ui" = CASE WHEN COALESCE("ui", '{}'::jsonb) = '{}'::jsonb THEN '{"quickActionLabel":{"vi":"Đặt món","en":"Order food"},"ctaLabel":{"vi":"Mở đặt món","en":"Open food order"},"emptyText":{"vi":"Chưa có order nào.","en":"No orders yet."},"visibility":["tablet","staff","admin"],"displayOrder":10}'::jsonb ELSE "ui" END
WHERE "appKey" = 'food_order';

UPDATE "mini_app_catalogs"
SET
  "openMode" = COALESCE(NULLIF("openMode", ''), 'modal'),
  "supportsIframe" = COALESCE("supportsIframe", true),
  "intentKeys" = CASE WHEN jsonb_array_length(COALESCE("intentKeys", '[]'::jsonb)) = 0 THEN '["laundry_order","guest_laundry"]'::jsonb ELSE "intentKeys" END,
  "fallbackText" = COALESCE("fallbackText", '{"vi":"Hiện chưa mở được app giặt là. Quý khách vui lòng thử lại sau.","en":"Laundry ordering is not available right now. Please try again later."}'::jsonb),
  "assignmentMode" = COALESCE(NULLIF("assignmentMode", ''), 'pool'),
  "defaultAssigneePolicy" = CASE WHEN COALESCE("defaultAssigneePolicy", '{}'::jsonb) = '{}'::jsonb THEN '{"mode":"department_pool","departmentKeys":["housekeeping"]}'::jsonb ELSE "defaultAssigneePolicy" END,
  "terminalStatuses" = CASE WHEN jsonb_array_length(COALESCE("terminalStatuses", '[]'::jsonb)) = 0 THEN '["completed","cancelled"]'::jsonb ELSE "terminalStatuses" END,
  "cancelableStatuses" = CASE WHEN jsonb_array_length(COALESCE("cancelableStatuses", '[]'::jsonb)) = 0 THEN '["submitted"]'::jsonb ELSE "cancelableStatuses" END,
  "paymentStatuses" = CASE WHEN jsonb_array_length(COALESCE("paymentStatuses", '[]'::jsonb)) = 0 THEN '["unpaid","partially_paid","paid","refunded","voided"]'::jsonb ELSE "paymentStatuses" END,
  "escalationRules" = CASE WHEN COALESCE("escalationRules", '{}'::jsonb) = '{}'::jsonb THEN '{"unassigned":{"afterMin":5,"notifyDepartments":["housekeeping"]},"overdue":{"afterMin":10,"notifyDepartments":["housekeeping","frontdesk"]}}'::jsonb ELSE "escalationRules" END,
  "payment" = CASE WHEN COALESCE("payment", '{}'::jsonb) = '{}'::jsonb THEN '{"enabled":true,"targetType":"laundry_order","supportsVietQR":true,"manualFallback":true,"currency":"VND"}'::jsonb ELSE "payment" END,
  "ui" = CASE WHEN COALESCE("ui", '{}'::jsonb) = '{}'::jsonb THEN '{"quickActionLabel":{"vi":"Giặt là","en":"Laundry"},"ctaLabel":{"vi":"Mở giặt là","en":"Open laundry"},"emptyText":{"vi":"Chưa có đơn giặt là nào.","en":"No laundry orders yet."},"visibility":["tablet","staff","admin"],"displayOrder":20}'::jsonb ELSE "ui" END
WHERE "appKey" = 'laundry';

UPDATE "mini_app_catalogs"
SET
  "openMode" = COALESCE(NULLIF("openMode", ''), 'modal'),
  "supportsIframe" = COALESCE("supportsIframe", true),
  "intentKeys" = CASE WHEN jsonb_array_length(COALESCE("intentKeys", '[]'::jsonb)) = 0 THEN '["maintenance_ticket","report_issue"]'::jsonb ELSE "intentKeys" END,
  "fallbackText" = COALESCE("fallbackText", '{"vi":"Hiện chưa mở được app báo lỗi. Quý khách vui lòng liên hệ lễ tân.","en":"Issue reporting is not available right now. Please contact front desk."}'::jsonb),
  "assignmentMode" = COALESCE(NULLIF("assignmentMode", ''), 'pool'),
  "defaultAssigneePolicy" = CASE WHEN COALESCE("defaultAssigneePolicy", '{}'::jsonb) = '{}'::jsonb THEN '{"mode":"department_pool","departmentKeys":["maintenance"]}'::jsonb ELSE "defaultAssigneePolicy" END,
  "terminalStatuses" = CASE WHEN jsonb_array_length(COALESCE("terminalStatuses", '[]'::jsonb)) = 0 THEN '["completed","cancelled","duplicate"]'::jsonb ELSE "terminalStatuses" END,
  "cancelableStatuses" = CASE WHEN jsonb_array_length(COALESCE("cancelableStatuses", '[]'::jsonb)) = 0 THEN '["submitted"]'::jsonb ELSE "cancelableStatuses" END,
  "escalationRules" = CASE WHEN COALESCE("escalationRules", '{}'::jsonb) = '{}'::jsonb THEN '{"unassigned":{"afterMin":5,"notifyDepartments":["maintenance","frontdesk"]},"overdue":{"afterMin":10,"notifyDepartments":["maintenance","frontdesk"]},"urgent":{"notifyDepartments":["maintenance","frontdesk"]}}'::jsonb ELSE "escalationRules" END,
  "payment" = CASE WHEN COALESCE("payment", '{}'::jsonb) = '{}'::jsonb THEN '{"enabled":false,"targetType":"maintenance_ticket","supportsVietQR":false,"manualFallback":false,"currency":"VND"}'::jsonb ELSE "payment" END,
  "ui" = CASE WHEN COALESCE("ui", '{}'::jsonb) = '{}'::jsonb THEN '{"quickActionLabel":{"vi":"Báo lỗi","en":"Report issue"},"ctaLabel":{"vi":"Mở báo lỗi","en":"Open issue report"},"emptyText":{"vi":"Chưa có phiếu báo lỗi nào.","en":"No issue reports yet."},"visibility":["tablet","staff","admin"],"displayOrder":30}'::jsonb ELSE "ui" END
WHERE "appKey" = 'maintenance';

UPDATE "mini_app_catalogs"
SET
  "openMode" = COALESCE(NULLIF("openMode", ''), 'modal'),
  "supportsIframe" = COALESCE("supportsIframe", true),
  "intentKeys" = CASE WHEN jsonb_array_length(COALESCE("intentKeys", '[]'::jsonb)) = 0 THEN '["transport_request","airport_transfer","car_booking"]'::jsonb ELSE "intentKeys" END,
  "fallbackText" = COALESCE("fallbackText", '{"vi":"Hiện chưa mở được app đặt xe. Quý khách vui lòng liên hệ lễ tân.","en":"Transport booking is not available right now. Please contact front desk."}'::jsonb),
  "assignmentMode" = COALESCE(NULLIF("assignmentMode", ''), 'pool'),
  "defaultAssigneePolicy" = CASE WHEN COALESCE("defaultAssigneePolicy", '{}'::jsonb) = '{}'::jsonb THEN '{"mode":"department_pool","departmentKeys":["frontdesk","bell"]}'::jsonb ELSE "defaultAssigneePolicy" END,
  "terminalStatuses" = CASE WHEN jsonb_array_length(COALESCE("terminalStatuses", '[]'::jsonb)) = 0 THEN '["completed","cancelled","no_show"]'::jsonb ELSE "terminalStatuses" END,
  "cancelableStatuses" = CASE WHEN jsonb_array_length(COALESCE("cancelableStatuses", '[]'::jsonb)) = 0 THEN '["submitted","checking","quote_pending","quoted","quote_rejected"]'::jsonb ELSE "cancelableStatuses" END,
  "paymentStatuses" = CASE WHEN jsonb_array_length(COALESCE("paymentStatuses", '[]'::jsonb)) = 0 THEN '["unpaid","deposit_paid","paid","refunded","voided"]'::jsonb ELSE "paymentStatuses" END,
  "escalationRules" = CASE WHEN COALESCE("escalationRules", '{}'::jsonb) = '{}'::jsonb THEN '{"unassigned":{"afterMin":10,"notifyDepartments":["frontdesk"]},"quotePending":{"afterMin":30,"notifyDepartments":["frontdesk","bell"]},"pickupDue":{"beforeMin":30,"notifyDepartments":["frontdesk","bell"]}}'::jsonb ELSE "escalationRules" END,
  "payment" = CASE WHEN COALESCE("payment", '{}'::jsonb) = '{}'::jsonb THEN '{"enabled":true,"targetType":"transport_request","supportsVietQR":false,"manualFallback":true,"currency":"VND"}'::jsonb ELSE "payment" END,
  "ui" = CASE WHEN COALESCE("ui", '{}'::jsonb) = '{}'::jsonb THEN '{"quickActionLabel":{"vi":"Đặt xe","en":"Book transport"},"ctaLabel":{"vi":"Mở đặt xe","en":"Open transport"},"emptyText":{"vi":"Chưa có yêu cầu đặt xe nào.","en":"No transport requests yet."},"visibility":["tablet","staff","admin"],"displayOrder":40}'::jsonb ELSE "ui" END
WHERE "appKey" = 'transport';
