import type { OrderSort, ReportFilter } from "../reports.server";

export type OrdersRequest = {
  shop: string;
  filter: ReportFilter;
  page: number;
  sort: OrderSort;
  descending: boolean;
};

// The only place query keys are built.
export const upsellStatsKeys = {
  all: ["upsell-stats"] as const,
  summary: (filter: ReportFilter) => ["upsell-stats", "summary", filter] as const,
  orders: (request: OrdersRequest) => ["upsell-stats", "orders", request] as const,
  settings: () => ["upsell-stats", "settings"] as const,
};

export function filterParams(filter: ReportFilter): URLSearchParams {
  const params = new URLSearchParams({ from: filter.from, to: filter.to, kind: filter.kind });
  if (filter.includeCancelled) params.set("includeCancelled", "true");
  return params;
}
