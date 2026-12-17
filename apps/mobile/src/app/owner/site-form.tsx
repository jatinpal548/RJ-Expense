import React, { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import { useQueryClient } from '@tanstack/react-query';
import { useSites } from '../../lib/queries';
import { saveSite } from '../../lib/api';
import { errorKey } from '../../lib/errors';
import { Header, Screen } from '../../components/layout';
import { Button, Field, Notice } from '../../components/ui';
import { useToast } from '../../components/toast';
import { space } from '../../theme/tokens';

export default function SiteForm() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const sites = useSites();
  const existing = id ? sites.data?.find((s) => s.id === id) : undefined;
  const [siteId] = useState(id ?? Crypto.randomUUID());
  const [name, setName] = useState(existing?.name ?? '');
  const [location, setLocation] = useState(existing?.location ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();

  const save = async () => {
    if (!name.trim()) { setError('expense.required'); return; }
    setBusy(true); setError(null);
    try {
      await saveSite(siteId, name.trim(), location.trim() || null);
      await qc.invalidateQueries({ queryKey: ['sites'] });
      toast(t('sitesScreen.created'));
      router.back();
    } catch (e) { setError(errorKey(e)); } finally { setBusy(false); }
  };

  return (
    <Screen header={<Header title={id ? t('sitesScreen.edit') : t('sitesScreen.add')} />} footer={<Button label={t('common.save')} large loading={busy} onPress={save} />}>
      <View style={{ gap: space.lg, paddingTop: space.md }}>
        <Field label={t('sitesScreen.name')} value={name} onChangeText={setName} maxLength={80} autoFocus={!id} />
        <Field label={t('sitesScreen.location')} value={location} onChangeText={setLocation} maxLength={120} />
        {error ? <Notice tone="danger" text={t(error)} /> : null}
      </View>
    </Screen>
  );
}
