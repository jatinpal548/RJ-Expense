'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Building2, ClipboardList, MapPin, SendHorizontal, UserRound } from 'lucide-react';
import type { RangePreset } from '@rjps/shared';
import { useI18n } from '@/lib/i18n';
import { useRecordsPage, useSites, useSummary } from '@/lib/hooks';
import { categoryName, dateLabel, inr } from '@/lib/format';
import { Breakdown, Figure, RangeChips, rangeOf } from '@/components/finance';
import { RecordListItem } from '@/components/records';
import { PickerSheet } from '@/components/sheet';
import { OfflineBanner } from '@/components/shell';
import { BrandMark } from '@/components/brand';
import { rich } from '@/lib/rich';
import { categoryIconFor } from '@/components/icons';
import { Button, Notice, Panel, SectionTitle, Spinner } from '@/components/ui';

export default function OwnerHome() {
  const { t } = useI18n();
  const router = useRouter();
  const [range, setRange] = useState<RangePreset>('month');
  const [siteId, setSiteId] = useState<string | null>(null);
  const [sitePicker, setSitePicker] = useState(false);
  const { from, to } = rangeOf(range);
  const sites = useSites();
  const summary = useSummary({ from, to, siteId });
  const recent = useRecordsPage({ siteId, from, to }, 0);
  const s = summary.data;
  const siteName = siteId ? sites.data?.find((x) => x.id === siteId)?.name : t('owner.allSites');

  return (
    <>
      <OfflineBanner />
      <section className="bg-hero px-4 pt-[max(env(safe-area-inset-top),12px)] pb-6 text-hero-ink">
        <div className="mx-auto flex max-w-2xl flex-col gap-4">
          <div className="flex items-center gap-3 pt-2">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-white"><BrandMark size={38} className="h-auto" /></span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold tracking-[0.1em] text-hero-muted uppercase">RJ Power Solutions</p>
              <h1 className="text-2xl font-semibold">{rich(t('owner.greeting'))}</h1>
            </div>
            <Link href="/owner/profile" aria-label={t('profile.title')} className="flex size-12 items-center justify-center rounded-full hover:bg-hero-line"><UserRound className="size-6" aria-hidden /></Link>
          </div>
          <RangeChips dark value={range} onChange={setRange} />
          <button type="button" onClick={() => setSitePicker(true)} className="inline-flex min-h-10 w-fit items-center gap-2 rounded-full border border-hero-line px-3.5 text-sm font-medium">
            <MapPin className="size-4" aria-hidden />{siteName}
          </button>
          {summary.isLoading ? <Spinner /> : s ? (
            <div className="flex flex-col gap-5">
              <p className="text-xs text-hero-muted">{rich(t('owner.flowsNote'))}</p>
              <div className="flex flex-wrap gap-5">
                <Figure hero big label={t('owner.totalPayments')} amount={s.period.advances - s.period.returns} />
                <Figure hero big label={t('owner.totalExpenses')} amount={s.period.company_expense + s.period.pending_amount}
                  sub={t('owner.expensesNote', { approved: inr(s.period.company_expense), pending: inr(s.period.pending_amount) })} />
              </div>
              <div className="h-px bg-hero-line" />
              <Figure hero label={t('owner.difference')} amount={s.period.advances - s.period.returns - s.period.worker_expense} sub={t('owner.differenceNote')} />
            </div>
          ) : <Notice tone="danger" text={t('common.somethingWrong')} action={<Button variant="secondary" onClick={() => summary.refetch()}>{t('common.retry')}</Button>} />}
        </div>
      </section>

      <main className="page-in mx-auto w-full max-w-2xl px-4 pb-10">
        <div className="flex flex-col gap-2 pt-4">
          <Button large icon={SendHorizontal} onClick={() => router.push('/owner/payment')}>{t('owner.recordPayment')}</Button>
          <div className="flex gap-2">
            <Button variant="secondary" icon={Building2} className="flex-1" onClick={() => router.push('/owner/expense')}>{t('owner.addExpense')}</Button>

          </div>
          {s && s.balances.pending_count > 0 ? (
            <Notice tone="warning" icon={ClipboardList} text={t('owner.reviewNow', { count: s.balances.pending_count })}
              action={<Button variant="ghost" onClick={() => router.push('/owner/records?pending=1')}>{t('records.reviewQueue')}</Button>} />
          ) : null}
        </div>
        {s ? (
          <>
            <SectionTitle title={t('owner.bySite')} />
            <Panel><Breakdown empty={t('owner.noActivity')} items={s.by_site.map((x) => ({ key: x.site_id, label: x.name, amount: x.company_expense, icon: MapPin }))} /></Panel>
            <SectionTitle title={t('owner.byWorker')} />
            <Panel>
              {s.by_worker.length ? (
                <ul className="divide-y divide-line">
                  {s.by_worker.map((w) => (
                    <li key={w.worker_id}>
                      <Link href={`/owner/workers/${w.worker_id}`} className="flex min-h-14 items-center gap-3 py-2">
                        <span className="min-w-0 flex-1 truncate font-semibold">{w.name}</span>
                        <span className="text-right text-sm"><span className="num block font-semibold">{inr(w.expenses + w.pending)}</span><span className="num block text-muted">{t('owner.totalPayments')}: {inr(w.payments)}</span></span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-muted">{t('owner.noActivity')}</p>}
            </Panel>
            <SectionTitle title={t('owner.byCategory')} />
            <Panel><Breakdown empty={t('owner.noActivity')} items={s.by_category.map((x) => ({ key: x.category_id ?? '-', label: categoryName(x.category_id, null, { en: x.name_en, hi: x.name_hi }), amount: x.company_expense, icon: categoryIconFor(x.category_id) }))} /></Panel>
            <SectionTitle title={t('owner.byDate')} />
            <Panel><Breakdown empty={t('owner.noActivity')} items={s.by_date.slice(0, 14).map((d) => ({ key: d.date, label: dateLabel(d.date, true), amount: d.company_expense }))} /></Panel>
          </>
        ) : null}
        <SectionTitle title={t('owner.recent')} action={<Link href="/owner/records" className="min-h-10 px-2 py-2 text-sm font-semibold text-accent">{t('common.showMore')}</Link>} />
        <div className="-mx-4 divide-y divide-line border-y border-line bg-surface">
          {(recent.data ?? []).slice(0, 6).map((r) => <RecordListItem key={r.id} r={r} href={`/owner/records/${r.id}`} />)}
          {!recent.isLoading && !recent.data?.length ? <p className="px-4 py-5 text-muted">{t('owner.noActivity')}</p> : null}
        </div>
      </main>

      <PickerSheet open={sitePicker} title={t('common.selectSite')} value={siteId ?? '__all'} onClose={() => setSitePicker(false)}
        options={[{ value: '__all', label: t('owner.allSites') }, ...(sites.data ?? []).map((x) => ({ value: x.id, label: x.name, sub: x.archived_at ? t('sitesScreen.archived') : x.location ?? undefined, icon: MapPin }))]}
        onPick={(v) => setSiteId(v === '__all' ? null : v)} />
    </>
  );
}
