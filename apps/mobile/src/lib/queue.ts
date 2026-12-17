import { getDb } from './localDb';
import { deleteLocalProof, type LocalProof } from './files';
import { submitExpenseRpc, uploadProofs, type ExpensePayload } from './api';
import { errorKey, isRetryable } from './errors';

/**
 * Durable offline queue for worker expense submissions.
 * - Each item keeps the client-generated record id, so retries are idempotent on the server.
 * - Items are scoped by user id; a different signed-in account never sends them.
 * - An item is only removed after the server confirms the commit.
 */
export type QueueStatus = 'queued' | 'syncing' | 'failed';
export interface QueueItem {
  id: string;
  user_id: string;
  kind: 'expense';
  payload: ExpensePayload;
  files: LocalProof[];
  status: QueueStatus;
  attempts: number;
  last_error: string | null;
  created_at: number;
}

type Row = Omit<QueueItem, 'payload' | 'files'> & { payload: string; files: string };
const parse = (r: Row): QueueItem => ({ ...r, payload: JSON.parse(r.payload), files: JSON.parse(r.files) });

export async function enqueueExpense(userId: string, payload: ExpensePayload, files: LocalProof[]) {
  const db = await getDb();
  const now = Date.now();
  await db.runAsync(
    `INSERT INTO queue (id, user_id, kind, payload, files, status, attempts, created_at, updated_at)
     VALUES (?, ?, 'expense', ?, ?, 'queued', 0, ?, ?) ON CONFLICT(id) DO NOTHING`,
    payload.id, userId, JSON.stringify(payload), JSON.stringify(files), now, now,
  );
}

export async function listQueue(userId: string): Promise<QueueItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Row>('SELECT * FROM queue WHERE user_id = ? ORDER BY created_at', userId);
  return rows.map(parse);
}

export async function removeQueued(userId: string, id: string, deleteFiles = true) {
  const db = await getDb();
  const row = await db.getFirstAsync<Row>('SELECT * FROM queue WHERE id = ? AND user_id = ?', id, userId);
  if (!row) return;
  await db.runAsync('DELETE FROM queue WHERE id = ? AND user_id = ?', id, userId);
  if (deleteFiles) parse(row).files.forEach(deleteLocalProof);
}

async function setStatus(id: string, status: QueueStatus, error: string | null, bumpAttempts: boolean) {
  const db = await getDb();
  await db.runAsync(
    `UPDATE queue SET status = ?, last_error = ?, attempts = attempts + ?, updated_at = ? WHERE id = ?`,
    status, error, bumpAttempts ? 1 : 0, Date.now(), id,
  );
}

export type SendResult = { state: 'sent' } | { state: 'queued'; error: string } | { state: 'rejected'; error: string };

/** Sends one item. Never deletes on uncertainty: transient failures stay queued. */
export async function sendItem(currentUserId: string, item: QueueItem): Promise<SendResult> {
  if (item.user_id !== currentUserId) return { state: 'rejected', error: 'errors.forbidden' };
  await setStatus(item.id, 'syncing', null, false);
  try {
    const attachments = await uploadProofs(item.user_id, item.payload.id, item.files);
    await submitExpenseRpc(item.payload, attachments);
    await removeQueued(currentUserId, item.id, true);
    return { state: 'sent' };
  } catch (e) {
    const key = errorKey(e);
    if (isRetryable(e) || key === 'errors.network') {
      await setStatus(item.id, 'queued', key, true);
      return { state: 'queued', error: key };
    }
    await setStatus(item.id, 'failed', key, true);
    return { state: 'rejected', error: key };
  }
}

/** Sends all queued items for the user, oldest first. Failed (rejected) items wait for user action. */
export async function flushQueue(currentUserId: string): Promise<{ sent: number; remaining: number }> {
  const items = await listQueue(currentUserId);
  let sent = 0;
  for (const item of items) {
    if (item.status === 'failed') continue;
    const r = await sendItem(currentUserId, item);
    if (r.state === 'sent') sent++;
    else if (r.state === 'queued') break; // offline again: stop and keep order
  }
  const remaining = (await listQueue(currentUserId)).length;
  return { sent, remaining };
}

/** Puts a failed item back in line (e.g. after the owner re-assigns the worker). */
export async function retryItem(id: string) {
  await setStatus(id, 'queued', null, false);
}

/** Items stuck in "syncing" from a killed app session are re-queued at startup. */
export async function recoverInterrupted(userId: string) {
  const db = await getDb();
  await db.runAsync(`UPDATE queue SET status = 'queued' WHERE user_id = ? AND status = 'syncing'`, userId);
}
