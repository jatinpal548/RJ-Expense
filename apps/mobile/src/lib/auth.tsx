import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { usernameSchema } from '@rjps/shared';
import { supabase } from './supabase';
import { emailForUsername, isConfigured, APP_VERSION } from './config';
import { fetchProfile, reportDiagnostic, setMyLanguage, type Profile } from './api';
import { purgeUser, countUnsynced } from './localDb';
import { purgeUserFiles } from './files';
import { queryClient } from './queryClient';
import { prefs } from './secureStorage';
import { currentLang } from './i18n';

interface AuthState {
  ready: boolean;
  session: Session | null;
  profile: Profile | null;
  notice: string | null; // translation key shown on the login screen (e.g. session expired)
  signIn(username: string, password: string): Promise<string | null>; // returns error key
  signOut(): Promise<void>;
  unsyncedCount(): Promise<number>;
  refreshProfile(): Promise<void>;
  clearNotice(): void;
}

const Ctx = createContext<AuthState | null>(null);

function authErrorKey(e: unknown): string {
  const msg = String((e as { message?: string })?.message ?? '');
  const status = (e as { status?: number })?.status;
  if (/banned/i.test(msg)) return 'auth.errors.inactive';
  if (status === 429 || /rate limit|too many/i.test(msg)) return 'auth.errors.rateLimited';
  if (/invalid login|invalid credentials|invalid_grant/i.test(msg)) return 'auth.errors.invalid';
  if (/network|fetch|timeout/i.test(msg)) return 'auth.errors.network';
  return 'auth.errors.invalid';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const userInitiatedSignOut = useRef(false);

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) { setProfile(null); return; }
    try {
      const p = await fetchProfile(s.user.id);
      if (!p || !p.active) {
        userInitiatedSignOut.current = true;
        await supabase.auth.signOut({ scope: 'local' });
        setNotice(p ? 'auth.errors.inactive' : 'auth.errors.noProfile');
        setProfile(null);
        return;
      }
      setProfile(p);
      prefs.set('profile', JSON.stringify(p)).catch(() => undefined);
    } catch {
      // offline at startup: keep the session and use the cached profile of this same user
      try {
        const cached = JSON.parse((await prefs.get('profile')) ?? 'null') as Profile | null;
        if (cached && cached.id === s.user.id) setProfile(cached);
      } catch { /* no cache */ }
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      if (!isConfigured) { setReady(true); return; }
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      setSession(data.session);
      await loadProfile(data.session);
      setReady(true);
    })();
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'SIGNED_OUT') {
        if (!userInitiatedSignOut.current) setNotice('auth.sessionExpired');
        userInitiatedSignOut.current = false;
        setProfile(null);
        queryClient.clear();
      }
    });
    return () => { mounted = false; sub.subscription.unsubscribe(); };
  }, [loadProfile]);

  const signIn = useCallback(async (username: string, password: string) => {
    if (!isConfigured) return 'auth.errors.notConfigured';
    const parsed = usernameSchema.safeParse(username);
    if (!parsed.success || password.length === 0) return 'auth.errors.invalid';
    const { data, error } = await supabase.auth.signInWithPassword({ email: emailForUsername(parsed.data), password });
    if (error || !data.session) return authErrorKey(error);
    const p = await fetchProfile(data.session.user.id).catch(() => null);
    if (!p || !p.active) {
      userInitiatedSignOut.current = true;
      await supabase.auth.signOut({ scope: 'local' });
      return p ? 'auth.errors.inactive' : 'auth.errors.noProfile';
    }
    setNotice(null);
    setSession(data.session);
    setProfile(p);
    prefs.set('profile', JSON.stringify(p)).catch(() => undefined);
    // keep the server-side preference in step with the language chosen on this device
    if (p.language !== currentLang()) setMyLanguage(currentLang()).catch(() => undefined);
    reportDiagnostic('app.sign_in', null, APP_VERSION);
    return null;
  }, []);

  const signOut = useCallback(async () => {
    const uid = session?.user.id;
    userInitiatedSignOut.current = true;
    if (uid) {
      await purgeUser(uid);
      purgeUserFiles(uid);
    }
    queryClient.clear();
    await prefs.set('profile', 'null');
    await supabase.auth.signOut({ scope: 'local' });
    setProfile(null);
    setSession(null);
  }, [session]);

  const value = useMemo<AuthState>(() => ({
    ready, session, profile, notice,
    signIn, signOut,
    unsyncedCount: async () => (session ? countUnsynced(session.user.id) : 0),
    refreshProfile: () => loadProfile(session),
    clearNotice: () => setNotice(null),
  }), [ready, session, profile, notice, signIn, signOut, loadProfile]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('AuthProvider missing');
  return v;
}
