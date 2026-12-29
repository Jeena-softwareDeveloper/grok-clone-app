import type { PrismaClient } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";

const RAZORPAY_CHECKOUT_KINDS = ["subscription", "order", "payment_link", "qr_code"] as const;
type RazorpayCheckoutKind = (typeof RAZORPAY_CHECKOUT_KINDS)[number];

type RazorpayCheckoutRef = {
  kind: RazorpayCheckoutKind;
  providerId: string;
};

function isCheckoutKind(value: string): value is RazorpayCheckoutKind {
  return (RAZORPAY_CHECKOUT_KINDS as readonly string[]).includes(value);
}

/** Records the Razorpay objects created for a customer checkout. Duplicate ids are ignored. */
async function recordRazorpayCheckouts(
  prisma: PrismaClient,
  customerId: string,
  refs: readonly RazorpayCheckoutRef[],
): Promise<void> {
  if (refs.length === 0) return;
  const account = await runAsSystem("read billing account for checkout ids", () =>
    prisma.billingAccount.findUnique({
      where: { customerId },
      select: { organizationId: true },
    }),
  );
  await runAsSystem("record razorpay checkout ids", () =>
    prisma.billingCheckout.createMany({
      data: refs.map((ref) => ({
        customerId,
        organizationId: account?.organizationId ?? null,
        kind: ref.kind,
        providerId: ref.providerId,
      })),
      skipDuplicates: true,
    }),
  );
}

/** Checkout ids stored for a customer, oldest first. */
async function listRazorpayCheckouts(
  prisma: PrismaClient,
  customerId: string,
): Promise<RazorpayCheckoutRef[]> {
  const rows = await runAsSystem("list razorpay checkout ids", () =>
    prisma.billingCheckout.findMany({
      where: { customerId },
      orderBy: { createdAt: "asc" },
      select: { kind: true, providerId: true },
    }),
  );
  return rows.flatMap((row) =>
    isCheckoutKind(row.kind) ? [{ kind: row.kind, providerId: row.providerId }] : [],
  );
}

export function razorpayCheckoutStore(prisma: PrismaClient) {
  return {
    record: (customerId: string, refs: readonly RazorpayCheckoutRef[]) =>
      recordRazorpayCheckouts(prisma, customerId, refs),
    list: (customerId: string) => listRazorpayCheckouts(prisma, customerId),
  };
}
