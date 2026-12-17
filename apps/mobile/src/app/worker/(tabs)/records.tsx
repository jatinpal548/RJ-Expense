import React, { useCallback } from 'react';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Header, Screen } from '../../../components/layout';
import { RecordsBrowser } from '../../../components/RecordsBrowser';
import type { RecordRow } from '../../../lib/api';

export default function WorkerRecords() {
  const { t } = useTranslation();
  const open = useCallback((r: RecordRow) => router.push(`/worker/record/${r.id}`), []);
  return (
    <Screen scroll={false} padded={false} header={<Header back={false} title={t('records.title')} />}>
      <RecordsBrowser owner={false} onOpen={open} />
    </Screen>
  );
}
