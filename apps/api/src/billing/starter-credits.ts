import type { PrismaClient } from "@rakazo/db";
import { creditAccount, reconcileCreditPurchase, runAsSystem } from "@rakazo/db";

/**
 * Grants the optional admin-configured Free Starter credit balance once (or monthly when enabled)
 * for organizations that have not yet claimed the current starter period.
 */
export async function ensureStarterCreditsIfEnabled(
  prisma: PrismaClient,
  organizationId: string,
  now = new Date(),
): Promise<boolean> {
  const settings = await runAsSystem("read starter credit policy", () =>
    prisma.deploymentSettings.findUnique({
      where: { id: "default" },
      select: {
        saasMode: true,
        freeTierEnabled: true,
        starterCreditCents: true,
        starterRefreshMonthly: true,
      },
    }),
  );
  if (!settings?.freeTierEnabled || settings.starterCreditCents <= 0) return false;

  const monthTag = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const purchaseId = settings.starterRefreshMonthly
    ? `starter:${organizationId}:${monthTag}`
    : `starter:${organizationId}`;
  const source = `purchase:${purchaseId}`;

  const existing = await prisma.modelCreditEntry.findUnique({
    where: { source },
    select: { id: true },
  });
  if (existing) return false;

  const expiresAt = settings.starterRefreshMonthly
    ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString()
    : undefined;

  const granted = await reconcileCreditPurchase(prisma, organizationId, {
    id: purchaseId,
    amountCents: settings.starterCreditCents,
    ...(expiresAt ? { expiresAt } : {}),
  });
  if (granted <= 0) return false;

  const account = await creditAccount(prisma, organizationId);
  if (account.mode === null) {
    await prisma.modelCreditAccount.updateMany({
      where: { organizationId, mode: null },
      data: { mode: "credits" },
    });
  }
  return true;
}
