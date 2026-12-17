'use client';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

/**
 * Minimal query cache: keyed results, stale-while-revalidate, prefix invalidation.
 * Enough for this app's handful of read models without another dependency.
 */
interface Entry { data?: unknown; error?: unknown; loading: boolean; at: number; promise?: Promise<void> }
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => { version++; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const STALE_MS = 30_000;

async function load(key: string, fn: () => Promise<unknown>) {
  const prev = cache.get(key);
  if (prev?.promise) return prev.promise;
  const promise = (async () => {
    try {
      const data = await fn();
      cache.set(key, { data, loading: false, at: Date.now() });
    } catch (error) {
      cache.set(key, { data: cache.get(key)?.data, error, loading: false, at: Date.now() });
    }
    emit();
  })();
  cache.set(key, { ...(prev ?? { at: 0 }), loading: true, promise });
  emit();
  return promise;
}

export function useQuery<T>(key: string | null, fn: () => Promise<T>) {
  useSyncExternalStore(subscribe, () => version, () => version);
  const fnRef = useRef(fn);
  useEffect(() => { fnRef.current = fn; });
  const entry = key ? cache.get(key) : undefined;
  useEffect(() => {
    if (!key) return;
    const e = cache.get(key);
    if (!e || (!e.loading && Date.now() - e.at > STALE_MS) || e.at === 0) void load(key, () => fnRef.current());
  }, [key, entry?.at]);
  const refetch = useCallback(() => (key ? load(key, () => fnRef.current()) : Promise.resolve()), [key]);
  return {
    data: entry?.data as T | undefined,
    error: entry?.error,
    isLoading: !!key && !entry?.data && (entry?.loading ?? true) && !entry?.error,
    isFetching: !!entry?.loading,
    refetch,
  };
}

/** Marks matching entries stale and refetches the ones on screen. */
export function invalidate(prefixes: string[]) {
  for (const [k, e] of cache) if (prefixes.some((p) => k.startsWith(p))) cache.set(k, { ...e, at: 0 });
  emit();
}
export const invalidateFinance = () => invalidate(['summary', 'wallets', 'records', 'record:']);
export const clearCache = () => { cache.clear(); emit(); };
