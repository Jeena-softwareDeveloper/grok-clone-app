-- CreateTable
CREATE TABLE "billing_checkouts" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "organizationId" TEXT,
    "kind" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_checkouts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "billing_checkouts_kind_providerId_key" ON "billing_checkouts"("kind", "providerId");

-- CreateIndex
CREATE INDEX "billing_checkouts_customerId_createdAt_idx" ON "billing_checkouts"("customerId", "createdAt");

-- AddForeignKey
ALTER TABLE "billing_checkouts" ADD CONSTRAINT "billing_checkouts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Row Level Security (system-only billing table)
ALTER TABLE "billing_checkouts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "billing_checkouts_system" ON "billing_checkouts"
    USING ((SELECT app_rls_bypass()));
