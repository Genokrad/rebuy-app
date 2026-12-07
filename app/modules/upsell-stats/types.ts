// Shapes shared by the collector (Shopify → database). Amounts are in the
// order's shop currency.

export type ParsedDiscountAllocation = {
  amount: number;
  // Discount code (code discounts) or title (automatic / manual / script).
  name: string | null;
};

export type ParsedLineItem = {
  id: string;
  title: string;
  sku: string | null;
  variantId: string | null;
  quantity: number;
  // Quantity left after refunds and order edits.
  currentQuantity: number;
  // Before discounts, for the ordered quantity.
  originalTotal: number;
  // Every discount allocated to the line. Order-level discounts are spread
  // over the lines by Shopify and appear here too.
  discountAllocations: ParsedDiscountAllocation[];
  customAttributes: Array<{ key: string; value: string }>;
};

export type ParsedOrder = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  cancelledAt: string | null;
  currencyCode: string;
  lineItems: ParsedLineItem[];
};

export type QualifyingLine = {
  lineItemId: string;
  title: string;
  sku: string | null;
  variantId: string | null;
  quantity: number;
  currentQuantity: number;
  // Decimal strings with two places, ready for a numeric column.
  originalTotal: string;
  discountTotal: string;
  isCartUpsell: boolean;
  bundleDiscounts: string[];
  discountNames: string[];
};

export type QualifyingOrder = {
  orderId: string;
  name: string;
  orderedAt: Date;
  cancelledAt: Date | null;
  currency: string;
  shopifyUpdatedAt: Date;
  lines: QualifyingLine[];
};
