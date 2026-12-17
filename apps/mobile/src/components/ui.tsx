import React from 'react';
import {
  ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View,
  type PressableProps, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, size, space, tabular, type } from '../theme/tokens';

export type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

export function Icon({ name, color = colors.ink, size: s = size.icon }: { name: IconName | string; color?: string; size?: number }) {
  return <MaterialCommunityIcons name={name as IconName} color={color} size={s} accessibilityElementsHidden importantForAccessibility="no" />;
}

type Variant = keyof typeof type;
export function T({ v = 'body', color = colors.ink, style, num, ...rest }: TextProps & { v?: Variant; color?: string; num?: boolean }) {
  return <Text {...rest} style={[type[v] as TextStyle, { color }, num && tabular, style]} maxFontSizeMultiplier={1.6} />;
}

/* ------------------------------------------------------------------ Button */
type BtnVariant = 'primary' | 'dark' | 'secondary' | 'ghost' | 'danger' | 'success';
const BTN: Record<BtnVariant, { bg: string; fg: string; border?: string; pressed: string }> = {
  primary: { bg: colors.accent, fg: colors.onAccent, pressed: colors.accentPressed },
  dark: { bg: colors.ink, fg: colors.bg, pressed: colors.ink2 },
  secondary: { bg: colors.surface, fg: colors.ink, border: colors.lineStrong, pressed: colors.sunken },
  ghost: { bg: 'transparent', fg: colors.accent, pressed: colors.accentSoft },
  danger: { bg: colors.surface, fg: colors.danger, border: colors.danger, pressed: colors.dangerSoft },
  success: { bg: colors.success, fg: '#fff', pressed: '#155C39' },
};

export interface ButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  label: string;
  icon?: IconName | string;
  variant?: BtnVariant;
  large?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  full?: boolean;
}

export function Button({ label, icon, variant = 'primary', large, loading, disabled, style, full, onPress, ...rest }: ButtonProps) {
  const c = BTN[variant];
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={(e) => {
        if (variant === 'primary' || variant === 'success') Haptics.selectionAsync().catch(() => undefined);
        onPress?.(e);
      }}
      style={({ pressed }) => [
        s.btn,
        { minHeight: large ? size.touchWorker : size.touch, backgroundColor: pressed ? c.pressed : c.bg, borderColor: c.border ?? 'transparent' },
        full && { alignSelf: 'stretch' },
        off && { opacity: 0.5 },
        style,
      ]}
      {...rest}
    >
      {loading ? <ActivityIndicator color={c.fg} /> : icon ? <Icon name={icon} color={c.fg} size={large ? 24 : 20} /> : null}
      <T v={large ? 'bodyStrong' : 'label'} color={c.fg} style={{ fontSize: large ? 17 : 15 }} numberOfLines={2}>{label}</T>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, color = colors.ink, disabled }: { icon: IconName | string; label: string; onPress: () => void; color?: string; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled} hitSlop={6}
      style={({ pressed }) => [s.iconBtn, pressed && { backgroundColor: colors.sunken }, disabled && { opacity: 0.4 }]}
    >
      <Icon name={icon} color={color} />
    </Pressable>
  );
}

/* ------------------------------------------------------------------ Fields */
export function Field({ label, error, hint, optional, style, inputStyle, ...rest }: TextInputProps & { label: string; error?: string | null; hint?: string; optional?: string; style?: StyleProp<ViewStyle>; inputStyle?: StyleProp<TextStyle> }) {
  return (
    <View style={[{ gap: space.xs }, style]}>
      <View style={s.labelRow}>
        <T v="label" color={colors.ink2}>{label}</T>
        {optional ? <T v="caption" color={colors.subtle}>{optional}</T> : null}
      </View>
      <TextInput
        placeholderTextColor={colors.subtle}
        accessibilityLabel={label}
        style={[s.input, error ? { borderColor: colors.danger } : null, inputStyle]}
        maxFontSizeMultiplier={1.5}
        {...rest}
      />
      {error ? <T v="caption" color={colors.danger} accessibilityLiveRegion="polite">{error}</T> : hint ? <T v="caption" color={colors.muted}>{hint}</T> : null}
    </View>
  );
}

