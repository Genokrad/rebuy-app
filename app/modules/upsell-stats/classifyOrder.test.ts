import { describe, expect, it } from "vitest";

import { classifyOrder } from "./classifyOrder";
import type { ParsedLineItem, ParsedOrder } from "./types";

const sliderAttribute = [{ key: "_source", value: "cart_upsell" }];

function line(overrides: Partial<ParsedLineItem> = {}): ParsedLineItem {
  return {
    id: "gid://shopify/LineItem/1",
    title: "Item",
    sku: "SKU-1",
    variantId: "gid://shopify/ProductVariant/1",
    quantity: 1,
    currentQuantity: overrides.quantity ?? 1,
    originalTotal: 10,
    discountAllocations: [],
    customAttributes: [],
    ...overrides,
  };
}

function order(lineItems: ParsedLineItem[]): ParsedOrder {
  return {
    id: "gid://shopify/Order/1",
    name: "#1001",
    createdAt: "2026-02-15T10:23:00Z",
    updatedAt: "2026-02-16T08:00:00Z",
    cancelledAt: null,
    currencyCode: "EUR",
    refundDiscrepancy: 0,
    refunds: [],
    lineItems,
  };
}

describe("classifyOrder", () => {
  it("returns null when no line is a slider add or has a discount", () => {
    const plain = line({ customAttributes: [{ key: "_source", value: "pdp" }] });
    const oldValue = line({
      id: "gid://shopify/LineItem/2",
      customAttributes: [{ key: "_source", value: "cart_upsell_old" }],
    });
    expect(classifyOrder(order([plain, oldValue]))).toBeNull();
  });

  it("keeps a cart slider line and drops the plain lines", () => {
    const result = classifyOrder(
      order([
        line({ id: "gid://shopify/LineItem/1" }),
        line({ id: "gid://shopify/LineItem/2", customAttributes: sliderAttribute }),
      ]),
    );
    expect(result?.lines).toEqual([
      expect.objectContaining({
        lineItemId: 2n,
        isCartUpsell: true,
        originalTotal: "10.00",
        discounts: [],
      }),
    ]);
  });

  it("keeps a line with any discount, whatever the bundle list says", () => {
    const result = classifyOrder(
      order([
        line({
          originalTotal: 40,
          quantity: 2,
          discountAllocations: [
            { amount: 6, name: " ArtDuo " },
            { amount: 1.5, name: "welcome10" },
          ],
        }),
      ]),
    );
    expect(result?.lines[0]).toMatchObject({
      isCartUpsell: false,
      originalTotal: "40.00",
      discounts: [
        { name: "ARTDUO", amount: "6.00" },
        { name: "WELCOME10", amount: "1.50" },
      ],
    });
  });

  it("sums allocations of one name and keeps an unnamed discount's amount", () => {
    const result = classifyOrder(
      order([
        line({
          discountAllocations: [
            { amount: 1, name: "ARTDUO" },
            { amount: 1, name: "artduo" },
            { amount: 0.5, name: null },
          ],
        }),
      ]),
    );
    expect(result?.lines[0].discounts).toEqual([
      { name: "", amount: "0.50" },
      { name: "ARTDUO", amount: "2.00" },
    ]);
  });

  it("carries the order's own facts and its refunds", () => {
    const parsed = order([line({ customAttributes: sliderAttribute })]);
    parsed.cancelledAt = "2026-02-17T00:00:00Z";
    parsed.refunds = [
      { id: "gid://shopify/Refund/7", createdAt: "2026-02-16T09:00:00Z", totalRefunded: 4.5 },
    ];
    expect(classifyOrder(parsed)).toMatchObject({
      orderId: 1n,
      name: "#1001",
      currency: "EUR",
      orderedAt: new Date("2026-02-15T10:23:00Z"),
      cancelledAt: new Date("2026-02-17T00:00:00Z"),
      shopifyUpdatedAt: new Date("2026-02-16T08:00:00Z"),
      refunds: [
        {
          refundId: 7n,
          refundedAt: new Date("2026-02-16T09:00:00Z"),
          totalRefunded: "4.50",
        },
      ],
    });
  });

  it("rounds floating point sums to cents", () => {
    const result = classifyOrder(
      order([
        line({
          customAttributes: sliderAttribute,
          originalTotal: 0.1 + 0.2,
          discountAllocations: [
            { amount: 0.1, name: "A" },
            { amount: 0.2, name: "A" },
          ],
        }),
      ]),
    );
    expect(result?.lines[0].originalTotal).toBe("0.30");
    expect(result?.lines[0].discounts).toEqual([{ name: "A", amount: "0.30" }]);
  });

  it("totals the net value of every line, kept or not, and keeps the discrepancy", () => {
    const parsed = order([
      // Kept: 40 − 4 = 36, one of two left → 18.
      line({
        customAttributes: sliderAttribute,
        originalTotal: 40,
        quantity: 2,
        currentQuantity: 1,
        discountAllocations: [{ amount: 4, name: "SALE" }],
      }),
      // Not kept, still part of the order: 62.
      line({ id: "gid://shopify/LineItem/2", originalTotal: 62 }),
    ]);
    parsed.refundDiscrepancy = -8;
    expect(classifyOrder(parsed)).toMatchObject({
      itemsNetTotal: "80.00",
      refundDiscrepancy: "-8.00",
    });
  });

  it("stores the numbers of Shopify's ids and refuses an id of another kind", () => {
    const result = classifyOrder(order([line({ customAttributes: sliderAttribute })]));
    expect(result?.lines[0]).toMatchObject({ lineItemId: 1n, variantId: 1n });

    const wrong = order([line({ id: "gid://shopify/Product/1", customAttributes: sliderAttribute })]);
    expect(() => classifyOrder(wrong)).toThrow('Expected a Shopify LineItem id, got "gid://shopify/Product/1"');
  });
});
