import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  fetchAssignments, fetchCategories, fetchRecord, fetchRecordExtras, fetchRecords, fetchSites, fetchSummary, fetchWallets,
  fetchWorkers, PAGE_SIZE, type RecordFilters,
} from './api';

export const useSites = () => useQuery({ queryKey: ['sites'], queryFn: fetchSites });
export const useWorkers = (enabled = true) => useQuery({ queryKey: ['workers'], queryFn: fetchWorkers, enabled });
export const useCategories = () => useQuery({ queryKey: ['categories'], queryFn: fetchCategories, staleTime: 5 * 60_000 });
export const useAssignments = (opts: { workerId?: string; siteId?: string; activeOnly?: boolean } = {}) =>
  useQuery({ queryKey: ['assignments', opts], queryFn: () => fetchAssignments(opts) });

export const useSummary = (f: { from?: string | null; to?: string | null; siteId?: string | null; workerId?: string | null }) =>
  useQuery({ queryKey: ['summary', f], queryFn: () => fetchSummary(f) });

export const useWallets = (workerId?: string | null, siteId?: string | null) =>
  useQuery({ queryKey: ['wallets', workerId ?? null, siteId ?? null], queryFn: () => fetchWallets(workerId, siteId) });

export const useRecords = (f: RecordFilters) =>
  useInfiniteQuery({
    queryKey: ['records', f],
    queryFn: ({ pageParam }) => fetchRecords(f, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length < PAGE_SIZE ? undefined : all.length),
  });

export const useRecord = (id: string | undefined) =>
  useQuery({ queryKey: ['record', id], queryFn: () => fetchRecord(id!), enabled: !!id });

export const useRecordExtras = (id: string | undefined) =>
  useQuery({ queryKey: ['record', id, 'extras'], queryFn: () => fetchRecordExtras(id!), enabled: !!id });
