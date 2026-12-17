'use client';
import Dexie, { type EntityTable } from 'dexie';
import type { ExpensePayload } from './api';
import type { LocalProof } from './files';

/** Durable, per-user offline storage (IndexedDB). Rows are always scoped by user id. */
export interface QueueRow {
  id: string;
  userId: string;
  kind: 'expense';
  payload: ExpensePayload;
  files: LocalProof[];
  status: 'queued' | 'syncing' | 'failed';
  attempts: number;
  lastError: string | null;
  createdAt: number;
}
export interface DraftRow { id: string; userId: string; key: string; value: unknown; updatedAt: number }

class LocalDb extends Dexie {
  queue!: EntityTable<QueueRow, 'id'>;
  drafts!: EntityTable<DraftRow, 'id'>;
  constructor() {
    super('rjps-local');
    this.version(1).stores({ queue: 'id, userId, status, createdAt', drafts: 'id, userId' });
  }
}

let db: LocalDb | null = null;
export const localDb = () => (db ??= new LocalDb());

export async function saveDraft(userId: string, key: string, value: unknown) {
  await localDb().drafts.put({ id: `${userId}:${key}`, userId, key, value, updatedAt: Date.now() });
}
export async function loadDraft<T>(userId: string, key: string): Promise<T | null> {
  return ((await localDb().drafts.get(`${userId}:${key}`))?.value as T) ?? null;
}
export async function clearDraft(userId: string, key: string) {
  await localDb().drafts.delete(`${userId}:${key}`);
}
/**
 * Device-local business data (offline queue, drafts, shared-screenshot inbox, cached profile) belongs to one backend
 * and one data epoch. When either changes — e.g. a test phone moving from the local stack to production, or the
 * production database being cleaned before delivery — it is discarded once, so test entries can never be sent to
 * production. Sessions, language and speech settings are kept.
 */
const DATA_EPOCH = '2026-12-18-clean-production';
const SCOPE_KEY = 'rjps-data-scope';
export async function resetIfStale(backendUrl: string) {
  try {
    const scope = `${backendUrl}|${DATA_EPOCH}`;
    if (localStorage.getItem(SCOPE_KEY) === scope) return;
    await localDb().queue.clear();
    await localDb().drafts.clear();
    await new Promise<void>((resolve) => { const r = indexedDB.deleteDatabase('rjps-share'); r.onsuccess = r.onerror = r.onblocked = () => resolve(); });
    localStorage.removeItem('rjps-profile');
    localStorage.setItem(SCOPE_KEY, scope);
  } catch { /* storage unavailable: nothing stale to clear */ }
}

export async function purgeUser(userId: string) {
  await localDb().queue.where('userId').equals(userId).delete();
  await localDb().drafts.where('userId').equals(userId).delete();
}
