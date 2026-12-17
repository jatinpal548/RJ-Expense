'use client';
import { useEffect, useMemo, useState } from 'react';
import { CalendarRange, Clock, FilterX, MapPin, Search, Shapes, TextSearch, UserRound, X } from 'lucide-react';
import type { RangePreset } from '@rjps/shared';
import { useI18n } from '@/lib/i18n';
import { useRecordsPage, useSites, useWorkers } from '@/lib/hooks';
import { PAGE_SIZE, type Kind, type RecordFilters } from '@/lib/api';
import { RANGES, rangeOf } from './finance';
import { RecordListItem } from './records';
import { PickerSheet } from './sheet';
import { Button, Chip, Empty, Spinner } from './ui';
import { DictationHint, MicButton, useFieldDictation } from './dictation';

const KINDS: Kind[] = ['advance', 'worker_expense', 'owner_expense', 'advance_return', 'reimbursement', 'reversal'];

function useDebounced<T>(v: T, ms: number) {
  const [d, setD] = useState(v);
  useEffect(() => { const id = setTimeout(() => setD(v), ms); return () => clearTimeout(id); }, [v, ms]);
  return d;
}

function RecordsPage({ filters, page, owner, onCount }: { filters: RecordFilters; page: number; owner: boolean; onCount: (page: number, n: number) => void }) {
  const q = useRecordsPage(filters, page);
  const n = q.data?.length;
  useEffect(() => { if (n !== undefined) onCount(page, n); }, [n, page, onCount]);
  if (q.isLoading) return page === 0 ? <Spinner /> : null;
  return <>{(q.data ?? []).map((r) => <RecordListItem key={r.id} r={r} showWorker={owner} href={`/${owner ? 'owner' : 'worker'}/records/${r.id}`} />)}</>;
}

export interface BrowserState { filters: RecordFilters; labels: string[] }

