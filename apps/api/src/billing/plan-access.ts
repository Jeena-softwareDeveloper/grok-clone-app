import type { PrismaClient } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";
import type { BillingService } from "./billing-service.js";

/** Whether any workspace the account belongs to has an active plan, as the apps' billing screen reads it. */
export async function userHasPlanAccess(
  prisma: PrismaClient,
  billing: Pick<BillingService, "status">,
  userId: string,
): Promise<boolean> {
  const [user, memberships] = await runAsSystem("read plan access for a mobile sign-in", () =>
    Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
      prisma.spaceMember.findMany({
        where: { userId },
        select: { spaceId: true, organizationId: true },
        orderBy: { createdAt: "asc" },
      }),
    ]),
  );
  if (!user) return false;
  const spaceByOrganization = new Map<string, string>();
  for (const { spaceId, organizationId } of memberships) {
    if (!spaceByOrganization.has(organizationId)) spaceByOrganization.set(organizationId, spaceId);
  }
  for (const spaceId of spaceByOrganization.values()) {
    const status = await billing.status({
      userId,
      spaceId,
      email: user.email,
      isDeploymentOwner: false,
    });
    if (status.access) return true;
  }
  return false;
}
