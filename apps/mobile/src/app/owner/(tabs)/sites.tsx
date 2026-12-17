import React, { useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAssignments, useSites } from '../../../lib/queries';
import { Header, Screen, Empty, ErrorState, Loading } from '../../../components/layout';
import { Button, Divider, Icon, ListRow, Segmented, T } from '../../../components/ui';
import { colors, space } from '../../../theme/tokens';

export default function SitesTab() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'active' | 'archived'>('active');
  const sites = useSites();
  const assignments = useAssignments({ activeOnly: true });
  const list = (sites.data ?? []).filter((x) => (tab === 'active' ? !x.archived_at : !!x.archived_at));
  const workerCount = (id: string) => (assignments.data ?? []).filter((a) => a.site_id === id).length;

  return (
    <Screen scroll={false} padded={false} header={<Header back={false} title={t('tabs.sites')} right={<Button label={t('sitesScreen.add')} icon="plus" variant="ghost" onPress={() => router.push('/owner/site-form')} />} />}>
      <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
        <Segmented value={tab} onChange={setTab} options={[{ value: 'active', label: t('sitesScreen.active') }, { value: 'archived', label: t('sitesScreen.archived') }]} />
      </View>
      {sites.isLoading ? <Loading /> : sites.isError ? <ErrorState onRetry={() => sites.refetch()} /> : (
        <FlatList
          data={list}
          keyExtractor={(x) => x.id}
          refreshControl={<RefreshControl refreshing={sites.isRefetching} onRefresh={() => { sites.refetch(); assignments.refetch(); }} colors={[colors.accent]} />}
          ItemSeparatorComponent={() => <Divider inset={space.lg + 52} />}
          contentContainerStyle={{ paddingBottom: space.xxxl }}
          renderItem={({ item }) => (
            <View style={{ paddingHorizontal: space.lg }}>
              <ListRow
                title={item.name}
                subtitle={[item.location, `${workerCount(item.id)} ${t('common.workers')}`].filter(Boolean).join(' · ')}
                left={<View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: colors.sunken, alignItems: 'center', justifyContent: 'center' }}><Icon name="map-marker-radius-outline" color={colors.ink2} /></View>}
                onPress={() => router.push(`/owner/site/${item.id}`)}
              />
            </View>
          )}
          ListEmptyComponent={<Empty icon="map-marker-plus-outline" title={tab === 'active' ? t('sitesScreen.empty') : t('sitesScreen.emptyArchived')}
            action={tab === 'active' ? <Button label={t('sitesScreen.add')} icon="plus" onPress={() => router.push('/owner/site-form')} /> : undefined} />}
        />
      )}
    </Screen>
  );
}
