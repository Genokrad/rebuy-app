import type {
  ParsedLineItem,
  ParsedOrder,
  QualifyingLine,
  QualifyingOrder,
} from "./types";

// Hidden line item property the theme's cart slider stamps on /cart/add.js
// (goodevas2: assets/cart-side-suggestions.js). The Admin API returns it in
// customAttributes.
export const CART_UPSELL_PROPERTY_KEY = "_source";
export const CART_UPSELL_PROPERTY_VALUE = "cart_upsell";

// The one spelling of a bundle discount name used for matching and storage.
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

function classifyLine(
  line: ParsedLineItem,
  bundleDiscountNames: ReadonlySet<string>,
): QualifyingLine | null {
  const discountNames = Array.from(
    new Set(
      line.discountAllocations
        .map((allocation) => allocation.name)
        .filter((name): name is string => Boolean(name)),
    ),
  );
  const bundleDiscounts = Array.from(
    new Set(
      discountNames
        .map(normalizeDiscountName)
        .filter((name) => bundleDiscountNames.has(name)),
    ),
  );
  const isCartUpsell = isCartUpsellLine(line);
  if (!isCartUpsell && bundleDiscounts.length === 0) return null;

  const discountTotal = line.discountAllocations.reduce(
    (sum, allocation) => sum + allocation.amount,
    0,
  );

  return {
    lineItemId: line.id,
    title: line.title,
    sku: line.sku,
    variantId: line.variantId,
    quantity: line.quantity,
    currentQuantity: line.currentQuantity,
    originalTotal: toMoney(line.originalTotal),
    discountTotal: toMoney(discountTotal),
    isCartUpsell,
    bundleDiscounts,
    discountNames,
  };
}

// What we keep of an order: only the lines that are a cart slider add or
// carry a bundle discount. Null when the order has none — such an order is
// Shopify's alone and is not stored. `bundleDiscountNames` must already be
// normalized (normalizeDiscountName).
export function classifyOrder(
  order: ParsedOrder,
  bundleDiscountNames: ReadonlySet<string>,
): QualifyingOrder | null {
  const lines = order.lineItems
    .map((line) => classifyLine(line, bundleDiscountNames))
    .filter((line): line is QualifyingLine => line !== null);
  if (lines.length === 0) return null;

  return {
    orderId: order.id,
    name: order.name,
    orderedAt: new Date(order.createdAt),
    cancelledAt: order.cancelledAt ? new Date(order.cancelledAt) : null,
    currency: order.currencyCode,
    shopifyUpdatedAt: new Date(order.updatedAt),
    lines,
  };
}
