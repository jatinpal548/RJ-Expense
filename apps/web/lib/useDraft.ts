'use client';
import { useEffect, useRef } from 'react';
import { clearDraft, loadDraft, saveDraft } from './localDb';

/** Keeps an unfinished form in IndexedDB (per user) so it survives back navigation, errors and reloads. */
export function useDraft<T extends object>(userId: string | undefined, key: string, value: T, enabled: boolean, onRestore: (d: T) => void) {
  const loaded = useRef(false);
  const first = useRef(true);
  const cb = useRef(onRestore);
  useEffect(() => { cb.current = onRestore; });
  useEffect(() => {
    if (!userId || !enabled || loaded.current) return;
    let alive = true;
    loadDraft<T>(userId, key).then((d) => { if (!alive) return; loaded.current = true; if (d) cb.current(d); });
    return () => { alive = false; };
  }, [userId, key, enabled]);
  useEffect(() => {
    if (!userId || !enabled) return;
    if (first.current) { first.current = false; return; }
    const id = setTimeout(() => { void saveDraft(userId, key, value); }, 400);
    return () => clearTimeout(id);
  }, [userId, key, value, enabled]);
  return { clear: () => (userId ? clearDraft(userId, key) : Promise.resolve()) };
}
