import { useContext, useState } from 'react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { clearFeedCache } from './feedCache';

export const appQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 2, // 2 minutes for catalog/profile/feed reads
      gcTime: 1000 * 60 * 10, // Keep cache warm across back/forward navigation
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

/**
 * Clears viewer-scoped and personalized feed/profile queries on login/logout
 * so account state never leaks between sessions.
 */
export function clearViewerQueryCache() {
  appQueryClient.cancelQueries().catch(() => {});
  appQueryClient.clear();
  clearFeedCache();
}

/**
 * Safe React Query wrapper: uses ancestor `QueryClientProvider` when mounted
 * (full shared SPA cache) or an isolated ephemeral `QueryClient` fallback in
 * lightweight unit tests that render pages without `QueryClientProvider`.
 */
export function useSafeQuery(options) {
  const existingClient = useContext(QueryClientContext);
  const [fallbackClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 0,
            gcTime: 0,
            retry: false,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  return useQuery(
    options,
    existingClient || fallbackClient
  );
}

