import { QueryClient } from "@tanstack/react-query";

export const DEFAULT_METADATA_STALE_TIME_MS = 30_000;
export const DEFAULT_GC_TIME_MS = 5 * 60_000;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        staleTime: DEFAULT_METADATA_STALE_TIME_MS,
        gcTime: DEFAULT_GC_TIME_MS,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

export const queryClient = createQueryClient();
