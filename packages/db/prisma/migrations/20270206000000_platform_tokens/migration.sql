-- Platform tokens for hosted SaaS. New columns are nullable or defaulted so the previous release keeps working.

ALTER TABLE "deployment_settings" ALTER COLUMN "saasMode" SET DEFAULT 'hosted_only';
UPDATE "deployment_settings" SET "saasMode" = 'hosted_only' WHERE "saasMode" = 'byok';

ALTER TABLE "saas_plans" ADD COLUMN "includedPlatformTokens" BIGINT;

CREATE TABLE "platform_token_rates" (
    "id" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "microsPerToken" INTEGER NOT NULL DEFAULT 1000,
    "computerSmallHourMicros" INTEGER NOT NULL DEFAULT 25000,
    "computerStandardHourMicros" INTEGER NOT NULL DEFAULT 50000,
    "computerLargeHourMicros" INTEGER NOT NULL DEFAULT 100000,
    "computerXlargeHourMicros" INTEGER NOT NULL DEFAULT 200000,
    "llmInputMicrosPerMillion" INTEGER,
    "llmOutputMicrosPerMillion" INTEGER,
    "voiceMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "mediaMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "searchMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "razorpayFeePercent" DOUBLE PRECISION NOT NULL DEFAULT 2,
    "usdToInr" DOUBLE PRECISION NOT NULL DEFAULT 85,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_token_rates_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "platform_token_rates_effectiveFrom_idx" ON "platform_token_rates"("effectiveFrom");

-- Existing usage and balances convert with this initial rate: 1,000 platform tokens per US dollar.
INSERT INTO "platform_token_rates" ("id", "effectiveFrom")
VALUES ('initial', TIMESTAMP '1970-01-01 00:00:00');

-- Existing plan allowances become one included token amount, including the former computer allowance.
UPDATE "saas_plans"
SET "includedPlatformTokens" = ("includedCreditMicros" + "computerAllowanceCents"::bigint * 10000) / 1000;

ALTER TABLE "platform_token_rates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "platform_token_rates_system" ON "platform_token_rates"
    USING ((SELECT app_rls_bypass()));
