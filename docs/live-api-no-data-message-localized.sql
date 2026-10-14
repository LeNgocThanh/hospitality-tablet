-- Migrate live API fallback message to localized JSONB.
-- Run on the same Postgres database used by hospitality-voice-bot.

ALTER TABLE "live_api_rules"
  ALTER COLUMN "noDataMessage" TYPE jsonb
  USING CASE
    WHEN "noDataMessage" IS NULL THEN NULL
    ELSE to_jsonb("noDataMessage")
  END;

ALTER TABLE "live_api_rules"
  DROP COLUMN IF EXISTS "responseTemplate";
