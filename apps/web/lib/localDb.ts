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
export async function purgeUser(userId: string) {
  await localDb().queue.where('userId').equals(userId).delete();
  await localDb().drafts.where('userId').equals(userId).delete();
}
