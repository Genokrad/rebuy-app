import { beforeEach, describe, expect, it } from "vitest";

import {
  loadBundleDiscountNames,
  replaceBundleDiscountNames,
  storeOrders,
} from "../app/modules/upsell-stats/upsellStore.server";
import type { ParsedLineItem, ParsedOrder } from "../app/modules/upsell-stats/types";
import { hasTestDatabase, prisma, resetStatistics } from "./database";

const SHOP = "one.myshopify.com";
const BUNDLES = new Set(["ARTDUO"]);

function line(id: number, overrides: Partial<ParsedLineItem> = {}): ParsedLineItem {
  return {
    id: `gid://shopify/LineItem/${id}`,
    title: `Item ${id}`,
    sku: null,
    variantId: null,
    quantity: 1,
    currentQuantity: 1,
    originalTotal: 10,
    discountAllocations: [],
    customAttributes: [{ key: "_source", value: "cart_upsell" }],
    ...overrides,
  };
}

function order(id: number, overrides: Partial<ParsedOrder> = {}): ParsedOrder {
  return {
    id: `gid://shopify/Order/${id}`,
    name: `#${id}`,
    createdAt: "2026-02-15T10:23:00Z",
    updatedAt: "2026-02-16T08:00:00Z",
    cancelledAt: null,
    currencyCode: "EUR",
    lineItems: [line(id * 10)],
    ...overrides,
  };
}

async function storedLines() {
  const rows = await prisma.upsellOrderLine.findMany({
    orderBy: [{ orderId: "asc" }, { lineItemId: "asc" }],
  });
  return rows.map((row) => `${row.orderId.split("/").pop()}:${row.lineItemId.split("/").pop()}`);
}

describe.skipIf(!hasTestDatabase)("storeOrders", () => {
  beforeEach(async () => {
    await resetStatistics();
    await prisma.shop.createMany({
      data: [{ shop: SHOP }, { shop: "two.myshopify.com" }],
    });
  });

  it("stores qualifying orders and skips the rest", async () => {
    const plain = order(2, {
      lineItems: [line(20, { customAttributes: [] })],
    });
    const result = await storeOrders(SHOP, [order(1), plain], BUNDLES);
    expect(result).toEqual({ stored: 1 });
    expect(await storedLines()).toEqual(["1:10"]);
    const stored = await prisma.upsellOrder.findFirstOrThrow();
    expect(stored).toMatchObject({ shop: SHOP, name: "#1", currency: "EUR" });
    expect(stored.orderedAt).toEqual(new Date("2026-02-15T10:23:00Z"));
  });

  it("changes nothing when the same batch is stored again", async () => {
    await storeOrders(SHOP, [order(1)], BUNDLES);
    await storeOrders(SHOP, [order(1)], BUNDLES);
    expect(await prisma.upsellOrder.count()).toBe(1);
    expect(await storedLines()).toEqual(["1:10"]);
  });

  it("replaces the lines when the order changed", async () => {
    await storeOrders(SHOP, [order(1, { lineItems: [line(10), line(11)] })], BUNDLES);
    await storeOrders(
      SHOP,
      [
        order(1, {
          updatedAt: "2026-02-17T08:00:00Z",
          cancelledAt: "2026-02-17T08:00:00Z",
          lineItems: [line(11, { currentQuantity: 0 }), line(12)],
        }),
      ],
      BUNDLES,
    );
    expect(await storedLines()).toEqual(["1:11", "1:12"]);
    const refunded = await prisma.upsellOrderLine.findFirstOrThrow({
      where: { lineItemId: "gid://shopify/LineItem/11" },
    });
    expect(refunded.currentQuantity).toBe(0);
    const stored = await prisma.upsellOrder.findFirstOrThrow();
    expect(stored.cancelledAt).toEqual(new Date("2026-02-17T08:00:00Z"));
  });

  it("keeps the stored version when an older one arrives", async () => {
    await storeOrders(SHOP, [order(1, { updatedAt: "2026-02-17T08:00:00Z" })], BUNDLES);
    await storeOrders(
      SHOP,
      [order(1, { updatedAt: "2026-02-16T08:00:00Z", lineItems: [line(99)] })],
      BUNDLES,
    );
    expect(await storedLines()).toEqual(["1:10"]);
  });

  it("removes an order that no longer qualifies", async () => {
    await storeOrders(SHOP, [order(1), order(2)], BUNDLES);
    await storeOrders(
      SHOP,
      [order(1, { lineItems: [line(10, { customAttributes: [] })] })],
      BUNDLES,
    );
    expect(await storedLines()).toEqual(["2:20"]);
    expect(await prisma.upsellOrder.count()).toBe(1);
  });

  it("keeps the same order id of two stores apart", async () => {
    await storeOrders(SHOP, [order(1)], BUNDLES);
    await storeOrders("two.myshopify.com", [order(1)], BUNDLES);
    await storeOrders(
      "two.myshopify.com",
      [order(1, { lineItems: [line(10, { customAttributes: [] })] })],
      BUNDLES,
    );
    const left = await prisma.upsellOrder.findMany();
    expect(left.map((row) => row.shop)).toEqual([SHOP]);
  });

  it("stores bundle discount lines with money as decimals", async () => {
    const bundle = order(1, {
      lineItems: [
        line(10, {
          customAttributes: [],
          quantity: 2,
          currentQuantity: 2,
          originalTotal: 39.98,
          discountAllocations: [{ amount: 6.01, name: "artduo" }],
        }),
      ],
    });
    await storeOrders(SHOP, [bundle], BUNDLES);
    const stored = await prisma.upsellOrderLine.findFirstOrThrow();
    expect(stored.isCartUpsell).toBe(false);
    expect(stored.bundleDiscounts).toEqual(["ARTDUO"]);
    expect(stored.originalTotal.toFixed(2)).toBe("39.98");
    expect(stored.discountTotal.toFixed(2)).toBe("6.01");
  });
});

describe.skipIf(!hasTestDatabase)("bundle discount names", () => {
  beforeEach(resetStatistics);

  it("starts with the seeded names", async () => {
    expect(await loadBundleDiscountNames()).toEqual([
      "ARTDUO",
      "CUSHIONDUO",
      "GYMDUO",
      "JUNGLEDUO",
      "KISSENDUO",
    ]);
  });

  it("replaces the list, normalizes names and asks every store to load again", async () => {
    await prisma.shop.create({
      data: { shop: SHOP, upsellSyncedUntil: new Date() },
    });
    const saved = await replaceBundleDiscountNames([" artduo ", "NewDuo", "ARTDUO", ""]);
    expect(saved).toEqual(["ARTDUO", "NEWDUO"]);
    expect(await loadBundleDiscountNames()).toEqual(["ARTDUO", "NEWDUO"]);
    const shop = await prisma.shop.findUniqueOrThrow({ where: { shop: SHOP } });
    expect(shop.upsellSyncedUntil).toBeNull();
  });
});
