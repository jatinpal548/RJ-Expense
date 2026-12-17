import { useEffect, useRef } from 'react';
import { clearDraft, loadDraft, saveDraft } from '../lib/localDb';

/**
 * Persists an in-progress form to app-private SQLite so it survives back navigation,
 * errors and app restarts. Scoped by user id. `onRestore` receives a saved draft once.
 */
export function useDraft<T extends object>(userId: string | undefined, key: string, value: T, enabled = true, onRestore?: (d: T) => void) {
  const loaded = useRef(false);
  const skipFirstSave = useRef(true);
  const restoreCb = useRef(onRestore);
  useEffect(() => { restoreCb.current = onRestore; });

  useEffect(() => {
    if (!userId || !enabled || loaded.current) return;
    let alive = true;
    loadDraft<T>(userId, key).then((d) => {
      if (!alive) return;
      loaded.current = true;
      if (d) restoreCb.current?.(d);
    });
    return () => { alive = false; };
  }, [userId, key, enabled]);

  useEffect(() => {
    if (!userId || !enabled) return;
    if (skipFirstSave.current) { skipFirstSave.current = false; return; }
    const id = setTimeout(() => { saveDraft(userId, key, value).catch(() => undefined); }, 400);
    return () => clearTimeout(id);
  }, [userId, key, value, enabled]);

  return { clear: () => (userId ? clearDraft(userId, key) : Promise.resolve()) };
}
