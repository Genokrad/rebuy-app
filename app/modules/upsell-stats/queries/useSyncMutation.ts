import { useMutation, useQueryClient } from "@tanstack/react-query";

import { fetchJson } from "../../../utils/fetchJson";
import { upsellStatsKeys } from "./keys";

// Starts a collector run for a store; the refetch then sees `collecting` and
// the queries poll until the run is over.
export function useSyncMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (shop: string) =>
      fetchJson<{ started: boolean }>("/api/upsell-stats/sync", {
        method: "POST",
        body: JSON.stringify({ shop }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: upsellStatsKeys.all }),
  });
}
