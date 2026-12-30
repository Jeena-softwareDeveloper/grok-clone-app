import { ORPCError } from "@orpc/server";
import type { Actor } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { organizationForMember } from "@rakazo/db";

export async function billingOrganization(prisma: PrismaClient, actor: Actor) {
  const found = await organizationForMember(prisma, {
    spaceId: actor.spaceId,
    userId: actor.userId,
  });
  if (!found) throw new ORPCError("FORBIDDEN");
  return found;
}

export async function organizationBeingDeleted(prisma: PrismaClient, organizationId: string) {
  const deleting = await prisma.space.findFirst({
    where: { organizationId, isDefault: true, deletingAt: { not: null } },
    select: { id: true },
  });
  return deleting !== null;
}

export async function managedBillingOrganization(prisma: PrismaClient, actor: Actor) {
  const found = await billingOrganization(prisma, actor);
  if (!found.isOwner) throw new ORPCError("FORBIDDEN");
  // Deletion cancels billing once, so nothing may start a charge after it claims the org.
  if (await organizationBeingDeleted(prisma, found.organizationId))
    throw new ClientError("CONFLICT", "Organization is being deleted");
  return found;
}
