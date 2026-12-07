import type { ParsedLineItem, ParsedOrder } from "./types";

// Field set of the bulk query whose JSONL this file parses. Kept next to the
// parser so the two change together.
export function buildOrdersBulkQuery(searchQuery: string): string {
  return `
  {
    orders(query: ${JSON.stringify(searchQuery)}) {
      edges {
        node {
          id
          name
          createdAt
          updatedAt
          cancelledAt
          currencyCode
          refundDiscrepancySet { shopMoney { amount } }
          refunds {
            id
            createdAt
            totalRefundedSet { shopMoney { amount } }
          }
          lineItems(first: 250) {
            edges {
              node {
                id
                title
                sku
                quantity
                currentQuantity
                originalTotalSet { shopMoney { amount } }
                discountAllocations {
                  allocatedAmountSet { shopMoney { amount } }
                  discountApplication {
                    ... on DiscountCodeApplication { code }
                    ... on AutomaticDiscountApplication { title }
                    ... on ManualDiscountApplication { title }
                    ... on ScriptDiscountApplication { title }
                  }
                }
                variant { id }
                customAttributes { key value }
              }
            }
          }
        }
      }
    }
  }`;
}

// Shopify sends money as decimal strings and quantities as numbers. A value
// that is missing or not a number fails the run: writing 0 instead would be
// a wrong figure that looks like a right one.
function toNumber(value: unknown, what: string): number {
  const parsed = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isFinite(parsed)) {
    throw new Error(`Bulk result has no valid ${what}: ${JSON.stringify(value)}`);
  }
  return parsed;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function toLineItem(row: any): ParsedLineItem {
  const quantity = toNumber(row.quantity, "line quantity");
  return {
    id: String(row.id),
    title: row.title ?? "",
    sku: row.sku || null,
    variantId: row.variant?.id ?? null,
    quantity,
    // Absent only if Shopify drops the field: treat nothing as refunded.
    currentQuantity:
      row.currentQuantity === undefined || row.currentQuantity === null
        ? quantity
        : toNumber(row.currentQuantity, "line current quantity"),
    originalTotal: toNumber(row.originalTotalSet?.shopMoney?.amount, "line price"),
    discountAllocations: (row.discountAllocations ?? []).map(
      (allocation: any) => ({
        amount: toNumber(allocation.allocatedAmountSet?.shopMoney?.amount, "discount amount"),
        name:
          allocation.discountApplication?.code ??
          allocation.discountApplication?.title ??
          null,
      }),
    ),
    customAttributes: (row.customAttributes ?? []).map((attribute: any) => ({
      key: String(attribute.key ?? ""),
      value: String(attribute.value ?? ""),
    })),
  };
}

function toOrder(row: any): ParsedOrder {
  if (!row.id || !row.createdAt || !row.updatedAt || !row.currencyCode) {
    throw new Error(`Bulk result has an order row without required fields: ${row.id}`);
  }
  return {
    id: String(row.id),
    name: row.name ?? "",
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    cancelledAt: row.cancelledAt ?? null,
    currencyCode: row.currencyCode,
    refundDiscrepancy: toNumber(row.refundDiscrepancySet?.shopMoney?.amount, "refund discrepancy"),
    // A plain list on the order row, not a connection: it arrives inline.
    refunds: (row.refunds ?? []).map((refund: any) => {
      if (!refund?.id || !refund.createdAt) {
        throw new Error(`Bulk result has a refund without required fields on ${row.id}`);
      }
      return {
        id: String(refund.id),
        createdAt: refund.createdAt,
        totalRefunded: toNumber(refund.totalRefundedSet?.shopMoney?.amount, "refund total"),
      };
    }),
    lineItems: [],
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// Turns the JSONL of a bulk operation into orders, one at a time, so a large
// result never sits in memory whole. Shopify writes every child row after its
// parent, so an order is complete when the next order row (or the end)
// arrives. A line that is not JSON fails the run: a truncated download must
// not look like "no more orders".
export async function* parseBulkOrders(
  lines: AsyncIterable<string>,
): AsyncGenerator<ParsedOrder> {
  let current: ParsedOrder | null = null;
  for await (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const row = JSON.parse(line);
    if (row.__parentId) {
      if (!current || current.id !== row.__parentId) {
        throw new Error(
          `Bulk result has a line item outside its order: ${row.__parentId}`,
        );
      }
      current.lineItems.push(toLineItem(row));
      continue;
    }
    if (current) yield current;
    current = toOrder(row);
  }
  if (current) yield current;
}
