import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../database/client.js";
import { createDb } from "../database/client.js";
import { asSystem } from "../database/row-security.js";
import { listBillingCheckoutIds, rememberBillingCheckoutIds } from "./checkout-ids.js";

const dbTests = process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;

dbTests("billing checkout ids", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  const organizationId = `co-${crypto.randomUUID()}`;
  const customerId = `${organizationId}-customer`;

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    prisma = asSystem(db.prisma);
    await prisma.organization.create({
      data: {
        id: organizationId,
        name: "Checkout fixture",
        slug: organizationId,
        createdAt: new Date(),
      },
    });
    await prisma.billingAccount.create({
      data: { organizationId, customerId },
    });
  });

  afterAll(async () => {
    await prisma.organization.delete({ where: { id: organizationId } });
    await prisma.$disconnect();
    await db.pool.end();
  });

  it("keeps ids from overlapping writes", async () => {
    await Promise.all([
      rememberBillingCheckoutIds(prisma, customerId, ["order_a"]),
      rememberBillingCheckoutIds(prisma, customerId, ["plink_b"]),
      rememberBillingCheckoutIds(prisma, customerId, ["qr_c"]),
    ]);
    expect(await listBillingCheckoutIds(prisma, customerId)).toEqual(
      expect.arrayContaining(["order_a", "plink_b", "qr_c"]),
    );
  });
});
