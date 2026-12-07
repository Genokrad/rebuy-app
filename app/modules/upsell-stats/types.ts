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

export type ParsedRefund = {
  id: string;
  createdAt: string;
  // Money returned for the whole order by this refund.
  totalRefunded: number;
};

export type ParsedOrder = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  cancelledAt: string | null;
  currencyCode: string;
  // Suggested minus actual refund amount over all refunds of the order;
  // negative when the customer got more than the returned items were worth.
  refundDiscrepancy: number;
  refunds: ParsedRefund[];
  lineItems: ParsedLineItem[];
};

// What is stored of a line. Ids: the number of the Shopify gid. Money: decimal strings with two places, ready
// for a numeric column.
export type KeptLine = {
  lineItemId: bigint;
  title: string;
  sku: string | null;
  variantId: bigint | null;
  quantity: number;
  currentQuantity: number;
  originalTotal: string;
  isCartUpsell: boolean;
  // One entry per discount name on the line (normalized; '' when Shopify
  // gives none), amounts of the same name summed.
  discounts: Array<{ name: string; amount: string }>;
};

export type KeptOrder = {
  orderId: bigint;
  name: string;
  orderedAt: Date;
  cancelledAt: Date | null;
  currency: string;
  shopifyUpdatedAt: Date;
  // Net value of every line item of the order, kept or not.
  itemsNetTotal: string;
  refundDiscrepancy: string;
  refunds: Array<{ refundId: bigint; refundedAt: Date; totalRefunded: string }>;
  lines: KeptLine[];
};
