import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
    mutations: { retry: 0 },
  },
});

/** Everything that depends on financial records; invalidated after any write or realtime event. */
export const FINANCE_KEYS = [['summary'], ['wallets'], ['records'], ['record']] as const;

export function invalidateFinance() {
  for (const k of FINANCE_KEYS) queryClient.invalidateQueries({ queryKey: [...k] });
}
