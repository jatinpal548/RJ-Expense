import { useEffect, useRef, useState } from 'react';
import { clearDraft, loadDraft, saveDraft } from '../lib/localDb';

/**
 * Persists an in-progress form to app-private SQLite so it survives back navigation,
 * errors and app restarts. Scoped by user id.
 */
export function useDraft<T extends object>(userId: string | undefined, key: string, value: T, enabled = true) {
  const [restored, setRestored] = useState<T | null>(null);
  const [loaded, setLoaded] = useState(false);
  const first = useRef(true);

  useEffect(() => {
    if (!userId || !enabled) { setLoaded(true); return; }
    loadDraft<T>(userId, key).then((d) => { setRestored(d); setLoaded(true); });
  }, [userId, key, enabled]);

  useEffect(() => {
    if (!userId || !enabled || !loaded) return;
    if (first.current) { first.current = false; return; }
    const id = setTimeout(() => { saveDraft(userId, key, value).catch(() => undefined); }, 400);
    return () => clearTimeout(id);
  }, [userId, key, value, enabled, loaded]);

  return {
    restored,
    loaded,
    clear: () => (userId ? clearDraft(userId, key) : Promise.resolve()),
  };
}
