'use client';

/** The item the service worker stored from Android's share sheet (see public/sw.js). */
export interface SharedItem { id: 'latest'; files: { name: string; type: string; blob: Blob }[]; text: string; at: number }

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('rjps-share', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('inbox', { keyPath: 'id' });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

export async function getShared(): Promise<SharedItem | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const d = await db();
    return await new Promise((resolve) => {
      const req = d.transaction('inbox', 'readonly').objectStore('inbox').get('latest');
      req.onsuccess = () => {
        const v = req.result as SharedItem | undefined;
        // ignore stale shares older than 2 days
        resolve(v && Date.now() - v.at < 2 * 86_400_000 && (v.files.length || v.text) ? v : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch { return null; }
}

export async function clearShared() {
  try {
    const d = await db();
    await new Promise<void>((resolve) => { const tx = d.transaction('inbox', 'readwrite'); tx.objectStore('inbox').delete('latest'); tx.oncomplete = () => resolve(); tx.onerror = () => resolve(); });
  } catch { /* nothing to clear */ }
}

/** Shared file as a File for the proof picker / OCR, plus shared text split into lines for the parser. */
export async function takeShared(): Promise<{ file: File | null; lines: string[] } | null> {
  const s = await getShared();
  if (!s) return null;
  await clearShared();
  const f = s.files[0];
  return { file: f ? new File([f.blob], f.name || 'shared', { type: f.type }) : null, lines: s.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) };
}
