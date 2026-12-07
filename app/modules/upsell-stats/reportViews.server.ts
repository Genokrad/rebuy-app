import { json } from "@remix-run/node";
import prisma from "../../db.server";
import { latestFxDay } from "../fx-rates/fxRates.server";
import { ForbiddenError } from "./access.server";
import type {
  OrderSort,
  OrdersPage,
  ReportFilter,
  ReportKind,
  ShopCurrencyTotals,
  ShopSyncStatus,
} from "./reports.server";
import {
  ORDER_SORTS,
  REPORT_KINDS,
  loadOrdersPage,
  loadShopStatuses,
  loadTotals,
  withReportSnapshot,
} from "./reports.server";
import { loadBundleDiscountNames } from "./upsellStore.server";

// What the admin pages read. The same builders serve the route loaders (first
// paint) and the /api/upsell-stats/* routes (everything after), so a page
// never shows two versions of one figure.

export type ShopStatusView = ShopSyncStatus & {
  // A collector run for the store is going on in this server process.
  collecting: boolean;
};

export type SummaryView = {
  filter: ReportFilter;
  shops: Array<ShopStatusView & { totals: ShopCurrencyTotals[] }>;
  // Latest day exchange rates exist for; null before the first fetch.
  fxDay: string | null;
};

export type ShopReportView = {
  filter: ReportFilter;
  shop: ShopStatusView;
  totals: ShopCurrencyTotals[];
  orders: OrdersPage;
  sort: OrderSort;
  descending: boolean;
  fxDay: string | null;
};

export type SettingsView = {
  bundleDiscountNames: string[];
  // Whether the store the admin is open in may change the list (access.server.ts).
  canEdit: boolean;
};

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_RANGE_DAYS = 30;

// The request is wrong in a way the caller can fix: answered with HTTP 400.
export class BadRequestError extends Error {}

function isRealDay(value: string): boolean {
  if (!DAY_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function defaultRange(now: Date = new Date()): { from: string; to: string } {
  const from = new Date(now.getTime() - DEFAULT_RANGE_DAYS * 24 * 60 * 60 * 1000);
  return { from: from.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10) };
}

export function parseFilter(params: URLSearchParams, now: Date = new Date()): ReportFilter {
  const range = defaultRange(now);
  const from = params.get("from") ?? range.from;
  const to = params.get("to") ?? range.to;
  if (!isRealDay(from) || !isRealDay(to)) {
    throw new BadRequestError("`from` and `to` must be dates (YYYY-MM-DD)");
  }
  if (from > to) throw new BadRequestError("`from` must not be after `to`");

  const kind = (params.get("kind") ?? "all") as ReportKind;
  if (!REPORT_KINDS.includes(kind)) {
    throw new BadRequestError(`\`kind\` must be one of: ${REPORT_KINDS.join(", ")}`);
  }
  return { from, to, kind, includeCancelled: params.get("includeCancelled") === "true" };
}

export function parseOrdersOptions(params: URLSearchParams): {
  page: number;
  sort: OrderSort;
  descending: boolean;
} {
  const sort = (params.get("sort") ?? "orderedAt") as OrderSort;
  if (!ORDER_SORTS.includes(sort)) {
    throw new BadRequestError(`\`sort\` must be one of: ${ORDER_SORTS.join(", ")}`);
  }
  const page = Number(params.get("page") ?? "1");
  if (!Number.isInteger(page) || page < 1) {
    throw new BadRequestError("`page` must be a positive integer");
  }
  return { page, sort, descending: params.get("direction") !== "asc" };
}

// From the run journal, not from this process's memory: true whichever
// process is running the store.
const withCollecting = (status: ShopSyncStatus): ShopStatusView => ({
  ...status,
  collecting: status.lastRun !== null && status.lastRun.finishedAt === null,
});

// `onlyShop` narrows the summary to one store (a store that may not see the
// others); null means every store.
export async function buildSummary(
  filter: ReportFilter,
  onlyShop: string | null,
): Promise<SummaryView> {
  const [statuses, totals, fxDay] = await Promise.all([
    loadShopStatuses(),
    loadTotals(filter, onlyShop),
    latestFxDay(),
  ]);
  return {
    filter,
    fxDay,
    shops: statuses
      .filter((status) => onlyShop === null || status.shop === onlyShop)
      .map((status) => ({
        ...withCollecting(status),
        totals: totals.filter((row) => row.shop === status.shop),
      })),
  };
}

// Null when the store is not registered.
export async function buildShopReport(
  shop: string,
  filter: ReportFilter,
  options: { page: number; sort: OrderSort; descending: boolean },
): Promise<ShopReportView | null> {
  const status = (await loadShopStatuses()).find((row) => row.shop === shop);
  if (!status) return null;
  const [[totals, orders], fxDay] = await Promise.all([
    // The cards and the table from one snapshot: they add up even while the
    // collector is writing.
    withReportSnapshot(async (client) => [
      await loadTotals(filter, shop, client),
      await loadOrdersPage(shop, filter, options, client),
    ] as const),
    latestFxDay(),
  ]);
  return {
    filter,
    shop: withCollecting(status),
    totals,
    orders,
    sort: options.sort,
    descending: options.descending,
    fxDay,
  };
}

export async function buildSettings(canEdit: boolean): Promise<SettingsView> {
  return { bundleDiscountNames: await loadBundleDiscountNames(), canEdit };
}

export async function isConnectedShop(shop: string): Promise<boolean> {
  const row = await prisma.shop.findUnique({
    where: { shop },
    select: { disconnectedAt: true },
  });
  return Boolean(row) && row?.disconnectedAt === null;
}

// For the API routes: a BadRequestError becomes a 400 and a ForbiddenError
// a 403, with its message;
// anything else is rethrown.
export function badRequestResponse(error: unknown): Response {
  if (error instanceof ForbiddenError) {
    return json({ error: error.message }, { status: 403 });
  }
  if (error instanceof BadRequestError) {
    return json({ error: error.message }, { status: 400 });
  }
  throw error;
}
