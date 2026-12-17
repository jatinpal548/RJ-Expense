import React, { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../lib/auth';
import { useSync } from '../lib/sync';
import { supabase } from '../lib/supabase';
import { setLanguage } from '../lib/i18n';
import { setMyLanguage } from '../lib/api';
import { removeQueued, retryItem } from '../lib/queue';
import { hindiVoiceAvailable, speak } from '../lib/tts';
import { APP_VERSION } from '../lib/config';
import { inr, dateLabel } from '../lib/format';
import { Header, Screen } from './layout';
import { Badge, Button, Divider, Field, ListRow, Notice, Segmented, SectionTitle, T } from './ui';
import { useToast } from './toast';
import { colors, space } from '../theme/tokens';

export function ProfileView({ tab }: { tab: boolean }) {
  const { t, i18n } = useTranslation();
  const { profile, signOut } = useAuth();
  const { items, online, syncNow, syncing, refresh } = useSync();
  const toast = useToast();
  const [pwd, setPwd] = useState('');
  const [pwd2, setPwd2] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [hiVoice, setHiVoice] = useState<boolean | null>(null);
  useEffect(() => { hindiVoiceAvailable().then(setHiVoice); }, []);

  const changeLang = async (l: 'hi' | 'en') => { await setLanguage(l); setMyLanguage(l).catch(() => undefined); };

  const changePassword = async () => {
    if (pwd.length < 8) { toast(t('errors.password_too_short'), 'error'); return; }
    if (pwd !== pwd2) { toast(t('auth.passwordMismatch'), 'error'); return; }
    setPwdBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pwd });
    setPwdBusy(false);
    if (error) toast(t('errors.unknown'), 'error');
    else { setPwd(''); setPwd2(''); toast(t('auth.passwordChanged')); }
  };

  const logout = () => {
    const n = items.length;
    Alert.alert(t('auth.logout'), n ? t('auth.logoutUnsynced', { count: n }) : t('auth.logoutConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      ...(n && online ? [{ text: t('sync.retry'), onPress: () => { syncNow(); } }] : []),
      { text: n ? t('auth.logoutAnyway') : t('auth.logout'), style: 'destructive' as const, onPress: async () => { await signOut(); router.replace('/login'); } },
    ]);
  };

  const discard = (id: string) => Alert.alert(t('sync.discard'), t('sync.discardConfirm'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('sync.discard'), style: 'destructive', onPress: async () => { if (profile) { await removeQueued(profile.id, id); refresh(); } } },
  ]);

  return (
    <Screen header={<Header back={!tab} title={t('profile.title')} />}>
      <View style={{ paddingTop: space.md, gap: space.xs }}>
        <T v="title">{profile?.full_name}</T>
        <T v="body" color={colors.muted}>@{profile?.username} · {profile ? t(`profile.role_${profile.role}`) : ''}</T>
      </View>

      <SectionTitle title={t('language.change')} />
      <Segmented large value={i18n.language === 'en' ? 'en' : 'hi'} onChange={changeLang} options={[{ value: 'hi', label: 'हिंदी' }, { value: 'en', label: 'English' }]} />

      <SectionTitle title={t('profile.sync')} action={items.length ? <Button label={t('sync.retry')} icon="cloud-upload-outline" variant="ghost" loading={syncing} disabled={!online} onPress={async () => { const r = await syncNow(); if (r.sent) toast(t('sync.sentCount', { count: r.sent })); }} /> : undefined} />
      {items.length === 0 ? <Notice tone="success" text={t('profile.allSynced')} /> : items.map((it, i) => (
        <View key={it.id}>
          {i > 0 ? <Divider /> : null}
          <ListRow
            title={`${inr(it.payload.amount_paise)} · ${t(`categories.${it.payload.category_id}`, { defaultValue: it.payload.category_id })}`}
            subtitle={[dateLabel(it.payload.business_date), it.status === 'failed' && it.last_error ? t('sync.conflict', { reason: t(it.last_error) }) : null].filter(Boolean).join(' · ')}
            right={<View style={{ alignItems: 'flex-end', gap: space.xs }}>
              <Badge label={t(`statuses.${it.status === 'failed' ? 'failed' : it.status === 'syncing' ? 'syncing' : 'queued'}`)} tone={it.status === 'failed' ? 'danger' : 'warning'} />
              {it.status === 'failed' ? (
                <View style={{ flexDirection: 'row', gap: space.xs }}>
                  <Button label={t('common.retry')} variant="ghost" onPress={async () => { await retryItem(it.id); syncNow(); }} />
                  <Button label={t('sync.discard')} variant="ghost" onPress={() => discard(it.id)} />
                </View>
              ) : null}
            </View>}
            chevron={false}
          />
        </View>
      ))}

      <SectionTitle title={t('profile.voiceCheck')} />
      {hiVoice === false ? <Notice tone="warning" text={t('profile.ttsMissing')} /> : null}
      <Button label={t('profile.readAloudAll')} icon="volume-high" variant="secondary" onPress={() => speak(t('profile.instructions'), i18n.language === 'en' ? 'en' : 'hi')} />

      <SectionTitle title={t('auth.changePassword')} />
      <View style={{ gap: space.md }}>
        <Field label={t('auth.currentPassword')} value={pwd} onChangeText={setPwd} secureTextEntry autoCapitalize="none" />
        <Field label={t('auth.repeatPassword')} value={pwd2} onChangeText={setPwd2} secureTextEntry autoCapitalize="none" />
        <Button label={t('auth.changePassword')} variant="secondary" loading={pwdBusy} disabled={!online || !pwd} onPress={changePassword} />
      </View>

      <View style={{ paddingTop: space.xxl, gap: space.md }}>
        <Button label={t('auth.logout')} icon="logout" variant="danger" onPress={logout} />
        <T v="caption" color={colors.subtle} style={{ textAlign: 'center' }}>{t('profile.appVersion', { version: APP_VERSION })}</T>
      </View>
    </Screen>
  );
}
