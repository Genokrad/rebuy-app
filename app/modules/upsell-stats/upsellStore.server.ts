import { Prisma } from "@prisma/client";

import prisma from "../../db.server";
import { classifyOrder, normalizeDiscountName } from "./classifyOrder";
import type { ParsedOrder, QualifyingOrder } from "./types";

export async function loadBundleDiscountNames(): Promise<string[]> {
  const rows = await prisma.bundleDiscountName.findMany({
    orderBy: { name: "asc" },
    select: { name: true },
  });
  return rows.map((row) => row.name);
}

// Replaces the whole list. Stored statistics were selected with the old
// list, so every store is asked to load again in the same transaction; until
// its next run a store keeps showing what the old list selected.
export async function replaceBundleDiscountNames(
  names: string[],
): Promise<string[]> {
  const normalized = Array.from(
    new Set(names.map(normalizeDiscountName).filter(Boolean)),
  ).sort();
  await prisma.$transaction([
    prisma.bundleDiscountName.deleteMany({
      where: { name: { notIn: normalized } },
    }),
    prisma.bundleDiscountName.createMany({
      data: normalized.map((name) => ({ name })),
      skipDuplicates: true,
    }),
    prisma.shop.updateMany({ data: { upsellSyncedUntil: null } }),
  ]);
  return normalized;
}

async function storeQualifyingOrder(
  shop: string,
  order: QualifyingOrder,
): Promise<void> {
  await prisma.$transaction(async (transaction) => {
    // Never overwrite a newer version of the order with an older one.
    const written = await transaction.$queryRaw<Array<{ orderId: string }>>`
      INSERT INTO "UpsellOrder"
        ("shop", "orderId", "name", "orderedAt", "cancelledAt", "currency", "shopifyUpdatedAt")
      VALUES
        (${shop}, ${order.orderId}, ${order.name}, ${order.orderedAt},
         ${order.cancelledAt}, ${order.currency}, ${order.shopifyUpdatedAt})
      ON CONFLICT ("shop", "orderId") DO UPDATE SET
        "name" = EXCLUDED."name",
        "orderedAt" = EXCLUDED."orderedAt",
        "cancelledAt" = EXCLUDED."cancelledAt",
        "currency" = EXCLUDED."currency",
        "shopifyUpdatedAt" = EXCLUDED."shopifyUpdatedAt"
      WHERE "UpsellOrder"."shopifyUpdatedAt" <= EXCLUDED."shopifyUpdatedAt"
      RETURNING "orderId"
    `;
    if (written.length === 0) return;

    // The lines are a full copy of the order's qualifying lines: replace.
    await transaction.upsellOrderLine.deleteMany({
      where: { shop, orderId: order.orderId },
    });
    await transaction.upsellOrderLine.createMany({
      data: order.lines.map((line) => ({
        shop,
        orderId: order.orderId,
        lineItemId: line.lineItemId,
        title: line.title,
        sku: line.sku,
        variantId: line.variantId,
        quantity: line.quantity,
        currentQuantity: line.currentQuantity,
        originalTotal: new Prisma.Decimal(line.originalTotal),
        discountTotal: new Prisma.Decimal(line.discountTotal),
        isCartUpsell: line.isCartUpsell,
        bundleDiscounts: line.bundleDiscounts,
        discountNames: line.discountNames,
      })),
    });
  });
}

// Writes one batch of orders as Shopify reports them now. An order with
// qualifying lines is stored (replacing what was stored); an order without
// any is removed if a previous run stored it (its upsell line was removed or
// the bundle discount list changed). Repeating the batch changes nothing.
export async function storeOrders(
  shop: string,
  orders: ParsedOrder[],
  bundleDiscountNames: ReadonlySet<string>,
): Promise<{ stored: number }> {
  const notQualifying: string[] = [];
  let stored = 0;
  for (const order of orders) {
    const qualifying = classifyOrder(order, bundleDiscountNames);
    if (!qualifying) {
      notQualifying.push(order.id);
      continue;
    }
    await storeQualifyingOrder(shop, qualifying);
    stored += 1;
  }
  if (notQualifying.length > 0) {
    await prisma.upsellOrder.deleteMany({
      where: { shop, orderId: { in: notQualifying } },
    });
  }
  return { stored };
}
