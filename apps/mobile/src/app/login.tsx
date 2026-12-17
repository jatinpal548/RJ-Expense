import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../lib/auth';
import { Screen } from '../components/layout';
import { BrandMark } from '../components/brand';
import { Button, Field, Icon, Notice, T } from '../components/ui';
import { colors, space } from '../theme/tokens';

export default function Login() {
  const { t, i18n } = useTranslation();
  const { signIn, notice, clearNotice } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true); setError(null); clearNotice();
    const err = await signIn(username, password);
    setBusy(false);
    if (err) setError(err);
    else router.replace('/');
  };

  return (
    <Screen>
      <View style={st.top}>
        <BrandMark size={56} />
        <View style={{ flex: 1 }}>
          <T v="title">{t('app.name')}</T>
          <T v="body" color={colors.muted}>{t('app.product')}</T>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('language.change')} onPress={() => router.push('/language')} style={st.lang}>
          <Icon name="translate" size={18} color={colors.ink2} />
          <T v="label">{i18n.language === 'hi' ? 'हिंदी' : 'English'}</T>
        </Pressable>
      </View>
      <View style={{ gap: space.lg }}>
        <T v="display" accessibilityRole="header">{t('auth.title')}</T>
        {notice ? <Notice tone="warning" text={t(notice)} /> : null}
        <Field label={t('auth.username')} value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} autoComplete="username" textContentType="username" returnKeyType="next" />
        <View>
          <Field label={t('auth.password')} value={password} onChangeText={setPassword} secureTextEntry={!show} autoCapitalize="none" autoComplete="password" textContentType="password" onSubmitEditing={submit} returnKeyType="go" />
          <Pressable accessibilityRole="button" accessibilityLabel={show ? t('auth.hidePassword') : t('auth.showPassword')} onPress={() => setShow(!show)} style={st.eye} hitSlop={8}>
            <Icon name={show ? 'eye-off-outline' : 'eye-outline'} color={colors.muted} />
          </Pressable>
        </View>
        {error ? <Notice tone="danger" text={t(error)} /> : null}
        <Button label={busy ? t('auth.signingIn') : t('auth.signIn')} large loading={busy} disabled={!username || !password} onPress={submit} />
        <T v="caption" color={colors.muted}>{t('auth.help')}</T>
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingTop: space.xl, paddingBottom: space.xxl },
  lang: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: space.md, borderRadius: 999, borderWidth: 1, borderColor: colors.lineStrong },
  eye: { position: 'absolute', right: 4, top: 26, width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
});
