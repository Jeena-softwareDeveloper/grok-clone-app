import type { PlayPurchaseReader, PlayVerifiedPurchase } from "@rakazo/adapters";
import { BillingEmulator } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { createDb } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBillingService } from "./billing.js";
import { seedDefaultSaasPlans } from "./saas-plans.js";

const dbTests = process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;

class FakePlayPurchases implements PlayPurchaseReader {
  purchases = new Map<string, PlayVerifiedPurchase>();
  consumeCalls = 0;
  acknowledgeCalls = 0;

  async read(productId: string, purchaseToken: string): Promise<PlayVerifiedPurchase> {
    const purchase = this.purchases.get(purchaseToken);
    if (!purchase || purchase.productId !== productId) {
      throw new ClientError("BAD_REQUEST", "This Play purchase token is not valid");
    }
    if (purchase.expiresAt && purchase.expiresAt.getTime() <= Date.now()) {
      throw new ClientError("BAD_REQUEST", "This Play purchase has expired");
    }
    return purchase;
  }

  async acknowledge(): Promise<void> {
    this.acknowledgeCalls += 1;
  }

  async consume(purchase: PlayVerifiedPurchase): Promise<void> {
    this.consumeCalls += 1;
    const current = this.purchases.get(purchase.purchaseToken);
    if (current) this.purchases.set(purchase.purchaseToken, { ...current, consumed: true });
  }
}

