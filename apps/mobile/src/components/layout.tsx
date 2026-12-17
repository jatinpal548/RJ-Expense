import React from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, type ScrollViewProps } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { colors, space } from '../theme/tokens';
import { Button, Icon, IconButton, T } from './ui';
import { useSync } from '../lib/sync';

export function Header({ title, back = true, right, subtitle }: { title: string; back?: boolean; right?: React.ReactNode; subtitle?: string }) {
  const { t } = useTranslation();
  return (
    <View style={st.header}>
      {back ? <IconButton icon="arrow-left" label={t('common.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} /> : <View style={{ width: space.sm }} />}
      <View style={{ flex: 1 }}>
        <T v="heading" numberOfLines={1} accessibilityRole="header">{title}</T>
        {subtitle ? <T v="caption" color={colors.muted} numberOfLines={1}>{subtitle}</T> : null}
      </View>
      {right}
    </View>
  );
}

/** Screen shell: safe areas, keyboard avoidance and an optional scroll body. */
export function Screen({ children, header, scroll = true, footer, padded = true, scrollProps, bg = colors.bg }: {
  children: React.ReactNode; header?: React.ReactNode; scroll?: boolean; footer?: React.ReactNode; padded?: boolean; scrollProps?: ScrollViewProps; bg?: string;
}) {
  const insets = useSafeAreaInsets();
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: bg }}>
      {header}
      <OfflineBanner />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {scroll ? (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[padded && { paddingHorizontal: space.lg }, { paddingBottom: footer ? space.lg : insets.bottom + space.xxl }]}
            {...scrollProps}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[{ flex: 1 }, padded && { paddingHorizontal: space.lg }]}>{children}</View>
        )}
        {footer ? <View style={[st.footer, { paddingBottom: Math.max(insets.bottom, space.md) }]}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function OfflineBanner() {
  const { online } = useSync();
  const { t } = useTranslation();
  if (online) return null;
  return (
    <View style={st.offline} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Icon name="wifi-off" size={18} color={colors.warning} />
      <T v="caption" color={colors.warning} style={{ flex: 1 }}>{t('common.offline')}</T>
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  const { t } = useTranslation();
  return (
    <View style={st.center} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.accent} size="large" />
      <T v="label" color={colors.muted}>{label ?? t('common.loading')}</T>
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <View style={st.center} accessibilityRole="alert">
      <Icon name="cloud-alert-outline" size={40} color={colors.danger} />
      <T v="bodyStrong" style={{ textAlign: 'center' }}>{message ?? t('common.somethingWrong')}</T>
      {onRetry ? <Button label={t('common.retry')} icon="refresh" variant="secondary" onPress={onRetry} /> : null}
    </View>
  );
}

export function Empty({ icon = 'file-document-outline', title, action }: { icon?: string; title: string; action?: React.ReactNode }) {
  return (
    <View style={st.center}>
      <View style={st.emptyIcon}><Icon name={icon} size={30} color={colors.muted} /></View>
      <T v="body" color={colors.muted} style={{ textAlign: 'center', maxWidth: 280 }}>{title}</T>
      {action}
    </View>
  );
}

const st = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.xs, paddingRight: space.sm, minHeight: 56 },
  footer: { paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.lineStrong, backgroundColor: colors.bg, gap: space.sm },
  offline: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: colors.warningSoft, paddingHorizontal: space.lg, paddingVertical: space.sm },
  center: { alignItems: 'center', justifyContent: 'center', gap: space.md, paddingVertical: space.xxxl, paddingHorizontal: space.xl },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.sunken, alignItems: 'center', justifyContent: 'center' },
});
