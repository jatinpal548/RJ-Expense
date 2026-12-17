'use client';
import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { loadReport, statusLabel, summaryLines, type ReportInput } from '@/lib/report';
import type { RecordRow, Summary } from '@/lib/api';
import { categoryName, dateLabel, inr, kindLabel, recordCategory } from '@/lib/format';
import { TopBar } from '@/components/shell';
import { Button, Notice, Spinner } from '@/components/ui';

/**
 * Printable report. The browser renders Hindi correctly and "Save as PDF" (Android Chrome: Share → Print)
 * produces a real text PDF. Totals come from the same server functions as the dashboard.
 */
export default function ReportPage() {
  const { t } = useI18n();
  const [input] = useState<ReportInput | null>(() => {
    if (typeof window === 'undefined') return null;
    try { return JSON.parse(sessionStorage.getItem('rjps-report') ?? 'null'); } catch { return null; }
  });
  const [data, setData] = useState<{ summary: Summary; rows: RecordRow[]; generated: string } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!input) return;
    loadReport(input).then((d) => { setData(d); setTimeout(() => window.print(), 400); }).catch(() => setError(true));
  }, [input]);
  if (!input) return <><TopBar title={t('report.title')} /><Notice tone="danger" text={t('records.exportFailed')} /></>;
  return (
    <>
      <TopBar title={t('report.title')} right={<Button variant="ghost" icon={Printer} onClick={() => window.print()} disabled={!data}>{t('records.exportPdf')}</Button>} />
      {error ? <Notice tone="danger" text={t('records.exportFailed')} /> : !data ? <Spinner label={t('records.exporting')} /> : (
        <article className="mx-auto max-w-5xl bg-surface p-6 text-[13px] print:p-0">
          <h1 className="text-xl font-bold">RJ Power Solutions — {t('report.title')}</h1>
          <p className="text-muted">{t('report.filters')}: {input.filterLabels.join(' · ')}</p>
          <p className="text-muted">{t('report.generated')}: {data.generated} (IST)</p>
          <h2 className="mt-4 border-b border-line-strong pb-1 font-semibold">{t('report.summary')}</h2>
          <table className="w-full"><tbody>{summaryLines(data.summary).map(([k, v]) => <tr key={k} className="border-b border-line"><td className="py-1">{k}</td><td className="num py-1 text-right">{inr(v)}</td></tr>)}</tbody></table>
          <div className="mt-4 grid grid-cols-2 gap-6">
            <div><h2 className="border-b border-line-strong pb-1 font-semibold">{t('owner.bySite')}</h2>
              <table className="w-full"><tbody>{data.summary.by_site.map((s) => <tr key={s.site_id} className="border-b border-line"><td className="py-1">{s.name}</td><td className="num text-right">{inr(s.company_expense)}</td></tr>)}</tbody></table></div>
            <div><h2 className="border-b border-line-strong pb-1 font-semibold">{t('owner.byCategory')}</h2>
              <table className="w-full"><tbody>{data.summary.by_category.map((c) => <tr key={c.category_id ?? '-'} className="border-b border-line"><td className="py-1">{categoryName(c.category_id, null, { en: c.name_en, hi: c.name_hi })}</td><td className="num text-right">{inr(c.company_expense)}</td></tr>)}</tbody></table></div>
          </div>
          <h2 className="mt-4 border-b border-line-strong pb-1 font-semibold">{t('report.transactions')} ({data.rows.length})</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-sunken"><tr>{['common.date', 'records.type', 'common.worker', 'common.site', 'common.category', 'common.status', 'common.method', 'common.reference'].map((k) => <th key={k} className="px-1.5 py-1 font-semibold">{t(k)}</th>)}<th className="px-1.5 py-1 text-right font-semibold">{t('common.amount')}</th></tr></thead>
              <tbody>{data.rows.map((r) => (
                <tr key={r.id} className="border-b border-line align-top">
                  <td className="px-1.5 py-1 whitespace-nowrap">{dateLabel(r.business_date, true)}</td><td className="px-1.5 py-1">{kindLabel(r.kind)}</td><td className="px-1.5 py-1">{r.worker_name ?? '—'}</td>
                  <td className="px-1.5 py-1">{r.site_name}</td><td className="px-1.5 py-1">{r.category_id ? recordCategory(r) : '—'}</td><td className="px-1.5 py-1">{statusLabel(r)}</td>
                  <td className="px-1.5 py-1">{r.payment_method ? t(`methods.${r.payment_method}`) : '—'}</td><td className="px-1.5 py-1">{r.reference ?? ''}</td><td className="num px-1.5 py-1 text-right whitespace-nowrap">{inr(r.amount_paise)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="mt-4 text-muted">{t('report.noAttachments')}</p>
        </article>
      )}
    </>
  );
}
