'use client';
import { use, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Archive, ListOrdered, Pencil, UserMinus, UserPlus } from 'lucide-react';
import type { RangePreset } from '@rjps/shared';
import { useI18n } from '@/lib/i18n';
import { useAssignments, useSites, useSummary, useWorkers } from '@/lib/hooks';
import { assignWorker, setSiteArchived, unassignWorker } from '@/lib/api';
import { errorKey } from '@/lib/errors';
import { invalidate } from '@/lib/query';
import { categoryName, inr } from '@/lib/format';
import { roman } from '@/lib/rich';
import { Page, TopBar } from '@/components/shell';
import { Breakdown, Figure, RangeChips, rangeOf } from '@/components/finance';
import { categoryIconFor } from '@/components/icons';
import { ConfirmSheet, PickerSheet } from '@/components/sheet';
import { Badge, Button, IconButton, Panel, SectionTitle, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';

export default function SiteDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const sites = useSites();
  const workers = useWorkers();
  const assignments = useAssignments({ siteId: id, activeOnly: true });
  const [range, setRange] = useState<RangePreset>('month');
  const { from, to } = rangeOf(range);
  const summary = useSummary({ from, to, siteId: id });
  const [picker, setPicker] = useState(false);
  const [confirm, setConfirm] = useState<null | { kind: 'archive' } | { kind: 'unassign'; workerId: string; name: string }>(null);
  const site = sites.data?.find((s) => s.id === id);
  if (!site) return <><TopBar title="" /><Spinner /></>;
  const assignedIds = new Set((assignments.data ?? []).map((a) => a.worker_id));
  const assigned = (workers.data ?? []).filter((w) => assignedIds.has(w.id));
  const available = (workers.data ?? []).filter((w) => !assignedIds.has(w.id) && w.active);
  const act = async (fn: () => Promise<unknown>) => {
    try { await fn(); invalidate(['assignments', 'sites']); } catch (e) { toast(t(errorKey(e)), 'error'); }
  };
  const s = summary.data;
  return (
    <>
      <TopBar title={site.name} subtitle={site.location ?? undefined} right={<IconButton icon={Pencil} label={t('sitesScreen.edit')} onClick={() => router.push(`/owner/sites/new?id=${site.id}`)} />} />
      <Page>
        {site.archived_at ? <div className="pt-3"><Badge label={t('sitesScreen.archived')} icon={Archive} /></div> : null}
        <div className="pt-3"><RangeChips value={range} onChange={setRange} /></div>
        <SectionTitle title={t('sitesScreen.expenseHere')} />
        <Panel>
          {s ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-4"><Figure label={t('owner.companyExpense')} amount={s.period.company_expense} /><Figure label={t('owner.totalPayments')} amount={s.period.advances - s.period.returns} /></div>
              <div className="flex flex-wrap gap-4"><Figure tone="warning" label={t('owner.pendingReview')} amount={s.period.pending_amount} /></div>
              <hr className="border-line" />
              <Breakdown empty={t('owner.noActivity')} items={s.by_category.map((x) => ({ key: x.category_id ?? '-', label: categoryName(x.category_id, null, { en: x.name_en, hi: x.name_hi }), amount: x.company_expense, icon: categoryIconFor(x.category_id) }))} />
            </div>
          ) : <Spinner />}
        </Panel>
        <SectionTitle title={t('sitesScreen.workersHere')} action={!site.archived_at ? <Button variant="ghost" icon={UserPlus} onClick={() => setPicker(true)}>{t('sitesScreen.assign')}</Button> : undefined} />
        {!assigned.length ? <p className="text-muted">{t('sitesScreen.noWorkers')}</p> : (
          <ul className="divide-y divide-line">
            {assigned.map((w) => {
              const bal = s?.by_worker.find((b) => b.worker_id === w.id);
              return (
                <li key={w.id} className="flex items-center gap-2">
                  <Link href={`/owner/workers/${w.id}`} className="flex min-h-16 flex-1 flex-col justify-center py-2">
                    <span className="font-semibold">{w.full_name}</span>
                    <span className="text-sm text-muted">{bal ? `${roman(t('owner.totalExpenses'))}: ${inr(bal.expenses + bal.pending)}` : w.login_phone ?? w.username}</span>
                  </Link>
                  <IconButton icon={UserMinus} label={t('sitesScreen.unassign')} className="text-danger" onClick={() => setConfirm({ kind: 'unassign', workerId: w.id, name: w.full_name })} />
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex flex-col gap-2 pt-6">
          <Button variant="secondary" icon={ListOrdered} onClick={() => router.push(`/owner/records?site=${site.id}`)}>{t('records.title')}</Button>
          <Button variant={site.archived_at ? 'secondary' : 'danger'} icon={Archive} onClick={() => setConfirm({ kind: 'archive' })}>{site.archived_at ? t('sitesScreen.unarchive') : t('sitesScreen.archive')}</Button>
        </div>
      </Page>
      <PickerSheet open={picker} title={t('sitesScreen.assign')} onClose={() => setPicker(false)} options={available.map((w) => ({ value: w.id, label: w.full_name, sub: w.login_phone ?? w.username }))} onPick={(wid) => act(() => assignWorker(wid, site.id))} />
      <ConfirmSheet open={!!confirm} onClose={() => setConfirm(null)} danger
        title={confirm?.kind === 'archive' ? (site.archived_at ? t('sitesScreen.unarchive') : t('sitesScreen.archive')) : t('sitesScreen.unassign')}
        message={confirm?.kind === 'archive' ? (site.archived_at ? '' : t('sitesScreen.archiveConfirm')) : confirm ? t('sitesScreen.unassignConfirm', { name: confirm.name }) : ''}
        confirmLabel={t('common.confirm')}
        onConfirm={() => {
          if (confirm?.kind === 'archive') void act(() => setSiteArchived(site.id, !site.archived_at));
          else if (confirm?.kind === 'unassign') void act(() => unassignWorker(confirm.workerId, site.id));
        }} />
    </>
  );
}
