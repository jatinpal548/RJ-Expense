import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { spokenAmount } from '@rjps/shared';
import { useAuth } from '../../../lib/auth';
import { useSync } from '../../../lib/sync';
import { useAssignments, useRecords, useSites, useWallets } from '../../../lib/queries';
import { inr } from '../../../lib/format';
import { currentLang } from '../../../lib/i18n';
import { speak, stopSpeaking } from '../../../lib/tts';
import { OfflineBanner } from '../../../components/layout';
import { RecordListItem } from '../../../components/records';
import { Button, Divider, Icon, IconButton, Notice, SectionTitle, T } from '../../../components/ui';
import { colors, radius, size, space } from '../../../theme/tokens';

export default function WorkerHome() {
  const { t } = useTranslation();
  const { profile } = useAuth();
  const { items, online, syncNow, syncing } = useSync();
  const wallets = useWallets(profile?.id);
  const assignments = useAssignments({ activeOnly: true });
  const sites = useSites();
  const recent = useRecords({});
  const [speaking, setSpeaking] = useState(false);

  const totals = useMemo(() => {
    const w = wallets.data ?? [];
    const sum = (k: 'advances_received' | 'approved_spend' | 'advance_held' | 'reimbursement_owed' | 'pending_amount' | 'pending_advance') => w.reduce((a, x) => a + x[k], 0);
    return { received: sum('advances_received'), spent: sum('approved_spend'), held: sum('advance_held'), owed: sum('reimbursement_owed'), pending: sum('pending_amount'), pendingAdv: sum('pending_advance') };
  }, [wallets.data]);
  const mySites = (assignments.data ?? []).map((a) => sites.data?.find((s) => s.id === a.site_id)?.name).filter(Boolean) as string[];
  const rows = recent.data?.pages[0]?.slice(0, 5) ?? [];

  const readAloud = () => {
    if (speaking) { stopSpeaking(); setSpeaking(false); return; }
    const lang = currentLang();
    const text = [
      t('worker.hello', { name: profile?.full_name ?? '' }),
      mySites.length ? t('worker.currentSite', { site: mySites.join(', ') }) : t('worker.noSite'),
      `${t('worker.remaining')}: ${spokenAmount(totals.held, lang)}`,
      totals.pending ? `${t('worker.pending')}: ${spokenAmount(totals.pending, lang)}` : '',
      totals.owed ? `${t('worker.owedToYou')}: ${spokenAmount(totals.owed, lang)}` : '',
      t('profile.instructions'),
    ].filter(Boolean).join('. ');
    setSpeaking(true);
    speak(text, lang, () => setSpeaking(false));
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <OfflineBanner />
      <ScrollView refreshControl={<RefreshControl refreshing={wallets.isRefetching} onRefresh={() => { wallets.refetch(); recent.refetch(); assignments.refetch(); }} colors={[colors.accent]} />} contentContainerStyle={{ paddingBottom: space.xxxl }}>
        <View style={st.top}>
          <View style={{ flex: 1 }}>
            <T v="title" accessibilityRole="header">{t('worker.hello', { name: profile?.full_name ?? '' })}</T>
            <T v="body" color={colors.muted}>{mySites.length ? t('worker.currentSite', { site: mySites.join(', ') }) : t('worker.noSite')}</T>
          </View>
          <IconButton icon={speaking ? 'stop-circle-outline' : 'volume-high'} label={speaking ? t('worker.stopReading') : t('worker.readAloud')} onPress={readAloud} color={colors.accent} />
        </View>

        {items.length ? (
          <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>
            <Notice tone="warning" icon="cloud-upload-outline" text={t('worker.unsynced', { count: items.length })}
              action={online ? <Button label={t('worker.sendNow')} variant="ghost" loading={syncing} onPress={() => syncNow()} /> : undefined} />
          </View>
        ) : null}

        <View style={st.balance} accessible accessibilityLabel={`${t('worker.remaining')}: ${inr(totals.held)}`}>
          <T v="label" color={colors.heroMuted}>{t('worker.remaining')}</T>
          <T v="display" num color={colors.heroText} style={{ fontSize: 40, lineHeight: 48 }}>{inr(totals.held)}</T>
          {totals.pendingAdv ? <T v="caption" color={colors.heroMuted}>{t('worker.estimatedAfterPending', { amount: inr(totals.held - totals.pendingAdv) })}</T> : null}
          <View style={st.balRow}>
            {[
              [t('worker.received'), totals.received],
              [t('worker.spent'), totals.spent],
              [t('worker.pending'), totals.pending],
            ].map(([label, v]) => (
              <View key={label as string} style={{ flex: 1, gap: 2 }}>
                <T v="caption" color={colors.heroMuted} numberOfLines={2}>{label as string}</T>
                <T v="bodyStrong" num color={colors.heroText} adjustsFontSizeToFit numberOfLines={1}>{inr(v as number)}</T>
              </View>
            ))}
          </View>
          {totals.owed > 0 ? <T v="label" color="#7FD8A4">{t('worker.owedToYou')}: {inr(totals.owed)}</T> : null}
        </View>

        <View style={st.actions}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('worker.speakCta')} onPress={() => router.push('/worker/voice')} style={({ pressed }) => [st.mic, pressed && { transform: [{ scale: 0.97 }], backgroundColor: colors.accentPressed }]}>
            <Icon name="microphone" size={48} color="#fff" />
            <T v="heading" color="#fff" style={{ textAlign: 'center' }}>{t('worker.speakCta')}</T>
          </Pressable>
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <Button large label={t('worker.addCta')} icon="pencil-plus-outline" variant="secondary" style={{ flex: 1, minHeight: 64 }} onPress={() => router.push('/worker/expense')} />
            <Button large label={t('worker.scanCta')} icon="camera-outline" variant="secondary" style={{ flex: 1, minHeight: 64 }} onPress={() => router.push({ pathname: '/worker/expense', params: { mode: 'scan' } })} />
          </View>
        </View>

        <View style={{ paddingHorizontal: space.lg }}>
          <SectionTitle title={t('worker.recent')} action={<Button label={t('common.showMore')} variant="ghost" onPress={() => router.push('/worker/records')} />} />
        </View>
        <View style={{ backgroundColor: colors.surface }}>
          {rows.length ? rows.map((r, i) => (
            <View key={r.id}>
              {i > 0 ? <Divider inset={space.lg + 52} /> : null}
              <RecordListItem r={r} showWorker={false} onPress={() => router.push(`/worker/record/${r.id}`)} />
            </View>
          )) : <T v="body" color={colors.muted} style={{ padding: space.lg }}>{recent.isLoading ? t('common.loading') : t('common.nothingHere')}</T>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.md },
  balance: { marginHorizontal: space.lg, backgroundColor: colors.heroBg, borderRadius: radius.lg, padding: space.xl, gap: space.xs },
  balRow: { flexDirection: 'row', gap: space.md, paddingTop: space.md, marginTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.heroLine },
  actions: { padding: space.lg, gap: space.md },
  mic: { backgroundColor: colors.accent, borderRadius: radius.lg, minHeight: size.micCta + 24, alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.lg },
});
