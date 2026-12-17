import React from 'react';
import { Alert, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Clipboard from 'expo-clipboard';
import { useQueryClient } from '@tanstack/react-query';
import { useAssignments, useSites, useWallets, useWorkers } from '../../../lib/queries';
import { resetWorkerPassword, setWorkerActive } from '../../../lib/api';
import { errorKey } from '../../../lib/errors';
import { dateLabel, inr } from '../../../lib/format';
import { generatePassword } from '../../../lib/password';
import { Header, Screen, ErrorState, Loading } from '../../../components/layout';
import { Card, Figure } from '../../../components/finance';
import { Badge, Button, Divider, ListRow, SectionTitle, T } from '../../../components/ui';
import { useToast } from '../../../components/toast';
import { colors, space } from '../../../theme/tokens';

export default function WorkerDetail() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const toast = useToast();
  const workers = useWorkers();
  const sites = useSites();
  const wallets = useWallets(id);
  const history = useAssignments({ workerId: id });
  const w = workers.data?.find((x) => x.id === id);

  if (workers.isLoading) return <Screen header={<Header title="" />}><Loading /></Screen>;
  if (!w) return <Screen header={<Header title="" />}><ErrorState message={t('errors.not_found')} /></Screen>;

  const ws = wallets.data ?? [];
  const sum = (k: 'advances_received' | 'approved_spend' | 'advance_held' | 'reimbursement_owed' | 'pending_amount' | 'pending_advance') => ws.reduce((a, x) => a + x[k], 0);
  const siteName = (sid: string) => sites.data?.find((s) => s.id === sid)?.name ?? '—';
  const held = sum('advance_held');

  const reset = () => Alert.alert(t('workersScreen.resetPassword'), w.full_name, [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('common.confirm'), onPress: async () => {
      const pwd = generatePassword();
      try {
        await resetWorkerPassword(w.id, pwd);
        const msg = t('workersScreen.resetDone', { name: w.full_name, password: pwd });
        Alert.alert(t('workersScreen.credentials'), `${t('auth.username')}: ${w.username}\n${msg}\n\n${t('workersScreen.passwordHint')}`, [
          { text: t('workersScreen.copyCredentials'), onPress: () => { Clipboard.setStringAsync(`${w.username} / ${pwd}`); toast(t('common.copied')); } },
          { text: t('common.done') },
        ]);
      } catch (e) { toast(t(errorKey(e)), 'error'); }
    } },
  ]);

  const toggle = () => Alert.alert(w.active ? t('workersScreen.deactivate') : t('workersScreen.activate'), w.active ? t('workersScreen.deactivateConfirm', { name: w.full_name }) : '', [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('common.confirm'), style: w.active ? 'destructive' : 'default', onPress: async () => {
      try { await setWorkerActive(w.id, !w.active); qc.invalidateQueries({ queryKey: ['workers'] }); } catch (e) { toast(t(errorKey(e)), 'error'); }
    } },
  ]);

  return (
    <Screen header={<Header title={w.full_name} subtitle={`@${w.username}${w.phone ? ' · ' + w.phone : ''}`} />}>
      {!w.active ? <Badge label={t('workersScreen.inactive')} tone="danger" /> : null}
      <SectionTitle title={t('workersScreen.ledger')} />
      <Card>
        <View style={{ gap: space.lg }}>
          <Figure big label={t('workersScreen.remaining')} amount={held} sub={sum('pending_advance') ? t('workersScreen.estimated', { amount: inr(held - sum('pending_advance')) }) : undefined} />
          <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
            <Figure label={t('workersScreen.received')} amount={sum('advances_received')} />
            <Figure label={t('workersScreen.spent')} amount={sum('approved_spend')} />
          </View>
          <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
            <Figure label={t('workersScreen.pending')} amount={sum('pending_amount')} tone="warning" />
            <Figure label={t('workersScreen.owed')} amount={sum('reimbursement_owed')} />
          </View>
        </View>
      </Card>

      {ws.length > 1 ? (
        <>
          <SectionTitle title={t('common.sites')} />
          {ws.map((x, i) => (
            <View key={x.site_id}>
              {i > 0 ? <Divider /> : null}
              <ListRow title={siteName(x.site_id)} subtitle={`${t('workersScreen.owed')}: ${inr(x.reimbursement_owed)}`} right={<T v="bodyStrong" num>{inr(x.advance_held)}</T>} chevron={false} />
            </View>
          ))}
        </>
      ) : null}

      <View style={{ gap: space.sm, paddingTop: space.xl }}>
        <Button label={t('owner.recordPayment')} icon="bank-transfer-out" onPress={() => router.push({ pathname: '/owner/payment', params: { worker: w.id } })} disabled={!w.active} />
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button label={t('owner.returnMoney')} icon="arrow-bottom-left" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/owner/return', params: { worker: w.id } })} />
          <Button label={t('owner.reimburse')} icon="cash-refund" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/owner/reimburse', params: { worker: w.id } })} />
        </View>
        <Button label={t('records.title')} icon="format-list-bulleted" variant="secondary" onPress={() => router.push({ pathname: '/owner/records', params: { worker: w.id } })} />
      </View>

      <SectionTitle title={t('workersScreen.history')} />
      {(history.data ?? []).map((a, i) => (
        <View key={a.id}>
          {i > 0 ? <Divider /> : null}
          <ListRow
            title={siteName(a.site_id)}
            subtitle={[t('workersScreen.since', { date: dateLabel(a.assigned_at.slice(0, 10), true) }), a.ended_at ? t('workersScreen.until', { date: dateLabel(a.ended_at.slice(0, 10), true) }) : null].filter(Boolean).join(' · ')}
            right={!a.ended_at ? <Badge label={t('workersScreen.active')} tone="success" /> : undefined}
            chevron={false}
          />
        </View>
      ))}

      <SectionTitle title={t('workersScreen.credentials')} />
      <View style={{ gap: space.sm }}>
        <Button label={t('workersScreen.resetPassword')} icon="key-variant" variant="secondary" onPress={reset} />
        <Button label={w.active ? t('workersScreen.deactivate') : t('workersScreen.activate')} icon={w.active ? 'account-cancel-outline' : 'account-check-outline'} variant={w.active ? 'danger' : 'secondary'} onPress={toggle} />
      </View>
      <T v="caption" color={colors.muted} style={{ paddingTop: space.md }}>{''}</T>
    </Screen>
  );
}
