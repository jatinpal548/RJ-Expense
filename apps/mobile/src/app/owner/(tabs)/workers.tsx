import React, { useMemo, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAssignments, useSites, useWallets, useWorkers } from '../../../lib/queries';
import { inr } from '../../../lib/format';
import { Header, Screen, Empty, ErrorState, Loading } from '../../../components/layout';
import { Badge, Button, Chip, Divider, ListRow, T } from '../../../components/ui';
import { colors, space } from '../../../theme/tokens';

export default function WorkersTab() {
  const { t } = useTranslation();
  const workers = useWorkers();
  const sites = useSites();
  const assignments = useAssignments({ activeOnly: true });
  const wallets = useWallets();
  const [siteFilter, setSiteFilter] = useState<string | null>(null);

  const rows = useMemo(() => {
    const list = workers.data ?? [];
    return list
      .filter((w) => !siteFilter || (assignments.data ?? []).some((a) => a.worker_id === w.id && a.site_id === siteFilter))
      .map((w) => {
        const ws = (wallets.data ?? []).filter((x) => x.worker_id === w.id);
        const held = ws.reduce((a, x) => a + x.advance_held, 0);
        const pending = ws.reduce((a, x) => a + x.pending_count, 0);
        const owed = ws.reduce((a, x) => a + x.reimbursement_owed, 0);
        const siteNames = (assignments.data ?? []).filter((a) => a.worker_id === w.id).map((a) => sites.data?.find((s) => s.id === a.site_id)?.name).filter(Boolean);
        return { w, held, pending, owed, siteNames };
      });
  }, [workers.data, wallets.data, assignments.data, sites.data, siteFilter]);

  return (
    <Screen scroll={false} padded={false} header={<Header back={false} title={t('tabs.workers')} right={<Button label={t('workersScreen.add')} icon="account-plus-outline" variant="ghost" onPress={() => router.push('/owner/worker-form')} />} />}>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm }}>
          <Chip label={t('common.all')} selected={!siteFilter} onPress={() => setSiteFilter(null)} />
          {(sites.data ?? []).filter((s) => !s.archived_at).map((s) => <Chip key={s.id} label={s.name} selected={siteFilter === s.id} onPress={() => setSiteFilter(s.id)} />)}
        </ScrollView>
      </View>
      {workers.isLoading ? <Loading /> : workers.isError ? <ErrorState onRetry={() => workers.refetch()} /> : (
        <FlatList
          data={rows}
          keyExtractor={(x) => x.w.id}
          refreshControl={<RefreshControl refreshing={workers.isRefetching} onRefresh={() => { workers.refetch(); wallets.refetch(); assignments.refetch(); }} colors={[colors.accent]} />}
          ItemSeparatorComponent={() => <Divider inset={space.lg} />}
          contentContainerStyle={{ paddingBottom: space.xxxl }}
          renderItem={({ item }) => (
            <View style={{ paddingHorizontal: space.lg }}>
              <ListRow
                title={item.w.full_name}
                subtitle={item.siteNames.join(', ') || t('worker.noSite')}
                accessibilityLabel={`${item.w.full_name}, ${t('workersScreen.remaining')} ${inr(item.held)}`}
                onPress={() => router.push(`/owner/worker/${item.w.id}`)}
                right={
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <T v="bodyStrong" num>{inr(item.held)}</T>
                    {!item.w.active ? <Badge label={t('workersScreen.inactive')} tone="danger" /> : item.pending ? <Badge label={`${item.pending} ${t('statuses.pending')}`} tone="warning" /> : item.owed > 0 ? <Badge label={`${t('workersScreen.owed')} ${inr(item.owed)}`} tone="accent" /> : null}
                  </View>
                }
              />
            </View>
          )}
          ListEmptyComponent={<Empty icon="account-group-outline" title={t('workersScreen.empty')} action={<Button label={t('workersScreen.add')} icon="account-plus-outline" onPress={() => router.push('/owner/worker-form')} />} />}
        />
      )}
    </Screen>
  );
}