export function RecordsBrowser({ owner, initial, onState }: { owner: boolean; initial?: { pendingOnly?: boolean; siteId?: string | null; workerId?: string | null }; onState?: (s: BrowserState) => void }) {
  const { t } = useI18n();
  const sites = useSites();
  const workers = useWorkers(owner);
  const [search, setSearch] = useState('');
  const [range, setRange] = useState<RangePreset>('all');
  const [kind, setKind] = useState<Kind | null>(null);
  const [pendingOnly, setPendingOnly] = useState(!!initial?.pendingOnly);
  const [siteId, setSiteId] = useState<string | null>(initial?.siteId ?? null);
  const [workerId, setWorkerId] = useState<string | null>(initial?.workerId ?? null);
  const [picker, setPicker] = useState<'site' | 'worker' | 'type' | null>(null);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [pages, setPages] = useState(1);
  const q = useDebounced(search, 350);
  const dict = useFieldDictation(search, setSearch);
  const { from, to } = rangeOf(range);
  const filters = useMemo<RecordFilters>(() => ({ search: q, from, to, siteId, workerId: owner ? workerId : null, kinds: kind ? [kind] : undefined, pendingOnly }), [q, from, to, siteId, workerId, kind, pendingOnly, owner]);
  const key = JSON.stringify(filters);
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) { setLastKey(key); setPages(1); setCounts({}); }

  const siteName = siteId ? sites.data?.find((s) => s.id === siteId)?.name : null;
  const workerName = workerId ? workers.data?.find((w) => w.id === workerId)?.full_name : null;
  const labels = [t(`ranges.${range}`), siteName ?? t('owner.allSites'), workerName, kind ? t(`kinds.${kind}`) : null, pendingOnly ? t('records.pendingOnly') : null, q ? `"${q}"` : null].filter(Boolean) as string[];
  const labelKey = labels.join('|');
  useEffect(() => { onState?.({ filters, labels: labelKey.split('|') }); }, [key, labelKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const onCount = useMemo(() => (p: number, n: number) => setCounts((c) => (c[p] === n ? c : { ...c, [p]: n })), []);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const hasMore = counts[pages - 1] === PAGE_SIZE;
  const anyFilter = !!(kind || pendingOnly || siteId || workerId || range !== 'all' || q);

  return (
    <div className="flex flex-col">
      <div className="px-4 pt-3">
        <div className="flex min-h-12 items-center gap-2 rounded-xl border border-line-strong bg-surface px-3 focus-within:border-accent">
          <Search className="size-5 text-muted" aria-hidden />
          <input aria-label={t('common.search')} placeholder={t('records.searchPlaceholder')} value={search} onChange={(e) => setSearch(e.target.value)} className="min-w-0 flex-1 bg-transparent py-2 text-base focus:outline-none" />
          {search ? <button type="button" aria-label={t('common.close')} onClick={() => setSearch('')}><X className="size-5 text-faint" aria-hidden /></button> : null}
          <MicButton listening={dict.listening} onClick={dict.toggle} className="-mr-2" />
        </div>
        <DictationHint listening={dict.listening} error={dict.error} />
      </div>
      <div className="flex gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none]">
        <Chip label={t('records.pendingOnly')} icon={Clock} selected={pendingOnly} onClick={() => setPendingOnly(!pendingOnly)} />
        <Chip label={t(`ranges.${range}`)} icon={CalendarRange} selected={range !== 'all'} onClick={() => setRange(RANGES[(RANGES.indexOf(range) + 1) % RANGES.length]!)} />
        <Chip label={siteName ?? t('common.site')} icon={MapPin} selected={!!siteId} onClick={() => setPicker('site')} />
        {owner ? <Chip label={workerName ?? t('common.worker')} icon={UserRound} selected={!!workerId} onClick={() => setPicker('worker')} /> : null}
        {owner ? <Chip label={kind ? t(`kinds.${kind}`) : t('records.type')} icon={Shapes} selected={!!kind} onClick={() => setPicker('type')} /> : null}
        {anyFilter ? <Chip label={t('records.clearFilters')} icon={FilterX} onClick={() => { setKind(null); setPendingOnly(false); setSiteId(null); setWorkerId(null); setRange('all'); setSearch(''); }} /> : null}
      </div>
      <div className="divide-y divide-line border-y border-line bg-surface">
        {Array.from({ length: pages }, (_, i) => <RecordsPage key={`${key}-${i}`} filters={filters} page={i} owner={owner} onCount={onCount} />)}
      </div>
      {counts[0] === 0 && total === 0 ? <Empty icon={TextSearch} title={t('records.empty')} /> : null}
      {hasMore ? <div className="p-4"><Button variant="ghost" full onClick={() => setPages((p) => p + 1)}>{t('records.loadMore')}</Button></div> : null}
      <PickerSheet open={picker === 'site'} title={t('common.selectSite')} value={siteId ?? '__all'} onClose={() => setPicker(null)}
        options={[{ value: '__all', label: t('owner.allSites') }, ...(sites.data ?? []).map((s) => ({ value: s.id, label: s.name }))]} onPick={(v) => setSiteId(v === '__all' ? null : v)} />
      <PickerSheet open={picker === 'worker'} title={t('common.selectWorker')} value={workerId ?? '__all'} onClose={() => setPicker(null)}
        options={[{ value: '__all', label: t('common.all') }, ...(workers.data ?? []).map((w) => ({ value: w.id, label: w.full_name, sub: w.login_phone ?? w.username }))]} onPick={(v) => setWorkerId(v === '__all' ? null : v)} />
      <PickerSheet open={picker === 'type'} title={t('records.type')} value={kind ?? '__all'} onClose={() => setPicker(null)}
        options={[{ value: '__all', label: t('common.all') }, ...KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) }))]} onPick={(v) => setKind(v === '__all' ? null : (v as Kind))} />
    </div>
  );
}
