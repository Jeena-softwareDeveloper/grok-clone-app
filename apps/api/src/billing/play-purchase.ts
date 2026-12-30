import type { PlayPurchaseReader } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { playProduct } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  billingAccountForOrganization,
  createBillingAccount,
  creditAccount,
  isOwnerRole,
  isUniqueViolation,
  runAsSystem,
} from "@rakazo/db";
import {
  applyRecordedHostedPayments,
  assertPlanCheckoutAllowed,
  findPlanForCheckout,
  organizationHasActivePlan,
} from "./saas-plans.js";

const PLAY_PAYMENT_PROVIDER = "google_play";

export async function grantPlayPurchase(input: {
  prisma: PrismaClient;
  play: PlayPurchaseReader;
  actor: Actor;
  productId: string;
  purchaseToken: string;
  organizationId: string;
  createCustomer?: (email: string, organizationId: string) => Promise<string>;
}): Promise<void> {
  const { prisma, play, actor, productId, purchaseToken, organizationId } = input;
  await assertOwner(prisma, actor.userId, organizationId);
  const product = playProduct(productId);
  if (!product) throw new ClientError("BAD_REQUEST", "Unknown Play product");

  const purchase = await play.read(
    productId,
    purchaseToken,
    product.kind === "subscription" ? "subscription" : "one_time",
  );

  const existing = await runAsSystem("read Play payment by order id", () =>
    prisma.billingPaymentRecord.findUnique({
      where: { providerPaymentId: purchase.orderId },
    }),
  );
  if (existing) {
    if (existing.organizationId !== organizationId) {
      throw new ClientError("CONFLICT", "This Play purchase belongs to another organization");
    }
    await applyRecordedHostedPayments(prisma, organizationId);
    await play.acknowledge(purchase);
    await play.consume(purchase);
    return;
  }

  if (purchase.consumed) {
    throw new ClientError("BAD_REQUEST", "This Play purchase was already used");
  }

  if (product.kind === "subscription") {
    const plan = await findPlanForCheckout(prisma, product.planId);
    await assertPlanCheckoutAllowed(prisma, organizationId, plan);
  } else if (!(await organizationHasActivePlan(prisma, organizationId))) {
    throw new ClientError("BAD_REQUEST", "Subscribe to a plan before adding credits");
  }

  const account = await ensureBillingAccount(
    prisma,
    organizationId,
    actor.email,
    input.createCustomer,
  );
  await creditAccount(prisma, organizationId);

  const amountMinor =
    product.kind === "subscription"
      ? ((await findPlanForCheckout(prisma, product.planId)).monthlyPriceMinor ?? 0)
      : product.amountMinor;
  if (amountMinor <= 0) throw new ClientError("BAD_REQUEST", "Plan price is not configured");

  try {
    await runAsSystem("record Play payment", () =>
      prisma.billingPaymentRecord.create({
        data: {
          provider: PLAY_PAYMENT_PROVIDER,
          providerPaymentId: purchase.orderId,
          organizationId,
          userId: actor.userId,
          customerId: account?.customerId ?? `play:${organizationId}`,
          planId: product.kind === "subscription" ? product.planId : null,
          kind: product.kind === "subscription" ? "subscription" : "credit_pack",
          amountMinor,
          currency: "inr",
          status: "captured",
          metadata: {
            interval: product.kind === "subscription" ? product.interval : undefined,
            productId,
            purchaseToken,
          },
          createdAt: purchase.purchasedAt,
        },
      }),
    );
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const raced = await runAsSystem("read Play payment after race", () =>
      prisma.billingPaymentRecord.findUnique({
        where: { providerPaymentId: purchase.orderId },
      }),
    );
    if (!raced || raced.organizationId !== organizationId) {
      throw new ClientError("CONFLICT", "This Play purchase belongs to another organization");
    }
  }

  await applyRecordedHostedPayments(prisma, organizationId);
  await play.acknowledge(purchase);
  await play.consume(purchase);
}

async function assertOwner(prisma: PrismaClient, userId: string, organizationId: string) {
  const member = await prisma.member.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { role: true },
  });
  if (!member || !isOwnerRole(member.role)) {
    throw new ClientError("FORBIDDEN", "Only the organization owner can apply a Play purchase");
  }
}

async function ensureBillingAccount(
  prisma: PrismaClient,
  organizationId: string,
  email: string,
  createCustomer?: (email: string, organizationId: string) => Promise<string>,
) {
  const existing = await billingAccountForOrganization(prisma, organizationId);
  if (existing) return existing;
  if (!createCustomer) return null;
  try {
    return await createBillingAccount(prisma, {
      organizationId,
      customerId: await createCustomer(email, organizationId),
    });
  } catch {
    return billingAccountForOrganization(prisma, organizationId);
  }
}
