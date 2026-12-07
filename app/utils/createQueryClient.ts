import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";

import { reportClientError } from "../modules/error-log/reportClientError";

// Single place for client-side cache defaults. Created once per app instance
// in the app layout (routes/app.tsx).
export function createQueryClient(): QueryClient {
  return new QueryClient({
    // TEMPORARY (see model ErrorLog): a failed request of a statistics page.
    queryCache: new QueryCache({
      onError: (error, query) =>
        reportClientError("query", error, { queryKey: query.queryKey }),
    }),
    mutationCache: new MutationCache({
      onError: (error) => reportClientError("mutation", error),
    }),
    defaultOptions: {
      queries: {
        // Statistics change once an hour; 30s keeps filters snappy without
        // going stale for long.
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: 1,
      },
    },
  });
}
