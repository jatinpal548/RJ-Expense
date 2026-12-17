'use client';
import { localDb, type QueueRow } from './localDb';
import type { LocalProof } from './files';
import { submitExpenseRpc, uploadProofs, type ExpensePayload } from './api';
import { errorKey, isRetryable } from './errors';

export type SendResult = { state: 'sent' } | { state: 'queued'; error: string } | { state: 'rejected'; error: string };

/**
 * Worker submissions are written to IndexedDB before any network call, then sent.
 * The client-generated record id makes every retry idempotent on the server; an item is removed only
 * after the server confirms. Items carry the user id and are never sent by another account.
 */
export async function enqueueExpense(userId: string, payload: ExpensePayload, files: LocalProof[]) {
  const existing = await localDb().queue.get(payload.id);
  if (existing) return;
  await localDb().queue.put({ id: payload.id, userId, kind: 'expense', payload, files, status: 'queued', attempts: 0, lastError: null, createdAt: Date.now() });
}

export const listQueue = (userId: string) => localDb().queue.where('userId').equals(userId).sortBy('createdAt');
export const removeQueued = (userId: string, id: string) => localDb().queue.where({ id, userId }).delete();
export const retryItem = (id: string) => localDb().queue.update(id, { status: 'queued', lastError: null });

export async function sendItem(currentUserId: string, item: QueueRow): Promise<SendResult> {
  if (item.userId !== currentUserId) return { state: 'rejected', error: 'errors.forbidden' };
  await localDb().queue.update(item.id, { status: 'syncing' });
  try {
    const attachments = await uploadProofs(item.userId, item.payload.id, item.files);
    await submitExpenseRpc(item.payload, attachments);
    await localDb().queue.delete(item.id);
    return { state: 'sent' };
  } catch (e) {
    const key = errorKey(e);
    if (isRetryable(e) || key === 'errors.network' || !navigator.onLine) {
      await localDb().queue.update(item.id, { status: 'queued', lastError: key, attempts: item.attempts + 1 });
      return { state: 'queued', error: key };
    }
    await localDb().queue.update(item.id, { status: 'failed', lastError: key, attempts: item.attempts + 1 });
    return { state: 'rejected', error: key };
  }
}

export async function flushQueue(currentUserId: string): Promise<{ sent: number }> {
  let sent = 0;
  for (const item of await listQueue(currentUserId)) {
    if (item.status === 'failed') continue;
    const r = await sendItem(currentUserId, item);
    if (r.state === 'sent') sent++;
    else if (r.state === 'queued') break;
  }
  return { sent };
}

export async function recoverInterrupted(userId: string) {
  await localDb().queue.where({ userId, status: 'syncing' }).modify({ status: 'queued' });
}

/** Single path for worker submissions. A server rejection removes the item so the form can be corrected. */
export async function submitWorkerExpense(userId: string, payload: ExpensePayload, proofs: LocalProof[]): Promise<SendResult> {
  await enqueueExpense(userId, payload, proofs);
  if (!navigator.onLine) return { state: 'queued', error: 'errors.network' };
  const item = await localDb().queue.get(payload.id);
  if (!item) return { state: 'queued', error: 'errors.unknown' };
  const r = await sendItem(userId, item);
  if (r.state === 'rejected') await removeQueued(userId, payload.id);
  return r;
}
