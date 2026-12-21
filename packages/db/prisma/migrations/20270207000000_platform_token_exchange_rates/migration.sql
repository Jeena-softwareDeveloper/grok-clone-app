-- Exchange rates for billing currencies other than INR and USD. Defaulted so the previous release keeps working.
ALTER TABLE "platform_token_rates" ADD COLUMN "usdExchangeRates" JSONB NOT NULL DEFAULT '{}';
