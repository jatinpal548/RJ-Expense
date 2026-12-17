'use client';
import { useMemo } from 'react';
import { categoryIcon } from '@rjps/shared';
import { useQuery } from './query';
import {
  fetchAssignments, fetchCategories, fetchRecord, fetchRecordExtras, fetchRecords, fetchSites, fetchSummary, fetchWallets, fetchWorkers,
  type RecordFilters,
} from './api';
import { categoryName } from './format';
import { useSession } from './session';
import { useI18n } from './i18n';

const k = (name: string, v: unknown) => `${name}:${JSON.stringify(v ?? null)}`;
export const useSites = () => useQuery('sites', fetchSites);
export const useWorkers = (enabled = true) => useQuery(enabled ? 'workers' : null, fetchWorkers);
export const useCategories = () => useQuery('categories', fetchCategories);
export const useAssignments = (o: { workerId?: string; siteId?: string; activeOnly?: boolean } = {}) => useQuery(k('assignments', o), () => fetchAssignments(o));
export const useSummary = (f: { from?: string | null; to?: string | null; siteId?: string | null; workerId?: string | null }) => useQuery(k('summary', f), () => fetchSummary(f));
export const useWallets = (workerId?: string | null, siteId?: string | null) => useQuery(k('wallets', [workerId, siteId]), () => fetchWallets(workerId, siteId));
export const useRecordsPage = (f: RecordFilters, page: number) => useQuery(k(`records:${page}`, f), () => fetchRecords(f, page));
export const useRecord = (id: string | undefined) => useQuery(id ? `record:${id}` : null, () => fetchRecord(id!));
export const useRecordExtras = (id: string | undefined) => useQuery(id ? `record:${id}:extras` : null, () => fetchRecordExtras(id!));

export function useCategoryOptions() {
  const cats = useCategories();
  const { lang } = useI18n();
  return useMemo(
    () => (cats.data ?? []).filter((c) => c.active).map((c) => ({ id: c.id, label: categoryName(c.id, c), icon: c.is_system ? categoryIcon(c.id) : 'tag-outline' })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labels depend on the language
    [cats.data, lang],
  );
}

/** Active, non-archived sites for the signed-in worker and the available advance per site (after pending claims). */
export function useWorkerSites() {
  const { profile } = useSession();
  const assignments = useAssignments({ activeOnly: true });
  const sites = useSites();
  const wallets = useWallets(profile?.id);
  const list = useMemo(() => (assignments.data ?? []).map((a) => sites.data?.find((s) => s.id === a.site_id)).filter((s): s is NonNullable<typeof s> => !!s && !s.archived_at), [assignments.data, sites.data]);
  const available = (siteId: string | null) => {
    const w = wallets.data?.find((x) => x.site_id === siteId);
    return w ? w.advance_held - w.pending_advance : 0;
  };
  return { sites: list, available, loading: assignments.isLoading || sites.isLoading };
}
