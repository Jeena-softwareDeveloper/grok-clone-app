-- Platform fee and provider price snapshots. Defaults keep the previous release's charges unchanged.
ALTER TABLE "platform_token_rates" ADD COLUMN "platformFeePercent" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "platform_token_rates" ADD COLUMN "providerPrices" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "platform_token_rates" ADD COLUMN "manualPrices" JSONB NOT NULL DEFAULT '{}';
