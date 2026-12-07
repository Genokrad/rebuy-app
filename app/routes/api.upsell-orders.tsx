import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";

import type { ReportFilter, ReportLine, ReportOrder } from "../modules/upsell-stats/reports.server";
import { loadOrdersPage, loadTotals, withReportSnapshot } from "../modules/upsell-stats/reports.server";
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

  let filter: ReportFilter;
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
  // The database picks the lines and sums them, with the same expression as
  // the statistics pages: nothing is added up again here.
  if (allowed) filter = { ...filter, onlyBundleDiscounts: Array.from(allowed) };

  // Every page and the totals from one snapshot of the database: a
  // collector run writing meanwhile cannot repeat or drop an order between
  // pages, or make the totals differ from the orders.
  const { orders, totals } = await withReportSnapshot(async (client) => {
    const orders: ReportOrder[] = [];
    for (let page = 1; ; page += 1) {
      const result = await loadOrdersPage(
        session.shop,
        filter,
        { page, sort: "orderedAt", descending: false, pageSize: PAGE_SIZE },
        client,
      );
      orders.push(...result.orders);
      if (orders.length >= result.total || result.orders.length === 0) break;
    }
    return { orders, totals: await loadTotals(filter, session.shop, client) };
  });

  const round2 = (amount: number) => Math.round(amount * 100) / 100;
  const rows = orders.map((order) => ({
    order_id: order.orderId,
    order_name: order.name,
    created_at: order.orderedAt,
    currency: order.currency,
    upsell_revenue: order.revenue,
    discount_names: Array.from(new Set(order.lines.flatMap((line) => line.discountNames))),
    matched_discounts: Array.from(new Set(order.lines.flatMap(matched))),
    upsell_items: order.lines.map((line) => ({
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
  }));

  return json({
    success: true,
    from: filter.from,
    to: filter.to,
    currency_breakdown: totals.map((row) => ({
      currency: row.currency,
      total_upsell_revenue: row.revenue,
      orders_count: row.ordersCount,
    })),
    orders: rows,
  });
}
