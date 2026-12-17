import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, TextInput, View, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { RangePreset } from '@rjps/shared';
import { useRecords, useSites, useWorkers } from '../lib/queries';
import type { Kind, RecordFilters, RecordRow } from '../lib/api';
import { RecordListItem } from './records';
import { RANGES, rangeOf } from './finance';
import { Empty, ErrorState, Loading } from './layout';
import { Button, Chip, Divider, Icon } from './ui';
import { PickerSheet } from './sheets';
import { colors, radius, size, space } from '../theme/tokens';
import { useDebounced } from '../hooks/useDebounced';

const OWNER_KINDS: Kind[] = ['advance', 'worker_expense', 'owner_expense', 'advance_return', 'reimbursement', 'reversal'];

export interface BrowserState { filters: RecordFilters; labels: string[] }

export function RecordsBrowser({ owner, initial, onOpen, onStateChange, header }: {
  owner: boolean;
  initial?: { pendingOnly?: boolean; siteId?: string | null; workerId?: string | null };
  onOpen: (r: RecordRow) => void;
  onStateChange?: (s: BrowserState) => void;
  header?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const sites = useSites();
  const workers = useWorkers(owner);
  const [search, setSearch] = useState('');
  const [range, setRange] = useState<RangePreset>('all');
  const [kind, setKind] = useState<Kind | null>(null);
  const [pendingOnly, setPendingOnly] = useState(!!initial?.pendingOnly);
  const [siteId, setSiteId] = useState<string | null>(initial?.siteId ?? null);
  const [workerId, setWorkerId] = useState<string | null>(initial?.workerId ?? null);
  const [picker, setPicker] = useState<'site' | 'worker' | 'type' | null>(null);
  const q = useDebounced(search, 350);
  const { from, to } = rangeOf(range);

  const filters = useMemo<RecordFilters>(() => ({
    search: q, from, to, siteId, workerId: owner ? workerId : null, kinds: kind ? [kind] : undefined, pendingOnly,
  }), [q, from, to, siteId, workerId, kind, pendingOnly, owner]);

  const siteName = siteId ? sites.data?.find((s) => s.id === siteId)?.name : null;
  const workerName = workerId ? workers.data?.find((w) => w.id === workerId)?.full_name : null;
  const labels = [t(`ranges.${range}`), siteName ?? t('owner.allSites'), workerName, kind ? t(`kinds.${kind}`) : null, pendingOnly ? t('records.pendingOnly') : null, q ? `"${q}"` : null].filter(Boolean) as string[];

  React.useEffect(() => { onStateChange?.({ filters, labels }); }, [filters, labels.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const recs = useRecords(filters);
  const rows = useMemo(() => recs.data?.pages.flat() ?? [], [recs.data]);
  const renderItem = useCallback(({ item }: { item: RecordRow }) => <RecordListItem r={item} showWorker={owner} onPress={() => onOpen(item)} />, [owner, onOpen]);
  const anyFilter = !!(kind || pendingOnly || siteId || workerId || range !== 'all' || q);

  return (
    <View style={{ flex: 1 }}>
      {header}
      <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
        <View style={st.search}>
          <Icon name="magnify" color={colors.muted} />
          <TextInput value={search} onChangeText={setSearch} placeholder={t('records.searchPlaceholder')} placeholderTextColor={colors.subtle} style={st.searchInput} accessibilityLabel={t('common.search')} returnKeyType="search" />
          {search ? <Icon name="close-circle" color={colors.subtle} /> : null}
        </View>
      </View>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm }}>
          <Chip label={t('records.pendingOnly')} icon="clock-outline" selected={pendingOnly} onPress={() => setPendingOnly(!pendingOnly)} />
          <Chip label={t(`ranges.${range}`)} icon="calendar-range" selected={range !== 'all'} onPress={() => setRange(RANGES[(RANGES.indexOf(range) + 1) % RANGES.length]!)} />
          <Chip label={siteName ?? t('common.site')} icon="map-marker-outline" selected={!!siteId} onPress={() => setPicker('site')} />
          {owner ? <Chip label={workerName ?? t('common.worker')} icon="account-outline" selected={!!workerId} onPress={() => setPicker('worker')} /> : null}
          {owner ? <Chip label={kind ? t(`kinds.${kind}`) : t('records.type')} icon="shape-outline" selected={!!kind} onPress={() => setPicker('type')} /> : null}
          {anyFilter ? <Chip label={t('records.clearFilters')} icon="filter-remove-outline" onPress={() => { setKind(null); setPendingOnly(false); setSiteId(null); setWorkerId(null); setRange('all'); setSearch(''); }} /> : null}
        </ScrollView>
      </View>
      {recs.isLoading ? <Loading /> : recs.isError ? <ErrorState onRetry={() => recs.refetch()} /> : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.id}
          renderItem={renderItem}
          style={{ backgroundColor: colors.surface }}
          ItemSeparatorComponent={() => <Divider inset={space.lg + 52} />}
          refreshControl={<RefreshControl refreshing={recs.isRefetching && !recs.isFetchingNextPage} onRefresh={() => { recs.refetch(); }} colors={[colors.accent]} />}
          onEndReachedThreshold={0.4}
          onEndReached={() => { if (recs.hasNextPage && !recs.isFetchingNextPage) recs.fetchNextPage(); }}
          initialNumToRender={12}
          windowSize={7}
          removeClippedSubviews
          ListEmptyComponent={<Empty icon="text-box-search-outline" title={t('records.empty')} />}
          ListFooterComponent={recs.isFetchingNextPage ? <Loading /> : recs.hasNextPage ? <Button label={t('records.loadMore')} variant="ghost" onPress={() => recs.fetchNextPage()} /> : <View style={{ height: space.xxl }} />}
        />
      )}
      <PickerSheet visible={picker === 'site'} title={t('common.selectSite')} value={siteId ?? '__all'}
        options={[{ value: '__all', label: t('owner.allSites') }, ...(sites.data ?? []).map((s) => ({ value: s.id, label: s.name }))]}
        onPick={(v) => setSiteId(v === '__all' ? null : v)} onClose={() => setPicker(null)} />
      <PickerSheet visible={picker === 'worker'} title={t('common.selectWorker')} value={workerId ?? '__all'}
        options={[{ value: '__all', label: t('common.all') }, ...(workers.data ?? []).map((w) => ({ value: w.id, label: w.full_name, sub: w.username }))]}
        onPick={(v) => setWorkerId(v === '__all' ? null : v)} onClose={() => setPicker(null)} />
      <PickerSheet visible={picker === 'type'} title={t('records.type')} value={kind ?? '__all'}
        options={[{ value: '__all', label: t('common.all') }, ...OWNER_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) }))]}
        onPick={(v) => setKind(v === '__all' ? null : (v as Kind))} onClose={() => setPicker(null)} />
    </View>
  );
}

const st = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: size.touch, borderRadius: radius.md, borderWidth: 1, borderColor: colors.lineStrong, paddingHorizontal: space.md, backgroundColor: colors.surface },
  searchInput: { flex: 1, fontSize: 16, color: colors.ink, paddingVertical: space.sm },
});
