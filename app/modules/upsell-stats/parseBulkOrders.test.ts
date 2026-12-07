import { describe, expect, it } from "vitest";

import { parseBulkOrders } from "./parseBulkOrders";
import type { ParsedOrder } from "./types";

async function* fromLines(lines: string[]): AsyncGenerator<string> {
  for (const line of lines) yield line;
}

async function parse(rows: unknown[]): Promise<ParsedOrder[]> {
  const orders: ParsedOrder[] = [];
  const lines = rows.map((row) =>
    typeof row === "string" ? row : JSON.stringify(row),
  );
  for await (const order of parseBulkOrders(fromLines(lines))) {
    orders.push(order);
  }
  return orders;
}

const orderRow = (id: number) => ({
  id: `gid://shopify/Order/${id}`,
  name: `#${id}`,
  createdAt: "2026-02-15T10:23:00Z",
  updatedAt: "2026-02-16T08:00:00Z",
  cancelledAt: null,
  currencyCode: "EUR",
  refundDiscrepancySet: { shopMoney: { amount: "0.0" } },
  refunds: [],
});

const lineRow = (orderId: number, id: number, extra: object = {}) => ({
  id: `gid://shopify/LineItem/${id}`,
  title: "Item",
  sku: "SKU",
  quantity: 2,
  currentQuantity: 1,
  originalTotalSet: { shopMoney: { amount: "20.00" } },
  discountAllocations: [
    {
      allocatedAmountSet: { shopMoney: { amount: "3.00" } },
      discountApplication: { code: "ARTDUO" },
    },
    {
      allocatedAmountSet: { shopMoney: { amount: "1.00" } },
      discountApplication: { title: "Automatic" },
    },
  ],
  variant: { id: "gid://shopify/ProductVariant/9" },
  customAttributes: [{ key: "_source", value: "cart_upsell" }],
  __parentId: `gid://shopify/Order/${orderId}`,
  ...extra,
});

describe("parseBulkOrders", () => {
  it("returns nothing for an empty result", async () => {
    expect(await parse([])).toEqual([]);
    expect(await parse(["", "  "])).toEqual([]);
  });

  it("groups line items under their order", async () => {
    const orders = await parse([
      orderRow(1),
      lineRow(1, 11),
      lineRow(1, 12),
      orderRow(2),
      orderRow(3),
      lineRow(3, 31),
    ]);
    expect(orders.map((order) => [order.id, order.lineItems.length])).toEqual([
      ["gid://shopify/Order/1", 2],
      ["gid://shopify/Order/2", 0],
      ["gid://shopify/Order/3", 1],
    ]);
  });

  it("reads amounts, discount names and attributes of a line", async () => {
    const [order] = await parse([orderRow(1), lineRow(1, 11)]);
    expect(order.lineItems[0]).toEqual({
      id: "gid://shopify/LineItem/11",
      title: "Item",
      sku: "SKU",
      variantId: "gid://shopify/ProductVariant/9",
      quantity: 2,
      currentQuantity: 1,
      originalTotal: 20,
      discountAllocations: [
        { amount: 3, name: "ARTDUO" },
        { amount: 1, name: "Automatic" },
      ],
      customAttributes: [{ key: "_source", value: "cart_upsell" }],
    });
  });

  it("tolerates missing optional parts of a line", async () => {
    const [order] = await parse([
      orderRow(1),
      {
        id: "gid://shopify/LineItem/11",
        title: "Item",
        quantity: 3,
        originalTotalSet: { shopMoney: { amount: "9.00" } },
        variant: null,
        __parentId: "gid://shopify/Order/1",
      },
    ]);
    expect(order.lineItems[0]).toMatchObject({
      sku: null,
      variantId: null,
      quantity: 3,
      currentQuantity: 3,
      discountAllocations: [],
      customAttributes: [],
    });
  });

  it("fails on a line that is not JSON", async () => {
    await expect(parse([orderRow(1), '{"id": "gid://shopify/Li'])).rejects.toThrow();
  });

  it("fails on a line item that does not follow its order", async () => {
    await expect(parse([orderRow(1), lineRow(2, 21)])).rejects.toThrow(
      /outside its order/,
    );
  });

  it("fails on an order row without required fields", async () => {
    await expect(parse([{ id: "gid://shopify/Order/1" }])).rejects.toThrow(
      /required fields/,
    );
  });

  it("reads the refunds listed on the order row", async () => {
    const [order] = await parse([
      JSON.stringify({
        id: "gid://shopify/Order/1",
        name: "#1",
        createdAt: "2026-03-01T10:00:00Z",
        updatedAt: "2026-03-02T10:00:00Z",
        cancelledAt: null,
        currencyCode: "EUR",
        refundDiscrepancySet: { shopMoney: { amount: "-2.50" } },
        refunds: [
          {
            id: "gid://shopify/Refund/5",
            createdAt: "2026-03-02T09:00:00Z",
            totalRefundedSet: { shopMoney: { amount: "12.50" } },
          },
        ],
      }),
    ]);
    expect(order.refunds).toEqual([
      { id: "gid://shopify/Refund/5", createdAt: "2026-03-02T09:00:00Z", totalRefunded: 12.5 },
    ]);
    expect(order.refundDiscrepancy).toBe(-2.5);
  });

  it("fails on money that is missing or not a number instead of reading it as zero", async () => {
    await expect(
      parse([orderRow(1), lineRow(1, 11, { originalTotalSet: { shopMoney: { amount: "n/a" } } })]),
    ).rejects.toThrow(/no valid line price/);
    await expect(
      parse([orderRow(1), lineRow(1, 11, { originalTotalSet: null })]),
    ).rejects.toThrow(/no valid line price/);
    await expect(
      parse([{ ...orderRow(1), refundDiscrepancySet: undefined }]),
    ).rejects.toThrow(/no valid refund discrepancy/);
  });
});
