import { gidToId } from "./shopifyIds";
import type { KeptLine, KeptOrder, ParsedLineItem, ParsedOrder } from "./types";

// Hidden line item property the theme's cart slider stamps on /cart/add.js
// (goodevas2: assets/cart-side-suggestions.js). The Admin API returns it in
// customAttributes.
export const CART_UPSELL_PROPERTY_KEY = "_source";
export const CART_UPSELL_PROPERTY_VALUE = "cart_upsell";

// The one spelling of a discount name, used for storage and for matching
// against the bundle discount list.
export function normalizeDiscountName(name: string): string {
  return name.trim().toUpperCase();
}

function isCartUpsellLine(line: ParsedLineItem): boolean {
  return line.customAttributes.some(
    (attribute) =>
      attribute.key === CART_UPSELL_PROPERTY_KEY &&
      attribute.value === CART_UPSELL_PROPERTY_VALUE,
  );
}

function toMoney(amount: number): string {
  return (Math.round(amount * 100) / 100).toFixed(2);
}

// Net value of a line as Shopify reports it now: price minus every discount,
// for the quantity left after refunds and order edits. The same formula as
// NET_REVENUE_SQL in reports.server.ts, here only to total a whole order.
function lineNet(line: ParsedLineItem): number {
  if (line.quantity <= 0) return 0;
  const discounts = line.discountAllocations.reduce(
    (sum, allocation) => sum + allocation.amount,
    0,
  );
  return ((line.originalTotal - discounts) * line.currentQuantity) / line.quantity;
}

function keepLine(line: ParsedLineItem): KeptLine | null {
  const isCartUpsell = isCartUpsellLine(line);
  if (!isCartUpsell && line.discountAllocations.length === 0) return null;

  const amountByName = new Map<string, number>();
  for (const allocation of line.discountAllocations) {
    const name = normalizeDiscountName(allocation.name ?? "");
    amountByName.set(name, (amountByName.get(name) ?? 0) + allocation.amount);
  }

  return {
    lineItemId: gidToId(line.id, "LineItem"),
    title: line.title,
    sku: line.sku,
    variantId: line.variantId === null ? null : gidToId(line.variantId, "ProductVariant"),
    quantity: line.quantity,
    currentQuantity: line.currentQuantity,
    originalTotal: toMoney(line.originalTotal),
    isCartUpsell,
    discounts: Array.from(amountByName, ([name, amount]) => ({
      name,
      amount: toMoney(amount),
    })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// What we keep of an order: the lines the cart slider added and the lines
// with any discount — a superset of what reports count, so that "is this a
// bundle discount" can be decided when a report is read, with the list of
// that moment. Null when the order has no such line: it is Shopify's alone
// and is not stored.
export function classifyOrder(order: ParsedOrder): KeptOrder | null {
  const lines = order.lineItems
    .map(keepLine)
    .filter((line): line is KeptLine => line !== null);
  if (lines.length === 0) return null;

  return {
    orderId: gidToId(order.id, "Order"),
    name: order.name,
    orderedAt: new Date(order.createdAt),
    cancelledAt: order.cancelledAt ? new Date(order.cancelledAt) : null,
    currency: order.currencyCode,
    shopifyUpdatedAt: new Date(order.updatedAt),
    itemsNetTotal: toMoney(
      Math.max(0, order.lineItems.reduce((sum, line) => sum + lineNet(line), 0)),
    ),
    refundDiscrepancy: toMoney(order.refundDiscrepancy),
    refunds: order.refunds.map((refund) => ({
      refundId: gidToId(refund.id, "Refund"),
      refundedAt: new Date(refund.createdAt),
      totalRefunded: toMoney(refund.totalRefunded),
    })),
    lines,
  };
}
