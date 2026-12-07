import { QueryClient } from "@tanstack/react-query";

// Single place for client-side cache defaults. Created once per app instance
// in the app layout (routes/app.tsx).
export function createQueryClient(): QueryClient {
  return new QueryClient({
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
