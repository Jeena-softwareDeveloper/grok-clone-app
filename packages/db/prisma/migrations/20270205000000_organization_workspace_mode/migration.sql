-- AlterTable
ALTER TABLE "organization"
ADD COLUMN "workspaceMode" TEXT NOT NULL DEFAULT 'single',
ADD COLUMN "maxWorkers" INTEGER NOT NULL DEFAULT 1;
