import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Clipboard from 'expo-clipboard';
import { useQueryClient } from '@tanstack/react-query';
import { usernameSchema } from '@rjps/shared';
import { useSites } from '../../lib/queries';
import { createWorker } from '../../lib/api';
import { errorKey } from '../../lib/errors';
import { generatePassword } from '../../lib/password';
import { useSync } from '../../lib/sync';
import { Header, Screen } from '../../components/layout';
import { Button, Checkbox, Field, Notice, SectionTitle, T } from '../../components/ui';
import { useToast } from '../../components/toast';
import { colors, space } from '../../theme/tokens';

export default function WorkerForm() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const { online } = useSync();
  const sites = useSites();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState(generatePassword());
  const [siteIds, setSiteIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});

  const onPhone = (v: string) => {
    const digits = v.replace(/[^0-9+ -]/g, '');
    if (!username || username === phone.replace(/\D/g, '')) setUsername(digits.replace(/\D/g, ''));
    setPhone(digits);
  };

  const save = async () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = t('expense.required');
    const u = usernameSchema.safeParse(username);
    if (!u.success) e.username = t('errors.invalid_username');
    if (password.length < 8) e.password = t('errors.password_too_short');
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true); setError(null);
    try {
      const res = await createWorker({ username: u.data!, full_name: name.trim(), phone: phone.trim() || null, password, site_ids: siteIds });
      qc.invalidateQueries({ queryKey: ['workers'] });
      qc.invalidateQueries({ queryKey: ['assignments'] });
      const creds = `${t('auth.username')}: ${String(res.username)}\n${t('auth.password')}: ${password}`;
      Alert.alert(t('workersScreen.created'), `${creds}\n\n${t('workersScreen.passwordHint')}`, [
        { text: t('workersScreen.copyCredentials'), onPress: () => { Clipboard.setStringAsync(creds); toast(t('common.copied')); router.back(); } },
        { text: t('common.done'), onPress: () => router.back() },
      ]);
    } catch (err) {
      setError(errorKey(err));
    } finally { setBusy(false); }
  };

  return (
    <Screen header={<Header title={t('workersScreen.add')} />} footer={<Button label={t('common.save')} large loading={busy} disabled={!online} onPress={save} />}>
      <View style={{ gap: space.lg, paddingTop: space.md }}>
        {!online ? <Notice text={t('common.onlineRequired')} /> : null}
        <Field label={t('workersScreen.name')} value={name} onChangeText={setName} maxLength={80} error={errs.name} autoFocus />
        <Field label={t('workersScreen.phone')} value={phone} onChangeText={onPhone} keyboardType="phone-pad" maxLength={16} optional={t('common.optional')} />
        <Field label={t('workersScreen.username')} value={username} onChangeText={(v) => setUsername(v.toLowerCase().replace(/\s/g, ''))} autoCapitalize="none" autoCorrect={false} hint={t('workersScreen.usernameHint')} error={errs.username} maxLength={32} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
          <Field style={{ flex: 1 }} label={t('workersScreen.password')} value={password} onChangeText={setPassword} autoCapitalize="none" autoCorrect={false} error={errs.password} maxLength={72} />
          <Button label={t('workersScreen.generate')} icon="refresh" variant="secondary" onPress={() => setPassword(generatePassword())} />
        </View>
        <T v="caption" color={colors.muted}>{t('workersScreen.passwordHint')}</T>
        <SectionTitle title={t('workersScreen.assignSites')} />
        {(sites.data ?? []).filter((s) => !s.archived_at).map((s) => (
          <Checkbox key={s.id} label={s.name} checked={siteIds.includes(s.id)} onChange={(c) => setSiteIds((x) => (c ? [...x, s.id] : x.filter((i) => i !== s.id)))} />
        ))}
        {error ? <Notice tone="danger" text={t(error)} /> : null}
      </View>
    </Screen>
  );
}
