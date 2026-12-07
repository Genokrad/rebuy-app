import { beforeEach, describe, expect, it } from "vitest";

import {
  loadBundleDiscountNames,
  removeOrdersMissingFromShopify,
  replaceBundleDiscountNames,
  storeOrders,
} from "../app/modules/upsell-stats/upsellStore.server";
import type { ParsedLineItem, ParsedOrder } from "../app/modules/upsell-stats/types";
import { hasTestDatabase, prisma, resetStatistics } from "./database";

const SHOP = "one.myshopify.com";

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
    refundDiscrepancy: 0,
    refunds: [],
    lineItems: [line(id * 10)],
    ...overrides,
  };
}

async function storedLines() {
  const rows = await prisma.upsellOrderLine.findMany({
    orderBy: [{ orderId: "asc" }, { lineItemId: "asc" }],
  });
  return rows.map((row) => `${row.orderId}:${row.lineItemId}`);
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
    const result = await storeOrders(SHOP, [order(1), plain]);
    expect(result).toEqual({ stored: 1 });
    expect(await storedLines()).toEqual(["1:10"]);
    const stored = await prisma.upsellOrder.findFirstOrThrow();
    expect(stored).toMatchObject({ shop: SHOP, name: "#1", currency: "EUR" });
    expect(stored.orderedAt).toEqual(new Date("2026-02-15T10:23:00Z"));
  });

  it("changes nothing when the same batch is stored again", async () => {
    await storeOrders(SHOP, [order(1)]);
    await storeOrders(SHOP, [order(1)]);
    expect(await prisma.upsellOrder.count()).toBe(1);
    expect(await storedLines()).toEqual(["1:10"]);
  });

  it("replaces the lines when the order changed", async () => {
    await storeOrders(SHOP, [order(1, { lineItems: [line(10), line(11)] })]);
    await storeOrders(
      SHOP,
      [
        order(1, {
          updatedAt: "2026-02-17T08:00:00Z",
          cancelledAt: "2026-02-17T08:00:00Z",
          lineItems: [line(11, { currentQuantity: 0 }), line(12)],
        }),
      ],
    );
    expect(await storedLines()).toEqual(["1:11", "1:12"]);
    const refunded = await prisma.upsellOrderLine.findFirstOrThrow({
      where: { lineItemId: 11n },
    });
    expect(refunded.currentQuantity).toBe(0);
    const stored = await prisma.upsellOrder.findFirstOrThrow();
    expect(stored.cancelledAt).toEqual(new Date("2026-02-17T08:00:00Z"));
  });

  it("keeps the stored version when an older one arrives", async () => {
    await storeOrders(SHOP, [order(1, { updatedAt: "2026-02-17T08:00:00Z" })]);
    await storeOrders(
      SHOP,
      [order(1, { updatedAt: "2026-02-16T08:00:00Z", lineItems: [line(99)] })],
    );
    expect(await storedLines()).toEqual(["1:10"]);
  });

  it("removes an order that no longer qualifies", async () => {
    await storeOrders(SHOP, [order(1), order(2)]);
    await storeOrders(
      SHOP,
      [order(1, { lineItems: [line(10, { customAttributes: [] })] })],
    );
    expect(await storedLines()).toEqual(["2:20"]);
    expect(await prisma.upsellOrder.count()).toBe(1);
  });

  it("keeps the same order id of two stores apart", async () => {
    await storeOrders(SHOP, [order(1)]);
    await storeOrders("two.myshopify.com", [order(1)]);
    await storeOrders(
      "two.myshopify.com",
      [order(1, { lineItems: [line(10, { customAttributes: [] })] })],
    );
    const left = await prisma.upsellOrder.findMany();
    expect(left.map((row) => row.shop)).toEqual([SHOP]);
  });

  it("stores a discounted line with its discounts as rows", async () => {
    const discounted = order(1, {
      lineItems: [
        line(10, {
          customAttributes: [],
          quantity: 2,
          currentQuantity: 2,
          originalTotal: 39.98,
          discountAllocations: [
            { amount: 6.01, name: "artduo" },
            { amount: 1, name: "Welcome10" },
          ],
        }),
      ],
    });
    await storeOrders(SHOP, [discounted]);
    const stored = await prisma.upsellOrderLine.findFirstOrThrow({
      include: { discounts: { orderBy: { name: "asc" } } },
    });
    expect(stored.isCartUpsell).toBe(false);
    expect(stored.originalTotal.toFixed(2)).toBe("39.98");
    expect(stored.discounts.map((row) => [row.name, row.amount.toFixed(2)])).toEqual([
      ["ARTDUO", "6.01"],
      ["WELCOME10", "1.00"],
    ]);
  });

  it("replaces discounts and refunds with what the order has now", async () => {
    const refund = (id: number, total: number) => ({
      id: `gid://shopify/Refund/${id}`,
      createdAt: "2026-02-16T09:00:00Z",
      totalRefunded: total,
    });
    await storeOrders(SHOP, [
      order(1, {
        refunds: [refund(1, 5)],
        lineItems: [line(10, { discountAllocations: [{ amount: 2, name: "OLD" }] })],
      }),
    ]);
    await storeOrders(SHOP, [
      order(1, {
        updatedAt: "2026-02-17T08:00:00Z",
        refunds: [refund(1, 5), refund(2, 3.5)],
        lineItems: [line(10, { discountAllocations: [{ amount: 1, name: "NEW" }] })],
      }),
    ]);
    const discounts = await prisma.upsellLineDiscount.findMany();
    expect(discounts.map((row) => row.name)).toEqual(["NEW"]);
    const refunds = await prisma.upsellRefund.findMany({ orderBy: { refundId: "asc" } });
    expect(refunds.map((row) => row.totalRefunded.toFixed(2))).toEqual(["5.00", "3.50"]);
  });
});

