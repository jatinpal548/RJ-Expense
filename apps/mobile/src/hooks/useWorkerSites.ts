import { useMemo } from 'react';
import { useAssignments, useSites, useWallets } from '../lib/queries';
import { useAuth } from '../lib/auth';

/** Active, non-archived sites for the signed-in worker with available advance per site (estimated after pending). */
export function useWorkerSites() {
  const { profile } = useAuth();
  const assignments = useAssignments({ activeOnly: true });
  const sites = useSites();
  const wallets = useWallets(profile?.id);
  const list = useMemo(() => (assignments.data ?? [])
    .map((a) => sites.data?.find((s) => s.id === a.site_id))
    .filter((s): s is NonNullable<typeof s> => !!s && !s.archived_at), [assignments.data, sites.data]);
  const available = (siteId: string | null) => {
    const w = wallets.data?.find((x) => x.site_id === siteId);
    return w ? w.advance_held - w.pending_advance : 0;
  };
  return { sites: list, available, loading: assignments.isLoading || sites.isLoading };
}