dbTests("Play purchase grant", () => {
  const stamp = `${process.pid}-${Date.now()}`;
  const ownerId = `play-owner-${stamp}`;
  const organizationId = `play-org-${stamp}`;
  const spaceId = `play-space-${stamp}`;
  const owner: Actor = {
    userId: ownerId,
    spaceId,
    email: `${ownerId}@rakazo.test`,
    isDeploymentOwner: false,
  };
  let prisma: PrismaClient;
  let close: () => Promise<void>;
  let settings: { saasMode: string } | null = null;
  const play = new FakePlayPurchases();

  beforeAll(async () => {
    const db = createDb(process.env.DATABASE_URL!);
    prisma = db.prisma;
    close = async () => {
      await db.prisma.$disconnect();
      await db.pool.end();
    };
    settings = await prisma.deploymentSettings.findUnique({
      where: { id: "default" },
      select: { saasMode: true },
    });
    await prisma.deploymentSettings.upsert({
      where: { id: "default" },
      create: { id: "default", saasMode: "hosted_only" },
      update: { saasMode: "hosted_only" },
    });
    await seedDefaultSaasPlans(prisma, "inr");
    await prisma.user.create({
      data: { id: ownerId, name: ownerId, email: owner.email, emailVerified: false },
    });
    await prisma.organization.create({
      data: { id: organizationId, name: "Play Org", slug: organizationId, createdAt: new Date() },
    });
    await prisma.space.create({
      data: { id: spaceId, organizationId, name: "General", isDefault: true },
    });
    await prisma.member.create({
      data: {
        id: `m-${ownerId}`,
        organizationId,
        userId: ownerId,
        role: "owner",
        createdAt: new Date(),
      },
    });
  });

  afterAll(async () => {
    await prisma.billingPaymentRecord.deleteMany({ where: { organizationId } });
    await prisma.organization.deleteMany({ where: { id: organizationId } });
    await prisma.user.deleteMany({ where: { id: ownerId } });
    if (settings) {
      await prisma.deploymentSettings.update({ where: { id: "default" }, data: settings });
    }
    await close();
  });

  function billing() {
    return createBillingService({
      prisma,
      provider: new BillingEmulator(),
      webOrigin: "https://app.example.com",
      playPurchases: play,
    });
  }

  it("grants a Play order once when the same token is retried", async () => {
    play.purchases.set("sub-token", {
      kind: "subscription",
      productId: "pro_monthly",
      purchaseToken: "sub-token",
      orderId: `GPA.SUB-${stamp}`,
      purchasedAt: new Date(),
      expiresAt: new Date(Date.now() + 20 * 86_400_000),
      acknowledged: false,
      consumed: false,
    });
    const service = billing();
    await service.verifyPlayPurchase(owner, {
      productId: "pro_monthly",
      purchaseToken: "sub-token",
      organizationId,
    });
    await service.verifyPlayPurchase(owner, {
      productId: "pro_monthly",
      purchaseToken: "sub-token",
      organizationId,
    });
    expect(
      await prisma.billingPaymentRecord.count({
        where: { organizationId, providerPaymentId: `GPA.SUB-${stamp}` },
      }),
    ).toBe(1);

    play.purchases.set("sub-token", {
      kind: "subscription",
      productId: "pro_monthly",
      purchaseToken: "sub-token",
      orderId: `GPA.RENEW-${stamp}`,
      purchasedAt: new Date(),
      expiresAt: new Date(Date.now() + 40 * 86_400_000),
      acknowledged: false,
      consumed: false,
    });
    await service.verifyPlayPurchase(owner, {
      productId: "pro_monthly",
      purchaseToken: "sub-token",
      organizationId,
    });
    expect(
      await prisma.billingPaymentRecord.count({
        where: { organizationId, providerPaymentId: `GPA.RENEW-${stamp}` },
      }),
    ).toBe(1);
  });

  it("does not grant an unpaid, expired, or already-consumed token", async () => {
    play.purchases.set("pending-token", {
      kind: "subscription",
      productId: "max_monthly",
      purchaseToken: "pending-token",
      orderId: `GPA.PEND-${stamp}`,
      purchasedAt: new Date(),
      expiresAt: new Date(Date.now() + 86_400_000),
      acknowledged: false,
      consumed: false,
    });
    const pendingPlay: PlayPurchaseReader = {
      read: async () => {
        throw new ClientError("BAD_REQUEST", "This Play purchase is not paid");
      },
      acknowledge: async () => {},
      consume: async () => {},
    };
    const pending = createBillingService({
      prisma,
      provider: new BillingEmulator(),
      webOrigin: "https://app.example.com",
      playPurchases: pendingPlay,
    });
    await expect(
      pending.verifyPlayPurchase(owner, {
        productId: "max_monthly",
        purchaseToken: "pending-token",
        organizationId,
      }),
    ).rejects.toMatchObject({ message: "This Play purchase is not paid" });

    play.purchases.set("expired-token", {
      kind: "subscription",
      productId: "max_monthly",
      purchaseToken: "expired-token",
      orderId: `GPA.EXP-${stamp}`,
      purchasedAt: new Date(Date.now() - 40 * 86_400_000),
      expiresAt: new Date(Date.now() - 86_400_000),
      acknowledged: true,
      consumed: false,
    });
    await expect(
      billing().verifyPlayPurchase(owner, {
        productId: "max_monthly",
        purchaseToken: "expired-token",
        organizationId,
      }),
    ).rejects.toMatchObject({ message: "This Play purchase has expired" });

    await billing().verifyPlayPurchase(owner, {
      productId: "pro_monthly",
      purchaseToken: "sub-token",
      organizationId,
    });
    play.purchases.set("used-token", {
      kind: "one_time",
      productId: "credits_inr_299",
      purchaseToken: "used-token",
      orderId: `GPA.USED-${stamp}`,
      purchasedAt: new Date(),
      expiresAt: null,
      acknowledged: true,
      consumed: true,
    });
    await expect(
      billing().verifyPlayPurchase(owner, {
        productId: "credits_inr_299",
        purchaseToken: "used-token",
        organizationId,
      }),
    ).rejects.toMatchObject({ message: "This Play purchase was already used" });

    expect(
      await prisma.billingPaymentRecord.count({
        where: {
          organizationId,
          providerPaymentId: { in: [`GPA.PEND-${stamp}`, `GPA.EXP-${stamp}`, `GPA.USED-${stamp}`] },
        },
      }),
    ).toBe(0);
  });
});
