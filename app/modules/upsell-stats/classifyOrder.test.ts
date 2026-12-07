import { describe, expect, it } from "vitest";

import { classifyOrder } from "./classifyOrder";
import type { ParsedLineItem, ParsedOrder } from "./types";

const BUNDLES = new Set(["ARTDUO", "GYMDUO"]);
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
    lineItems,
  };
}

describe("classifyOrder", () => {
  it("returns null when no line qualifies", () => {
    const plain = line({
      discountAllocations: [{ amount: 1, name: "WELCOME10" }],
      customAttributes: [{ key: "_source", value: "pdp" }],
    });
    expect(classifyOrder(order([plain]), BUNDLES)).toBeNull();
  });

  it("keeps a cart slider line and drops the other lines", () => {
    const result = classifyOrder(
      order([
        line({ id: "gid://shopify/LineItem/1" }),
        line({ id: "gid://shopify/LineItem/2", customAttributes: sliderAttribute }),
      ]),
      BUNDLES,
    );
    expect(result?.lines.map((item) => item.lineItemId)).toEqual([
      "gid://shopify/LineItem/2",
    ]);
    expect(result?.lines[0]).toMatchObject({
      isCartUpsell: true,
      bundleDiscounts: [],
      originalTotal: "10.00",
      discountTotal: "0.00",
    });
  });

  it("keeps a line with a bundle discount, matched without regard to case", () => {
    const result = classifyOrder(
      order([
        line({
          originalTotal: 40,
          quantity: 2,
          discountAllocations: [
            { amount: 6, name: "ArtDuo" },
            { amount: 1.5, name: "WELCOME10" },
          ],
        }),
      ]),
      BUNDLES,
    );
    expect(result?.lines[0]).toMatchObject({
      isCartUpsell: false,
      bundleDiscounts: ["ARTDUO"],
      discountNames: ["ArtDuo", "WELCOME10"],
      originalTotal: "40.00",
      // Every discount on the line counts, not only the bundle one.
      discountTotal: "7.50",
    });
  });

  it("marks a line that is both a slider add and a bundle", () => {
    const result = classifyOrder(
      order([
        line({
          customAttributes: sliderAttribute,
          discountAllocations: [{ amount: 2, name: "GYMDUO" }],
        }),
      ]),
      BUNDLES,
    );
    expect(result?.lines[0]).toMatchObject({
      isCartUpsell: true,
      bundleDiscounts: ["GYMDUO"],
    });
  });

  it("lists a bundle discount once when it is allocated twice", () => {
    const result = classifyOrder(
      order([
        line({
          discountAllocations: [
            { amount: 1, name: "ARTDUO" },
            { amount: 1, name: "ARTDUO" },
          ],
        }),
      ]),
      BUNDLES,
    );
    expect(result?.lines[0].bundleDiscounts).toEqual(["ARTDUO"]);
    expect(result?.lines[0].discountTotal).toBe("2.00");
  });

  it("ignores an unnamed discount and a different _source value", () => {
    const result = classifyOrder(
      order([
        line({
          customAttributes: [{ key: "_source", value: "cart_upsell_old" }],
          discountAllocations: [{ amount: 1, name: null }],
        }),
      ]),
      BUNDLES,
    );
    expect(result).toBeNull();
  });

  it("carries the order's own facts", () => {
    const parsed = order([line({ customAttributes: sliderAttribute })]);
    parsed.cancelledAt = "2026-02-17T00:00:00Z";
    const result = classifyOrder(parsed, BUNDLES);
    expect(result).toMatchObject({
      orderId: "gid://shopify/Order/1",
      name: "#1001",
      currency: "EUR",
      orderedAt: new Date("2026-02-15T10:23:00Z"),
      cancelledAt: new Date("2026-02-17T00:00:00Z"),
      shopifyUpdatedAt: new Date("2026-02-16T08:00:00Z"),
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
            { amount: 0.2, name: "B" },
          ],
        }),
      ]),
      BUNDLES,
    );
    expect(result?.lines[0].originalTotal).toBe("0.30");
    expect(result?.lines[0].discountTotal).toBe("0.30");
  });
});
