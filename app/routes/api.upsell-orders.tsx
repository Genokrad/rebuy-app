import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";

import type { ReportLine, ReportOrder } from "../modules/upsell-stats/reports.server";
import { loadOrdersPage } from "../modules/upsell-stats/reports.server";
import {
  BadRequestError,
  parseFilter,
} from "../modules/upsell-stats/reportViews.server";
import { authenticate } from "../shopify.server";

const PAGE_SIZE = 500;

/**
 * GET /api/upsell-orders?from=2026-01-01&to=2026-03-31
 *   from, to            ISO dates in the store's timezone (default: last 30 days)
 *   include_refunds     "true" to keep cancelled orders (default: excluded)
 *   discount_names      comma-separated: count only these of the configured
 *                       bundle discounts (default: all configured)
 *
 * Kept for callers of the original endpoint, with the same JSON shape. It
 * used to run a Shopify bulk operation per request; it now reads the orders
 * the background collector stored, like /api/upsell-stats/orders (prefer that
 * one for new code: it pages, sorts and converts to USD). Differences from the
 * original figures: revenue is also net of refunded quantity, and a partially
 * refunded order is kept instead of dropped.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);

  let filter;
  try {
    const params = new URLSearchParams();
    for (const key of ["from", "to"]) {
      const value = url.searchParams.get(key);
      if (value !== null) params.set(key, value);
    }
    if (url.searchParams.get("include_refunds") === "true") {
      params.set("includeCancelled", "true");
    }
    filter = parseFilter(params);
  } catch (error) {
    if (error instanceof BadRequestError) {
      return json({ success: false, error: error.message }, { status: 400 });
    }
    throw error;
  }

  const onlyDiscounts = url.searchParams.get("discount_names");
  const allowed = onlyDiscounts
    ? new Set(
        onlyDiscounts
          .split(",")
          .map((name) => name.trim().toUpperCase())
          .filter(Boolean),
      )
    : null;
  const matched = (line: ReportLine) =>
    allowed ? line.bundleDiscounts.filter((name) => allowed.has(name)) : line.bundleDiscounts;

  const orders: ReportOrder[] = [];
  for (let page = 1; ; page += 1) {
    const result = await loadOrdersPage(session.shop, filter, {
      page,
      sort: "orderedAt",
      descending: false,
      pageSize: PAGE_SIZE,
    });
    orders.push(...result.orders);
    if (orders.length >= result.total || result.orders.length === 0) break;
  }

  const round2 = (amount: number) => Math.round(amount * 100) / 100;
  const rows = orders
    .map((order) => {
      const lines = order.lines.filter(
        (line) => line.isCartUpsell || matched(line).length > 0,
      );
      return {
        order_id: order.orderId,
        order_name: order.name,
        created_at: order.orderedAt,
        currency: order.currency,
        upsell_revenue: round2(lines.reduce((sum, line) => sum + line.netRevenue, 0)),
        discount_names: Array.from(new Set(lines.flatMap((line) => line.discountNames))),
        matched_discounts: Array.from(new Set(lines.flatMap(matched))),
        upsell_items: lines.map((line) => ({
          title: line.title,
          variant_id: line.variantId,
          sku: line.sku,
          quantity: line.quantity,
          unit_price: line.quantity > 0 ? round2(line.originalTotal / line.quantity) : 0,
          original_total: line.originalTotal,
          discount_amount: line.discountTotal,
          net_total: line.netRevenue,
          is_upsell: line.isCartUpsell,
          discount_names: line.discountNames,
          matched_discounts: matched(line),
        })),
      };
    })
    .filter((row) => row.upsell_items.length > 0);

  const breakdown = new Map<string, { currency: string; total_upsell_revenue: number; orders_count: number }>();
  for (const row of rows) {
    const entry = breakdown.get(row.currency) ?? {
      currency: row.currency,
      total_upsell_revenue: 0,
      orders_count: 0,
    };
    entry.total_upsell_revenue += row.upsell_revenue;
    entry.orders_count += 1;
    breakdown.set(row.currency, entry);
  }

  return json({
    success: true,
    from: filter.from,
    to: filter.to,
    currency_breakdown: Array.from(breakdown.values()).map((entry) => ({
      ...entry,
      total_upsell_revenue: round2(entry.total_upsell_revenue),
    })),
    orders: rows,
  });
}
