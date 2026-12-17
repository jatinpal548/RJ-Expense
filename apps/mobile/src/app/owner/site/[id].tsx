import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { categoryIcon, type RangePreset } from '@rjps/shared';
import { useAssignments, useSites, useSummary, useWorkers } from '../../../lib/queries';
import { assignWorker, setSiteArchived, unassignWorker } from '../../../lib/api';
import { errorKey } from '../../../lib/errors';
import { categoryName, inr } from '../../../lib/format';
import { Header, Screen, ErrorState, Loading } from '../../../components/layout';
import { Breakdown, Card, Figure, RangeChips, rangeOf } from '../../../components/finance';
import { Badge, Button, Divider, IconButton, ListRow, SectionTitle, T } from '../../../components/ui';
import { PickerSheet } from '../../../components/sheets';
import { useToast } from '../../../components/toast';
import { colors, space } from '../../../theme/tokens';

export default function SiteDetail() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const toast = useToast();
  const sites = useSites();
  const workers = useWorkers();
  const assignments = useAssignments({ siteId: id, activeOnly: true });
  const [range, setRange] = useState<RangePreset>('month');
  const { from, to } = rangeOf(range);
  const summary = useSummary({ from, to, siteId: id });
  const [picker, setPicker] = useState(false);
  const site = sites.data?.find((s) => s.id === id);

  if (sites.isLoading) return <Screen header={<Header title="" />}><Loading /></Screen>;
  if (!site) return <Screen header={<Header title="" />}><ErrorState message={t('errors.not_found')} onRetry={() => sites.refetch()} /></Screen>;

  const assignedIds = new Set((assignments.data ?? []).map((a) => a.worker_id));
  const assigned = (workers.data ?? []).filter((w) => assignedIds.has(w.id));
  const available = (workers.data ?? []).filter((w) => !assignedIds.has(w.id) && w.active);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['assignments'] }); qc.invalidateQueries({ queryKey: ['sites'] }); };

  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); refresh(); if (ok) toast(ok); } catch (e) { toast(t(errorKey(e)), 'error'); }
  };

  const archive = () => Alert.alert(site.archived_at ? t('sitesScreen.unarchive') : t('sitesScreen.archive'), site.archived_at ? '' : t('sitesScreen.archiveConfirm'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('common.confirm'), onPress: () => act(() => setSiteArchived(site.id, !site.archived_at)) },
  ]);

  const s = summary.data;
  return (
    <Screen header={<Header title={site.name} subtitle={site.location ?? undefined} right={<IconButton icon="pencil-outline" label={t('sitesScreen.edit')} onPress={() => router.push({ pathname: '/owner/site-form', params: { id: site.id } })} />} />}>
      {site.archived_at ? <Badge label={t('sitesScreen.archived')} icon="archive-outline" /> : null}
      <View style={{ marginHorizontal: -space.lg, paddingTop: space.sm }}><RangeChips value={range} onChange={setRange} /></View>
      <SectionTitle title={t('sitesScreen.expenseHere')} />
      <Card>
        {s ? (
          <View style={{ gap: space.lg }}>
            <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
              <Figure label={t('owner.companyExpense')} amount={s.period.company_expense} />
              <Figure label={t('owner.moneyGiven')} amount={s.period.advances} />
            </View>
            <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
              <Figure label={t('owner.pendingReview')} amount={s.period.pending_amount} tone="warning" />
              <Figure label={t('owner.staffFunds')} amount={s.balances.advance_held} sub={t('owner.balancesNote')} />
            </View>
            <Divider />
            <Breakdown items={s.by_category.map((x) => ({ key: x.category_id ?? '-', label: categoryName(x.category_id, null, { en: x.name_en, hi: x.name_hi }), amount: x.company_expense, icon: x.category_id ? categoryIcon(x.category_id) : 'tag-outline' }))} empty={t('owner.noActivity')} />
          </View>
        ) : <Loading />}
      </Card>

      <SectionTitle title={t('sitesScreen.workersHere')} action={!site.archived_at ? <Button label={t('sitesScreen.assign')} icon="account-plus-outline" variant="ghost" onPress={() => setPicker(true)} /> : undefined} />
      {assigned.length === 0 ? <T v="body" color={colors.muted}>{t('sitesScreen.noWorkers')}</T> : assigned.map((w, i) => {
        const bal = s?.by_worker.find((b) => b.worker_id === w.id);
        return (
          <View key={w.id}>
            {i > 0 ? <Divider /> : null}
            <ListRow
              title={w.full_name}
              subtitle={bal ? `${t('workersScreen.remaining')}: ${inr(bal.advance_held)}` : w.username}
              onPress={() => router.push(`/owner/worker/${w.id}`)}
              right={<IconButton icon="account-remove-outline" label={t('sitesScreen.unassign')} color={colors.danger} onPress={() => Alert.alert(t('sitesScreen.unassign'), t('sitesScreen.unassignConfirm', { name: w.full_name }), [
                { text: t('common.cancel'), style: 'cancel' },
                { text: t('common.confirm'), style: 'destructive', onPress: () => act(() => unassignWorker(w.id, site.id)) },
              ])} />}
            />
          </View>
        );
      })}

      <View style={{ gap: space.sm, paddingTop: space.xl }}>
        <Button label={t('records.title')} icon="format-list-bulleted" variant="secondary" onPress={() => router.push({ pathname: '/owner/records', params: { site: site.id } })} />
        <Button label={site.archived_at ? t('sitesScreen.unarchive') : t('sitesScreen.archive')} icon="archive-outline" variant={site.archived_at ? 'secondary' : 'danger'} onPress={archive} />
      </View>

      <PickerSheet
        visible={picker}
        title={t('sitesScreen.assign')}
        options={available.map((w) => ({ value: w.id, label: w.full_name, sub: w.username, icon: 'account-outline' }))}
        onPick={(wid) => act(() => assignWorker(wid, site.id))}
        onClose={() => setPicker(false)}
      />
    </Screen>
  );
}
