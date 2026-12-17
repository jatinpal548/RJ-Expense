import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Redirect } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useAuth } from '../lib/auth';
import { loadSavedLanguage } from '../lib/i18n';
import { colors } from '../theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

/** Entry gate: language → login → role home. */
export default function Index() {
  const { ready, session, profile } = useAuth();
  const [lang, setLang] = useState<'unknown' | 'set' | 'none'>('unknown');

  useEffect(() => { loadSavedLanguage().then((l) => setLang(l ? 'set' : 'none')); }, []);
  const loading = !ready || lang === 'unknown' || (session && !profile);
  useEffect(() => { if (!loading) SplashScreen.hideAsync().catch(() => undefined); }, [loading]);

  if (lang === 'none') return <Redirect href="/language" />;
  if (ready && !session) return <Redirect href="/login" />;
  // signed in but the profile could not be loaded (offline first start): sign in again when online
  if (ready && lang === 'set' && session && !profile) return <Redirect href="/login" />;
  if (loading) return <View style={{ flex: 1, backgroundColor: colors.heroBg }} />;
  return <Redirect href={profile!.role === 'owner' ? '/owner/home' : '/worker/home'} />;
}
