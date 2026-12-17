'use client';
import { Suspense, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { FileSpreadsheet, FileText, Share } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { buildXlsx, shareOrDownload } from '@/lib/report';
import { OfflineBanner, TopBar } from '@/components/shell';
import { ActionSheet } from '@/components/sheet';
import { RecordsBrowser, type BrowserState } from '@/components/RecordsBrowser';
import { Button, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';

function Inner() {
  const { t } = useI18n();
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const state = useRef<BrowserState | null>(null);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const xlsx = async () => {
    if (!state.current) return;
    setBusy(true);
    toast(t('records.exporting'), 'info');
    try { await shareOrDownload(await buildXlsx({ filters: state.current.filters, filterLabels: state.current.labels }), `RJPS-report-${new Date().toISOString().slice(0, 10)}.xlsx`); }
    catch { toast(t('records.exportFailed'), 'error'); } finally { setBusy(false); }
  };
  const pdf = () => {
    if (!state.current) return;
    sessionStorage.setItem('rjps-report', JSON.stringify({ filters: state.current.filters, filterLabels: state.current.labels }));
    router.push('/owner/report');
  };
  return (
    <>
      <TopBar back={false} title={t('records.title')} right={<Button variant="ghost" icon={Share} loading={busy} onClick={() => setMenu(true)}>{t('records.export')}</Button>} />
      <OfflineBanner />
      <RecordsBrowser key={params.toString()} owner initial={{ pendingOnly: params.get('pending') === '1', siteId: params.get('site'), workerId: params.get('worker') }} onState={(s) => { state.current = s; }} />
      <ActionSheet open={menu} title={t('records.export')} onClose={() => setMenu(false)} actions={[
        { label: t('records.exportPdf'), icon: FileText, onClick: pdf },
        { label: t('records.exportXlsx'), icon: FileSpreadsheet, onClick: () => void xlsx() },
      ]} />
    </>
  );
}
export default function OwnerRecords() { return <Suspense fallback={<Spinner />}><Inner /></Suspense>; }
