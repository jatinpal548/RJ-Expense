import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Network from 'expo-network';
import { useAuth } from './auth';
import { flushQueue, listQueue, recoverInterrupted, type QueueItem } from './queue';
import { invalidateFinance } from './queryClient';
import { supabase } from './supabase';

interface SyncState {
  online: boolean;
  items: QueueItem[];
  syncing: boolean;
  syncNow(): Promise<{ sent: number; remaining: number }>;
  refresh(): Promise<void>;
}

const Ctx = createContext<SyncState | null>(null);

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { session, profile } = useAuth();
  const uid = session?.user.id ?? null;
  const [online, setOnline] = useState(true);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (!uid) { setItems([]); return; }
    setItems(await listQueue(uid));
  }, [uid]);

  const syncNow = useCallback(async () => {
    if (!uid || busy.current) return { sent: 0, remaining: items.length };
    busy.current = true;
    setSyncing(true);
    try {
      const r = await flushQueue(uid);
      if (r.sent > 0) invalidateFinance();
      return r;
    } finally {
      busy.current = false;
      setSyncing(false);
      await refresh();
    }
  }, [uid, items.length, refresh]);

  // network state
  useEffect(() => {
    Network.getNetworkStateAsync().then((s) => setOnline(!!s.isConnected && s.isInternetReachable !== false)).catch(() => undefined);
    const sub = Network.addNetworkStateListener((s) => setOnline(!!s.isConnected && s.isInternetReachable !== false));
    return () => sub.remove();
  }, []);

  // recover + initial load for this account
  useEffect(() => {
    if (uid) recoverInterrupted(uid).then(refresh);
  }, [uid, refresh]);

  // send whenever we come online or the app returns to the foreground
  useEffect(() => {
    if (online && uid && profile) syncNow();
  }, [online, uid, profile]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active' && uid) { refresh(); if (online) syncNow(); invalidateFinance(); } });
    return () => sub.remove();
  }, [uid, online, refresh, syncNow]);

  // realtime invalidation (RLS-scoped); periodic focus refetch still covers a broken socket
  useEffect(() => {
    if (!uid || !profile) return;
    const ch = supabase.channel(`records-${uid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, () => invalidateFinance())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [uid, profile]);

  const visible = uid ? items.filter((i) => i.user_id === uid) : [];
  return <Ctx.Provider value={{ online, items: visible, syncing, syncNow, refresh }}>{children}</Ctx.Provider>;
}

export function useSync(): SyncState {
  const v = useContext(Ctx);
  if (!v) throw new Error('SyncProvider missing');
  return v;
}