export function AmountField({ label, value, onChangeText, error, autoFocus }: { label: string; value: string; onChangeText: (v: string) => void; error?: string | null; autoFocus?: boolean }) {
  return (
    <View style={{ gap: space.xs }}>
      <T v="label" color={colors.ink2}>{label}</T>
      <View style={[s.amountBox, error ? { borderColor: colors.danger } : null]}>
        <T v="display" color={colors.muted} style={{ fontWeight: '400' }}>₹</T>
        <TextInput
          value={value}
          onChangeText={(v) => onChangeText(v.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'))}
          keyboardType="decimal-pad"
          inputMode="decimal"
          placeholder="0"
          placeholderTextColor={colors.lineStrong}
          accessibilityLabel={label}
          autoFocus={autoFocus}
          maxLength={12}
          maxFontSizeMultiplier={1.3}
          style={[s.amountInput, tabular]}
        />
      </View>
      {error ? <T v="caption" color={colors.danger} accessibilityLiveRegion="polite">{error}</T> : null}
    </View>
  );
}

/* ------------------------------------------------------------------ Choice controls */
export function Segmented<V extends string>({ options, value, onChange, large }: { options: { value: V; label: string; icon?: IconName | string }[]; value: V | null; onChange: (v: V) => void; large?: boolean }) {
  return (
    <View style={s.segment} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.label}
            onPress={() => onChange(o.value)}
            style={[s.segItem, { minHeight: large ? size.touchWorker : size.touch }, on && s.segOn]}
          >
            {o.icon ? <Icon name={o.icon} size={18} color={on ? colors.accent : colors.muted} /> : null}
            <T v="label" color={on ? colors.ink : colors.muted} numberOfLines={2} style={{ textAlign: 'center' }}>{o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({ label, selected, onPress, icon, dark }: { label: string; selected?: boolean; onPress: () => void; icon?: IconName | string; dark?: boolean }) {
  const fg = selected ? colors.bg : dark ? colors.heroText : colors.ink2;
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ selected: !!selected }} accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [s.chip, dark && s.chipDark, selected && (dark ? s.chipDarkOn : s.chipOn), pressed && { opacity: 0.8 }]}
    >
      {icon ? <Icon name={icon} size={16} color={fg} /> : null}
      <T v="label" color={fg} numberOfLines={1}>{label}</T>
    </Pressable>
  );
}

export function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={label} onPress={() => onChange(!checked)} style={s.check}>
      <View style={[s.box, checked && { backgroundColor: colors.accent, borderColor: colors.accent }]}>{checked ? <Icon name="check" size={18} color="#fff" /> : null}</View>
      <T v="body" style={{ flex: 1 }}>{label}</T>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ Layout bits */
export const Divider = ({ inset = 0 }: { inset?: number }) => <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.lineStrong, marginLeft: inset }} />;

export function SectionTitle({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <View style={s.section}>
      <T v="overline" color={colors.muted} accessibilityRole="header">{title}</T>
      {action}
    </View>
  );
}

export function ListRow({ title, subtitle, left, right, onPress, chevron = true, accessibilityLabel }: { title: string; subtitle?: string; left?: React.ReactNode; right?: React.ReactNode; onPress?: () => void; chevron?: boolean; accessibilityLabel?: string }) {
  const body = (
    <>
      {left}
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bodyStrong" numberOfLines={2}>{title}</T>
        {subtitle ? <T v="caption" color={colors.muted} numberOfLines={2}>{subtitle}</T> : null}
      </View>
      {right}
      {onPress && chevron ? <Icon name="chevron-right" color={colors.subtle} /> : null}
    </>
  );
  if (!onPress) return <View style={s.row}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? title} onPress={onPress} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.sunken }]}>
      {body}
    </Pressable>
  );
}

export function Badge({ label, tone = 'neutral', icon }: { label: string; tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'accent'; icon?: IconName | string }) {
  const map = {
    neutral: [colors.sunken, colors.ink2], success: [colors.successSoft, colors.success], warning: [colors.warningSoft, colors.warning],
    danger: [colors.dangerSoft, colors.danger], accent: [colors.accentSoft, colors.accent],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={[s.badge, { backgroundColor: bg }]}>
      {icon ? <Icon name={icon} size={13} color={fg} /> : null}
      <T v="caption" color={fg} style={{ fontWeight: '600' }} numberOfLines={1}>{label}</T>
    </View>
  );
}

export function Notice({ tone = 'warning', icon, text, action }: { tone?: 'warning' | 'danger' | 'success' | 'accent' | 'neutral'; icon?: IconName | string; text: string; action?: React.ReactNode }) {
  const map = {
    warning: [colors.warningSoft, colors.warning], danger: [colors.dangerSoft, colors.danger], success: [colors.successSoft, colors.success],
    accent: [colors.accentSoft, colors.accent], neutral: [colors.sunken, colors.ink2],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={[s.notice, { backgroundColor: bg }]} accessibilityRole="alert">
      <Icon name={icon ?? (tone === 'danger' ? 'alert-octagon-outline' : tone === 'success' ? 'check-circle-outline' : 'alert-outline')} color={fg} size={20} />
      <T v="label" color={fg} style={{ flex: 1 }}>{text}</T>
      {action}
    </View>
  );
}

export const s = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.lg, borderRadius: radius.md, borderWidth: 1.5 },
  iconBtn: { width: size.touch, height: size.touch, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  input: { minHeight: size.touch, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: radius.md, paddingHorizontal: space.md, fontSize: 16, color: colors.ink, backgroundColor: colors.surface },
  amountBox: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: radius.md, paddingHorizontal: space.lg, backgroundColor: colors.surface, minHeight: 72 },
  amountInput: { flex: 1, fontSize: 34, fontWeight: '700', color: colors.ink, paddingVertical: space.sm },
  segment: { flexDirection: 'row', backgroundColor: colors.sunken, borderRadius: radius.md, padding: 3, gap: 3 },
  segItem: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm + 2, paddingHorizontal: space.xs, paddingVertical: space.xs, gap: 2 },
  segOn: { backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipDark: { backgroundColor: 'transparent', borderColor: colors.heroLine },
  chipDarkOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  check: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: size.touch },
  box: { width: 26, height: 26, borderRadius: 6, borderWidth: 2, borderColor: colors.lineStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: space.xl, paddingBottom: space.sm, minHeight: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, minHeight: 60 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, alignSelf: 'flex-start' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.md },
});
