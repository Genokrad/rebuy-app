import { Prisma } from "@prisma/client";

import prisma from "../../db.server";
import { classifyOrder, normalizeDiscountName } from "./classifyOrder";
import { gidToId } from "./shopifyIds";
import type { KeptOrder, ParsedOrder } from "./types";

export async function loadBundleDiscountNames(): Promise<string[]> {
  const rows = await prisma.bundleDiscountName.findMany({
    orderBy: { name: "asc" },
    select: { name: true },
  });
  return rows.map((row) => row.name);
}

// Replaces the whole list. Reports match stored discount names against it
// when they are read, so the change shows at once and for any period;
// nothing is collected again. Two saves at the same time run one after the
// other (the lock): the list ends as one of them, never as a mix of both.
export async function replaceBundleDiscountNames(
  names: string[],
): Promise<string[]> {
  const normalized = Array.from(
    new Set(names.map(normalizeDiscountName).filter(Boolean)),
  ).sort();
  await prisma.$transaction(async (transaction) => {
    await transaction.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtextextended('upsell-stats:bundle-discount-names', 0))
    `;
    await transaction.bundleDiscountName.deleteMany({
      where: { name: { notIn: normalized } },
    });
    await transaction.bundleDiscountName.createMany({
      data: normalized.map((name) => ({ name })),
      skipDuplicates: true,
    });
  });
  return normalized;
}

async function storeKeptOrder(shop: string, order: KeptOrder): Promise<void> {
  const orderId = order.orderId;
  await prisma.$transaction(async (transaction) => {
    // Never overwrite a newer version of the order with an older one.
    const written = await transaction.$queryRaw<Array<{ orderId: bigint }>>`
      INSERT INTO "UpsellOrder"
        ("shop", "orderId", "name", "orderedAt", "cancelledAt", "currency", "shopifyUpdatedAt",
         "itemsNetTotal", "refundDiscrepancy")
      VALUES
        (${shop}, ${orderId}, ${order.name}, ${order.orderedAt},
         ${order.cancelledAt}, ${order.currency}, ${order.shopifyUpdatedAt},
         ${order.itemsNetTotal}::numeric, ${order.refundDiscrepancy}::numeric)
      ON CONFLICT ("shop", "orderId") DO UPDATE SET
        "name" = EXCLUDED."name",
        "orderedAt" = EXCLUDED."orderedAt",
        "cancelledAt" = EXCLUDED."cancelledAt",
        "currency" = EXCLUDED."currency",
        "shopifyUpdatedAt" = EXCLUDED."shopifyUpdatedAt",
        "itemsNetTotal" = EXCLUDED."itemsNetTotal",
        "refundDiscrepancy" = EXCLUDED."refundDiscrepancy"
      WHERE "UpsellOrder"."shopifyUpdatedAt" <= EXCLUDED."shopifyUpdatedAt"
      RETURNING "orderId"
    `;
    if (written.length === 0) return;

    // Lines, their discounts and the refunds are a full copy of what the
    // order has now: replace. Deleting a line deletes its discounts.
    await transaction.upsellOrderLine.deleteMany({ where: { shop, orderId } });
    await transaction.upsellRefund.deleteMany({ where: { shop, orderId } });
    await transaction.upsellOrderLine.createMany({
      data: order.lines.map((line) => ({
        shop,
        orderId,
        lineItemId: line.lineItemId,
        title: line.title,
        sku: line.sku,
        variantId: line.variantId,
        quantity: line.quantity,
        currentQuantity: line.currentQuantity,
        originalTotal: new Prisma.Decimal(line.originalTotal),
        isCartUpsell: line.isCartUpsell,
      })),
    });
    await transaction.upsellLineDiscount.createMany({
      data: order.lines.flatMap((line) =>
        line.discounts.map((discount) => ({
          shop,
          orderId,
          lineItemId: line.lineItemId,
          name: discount.name,
          amount: new Prisma.Decimal(discount.amount),
        })),
      ),
    });
    await transaction.upsellRefund.createMany({
      data: order.refunds.map((refund) => ({
        shop,
        orderId,
        refundId: refund.refundId,
        refundedAt: refund.refundedAt,
        totalRefunded: new Prisma.Decimal(refund.totalRefunded),
      })),
    });
  });
}

// Writes one batch of orders as Shopify reports them now. An order with a
// line worth keeping is stored (replacing what was stored); an order without
// any is removed if a previous run stored it. Repeating the batch changes
// nothing.
export async function storeOrders(
  shop: string,
  orders: ParsedOrder[],
): Promise<{ stored: number }> {
  const notKept: bigint[] = [];
  let stored = 0;
  for (const order of orders) {
    const kept = classifyOrder(order);
    if (!kept) {
      notKept.push(gidToId(order.id, "Order"));
      continue;
    }
    await storeKeptOrder(shop, kept);
    stored += 1;
  }
  if (notKept.length > 0) {
    await prisma.upsellOrder.deleteMany({
      where: { shop, orderId: { in: notKept } },
    });
  }
  return { stored };
}

// A full read that would remove more than this share of what is stored
// (and more than a handful of orders) is taken for a wrong answer from
// Shopify, not for a mass deletion there: the run fails and nothing is removed.
const MAX_REMOVED_SHARE = 0.2;
const MAX_REMOVED_WITHOUT_QUESTION = 20;

// The other half of a full read: stored orders placed in [since, before)
// that Shopify did not return in a read of everything since `since` no
// longer exist there (deleted, or out of the app's reach). `before` is when
// the read started: an order placed later can be absent from the result and
// still exist. Orders placed before `since` are not touched: nothing was
// asked about them.
export async function removeOrdersMissingFromShopify(
  shop: string,
  since: Date,
  before: Date,
  seenOrderIds: bigint[],
): Promise<number> {
  return prisma.$transaction(async (transaction) => {
    const [counts] = await transaction.$queryRaw<Array<{ stored: bigint; missing: bigint }>>`
      SELECT count(*) AS "stored",
             count(*) FILTER (WHERE "orderId" <> ALL(${seenOrderIds}::bigint[])) AS "missing"
      FROM "UpsellOrder"
      WHERE "shop" = ${shop} AND "orderedAt" >= ${since} AND "orderedAt" < ${before}
    `;
    const stored = Number(counts.stored);
    const missing = Number(counts.missing);
    if (missing > MAX_REMOVED_WITHOUT_QUESTION && missing > stored * MAX_REMOVED_SHARE) {
      throw new Error(
        `Full read returned no trace of ${missing} of ${stored} stored orders; nothing was removed`,
      );
    }
    return transaction.$executeRaw`
      DELETE FROM "UpsellOrder"
      WHERE "shop" = ${shop}
        AND "orderedAt" >= ${since} AND "orderedAt" < ${before}
        AND "orderId" <> ALL(${seenOrderIds}::bigint[])
    `;
  });
}