describe.skipIf(!hasTestDatabase)("removeOrdersMissingFromShopify", () => {
  beforeEach(async () => {
    await resetStatistics();
    await prisma.shop.createMany({
      data: [{ shop: SHOP }, { shop: "two.myshopify.com" }],
    });
  });

  it("removes only this store's unseen orders placed since the bound", async () => {
    await storeOrders(SHOP, [
      order(1, { createdAt: "2026-01-01T00:00:00Z" }),
      order(2, { createdAt: "2026-02-10T00:00:00Z" }),
      order(3, { createdAt: "2026-02-11T00:00:00Z" }),
    ]);
    await storeOrders("two.myshopify.com", [order(4, { createdAt: "2026-02-11T00:00:00Z" })]);

    const removed = await removeOrdersMissingFromShopify(
      SHOP,
      new Date("2026-02-01T00:00:00Z"),
      new Date("2026-03-01T00:00:00Z"),
      [3n],
    );

    expect(removed).toBe(1);
    expect(await storedLines()).toEqual(["1:10", "3:30", "4:40"]);
  });

  it("removes everything since the bound when Shopify returned no order", async () => {
    await storeOrders(SHOP, [order(2, { createdAt: "2026-02-10T00:00:00Z" })]);
    expect(
      await removeOrdersMissingFromShopify(
        SHOP,
        new Date("2026-02-01T00:00:00Z"),
        new Date("2026-03-01T00:00:00Z"),
        [],
      ),
    ).toBe(1);
  });

  it("leaves an order placed after the read started", async () => {
    // Stored by another run while this read was going: absent from its
    // result, and still in Shopify.
    await storeOrders(SHOP, [order(2, { createdAt: "2026-03-01T00:00:05Z" })]);
    expect(
      await removeOrdersMissingFromShopify(
        SHOP,
        new Date("2026-02-01T00:00:00Z"),
        new Date("2026-03-01T00:00:00Z"),
        [],
      ),
    ).toBe(0);
    expect(await prisma.upsellOrder.count()).toBe(1);
  });

  it("refuses to remove a large share of what is stored", async () => {
    const orders = Array.from({ length: 30 }, (_, index) =>
      order(index + 1, { createdAt: "2026-02-10T00:00:00Z" }),
    );
    await storeOrders(SHOP, orders);
    const read = (seen: bigint[]) =>
      removeOrdersMissingFromShopify(
        SHOP,
        new Date("2026-02-01T00:00:00Z"),
        new Date("2026-03-01T00:00:00Z"),
        seen,
      );

    // Shopify answered with nothing at all: 30 of 30 would go.
    await expect(read([])).rejects.toThrow(/no trace of 30 of 30 stored orders/);
    expect(await prisma.upsellOrder.count()).toBe(30);
    // A few missing orders are a deletion in Shopify.
    expect(await read(Array.from({ length: 27 }, (_, index) => BigInt(index + 1)))).toBe(3);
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

  it("replaces the list and normalizes names without touching the watermark", async () => {
    const syncedUntil = new Date("2026-03-10T11:00:00.000Z");
    await prisma.shop.create({ data: { shop: SHOP, upsellSyncedUntil: syncedUntil } });
    const saved = await replaceBundleDiscountNames([" artduo ", "NewDuo", "ARTDUO", ""]);
    expect(saved).toEqual(["ARTDUO", "NEWDUO"]);
    expect(await loadBundleDiscountNames()).toEqual(["ARTDUO", "NEWDUO"]);
    const shop = await prisma.shop.findUniqueOrThrow({ where: { shop: SHOP } });
    expect(shop.upsellSyncedUntil).toEqual(syncedUntil);
  });

  it("ends as one of two lists saved at the same time, never a mix", async () => {
    for (let round = 0; round < 5; round += 1) {
      await Promise.all([
        replaceBundleDiscountNames(["A1", "A2", "A3"]),
        replaceBundleDiscountNames(["B1", "B2"]),
      ]);
      const names = (await loadBundleDiscountNames()).join(",");
      expect(["A1,A2,A3", "B1,B2"]).toContain(names);
    }
  });
});
