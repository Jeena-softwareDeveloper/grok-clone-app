import type { PrismaClient } from "@rakazo/db";
import { creditAccount, personalOrganizationIds, runAsSystem } from "@rakazo/db";

const REVIEWER_ACCESS_DAYS = 3650;
const REVIEWER_TIER = "max";
const DAY_MS = 86_400_000;

export async function grantReviewerAccessOnSignIn(
  prisma: PrismaClient,
  userId: string,
  reviewerEmail: string | undefined,
): Promise<void> {
  if (!reviewerEmail) return;
  const account = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  if (account) await grantReviewerAccess(prisma, { email: account.email, reviewerEmail });
}

/** Complimentary full access for the configured store-review account. */
export async function grantReviewerAccess(
  prisma: PrismaClient,
  input: { email: string; reviewerEmail: string | undefined },
): Promise<void> {
  const reviewerEmail = input.reviewerEmail?.trim().toLowerCase();
  if (!reviewerEmail || input.email.trim().toLowerCase() !== reviewerEmail) return;
  const user = await runAsSystem("read reviewer account", () =>
    prisma.user.findFirst({
      where: { email: { equals: reviewerEmail, mode: "insensitive" } },
      select: { id: true },
    }),
  );
  if (!user) return;
  const organizationIds = await personalOrganizationIds(prisma, user.id);
  const expiresAt = new Date(Date.now() + REVIEWER_ACCESS_DAYS * DAY_MS);
  for (const organizationId of organizationIds) {
    await creditAccount(prisma, organizationId);
    await runAsSystem("grant reviewer complimentary access", () =>
      prisma.$transaction(async (tx) => {
        await tx.freeByokTier.upsert({
          where: { organizationId_tier: { organizationId, tier: REVIEWER_TIER } },
          create: { organizationId, tier: REVIEWER_TIER, expiresAt },
          update: { expiresAt },
        });
        await tx.modelCreditAccount.updateMany({
          where: { organizationId },
          data: { byokFreeUntil: expiresAt },
        });
      }),
    );
  }
}
