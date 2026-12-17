'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { UserPlus, Users } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useAssignments, useSites, useWallets, useWorkers } from '@/lib/hooks';
import { inr } from '@/lib/format';
import { Page, TopBar, OfflineBanner } from '@/components/shell';
import { Badge, Chip, Empty, Spinner } from '@/components/ui';

export default function WorkersPage() {
  const { t } = useI18n();
  const workers = useWorkers();
  const sites = useSites();
  const assignments = useAssignments({ activeOnly: true });
  const wallets = useWallets();
  const [site, setSite] = useState<string | null>(null);
  const rows = useMemo(() => (workers.data ?? [])
    .filter((w) => !site || (assignments.data ?? []).some((a) => a.worker_id === w.id && a.site_id === site))
    .map((w) => {
      const ws = (wallets.data ?? []).filter((x) => x.worker_id === w.id);
      return {
        w,
        held: ws.reduce((a, x) => a + x.advance_held, 0),
        pending: ws.reduce((a, x) => a + x.pending_count, 0),
        owed: ws.reduce((a, x) => a + x.reimbursement_owed, 0),
        siteNames: (assignments.data ?? []).filter((a) => a.worker_id === w.id).map((a) => sites.data?.find((s) => s.id === a.site_id)?.name).filter(Boolean),
      };
    }), [workers.data, wallets.data, assignments.data, sites.data, site]);
  return (
    <>
      <TopBar back={false} title={t('tabs.workers')} right={<Link href="/owner/workers/new" className="mr-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-3 font-semibold text-accent hover:bg-accent-soft"><UserPlus className="size-5" aria-hidden />{t('workersScreen.add')}</Link>} />
      <OfflineBanner />
      <Page>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none]">
          <Chip label={t('common.all')} selected={!site} onClick={() => setSite(null)} />
          {(sites.data ?? []).filter((s) => !s.archived_at).map((s) => <Chip key={s.id} label={s.name} selected={site === s.id} onClick={() => setSite(s.id)} />)}
        </div>
        {workers.isLoading ? <Spinner /> : !rows.length ? <Empty icon={Users} title={t('workersScreen.empty')} /> : (
          <ul className="divide-y divide-line">
            {rows.map(({ w, held, pending, owed, siteNames }) => (
              <li key={w.id}>
                <Link href={`/owner/workers/${w.id}`} className="flex min-h-16 items-center gap-3 py-3">
                  <span className="flex size-10 items-center justify-center rounded-full bg-sunken font-semibold text-ink-2">{w.full_name.slice(0, 1)}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{w.full_name}</span><span className="block truncate text-sm text-muted">{siteNames.join(', ') || t('worker.noSite')}</span></span>
                  <span className="flex flex-col items-end gap-1">
                    <span className="num font-semibold">{inr(held)}</span>
                    {!w.active ? <Badge tone="danger" label={t('workersScreen.inactive')} /> : pending ? <Badge tone="warning" label={`${pending} ${t('statuses.pending')}`} /> : owed > 0 ? <Badge tone="accent" label={`${t('workersScreen.owed')} ${inr(owed)}`} /> : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Page>
    </>
  );
}
