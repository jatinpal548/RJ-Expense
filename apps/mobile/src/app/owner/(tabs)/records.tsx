import React, { useCallback, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Header, Screen } from '../../../components/layout';
import { Button } from '../../../components/ui';
import { ActionSheet } from '../../../components/sheets';
import { RecordsBrowser, type BrowserState } from '../../../components/RecordsBrowser';
import { useToast } from '../../../components/toast';
import { exportPdf, exportXlsx } from '../../../lib/report';
import type { RecordRow } from '../../../lib/api';

export default function OwnerRecords() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ pending?: string; site?: string; worker?: string }>();
  const toast = useToast();
  const state = useRef<BrowserState | null>(null);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const open = useCallback((r: RecordRow) => router.push(`/owner/record/${r.id}`), []);

  const run = async (fn: typeof exportPdf) => {
    if (!state.current) return;
    setBusy(true);
    toast(t('records.exporting'), 'info');
    try { await fn({ filters: state.current.filters, filterLabels: state.current.labels }); }
    catch { toast(t('records.exportFailed'), 'error'); }
    finally { setBusy(false); }
  };

  return (
    <Screen scroll={false} padded={false} header={<Header back={false} title={t('records.title')} right={<Button label={t('records.export')} icon="export-variant" variant="ghost" loading={busy} onPress={() => setMenu(true)} />} />}>
      <RecordsBrowser
        key={`${params.pending ?? ''}-${params.site ?? ''}-${params.worker ?? ''}`}
        owner
        initial={{ pendingOnly: params.pending === '1', siteId: params.site ?? null, workerId: params.worker ?? null }}
        onOpen={open}
        onStateChange={(s) => { state.current = s; }}
      />
      <ActionSheet visible={menu} title={t('records.export')} onClose={() => setMenu(false)} actions={[
        { label: t('records.exportPdf'), icon: 'file-pdf-box', onPress: () => run(exportPdf) },
        { label: t('records.exportXlsx'), icon: 'microsoft-excel', onPress: () => run(exportXlsx) },
      ]} />
    </Screen>
  );
}
