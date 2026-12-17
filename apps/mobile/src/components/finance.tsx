import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { presetRange, type RangePreset } from '@rjps/shared';
import { colors, radius, space } from '../theme/tokens';
import { Chip, Icon, T } from './ui';
import { inr } from '../lib/format';

export const RANGES: RangePreset[] = ['today', 'week', 'month', 'last_month', 'all'];
export const rangeOf = (p: RangePreset) => presetRange(p);

export function RangeChips({ value, onChange, dark }: { value: RangePreset; onChange: (r: RangePreset) => void; dark?: boolean }) {
  const { t } = useTranslation();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg }}>
      {RANGES.map((r) => <Chip key={r} dark={dark} label={t(`ranges.${r}`)} selected={value === r} onPress={() => onChange(r)} />)}
    </ScrollView>
  );
}

/** A labelled figure. `hero` renders on the dark band. */
export function Figure({ label, amount, hero, tone, sub, big }: { label: string; amount: number; hero?: boolean; tone?: 'warning' | 'success' | 'danger'; sub?: string; big?: boolean }) {
  const fg = hero ? colors.heroText : colors.ink;
  const toneColor = tone === 'warning' ? (hero ? '#F5C26B' : colors.warning) : tone === 'success' ? (hero ? '#7FD8A4' : colors.success) : tone === 'danger' ? colors.danger : fg;
  return (
    <View style={{ flex: 1, gap: 2, minWidth: 140 }} accessible accessibilityLabel={`${label}: ${inr(amount)}${sub ? ', ' + sub : ''}`}>
      <T v="caption" color={hero ? colors.heroMuted : colors.muted} numberOfLines={2}>{label}</T>
      <T v={big ? 'display' : 'title'} num color={toneColor} adjustsFontSizeToFit numberOfLines={1}>{inr(amount)}</T>
      {sub ? <T v="caption" color={hero ? colors.heroMuted : colors.muted}>{sub}</T> : null}
    </View>
  );
}

/** Compact proportional breakdown (no chart library: bars are plain views). */
export function Breakdown({ items, empty }: { items: { key: string; label: string; amount: number; icon?: string }[]; empty: string }) {
  const max = Math.max(1, ...items.map((i) => Math.abs(i.amount)));
  if (!items.length) return <T v="body" color={colors.muted} style={{ paddingVertical: space.md }}>{empty}</T>;
  return (
    <View style={{ gap: space.md }}>
      {items.map((i) => (
        <View key={i.key} style={{ gap: 6 }} accessible accessibilityLabel={`${i.label}: ${inr(i.amount)}`}>
          <View style={st.bdRow}>
            {i.icon ? <Icon name={i.icon} size={18} color={colors.ink2} /> : null}
            <T v="label" style={{ flex: 1 }} numberOfLines={1}>{i.label}</T>
            <T v="label" num>{inr(i.amount)}</T>
          </View>
          <View style={st.track}><View style={[st.bar, { width: `${Math.max(2, (Math.abs(i.amount) / max) * 100)}%` }]} /></View>
        </View>
      ))}
    </View>
  );
}

export const Card = ({ children, style }: { children: React.ReactNode; style?: object }) => <View style={[st.card, style]}>{children}</View>;

const st = StyleSheet.create({
  bdRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.sunken, overflow: 'hidden' },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong, padding: space.lg },
});
