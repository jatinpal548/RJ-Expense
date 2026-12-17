import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { setLanguage } from '../lib/i18n';
import { setMyLanguage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { BrandMark } from '../components/brand';
import { Icon, T } from '../components/ui';
import { colors, radius, space } from '../theme/tokens';
import { speak } from '../lib/tts';

/** Bilingual on purpose: shown before a language is known. */
export default function LanguageScreen() {
  const { session } = useAuth();
  const choose = async (lang: 'hi' | 'en') => {
    await setLanguage(lang);
    if (session) setMyLanguage(lang).catch(() => undefined);
    if (router.canGoBack()) router.back(); else router.replace('/');
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.heroBg }}>
      <View style={st.top}>
        <BrandMark size={64} inverted />
        <T v="title" color={colors.heroText}>RJ Power Solutions</T>
        <T v="body" color={colors.heroMuted}>भाषा चुनें · Choose language</T>
      </View>
      <View style={st.options}>
        {([['hi', 'हिंदी', 'हिंदी में चलाएं'], ['en', 'English', 'Use in English']] as const).map(([code, name, sub]) => (
          <View key={code} style={st.optRow}>
            <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={() => choose(code)} style={({ pressed }) => [st.opt, pressed && { backgroundColor: colors.sunken }]}>
              <T v="title">{name}</T>
              <T v="body" color={colors.muted}>{sub}</T>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={code === 'hi' ? 'हिंदी सुनें' : 'Listen'} onPress={() => speak(code === 'hi' ? 'हिंदी चुनने के लिए यहाँ दबाएं' : 'Tap here for English', code)} style={st.listen}>
              <Icon name="volume-high" color={colors.heroText} />
            </Pressable>
          </View>
        ))}
      </View>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  top: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  options: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  optRow: { flexDirection: 'row', gap: space.sm, alignItems: 'stretch' },
  opt: { flex: 1, backgroundColor: colors.bg, borderRadius: radius.lg, padding: space.xl, gap: space.xs, minHeight: 96, justifyContent: 'center' },
  listen: { width: 64, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.heroLine, alignItems: 'center', justifyContent: 'center' },
});
