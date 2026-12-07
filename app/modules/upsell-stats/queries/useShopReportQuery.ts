import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { fetchJson } from "../../../utils/fetchJson";
import type { ShopReportView } from "../reportViews.server";
import type { OrdersRequest } from "./keys";
import { filterParams, upsellStatsKeys } from "./keys";
import { COLLECTING_REFETCH_MS } from "./useSummaryQuery";

export function useShopReportQuery(request: OrdersRequest, initialData?: ShopReportView) {
  return useQuery({
    queryKey: upsellStatsKeys.orders(request),
    queryFn: () => {
      const params = filterParams(request.filter);
      params.set("shop", request.shop);
      params.set("page", String(request.page));
      params.set("sort", request.sort);
      params.set("direction", request.descending ? "desc" : "asc");
      return fetchJson<ShopReportView>(`/api/upsell-stats/orders?${params}`);
    },
    initialData,
    placeholderData: keepPreviousData,
    refetchInterval: (query) =>
      query.state.data?.shop.collecting ? COLLECTING_REFETCH_MS : false,
  });
}
