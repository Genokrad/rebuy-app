import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { fetchJson } from "../../../utils/fetchJson";
import type { ReportFilter } from "../reports.server";
import type { SummaryView } from "../reportViews.server";
import { filterParams, upsellStatsKeys } from "./keys";

// While a store is being collected its figures are still moving.
export const COLLECTING_REFETCH_MS = 5_000;

export function useSummaryQuery(filter: ReportFilter, initialData?: SummaryView) {
  return useQuery({
    queryKey: upsellStatsKeys.summary(filter),
    queryFn: () =>
      fetchJson<SummaryView>(`/api/upsell-stats/summary?${filterParams(filter)}`),
    initialData,
    placeholderData: keepPreviousData,
    refetchInterval: (query) =>
      query.state.data?.shops.some((shop) => shop.collecting)
        ? COLLECTING_REFETCH_MS
        : false,
  });
}
