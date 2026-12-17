import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { useTranslation } from 'react-i18next';
import { addDays, todayIST } from '@rjps/shared';
import { colors, radius, size, space } from '../theme/tokens';
import { Chip, Icon, IconButton, T } from './ui';
import { PickerSheet, type PickOption } from './sheets';
import { dateLabel } from '../lib/format';
import type { LocalProof } from '../lib/files';

/* ------------------------------------------------------------------ date (IST business date) */
export function DateField({ value, onChange, label }: { value: string; onChange: (d: string) => void; label: string }) {
  const { t } = useTranslation();
  const today = todayIST();
  const yesterday = addDays(today, -1);
  const openPicker = () => {
    const [y, m, d] = value.split('-').map(Number) as [number, number, number];
    DateTimePickerAndroid.open({
      value: new Date(y, m - 1, d),
      mode: 'date',
      maximumDate: new Date(),
      minimumDate: new Date(2020, 0, 1),
      onChange: (e, date) => {
        if (e.type !== 'set' || !date) return;
        const pad = (n: number) => String(n).padStart(2, '0');
        onChange(`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`);
      },
    });
  };
  const custom = value !== today && value !== yesterday;
  return (
    <View style={{ gap: space.xs }}>
      <T v="label" color={colors.ink2}>{label}</T>
      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
        <Chip label={t('common.today')} selected={value === today} onPress={() => onChange(today)} />
        <Chip label={t('common.yesterday')} selected={value === yesterday} onPress={() => onChange(yesterday)} />
        <Chip label={custom ? dateLabel(value, true) : t('common.date')} icon="calendar" selected={custom} onPress={openPicker} />
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ select field that opens a sheet */
export function SelectField({ label, value, options, onChange, placeholder, error }: { label: string; value: string | null; options: PickOption[]; onChange: (v: string) => void; placeholder: string; error?: string | null }) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.value === value);
  return (
    <View style={{ gap: space.xs }}>
      <T v="label" color={colors.ink2}>{label}</T>
      <Pressable
        accessibilityRole="button" accessibilityLabel={`${label}: ${cur?.label ?? placeholder}`} onPress={() => setOpen(true)}
        style={({ pressed }) => [st.select, error ? { borderColor: colors.danger } : null, pressed && { backgroundColor: colors.sunken }]}
      >
        {cur?.icon ? <Icon name={cur.icon} color={colors.ink2} /> : null}
        <T v="body" color={cur ? colors.ink : colors.subtle} style={{ flex: 1 }} numberOfLines={1}>{cur?.label ?? placeholder}</T>
        <Icon name="chevron-down" color={colors.muted} />
      </Pressable>
      {error ? <T v="caption" color={colors.danger}>{error}</T> : null}
      <PickerSheet visible={open} title={label} options={options} value={value} onPick={onChange} onClose={() => setOpen(false)} />
    </View>
  );
}

/* ------------------------------------------------------------------ category icon grid */
export function CategoryGrid({ options, value, onChange, large }: { options: { id: string; label: string; icon: string }[]; value: string | null; onChange: (id: string) => void; large?: boolean }) {
  return (
    <View style={st.grid} accessibilityRole="radiogroup">
      {options.map((c) => {
        const on = c.id === value;
        return (
          <Pressable
            key={c.id}
            accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={c.label}
            onPress={() => onChange(c.id)}
            style={({ pressed }) => [st.cat, large && { minHeight: 92 }, on && st.catOn, pressed && !on && { backgroundColor: colors.sunken }]}
          >
            <Icon name={c.icon} size={large ? 30 : 24} color={on ? colors.accent : colors.ink2} />
            <T v="label" color={on ? colors.ink : colors.ink2} numberOfLines={2} style={{ textAlign: 'center' }}>{c.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ proof attachments */
export interface ProofSlot { key: string; state: 'processing' | 'ready' | 'error'; proof?: LocalProof; error?: string; sourceUri?: string }

export function ProofPicker({ slots, onAdd, onRemove, onRetry, max = 5, allowPdf = true }: {
  slots: ProofSlot[]; onAdd: (uri: string) => void; onRemove: (key: string) => void; onRetry: (key: string) => void; max?: number; allowPdf?: boolean;
}) {
  const { t } = useTranslation();
  const full = slots.length >= max;
  const camera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return;
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9, exif: false });
    if (!r.canceled && r.assets[0]) onAdd(r.assets[0].uri);
  };
  const gallery = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, exif: false });
    if (!r.canceled && r.assets[0]) onAdd(r.assets[0].uri);
  };
  const pdf = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf'], copyToCacheDirectory: true, multiple: false });
    if (!r.canceled && r.assets[0]) onAdd(r.assets[0].uri);
  };
  return (
    <View style={{ gap: space.sm }}>
      {slots.length ? (
        <View style={st.thumbs}>
          {slots.map((sl) => (
            <View key={sl.key} style={st.thumb}>
              {sl.state === 'processing' ? <ActivityIndicator color={colors.accent} /> :
                sl.state === 'error' ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={t('common.retry')} onPress={() => onRetry(sl.key)} style={st.thumbCenter}>
                    <Icon name="refresh" color={colors.danger} />
                    <T v="caption" color={colors.danger} numberOfLines={2} style={{ textAlign: 'center' }}>{t(sl.error ?? 'errors.upload_failed')}</T>
                  </Pressable>
                ) : sl.proof?.ext === 'pdf' ? (
                  <View style={st.thumbCenter}><Icon name="file-pdf-box" size={36} color={colors.danger} /><T v="caption">PDF</T></View>
                ) : (
                  <Image source={{ uri: sl.proof?.uri }} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel={t('records.proofs')} />
                )}
              <View style={st.remove}><IconButton icon="close" label={t('common.remove')} color="#fff" onPress={() => onRemove(sl.key)} /></View>
            </View>
          ))}
        </View>
      ) : null}
      {!full ? (
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          <Chip label={t('expense.camera')} icon="camera-outline" onPress={camera} />
          <Chip label={t('expense.gallery')} icon="image-outline" onPress={gallery} />
          {allowPdf ? <Chip label={t('expense.pdf')} icon="file-pdf-box" onPress={pdf} /> : null}
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  select: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: size.touch, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: radius.md, paddingHorizontal: space.md, backgroundColor: colors.surface },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  cat: { width: '31.5%', flexGrow: 1, minHeight: 80, alignItems: 'center', justifyContent: 'center', gap: space.xs, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, padding: space.sm },
  catOn: { borderColor: colors.accent, borderWidth: 2, backgroundColor: colors.accentSoft },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  thumb: { width: 96, height: 96, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.sunken, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  thumbCenter: { alignItems: 'center', justifyContent: 'center', padding: space.xs, gap: 2, flex: 1 },
  remove: { position: 'absolute', top: -6, right: -6, transform: [{ scale: 0.75 }], backgroundColor: 'rgba(14,26,43,0.7)', borderRadius: 24 },
});
