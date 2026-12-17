'use client';
import { useI18n } from '@/lib/i18n';
import { OfflineBanner, TopBar } from '@/components/shell';
import { RecordsBrowser } from '@/components/RecordsBrowser';

export default function WorkerRecords() {
  const { t } = useI18n();
  return (<><TopBar back={false} title={t('records.title')} /><OfflineBanner /><RecordsBrowser owner={false} /></>);
}
