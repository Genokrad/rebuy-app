import { Prisma } from "@prisma/client";

import prisma from "../../db.server";
import { rateOnDaySql } from "../fx-rates/fxRates.server";
import { idToGid } from "./shopifyIds";

// Which qualifying lines a report counts. A line can be both a slider add
// and a bundle; "all" counts it once.
export const REPORT_KINDS = ["all", "slider", "bundle"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export type ReportFilter = {
  // Inclusive days (YYYY-MM-DD) in each store's own timezone.
  from: string;
  to: string;
  kind: ReportKind;
  includeCancelled: boolean;
  // Count a bundle line only when it has one of these (upper-case) discounts;
  // slider lines are not affected. Absent: every configured bundle discount.
  onlyBundleDiscounts?: string[];
};

export const ORDER_SORTS = ["orderedAt", "revenue"] as const;
export type OrderSort = (typeof ORDER_SORTS)[number];

export type ShopCurrencyTotals = {
  shop: string;
  currency: string;
  ordersCount: number;
  revenue: number;
  sliderRevenue: number;
  bundleRevenue: number;
  // USD figures leave out orders without an exchange rate; how many there
  // are is in ordersWithoutRate.
  revenueUsd: number;
  sliderRevenueUsd: number;
  bundleRevenueUsd: number;
  ordersWithoutRate: number;
};

// Ids leave the database in Shopify's gid form (shopifyIds.ts).
export type ReportLine = {
  lineItemId: string;
  title: string;
  sku: string | null;
  variantId: string | null;
  quantity: number;
  currentQuantity: number;
  originalTotal: number;
  discountTotal: number;
  netRevenue: number;
  isCartUpsell: boolean;
  bundleDiscounts: string[];
  discountNames: string[];
};

export type ReportOrder = {
  orderId: string;
  name: string;
  orderedAt: string;
  cancelledAt: string | null;
  currency: string;
  revenue: number;
  // Null when there is no exchange rate for the order's currency and day.
  revenueUsd: number | null;
  // Money refunded on the whole order (any item, shipping, adjustments), in
  // shop currency. For reference; what revenue loses is in NET_REVENUE_SQL.
  refundedTotal: number;
  hasSlider: boolean;
  bundleDiscounts: string[];
  lines: ReportLine[];
};

export type OrdersPage = {
  orders: ReportOrder[];
  total: number;
  page: number;
  pageSize: number;
};

// THE definition of a line's net revenue, in shop currency. Every report
// figure is a sum of this expression. `d` is lineDiscountsSql, `so` the order.
//   1. price minus every discount, for the quantity that was not refunded
//      or removed;
//   2. less the line's share of money refunded without items: the order's
//      negative refund discrepancy, split over the order's items by value
//      (a line worth 20 % of the items carries 20 % of it). A discrepancy in
//      the merchant's favour (a restocking fee kept) belongs to returned
//      items and is not added to the ones that stayed.
const NET_REVENUE_SQL = Prisma.sql`GREATEST(0, COALESCE(
  (l."originalTotal" - d."discountTotal") * l."currentQuantity" / NULLIF(l."quantity", 0)
    * (1 + COALESCE(LEAST(so."refundDiscrepancy", 0) / NULLIF(so."itemsNetTotal", 0), 0)),
  0
))`;

// THE definition of a bundle line: it carries a discount whose name is on
// the bundle discount list now (narrowed to the asked names, if any). One
// row per line: the sum of its discounts, their names, and those of them
// that are bundle discounts.
function lineDiscountsSql(filter: ReportFilter): Prisma.Sql {
  const asked = filter.onlyBundleDiscounts
    ? Prisma.sql`AND ld."name" = ANY(${filter.onlyBundleDiscounts}::text[])`
    : Prisma.empty;
  return Prisma.sql`
    SELECT COALESCE(sum(ld."amount"), 0) AS "discountTotal",
           COALESCE(array_agg(ld."name" ORDER BY ld."name") FILTER (WHERE ld."name" <> ''), '{}'::text[]) AS "discountNames",
           COALESCE(array_agg(ld."name" ORDER BY ld."name") FILTER (WHERE b."name" IS NOT NULL ${asked}), '{}'::text[]) AS "bundleDiscounts"
    FROM "UpsellLineDiscount" ld
    LEFT JOIN "BundleDiscountName" b ON b."name" = ld."name"
    WHERE ld."shop" = l."shop" AND ld."orderId" = l."orderId" AND ld."lineItemId" = l."lineItemId"`;
}

function kindSql(kind: ReportKind): Prisma.Sql {
  if (kind === "slider") return Prisma.sql`l."isCartUpsell"`;
  if (kind === "bundle") return Prisma.sql`cardinality(d."bundleDiscounts") > 0`;
  // Stored lines are a superset (every discounted line): count only these.
  return Prisma.sql`(l."isCartUpsell" OR cardinality(d."bundleDiscounts") > 0)`;
}

// Orders of the filter, each with the factor that turns its amounts into USD
// (NULL without a rate), and their counted lines with net revenue. `shop`
// narrows to one store; null means every store.
function selectedSql(filter: ReportFilter, shop: string | null): Prisma.Sql {
  const usdRate = rateOnDaySql(Prisma.sql`'USD'`, Prisma.sql`d."fxDay"`);
  const ownRate = rateOnDaySql(Prisma.sql`o."currency"`, Prisma.sql`d."fxDay"`);
  return Prisma.sql`
    selected_orders AS (
      SELECT o."shop", o."orderId", o."name", o."orderedAt", o."cancelledAt", o."currency",
             o."itemsNetTotal", o."refundDiscrepancy",
             ${usdRate} / ${ownRate} AS "usdFactor"
      FROM "UpsellOrder" o
      JOIN "Shop" s ON s."shop" = o."shop"
      CROSS JOIN LATERAL (
        SELECT (o."orderedAt" AT TIME ZONE COALESCE(s."ianaTimezone", 'UTC'))::date AS "shopDay",
               (o."orderedAt" AT TIME ZONE 'UTC')::date AS "fxDay"
      ) d
      WHERE d."shopDay" BETWEEN ${filter.from}::date AND ${filter.to}::date
        -- Coarse bound so the (shop, orderedAt) index narrows the scan; no
        -- timezone is further than a day and a half from UTC.
        AND o."orderedAt" >= ${filter.from}::date - INTERVAL '2 days'
        AND o."orderedAt" < ${filter.to}::date + INTERVAL '3 days'
        AND (${filter.includeCancelled} OR o."cancelledAt" IS NULL)
        AND (${shop}::text IS NULL OR o."shop" = ${shop})
    ),
    selected_lines AS (
      SELECT l.*, d."discountTotal", d."discountNames", d."bundleDiscounts",
             ${NET_REVENUE_SQL} AS "net", so."usdFactor"
      FROM "UpsellOrderLine" l
      JOIN selected_orders so ON so."shop" = l."shop" AND so."orderId" = l."orderId"
      CROSS JOIN LATERAL (${lineDiscountsSql(filter)}) d
      WHERE ${kindSql(filter.kind)}
    )`;
}

// What a report reads through: the shared client, or the client of
// withReportSnapshot when several reads must agree with each other.
export type ReportClient = Pick<Prisma.TransactionClient, "$queryRaw">;

// Runs several report reads on one snapshot of the database, so a collector
// run writing meanwhile cannot make them disagree (a total that does not
// match its orders, an order on two pages).
export function withReportSnapshot<T>(read: (client: ReportClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(read, {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    maxWait: 10_000,
    timeout: 60_000,
  });
}

type TotalsRow = {
  shop: string;
  currency: string;
  ordersCount: bigint;
  revenue: Prisma.Decimal | null;
  sliderRevenue: Prisma.Decimal | null;
  bundleRevenue: Prisma.Decimal | null;
  revenueUsd: Prisma.Decimal | null;
  sliderRevenueUsd: Prisma.Decimal | null;
  bundleRevenueUsd: Prisma.Decimal | null;
  ordersWithoutRate: bigint;
};

const toNumber = (value: Prisma.Decimal | null): number =>
  value === null ? 0 : value.toNumber();

// Totals per store and currency (a store has one currency unless it changed
// it). Used by the all-stores table and by the cards of one store, so the two
// can never disagree.
export async function loadTotals(
  filter: ReportFilter,
  shop: string | null = null,
  client: ReportClient = prisma,
): Promise<ShopCurrencyTotals[]> {
  const rows = await client.$queryRaw<TotalsRow[]>(Prisma.sql`
    WITH ${selectedSql(filter, shop)}
    SELECT so."shop", so."currency",
      count(DISTINCT so."orderId") AS "ordersCount",
      round(sum(sl."net"), 2) AS "revenue",
      round(sum(sl."net") FILTER (WHERE sl."isCartUpsell"), 2) AS "sliderRevenue",
      round(sum(sl."net") FILTER (WHERE cardinality(sl."bundleDiscounts") > 0), 2) AS "bundleRevenue",
      round(sum(sl."net" * sl."usdFactor"), 2) AS "revenueUsd",
      round(sum(sl."net" * sl."usdFactor") FILTER (WHERE sl."isCartUpsell"), 2) AS "sliderRevenueUsd",
      round(sum(sl."net" * sl."usdFactor") FILTER (WHERE cardinality(sl."bundleDiscounts") > 0), 2) AS "bundleRevenueUsd",
      count(DISTINCT so."orderId") FILTER (WHERE so."usdFactor" IS NULL) AS "ordersWithoutRate"
    FROM selected_orders so
    JOIN selected_lines sl ON sl."shop" = so."shop" AND sl."orderId" = so."orderId"
    GROUP BY so."shop", so."currency"
    ORDER BY so."shop", so."currency"
  `);
  return rows.map((row) => ({
    shop: row.shop,
    currency: row.currency,
    ordersCount: Number(row.ordersCount),
    revenue: toNumber(row.revenue),
    sliderRevenue: toNumber(row.sliderRevenue),
    bundleRevenue: toNumber(row.bundleRevenue),
    revenueUsd: toNumber(row.revenueUsd),
    sliderRevenueUsd: toNumber(row.sliderRevenueUsd),
    bundleRevenueUsd: toNumber(row.bundleRevenueUsd),
    ordersWithoutRate: Number(row.ordersWithoutRate),
  }));
}

type OrderRow = {
  orderId: bigint;
  name: string;
  orderedAt: Date;
  cancelledAt: Date | null;
  currency: string;
  revenue: Prisma.Decimal;
  revenueUsd: Prisma.Decimal | null;
  refundedTotal: Prisma.Decimal;
  hasSlider: boolean;
  lines: Array<Omit<ReportLine, "originalTotal" | "discountTotal" | "netRevenue"> & {
    originalTotal: number;
    discountTotal: number;
    netRevenue: number;
  }>;
  total: bigint;
};

export const ORDERS_PAGE_SIZE = 25;

// One page of a store's orders with their counted lines. The revenue the
// table sorts by is the revenue it shows.
export async function loadOrdersPage(
  shop: string,
  filter: ReportFilter,
  options: { page: number; sort: OrderSort; descending: boolean; pageSize?: number },
  client: ReportClient = prisma,
): Promise<OrdersPage> {
  const pageSize = options.pageSize ?? ORDERS_PAGE_SIZE;
  const page = Math.max(1, Math.floor(options.page));
  const direction = options.descending ? Prisma.sql`DESC` : Prisma.sql`ASC`;
  const sortColumn =
    options.sort === "revenue" ? Prisma.sql`"revenue"` : Prisma.sql`"orderedAt"`;

  const rows = await client.$queryRaw<OrderRow[]>(Prisma.sql`
    WITH ${selectedSql(filter, shop)}
    SELECT so."orderId", so."name", so."orderedAt", so."cancelledAt", so."currency",
      round(sum(sl."net"), 2) AS "revenue",
      round(sum(sl."net") * so."usdFactor", 2) AS "revenueUsd",
      (SELECT COALESCE(sum(r."totalRefunded"), 0) FROM "UpsellRefund" r
        WHERE r."shop" = so."shop" AND r."orderId" = so."orderId") AS "refundedTotal",
      bool_or(sl."isCartUpsell") AS "hasSlider",
      json_agg(json_build_object(
        'lineItemId', 'gid://shopify/LineItem/' || sl."lineItemId",
        'title', sl."title",
        'sku', sl."sku",
        'variantId', 'gid://shopify/ProductVariant/' || sl."variantId",
        'quantity', sl."quantity",
        'currentQuantity', sl."currentQuantity",
        'originalTotal', sl."originalTotal",
        'discountTotal', sl."discountTotal",
        'netRevenue', round(sl."net", 2),
        'isCartUpsell', sl."isCartUpsell",
        'bundleDiscounts', sl."bundleDiscounts",
        'discountNames', sl."discountNames"
      ) ORDER BY sl."lineItemId") AS "lines",
      count(*) OVER () AS "total"
    FROM selected_orders so
    JOIN selected_lines sl ON sl."shop" = so."shop" AND sl."orderId" = so."orderId"
    GROUP BY so."shop", so."orderId", so."name", so."orderedAt", so."cancelledAt", so."currency", so."usdFactor"
    ORDER BY ${sortColumn} ${direction}, so."orderId" ${direction}
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
  `);

  return {
    page,
    pageSize,
    total: rows.length > 0 ? Number(rows[0].total) : await countOrders(shop, filter, client),
    orders: rows.map((row) => ({
      orderId: idToGid(row.orderId, "Order"),
      name: row.name,
      orderedAt: row.orderedAt.toISOString(),
      cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
      currency: row.currency,
      revenue: row.revenue.toNumber(),
      revenueUsd: row.revenueUsd === null ? null : row.revenueUsd.toNumber(),
      refundedTotal: row.refundedTotal.toNumber(),
      hasSlider: row.hasSlider,
      bundleDiscounts: Array.from(
        new Set(row.lines.flatMap((line) => line.bundleDiscounts)),
      ).sort(),
      lines: row.lines.map((line) => ({
        ...line,
        originalTotal: Number(line.originalTotal),
        discountTotal: Number(line.discountTotal),
        netRevenue: Number(line.netRevenue),
      })),
    })),
  };
}

// Only needed for a page past the end, where no row carries the total.
async function countOrders(
  shop: string,
  filter: ReportFilter,
  client: ReportClient,
): Promise<number> {
  const rows = await client.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
    WITH ${selectedSql(filter, shop)}
    SELECT count(DISTINCT sl."orderId") AS "total" FROM selected_lines sl
  `);
  return Number(rows[0]?.total ?? 0);
}

export type ShopSyncStatus = {
  shop: string;
  name: string | null;
  currency: string | null;
  ianaTimezone: string | null;
  disconnectedAt: string | null;
  // Everything Shopify changed before this moment is in the reports; null
  // until the first load finishes.
  syncedUntil: string | null;
  lastRun: {
    startedAt: string;
    finishedAt: string | null;
    error: string | null;
  } | null;
};

type StatusRow = {
  shop: string;
  name: string | null;
  currency: string | null;
  ianaTimezone: string | null;
  disconnectedAt: Date | null;
  upsellSyncedUntil: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  error: string | null;
};

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

// Every store with its collector state: the store picker and the "updated"
// column read the same rows.
export async function loadShopStatuses(): Promise<ShopSyncStatus[]> {
  const rows = await prisma.$queryRaw<StatusRow[]>(Prisma.sql`
    SELECT s."shop", s."name", s."currency", s."ianaTimezone", s."disconnectedAt",
           s."upsellSyncedUntil", r."startedAt", r."finishedAt", r."error"
    FROM "Shop" s
    LEFT JOIN LATERAL (
      SELECT "startedAt", "finishedAt", "error" FROM "UpsellSyncRun"
      WHERE "shop" = s."shop" ORDER BY "startedAt" DESC LIMIT 1
    ) r ON TRUE
    ORDER BY s."shop"
  `);
  return rows.map((row) => ({
    shop: row.shop,
    name: row.name,
    currency: row.currency,
    ianaTimezone: row.ianaTimezone,
    disconnectedAt: iso(row.disconnectedAt),
    syncedUntil: iso(row.upsellSyncedUntil),
    lastRun: row.startedAt
      ? { startedAt: row.startedAt.toISOString(), finishedAt: iso(row.finishedAt), error: row.error }
      : null,
  }));
}
