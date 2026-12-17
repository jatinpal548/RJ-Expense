import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { categoryIcon } from '@rjps/shared';
import { colors, radius, space } from '../theme/tokens';
import { Badge, Icon, T } from './ui';
import type { RecordRow as Row, Kind } from '../lib/api';
import { dateLabel, inr, kindLabel, recordCategory } from '../lib/format';

const KIND_ICON: Record<Kind, string> = {
  advance: 'arrow-top-right',
  worker_expense: 'receipt-text-outline',
  owner_expense: 'office-building-outline',
  advance_return: 'arrow-bottom-left',
  reimbursement: 'cash-refund',
  reversal: 'undo-variant',
};

export function statusTone(r: Pick<Row, 'status' | 'is_reversed'>): 'neutral' | 'success' | 'warning' | 'danger' | 'accent' {
  if (r.is_reversed) return 'neutral';
  if (r.status === 'pending') return 'warning';
  if (r.status === 'rejected') return 'danger';
  if (r.status === 'approved') return 'success';
  return 'neutral';
}

export function StatusBadge({ r }: { r: Pick<Row, 'status' | 'is_reversed'> }) {
  const { t } = useTranslation();
  const icon = r.is_reversed ? 'undo-variant' : r.status === 'pending' ? 'clock-outline' : r.status === 'rejected' ? 'close-circle-outline' : r.status === 'approved' ? 'check-circle-outline' : undefined;
  return <Badge label={r.is_reversed ? t('statuses.reversed') : t(`statuses.${r.status}`)} tone={statusTone(r)} icon={icon} />;
}

/** One record in a list. Amounts are right-aligned and tabular; type is distinguishable by icon, label and colour. */
export const RecordListItem = memo(function RecordListItem({ r, onPress, showWorker = true }: { r: Row; onPress: () => void; showWorker?: boolean }) {
  const isExpense = r.kind === 'worker_expense' || r.kind === 'owner_expense';
  const icon = isExpense && r.category_id ? categoryIcon(r.category_id) : KIND_ICON[r.kind];
  const title = isExpense ? recordCategory(r) : kindLabel(r.kind);
  const meta = [showWorker ? r.worker_name : null, r.site_name, dateLabel(r.business_date)].filter(Boolean).join(' · ');
  const tint = r.kind === 'advance' ? colors.accent : r.kind === 'advance_return' ? colors.success : r.kind === 'reversal' ? colors.muted : colors.ink2;
  const struck = r.is_reversed || r.status === 'rejected' || r.status === 'superseded';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${kindLabel(r.kind)}, ${title}, ${inr(r.amount_paise)}, ${meta}`}
      onPress={onPress}
      style={({ pressed }) => [st.row, pressed && { backgroundColor: colors.sunken }]}
    >
      <View style={[st.icon, { backgroundColor: r.kind === 'advance' ? colors.accentSoft : colors.sunken }]}>
        <Icon name={icon} color={tint} size={20} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <T v="bodyStrong" numberOfLines={1}>{title}</T>
        <T v="caption" color={colors.muted} numberOfLines={1}>{meta}</T>
        {r.status !== 'posted' || r.is_reversed ? <StatusBadge r={r} /> : isExpense ? null : <T v="caption" color={colors.subtle}>{kindLabel(r.kind)}</T>}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <T v="bodyStrong" num color={r.kind === 'advance_return' ? colors.success : colors.ink} style={struck ? { textDecorationLine: 'line-through', color: colors.subtle } : null}>
          {r.kind === 'advance_return' ? '+' : ''}{inr(r.amount_paise)}
        </T>
        {r.attachment_count > 0 ? <Icon name="paperclip" size={14} color={colors.subtle} /> : null}
      </View>
    </Pressable>
  );
});

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.lg, minHeight: 72 },
  icon: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
