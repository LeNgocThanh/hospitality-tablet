ALTER TABLE "food_orders"
ADD COLUMN IF NOT EXISTS "paymentStatus" varchar NOT NULL DEFAULT 'unpaid';

ALTER TABLE "food_orders"
ADD COLUMN IF NOT EXISTS "paymentMethod" varchar;

ALTER TABLE "food_orders"
ADD COLUMN IF NOT EXISTS "paymentReference" varchar;

ALTER TABLE "food_orders"
ADD COLUMN IF NOT EXISTS "paymentNote" text;

UPDATE "food_orders"
SET "paymentStatus" = 'paid',
    "status" = 'completed'
WHERE "status" = 'paid';

UPDATE "food_orders"
SET "paymentStatus" = 'unpaid'
WHERE "paymentStatus" IS NULL OR "paymentStatus" = '';
