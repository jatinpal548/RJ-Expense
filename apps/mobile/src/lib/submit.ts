import type { ExpensePayload } from './api';
import type { LocalProof } from './files';
import { enqueueExpense, listQueue, removeQueued, sendItem, type SendResult } from './queue';
import { invalidateFinance } from './queryClient';

/**
 * Single path for worker submissions: persist to the durable queue first, then try to send.
 * - sent: committed on the server
 * - queued: saved on the phone, will be sent automatically (never shown as committed)
 * - rejected: the server refused it; the item is removed from the queue (files kept) so the form can be corrected
 */
export async function submitWorkerExpense(userId: string, payload: ExpensePayload, proofs: LocalProof[], online: boolean): Promise<SendResult> {
  await enqueueExpense(userId, payload, proofs);
  if (!online) return { state: 'queued', error: 'errors.network' };
  const item = (await listQueue(userId)).find((i) => i.id === payload.id);
  if (!item) return { state: 'queued', error: 'errors.unknown' };
  const r = await sendItem(userId, item);
  if (r.state === 'sent') invalidateFinance();
  if (r.state === 'rejected') await removeQueued(userId, payload.id, false);
  return r;
}
