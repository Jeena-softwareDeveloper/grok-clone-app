import type { PrismaClient } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";

function uniqueIds(ids: readonly (string | null | undefined)[]): string[] {
  return [...new Set(ids.filter((id): id is string => Boolean(id?.trim())))];
}

/** Checkout, payment, order, invoice and subscription ids stored for this customer. */
export async function listBillingCheckoutIds(
  prisma: PrismaClient,
  customerId: string,
): Promise<string[]> {
  return runAsSystem("list stored billing checkout ids", async () => {
    const [account, payments] = await Promise.all([
      prisma.billingAccount.findUnique({
        where: { customerId },
        select: { checkoutIds: true, subscriptionId: true },
      }),
      prisma.billingPaymentRecord.findMany({
        where: { customerId },
        select: {
          providerPaymentId: true,
          providerOrderId: true,
          providerInvoiceId: true,
        },
      }),
    ]);
    return uniqueIds([
      ...(account?.checkoutIds ?? []),
      account?.subscriptionId,
      ...payments.flatMap((payment) => [
        payment.providerPaymentId,
        payment.providerOrderId,
        payment.providerInvoiceId,
      ]),
    ]);
  });
}

/** Appends newly created Razorpay checkout ids so later syncs do not scan the whole account. */
export async function rememberBillingCheckoutIds(
  prisma: PrismaClient,
  customerId: string,
  ids: readonly string[],
): Promise<void> {
  const next = uniqueIds(ids);
  if (next.length === 0) return;
  await runAsSystem("store billing checkout ids", async () => {
    const account = await prisma.billingAccount.findUnique({
      where: { customerId },
      select: { checkoutIds: true },
    });
    if (!account) return;
    const checkoutIds = uniqueIds([...account.checkoutIds, ...next]);
    if (checkoutIds.length === account.checkoutIds.length) return;
    await prisma.billingAccount.update({
      where: { customerId },
      data: { checkoutIds },
    });
  });
}
