import { useCallback, useState } from 'react';
import { prepareProof, deleteLocalProof, ProofError, type LocalProof } from '../lib/files';
import type { ProofSlot } from '../components/inputs';

/** Manages proof attachments: copy to private storage, compress, hash; with retry and removal. */
export function useProofs(userId: string | undefined, initial: LocalProof[] = []) {
  const [slots, setSlots] = useState<ProofSlot[]>(initial.map((p) => ({ key: p.id, state: 'ready', proof: p })));

  const process = useCallback(async (key: string, uri: string) => {
    if (!userId) return;
    setSlots((s) => s.map((x) => (x.key === key ? { ...x, state: 'processing', error: undefined } : x)));
    try {
      const proof = await prepareProof(userId, uri);
      setSlots((s) => s.map((x) => (x.key === key ? { ...x, state: 'ready', proof } : x)));
    } catch (e) {
      const error = e instanceof ProofError ? e.message : 'errors.upload_failed';
      setSlots((s) => s.map((x) => (x.key === key ? { ...x, state: 'error', error } : x)));
    }
  }, [userId]);

  const add = useCallback((uri: string) => {
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setSlots((s) => [...s, { key, state: 'processing', sourceUri: uri }]);
    process(key, uri);
  }, [process]);

  const remove = useCallback((key: string) => {
    setSlots((s) => {
      const hit = s.find((x) => x.key === key);
      if (hit?.proof) deleteLocalProof(hit.proof);
      return s.filter((x) => x.key !== key);
    });
  }, []);

  const retry = useCallback((key: string) => {
    const hit = slots.find((x) => x.key === key);
    if (hit?.sourceUri) process(key, hit.sourceUri);
  }, [slots, process]);

  const ready = slots.filter((x) => x.state === 'ready' && x.proof).map((x) => x.proof!) as LocalProof[];
  const busy = slots.some((x) => x.state === 'processing');
  const reset = useCallback(() => setSlots([]), []);
  return { slots, add, remove, retry, ready, busy, reset, setSlots };
}
