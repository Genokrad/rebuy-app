import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchJson } from "../../../utils/fetchJson";
import type { SettingsView } from "../reportViews.server";
import { upsellStatsKeys } from "./keys";

export function useSettingsQuery() {
  return useQuery({
    queryKey: upsellStatsKeys.settings(),
    queryFn: () => fetchJson<SettingsView>("/api/upsell-stats/settings"),
  });
}

export function useSaveSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (bundleDiscountNames: string[]) =>
      fetchJson<SettingsView>("/api/upsell-stats/settings", {
        method: "PUT",
        body: JSON.stringify({ bundleDiscountNames }),
      }),
    // Reports apply the list when they are read: every cached figure is out of date.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: upsellStatsKeys.all }),
  });
}
