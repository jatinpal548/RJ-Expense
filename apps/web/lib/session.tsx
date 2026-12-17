'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { detachDevice, resumePush } from './push';
import type { Session } from '@supabase/supabase-js';
import { authEmailForMobile, normalizeIndianMobile } from '@rjps/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { sb } from './supabase';
import { isConfigured, APP_VERSION, SUPABASE_URL } from './config';
import { fetchProfile, reportDiagnostic, setMyLanguage, type Profile } from './api';
import { purgeUser, localDb, resetIfStale } from './localDb';
import { flushQueue, recoverInterrupted } from './queue';
import { clearCache, invalidateFinance } from './query';
import { currentLang } from './i18n';

interface SessionState {
  ready: boolean;
  session: Session | null;
  profile: Profile | null;
  notice: string | null;
  online: boolean;
  unsynced: number;
  syncing: boolean;
  signIn(mobile: string, password: string): Promise<string | null>;
  reloadProfile(): Promise<void>;
  signOut(): Promise<void>;
  syncNow(): Promise<number>;
  clearNotice(): void;
}

const Ctx = createContext<SessionState | null>(null);
const PROFILE_KEY = 'rjps-profile';

function authErrorKey(e: unknown): string {
  const msg = String((e as { message?: string })?.message ?? '');
  const status = (e as { status?: number })?.status;
  if (/banned/i.test(msg)) return 'auth.errors.inactive';
  if (status === 429 || /rate limit|too many/i.test(msg)) return 'auth.errors.rateLimited';
  if (/fetch|network|timeout/i.test(msg)) return 'auth.errors.network';
  return 'auth.errors.invalid';
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const userSignOut = useRef(false);
  const uid = session?.user.id ?? null;
  const unsynced = useLiveQuery(() => (uid ? localDb().queue.where('userId').equals(uid).count() : 0), [uid]) ?? 0;

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) { setProfile(null); return; }
    try {
      const p = await fetchProfile(s.user.id);
      if (!p || !p.active) {
        userSignOut.current = true;
        await sb().auth.signOut({ scope: 'local' });
        setNotice(p ? 'auth.errors.inactive' : 'auth.errors.noProfile');
        setProfile(null);
        return;
      }
      setProfile(p);
      localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
    } catch {
      // offline start: use the cached profile of this same user
      try {
        const cached = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? 'null') as Profile | null;
        if (cached?.id === s.user.id) setProfile(cached);
      } catch { /* none */ }
    }
  }, []);

  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only connectivity state
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    if (!isConfigured) { setReady(true); return; }
    // never wait forever: show the login/home after at most 4 s even if the network hangs
    const guard = setTimeout(() => { if (alive) setReady(true); }, 4000);
    resetIfStale(SUPABASE_URL).then(() => sb().auth.getSession()).then(async ({ data }) => {
      if (!alive) return;
      setSession(data.session);
      await loadProfile(data.session);
      if (data.session) void resumePush();
      if (alive) { clearTimeout(guard); setReady(true); }
    });
    const { data: sub } = sb().auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'SIGNED_OUT') {
        if (!userSignOut.current) setNotice('auth.sessionExpired');
        userSignOut.current = false;
        setProfile(null);
        clearCache();
      }
    });
    return () => { alive = false; clearTimeout(guard); sub.subscription.unsubscribe(); window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [loadProfile]);

  const syncNow = useCallback(async () => {
    if (!uid || syncing) return 0;
    setSyncing(true);
    try {
      const r = await flushQueue(uid);
      if (r.sent) invalidateFinance();
      return r.sent;
    } finally { setSyncing(false); }
  }, [uid, syncing]);

  // resume interrupted sends, then send whenever we are (back) online or the app returns to the foreground
  useEffect(() => {
    if (!uid || !profile) return;
    recoverInterrupted(uid).then(() => { if (navigator.onLine) void flushQueue(uid).then((r) => r.sent && invalidateFinance()); });
  }, [uid, profile]);
  useEffect(() => {
    if (!uid || !profile) return;
    const kick = () => { if (navigator.onLine) void flushQueue(uid).then((r) => r.sent && invalidateFinance()); };
    const vis = () => { if (document.visibilityState === 'visible') { kick(); invalidateFinance(); } };
    window.addEventListener('online', kick);
    document.addEventListener('visibilitychange', vis);
    return () => { window.removeEventListener('online', kick); document.removeEventListener('visibilitychange', vis); };
  }, [uid, profile]);

  // realtime invalidation (RLS-scoped); focus refetch above covers a dropped socket
  useEffect(() => {
    if (!uid || !profile) return;
    const ch = sb().channel(`records-${uid}`).on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, () => invalidateFinance()).subscribe();
    return () => { void sb().removeChannel(ch); };
  }, [uid, profile]);

  const signIn = useCallback(async (mobileInput: string, password: string) => {
    if (!isConfigured) return 'auth.errors.notConfigured';
    const mobile = normalizeIndianMobile(mobileInput);
    if (!mobile) return 'auth.errors.invalidMobile';
    if (!password) return 'auth.errors.invalid';
    let res;
    try { res = await sb().auth.signInWithPassword({ email: authEmailForMobile(mobile), password }); }
    catch (e) { return authErrorKey(e); }
    if (res.error || !res.data.session) return authErrorKey(res.error);
    const p = await fetchProfile(res.data.session.user.id).catch(() => null);
    if (!p || !p.active) {
      userSignOut.current = true;
      await sb().auth.signOut({ scope: 'local' });
      return p ? 'auth.errors.inactive' : 'auth.errors.noProfile';
    }
    setNotice(null);
    setSession(res.data.session);
    setProfile(p);
    localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
    if (p.language !== currentLang()) setMyLanguage(currentLang()).catch(() => undefined);
    void reportDiagnostic('app.sign_in', null, APP_VERSION);
    void resumePush();
    return null;
  }, []);

  const signOut = useCallback(async () => {
    userSignOut.current = true;
    await detachDevice(); // this phone stops receiving this user's notifications
    if (uid) await purgeUser(uid);
    localStorage.removeItem(PROFILE_KEY);
    clearCache();
    await sb().auth.signOut({ scope: 'local' });
    setProfile(null);
    setSession(null);
  }, [uid]);

  const reloadProfile = useCallback(() => loadProfile(session), [loadProfile, session]);
  const value = useMemo<SessionState>(() => ({
    ready, session, profile, notice, online, unsynced, syncing, signIn, signOut, syncNow, reloadProfile, clearNotice: () => setNotice(null),
  }), [ready, session, profile, notice, online, unsynced, syncing, signIn, signOut, syncNow, reloadProfile]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionState {
  const v = useContext(Ctx);
  if (!v) throw new Error('SessionProvider missing');
  return v;
}
