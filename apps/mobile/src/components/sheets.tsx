import React, { useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { colors, radius, size, space } from '../theme/tokens';
import { Button, Divider, Field, Icon, T } from './ui';

function Sheet({ visible, onClose, children, title }: { visible: boolean; onClose: () => void; children: React.ReactNode; title: string }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={st.backdrop} onPress={onClose} accessibilityLabel={title} accessibilityRole="button" />
      <View style={[st.sheet, { paddingBottom: insets.bottom + space.md }]}>
        <View style={st.grip} />
        <T v="heading" accessibilityRole="header" style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>{title}</T>
        {children}
      </View>
    </Modal>
  );
}

export interface PickOption { value: string; label: string; sub?: string; icon?: string }

/** Accessible single-choice list in a bottom sheet; adds search for long lists. */
export function PickerSheet({ visible, title, options, value, onPick, onClose }: { visible: boolean; title: string; options: PickOption[]; value?: string | null; onPick: (v: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  useEffect(() => { if (!visible) setQ(''); }, [visible]);
  const list = q ? options.filter((o) => (o.label + ' ' + (o.sub ?? '')).toLowerCase().includes(q.toLowerCase())) : options;
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {options.length > 8 ? (
        <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
          <TextInput value={q} onChangeText={setQ} placeholder={t('common.search')} placeholderTextColor={colors.subtle} style={st.search} accessibilityLabel={t('common.search')} />
        </View>
      ) : null}
      <FlatList
        data={list}
        keyExtractor={(o) => o.value}
        style={{ maxHeight: 440 }}
        ItemSeparatorComponent={() => <Divider inset={space.lg} />}
        renderItem={({ item }) => {
          const on = item.value === value;
          return (
            <Pressable
              accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={item.label}
              onPress={() => { onPick(item.value); onClose(); }}
              style={({ pressed }) => [st.opt, pressed && { backgroundColor: colors.sunken }]}
            >
              {item.icon ? <Icon name={item.icon} color={colors.ink2} /> : null}
              <View style={{ flex: 1 }}>
                <T v="bodyStrong">{item.label}</T>
                {item.sub ? <T v="caption" color={colors.muted}>{item.sub}</T> : null}
              </View>
              {on ? <Icon name="check" color={colors.accent} /> : null}
            </Pressable>
          );
        }}
        ListEmptyComponent={<T v="body" color={colors.muted} style={{ padding: space.lg }}>{t('common.nothingHere')}</T>}
      />
    </Sheet>
  );
}

/** Asks for a short reason (reject / reverse) before an irreversible action. */
export function PromptSheet({ visible, title, label, hint, confirmLabel, tone = 'danger', onConfirm, onClose, busy, message }: {
  visible: boolean; title: string; label: string; hint?: string; confirmLabel: string; tone?: 'danger' | 'primary';
  onConfirm: (text: string) => void; onClose: () => void; busy?: boolean; message?: string;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  useEffect(() => { if (!visible) setText(''); }, [visible]);
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
        {message ? <T v="body" color={colors.ink2}>{message}</T> : null}
        <Field label={label} hint={hint} value={text} onChangeText={setText} maxLength={300} multiline autoFocus inputStyle={{ minHeight: 80, textAlignVertical: 'top', paddingTop: space.sm }} />
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button label={t('common.cancel')} variant="secondary" onPress={onClose} style={{ flex: 1 }} />
          <Button label={confirmLabel} variant={tone === 'danger' ? 'danger' : 'primary'} disabled={text.trim().length < 2} loading={busy} onPress={() => onConfirm(text.trim())} style={{ flex: 1 }} />
        </View>
      </View>
    </Sheet>
  );
}

export function ActionSheet({ visible, title, actions, onClose }: { visible: boolean; title: string; actions: { label: string; icon: string; onPress: () => void }[]; onClose: () => void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {actions.map((a) => (
        <Pressable key={a.label} accessibilityRole="button" accessibilityLabel={a.label} onPress={() => { onClose(); a.onPress(); }} style={({ pressed }) => [st.opt, pressed && { backgroundColor: colors.sunken }]}>
          <Icon name={a.icon} color={colors.ink2} />
          <T v="bodyStrong">{a.label}</T>
        </Pressable>
      ))}
    </Sheet>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: { backgroundColor: colors.bg, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingTop: space.sm, maxHeight: '85%' },
  grip: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.lineStrong, marginBottom: space.md },
  opt: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, minHeight: size.touchWorker, paddingVertical: space.sm },
  search: { minHeight: size.touch, borderRadius: radius.md, borderWidth: 1, borderColor: colors.lineStrong, paddingHorizontal: space.md, fontSize: 16, color: colors.ink, backgroundColor: colors.surface },
});
