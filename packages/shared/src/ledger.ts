/**
 * Reference implementation of the accounting rules (mirrors the SQL posting functions).
 * The database is authoritative; this model exists so the rules are unit-tested in isolation
 * and so the app can show an *estimated* remaining advance that includes pending claims.
 */
import type { Paise } from './money';

export type RecordKind = 'advance' | 'worker_expense' | 'owner_expense' | 'advance_return' | 'reimbursement' | 'reversal';
export type RecordStatus = 'pending' | 'approved' | 'rejected' | 'posted' | 'superseded';
export type Account = 'advance_held' | 'reimbursement_owed' | 'company_expense';

export interface LedgerRecord {
  id: string;
  kind: RecordKind;
  status: RecordStatus;
  workerId: string | null;
  siteId: string;
  categoryId?: string | null;
  amountPaise: Paise;
  /** For worker expenses: portion paid from company advance. */
  advancePaise?: Paise;
  /** For worker expenses: portion paid from the worker's own pocket. */
  personalPaise?: Paise;
  reversalOf?: string | null;
  businessDate: string;
}

export interface Posting {
  recordId: string;
  account: Account;
  workerId: string | null;
  siteId: string;
  categoryId: string | null;
  amountPaise: Paise; // signed
  businessDate: string;
}

/** Postings created when a record becomes effective (approved / posted). */
export function postingsFor(r: LedgerRecord, original?: LedgerRecord, originalPostings?: Posting[]): Posting[] {
  const base = { recordId: r.id, workerId: r.workerId, siteId: r.siteId, categoryId: r.categoryId ?? null, businessDate: r.businessDate };
  switch (r.kind) {
    case 'advance':
      return [{ ...base, account: 'advance_held', amountPaise: r.amountPaise }];
    case 'worker_expense': {
      const adv = r.advancePaise ?? 0;
      const per = r.personalPaise ?? 0;
      if (adv + per !== r.amountPaise) throw new Error('allocation_mismatch');
      const out: Posting[] = [{ ...base, account: 'company_expense', amountPaise: r.amountPaise }];
      if (adv) out.push({ ...base, account: 'advance_held', amountPaise: -adv });
      if (per) out.push({ ...base, account: 'reimbursement_owed', amountPaise: per });
      return out;
    }
    case 'owner_expense':
      return [{ ...base, workerId: null, account: 'company_expense', amountPaise: r.amountPaise }];
    case 'advance_return':
      return [{ ...base, account: 'advance_held', amountPaise: -r.amountPaise }];
    case 'reimbursement':
      return [{ ...base, account: 'reimbursement_owed', amountPaise: -r.amountPaise }];
    case 'reversal': {
      if (!original || !originalPostings) throw new Error('reversal_needs_original');
      return originalPostings.map((p) => ({ ...p, recordId: r.id, amountPaise: -p.amountPaise, businessDate: r.businessDate }));
    }
  }
}

export const isEffective = (r: LedgerRecord) =>
  (r.kind === 'worker_expense' && r.status === 'approved') || (r.kind !== 'worker_expense' && r.status === 'posted');

export interface Balances {
  advancesGiven: Paise;
  companyExpense: Paise;
  advanceHeld: Paise;
  reimbursementOwed: Paise;
  pendingExpense: Paise;
  pendingAdvanceFunded: Paise;
  /** advanceHeld minus pending advance-funded claims; an estimate, not a posted figure. */
  estimatedRemaining: Paise;
}

/** Computes balances from a set of records, applying postings in order. */
export function computeBalances(records: LedgerRecord[], filter: { workerId?: string; siteId?: string } = {}): Balances {
  const byId = new Map(records.map((r) => [r.id, r]));
  const postingsById = new Map<string, Posting[]>();
  const all: Posting[] = [];
  for (const r of records) {
    if (!isEffective(r)) continue;
    const orig = r.reversalOf ? byId.get(r.reversalOf) : undefined;
    const ps = postingsFor(r, orig, orig ? postingsById.get(orig.id) : undefined);
    postingsById.set(r.id, ps);
    all.push(...ps);
  }
  const match = (p: { workerId: string | null; siteId: string }) =>
    (!filter.workerId || p.workerId === filter.workerId) && (!filter.siteId || p.siteId === filter.siteId);
  const sum = (acc: Account) => all.filter((p) => p.account === acc && match(p)).reduce((t, p) => t + p.amountPaise, 0);

  const advancesGiven = records
    .filter((r) => r.kind === 'advance' && r.status === 'posted' && match(r))
    .reduce((t, r) => t + r.amountPaise, 0) -
    records
      .filter((r) => r.kind === 'reversal' && r.status === 'posted' && byId.get(r.reversalOf ?? '')?.kind === 'advance' && match(r))
      .reduce((t, r) => t + r.amountPaise, 0);
  const pending = records.filter((r) => r.kind === 'worker_expense' && r.status === 'pending' && match(r));
  const advanceHeld = sum('advance_held');
  const pendingAdvanceFunded = pending.reduce((t, r) => t + (r.advancePaise ?? 0), 0);
  return {
    advancesGiven,
    companyExpense: sum('company_expense'),
    advanceHeld,
    reimbursementOwed: sum('reimbursement_owed'),
    pendingExpense: pending.reduce((t, r) => t + r.amountPaise, 0),
    pendingAdvanceFunded,
    estimatedRemaining: advanceHeld - pendingAdvanceFunded,
  };
}

/**
 * Suggests a funding split for an expense given the worker's available advance.
 * Used to warn before submission; the server re-validates at approval.
 */
export function suggestSplit(amountPaise: Paise, availableAdvancePaise: Paise): { advancePaise: Paise; personalPaise: Paise; exceeds: boolean } {
  const avail = Math.max(0, availableAdvancePaise);
  if (amountPaise <= avail) return { advancePaise: amountPaise, personalPaise: 0, exceeds: false };
  return { advancePaise: avail, personalPaise: amountPaise - avail, exceeds: true };
}
