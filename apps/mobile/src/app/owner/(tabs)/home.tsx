import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { categoryIcon, type RangePreset } from '@rjps/shared';
import { useRecords, useSites, useSummary } from '../../../lib/queries';
import { Breakdown, Card, Figure, RangeChips, rangeOf } from '../../../components/finance';
import { Button, Divider, IconButton, Notice, SectionTitle, T } from '../../../components/ui';
import { ErrorState, Loading, OfflineBanner } from '../../../components/layout';
import { RecordListItem } from '../../../components/records';
import { ActionSheet, PickerSheet } from '../../../components/sheets';
import { categoryName } from '../../../lib/format';
import { colors, space } from '../../../theme/tokens';

export default function OwnerHome() {
  const { t } = useTranslation();
  const [range, setRange] = useState<RangePreset>('month');
  const [siteId, setSiteId] = useState<string | null>(null);
  const [sitePicker, setSitePicker] = useState(false);
  const [more, setMore] = useState(false);
  const { from, to } = rangeOf(range);
  const sites = useSites();
  const summary = useSummary({ from, to, siteId });
  const recent = useRecords({ siteId, from, to });
  const s = summary.data;
  const siteName = siteId ? sites.data?.find((x) => x.id === siteId)?.name : t('owner.allSites');
  const recentRows = recent.data?.pages[0]?.slice(0, 6) ?? [];

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: colors.heroBg }}>
      <OfflineBanner />
      <ScrollView
        style={{ backgroundColor: colors.bg }}
        refreshControl={<RefreshControl refreshing={summary.isRefetching} onRefresh={() => { summary.refetch(); recent.refetch(); }} colors={[colors.accent]} />}
      >
        <View style={st.hero}>
          <View style={st.heroTop}>
            <View style={{ flex: 1 }}>
              <T v="overline" color={colors.heroMuted}>RJ Power Solutions</T>
              <T v="title" color={colors.heroText} accessibilityRole="header">{t('owner.greeting')}</T>
            </View>
            <IconButton icon="account-circle-outline" label={t('profile.title')} color={colors.heroText} onPress={() => router.push('/owner/profile')} />
          </View>
          <View style={{ marginHorizontal: -space.lg, gap: space.sm }}>
            <RangeChips dark value={range} onChange={setRange} />
            <View style={{ paddingHorizontal: space.lg, flexDirection: 'row' }}>
              <Button label={siteName ?? ''} icon="map-marker-outline" variant="dark" onPress={() => setSitePicker(true)} style={st.siteBtn} />
            </View>
          </View>
          {summary.isLoading ? <Loading /> : summary.isError ? <ErrorState onRetry={() => summary.refetch()} /> : s ? (
            <View style={{ gap: space.lg }}>
              <T v="caption" color={colors.heroMuted}>{t('owner.flowsNote')}</T>
              <View style={st.figRow}>
                <Figure hero big label={t('owner.companyExpense')} amount={s.period.company_expense} />
              </View>
              <View style={st.figRow}>
                <Figure hero label={t('owner.moneyGiven')} amount={s.period.advances} />
                <Figure hero tone="warning" label={t('owner.pendingReview')} amount={s.period.pending_amount} sub={`${s.period.pending_count}`} />
              </View>
              <View style={st.heroDivider} />
              <T v="caption" color={colors.heroMuted}>{t('owner.balancesNote')}</T>
              <View style={st.figRow}>
                <Figure hero label={t('owner.staffFunds')} amount={s.balances.advance_held} />
                <Figure hero label={t('owner.owedToWorkers')} amount={s.balances.reimbursement_owed} />
              </View>
            </View>
          ) : null}
        </View>

        <View style={{ paddingHorizontal: space.lg, gap: space.sm, paddingTop: space.lg }}>
          <Button label={t('owner.recordPayment')} icon="bank-transfer-out" large onPress={() => router.push('/owner/payment')} />
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button label={t('owner.addExpense')} icon="office-building-outline" variant="secondary" onPress={() => router.push('/owner/owner-expense')} style={{ flex: 1 }} />
            <Button label={t('owner.moreActions')} icon="dots-horizontal" variant="secondary" onPress={() => setMore(true)} style={{ flex: 1 }} />
          </View>
          {s && s.balances.pending_count > 0 ? (
            <Notice tone="warning" icon="clipboard-clock-outline" text={t('owner.reviewNow', { count: s.balances.pending_count })}
              action={<Button label={t('records.reviewQueue')} variant="ghost" onPress={() => router.push({ pathname: '/owner/records', params: { pending: '1' } })} />} />
          ) : null}
        </View>

        {s ? (
          <View style={{ paddingHorizontal: space.lg }}>
            <SectionTitle title={t('owner.bySite')} />
            <Card>
              <Breakdown items={s.by_site.map((x) => ({ key: x.site_id, label: x.name, amount: x.company_expense, icon: 'map-marker-outline' }))} empty={t('owner.noActivity')} />
            </Card>
            <SectionTitle title={t('owner.byCategory')} />
            <Card>
              <Breakdown items={s.by_category.map((x) => ({ key: x.category_id ?? 'none', label: categoryName(x.category_id, null, { en: x.name_en, hi: x.name_hi }), amount: x.company_expense, icon: x.category_id ? categoryIcon(x.category_id) : 'tag-outline' }))} empty={t('owner.noActivity')} />
            </Card>
          </View>
        ) : null}

        <View style={{ paddingHorizontal: space.lg }}>
          <SectionTitle title={t('owner.recent')} action={<Button label={t('common.showMore')} variant="ghost" onPress={() => router.push('/owner/records')} />} />
        </View>
        <View style={{ backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong, marginBottom: space.xxl }}>
          {recentRows.length ? recentRows.map((r, i) => (
            <View key={r.id}>
              {i > 0 ? <Divider inset={space.lg + 52} /> : null}
              <RecordListItem r={r} onPress={() => router.push(`/owner/record/${r.id}`)} />
            </View>
          )) : <T v="body" color={colors.muted} style={{ padding: space.lg }}>{recent.isLoading ? t('common.loading') : t('owner.noActivity')}</T>}
        </View>
      </ScrollView>

      <PickerSheet
        visible={sitePicker}
        title={t('common.selectSite')}
        value={siteId ?? '__all'}
        options={[{ value: '__all', label: t('owner.allSites'), icon: 'earth' }, ...(sites.data ?? []).map((x) => ({ value: x.id, label: x.name, sub: x.archived_at ? t('sitesScreen.archived') : x.location ?? undefined, icon: 'map-marker-outline' }))]}
        onPick={(v) => setSiteId(v === '__all' ? null : v)}
        onClose={() => setSitePicker(false)}
      />
      <ActionSheet
        visible={more}
        title={t('owner.moreActions')}
        onClose={() => setMore(false)}
        actions={[
          { label: t('owner.returnMoney'), icon: 'arrow-bottom-left', onPress: () => router.push('/owner/return') },
          { label: t('owner.reimburse'), icon: 'cash-refund', onPress: () => router.push('/owner/reimburse') },
        ]}
      />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  hero: { backgroundColor: colors.heroBg, paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.lg },
  heroTop: { flexDirection: 'row', alignItems: 'center', paddingTop: space.sm },
  figRow: { flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' },
  heroDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.heroLine },
  siteBtn: { minHeight: 40, borderColor: colors.heroLine, paddingHorizontal: space.md },
});
