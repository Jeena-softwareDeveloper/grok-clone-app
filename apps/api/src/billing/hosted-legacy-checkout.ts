import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { isHostedSaas } from "@rakazo/db";

/** Hosted deployments sell plans, so the older checkout, funding and credit-pack APIs stay closed. */
export async function refuseHostedLegacyCheckout(prisma: PrismaClient) {
  if (await isHostedSaas(prisma))
    throw new ClientError("BAD_REQUEST", "Use a plan checkout for this hosted deployment");
}
