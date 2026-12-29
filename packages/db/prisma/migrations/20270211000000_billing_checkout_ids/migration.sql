-- AlterTable
ALTER TABLE "billing_accounts" ADD COLUMN "checkoutIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
