-- AlterTable
ALTER TABLE "organization"
ADD COLUMN "suspendedAt" TIMESTAMP(3),
ADD COLUMN "suspendedReason" TEXT;

-- AlterTable
ALTER TABLE "deployment_settings"
ADD COLUMN "saasMode" TEXT NOT NULL DEFAULT 'byok',
ADD COLUMN "freeTierEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "starterCreditCents" INTEGER NOT NULL DEFAULT 200,
ADD COLUMN "starterRefreshMonthly" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "billingProvider" TEXT,
ADD COLUMN "billingCurrency" TEXT NOT NULL DEFAULT 'inr';

-- CreateTable
CREATE TABLE "deployment_credentials" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "keyHint" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "allowedModels" JSONB NOT NULL DEFAULT '[]',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "lastVerifiedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "deployment_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saas_plans" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'subscription',
    "currency" TEXT NOT NULL DEFAULT 'inr',
    "monthlyPriceMinor" INTEGER,
    "annualPriceMinor" INTEGER,
    "includedCreditMicros" BIGINT NOT NULL DEFAULT 0,
    "computerAllowanceCents" INTEGER NOT NULL DEFAULT 0,
    "computerSize" TEXT NOT NULL DEFAULT 'standard',
    "providerPlanMonthlyId" TEXT,
    "providerPlanAnnualId" TEXT,
    "features" JSONB NOT NULL DEFAULT '[]',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "isDefaultStarter" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "saas_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_payment_records" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerPaymentId" TEXT NOT NULL,
    "providerOrderId" TEXT,
    "providerInvoiceId" TEXT,
    "organizationId" TEXT,
    "userId" TEXT,
    "customerId" TEXT NOT NULL,
    "planId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'subscription',
    "amountMinor" INTEGER NOT NULL,
    "refundedMinor" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'inr',
    "status" TEXT NOT NULL,
    "refundId" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_payment_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "deployment_credentials_category_provider_enabled_idx" ON "deployment_credentials"("category", "provider", "enabled");

-- CreateIndex
CREATE INDEX "saas_plans_active_sortOrder_idx" ON "saas_plans"("active", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "billing_payment_records_providerPaymentId_key" ON "billing_payment_records"("providerPaymentId");

-- CreateIndex
CREATE INDEX "billing_payment_records_organizationId_createdAt_idx" ON "billing_payment_records"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "billing_payment_records_customerId_createdAt_idx" ON "billing_payment_records"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "billing_payment_records_status_createdAt_idx" ON "billing_payment_records"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "billing_payment_records" ADD CONSTRAINT "billing_payment_records_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Row Level Security (system-only operator tables)
ALTER TABLE "deployment_credentials" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deployment_credentials_system" ON "deployment_credentials"
    USING ((SELECT app_rls_bypass()));

ALTER TABLE "saas_plans" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "saas_plans_system" ON "saas_plans"
    USING ((SELECT app_rls_bypass()));

ALTER TABLE "billing_payment_records" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "billing_payment_records_system" ON "billing_payment_records"
    USING ((SELECT app_rls_bypass()));
