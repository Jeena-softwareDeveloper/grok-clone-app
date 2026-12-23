-- Nullable: the previous release ignores these columns, and deleting a saved key keeps the usage.
ALTER TABLE "usage_records" ADD COLUMN "deploymentCredentialId" TEXT;
ALTER TABLE "computer_runs" ADD COLUMN "deploymentCredentialId" TEXT;
ALTER TABLE "speech_costs" ADD COLUMN "deploymentCredentialId" TEXT;
