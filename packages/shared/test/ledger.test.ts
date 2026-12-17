import { describe, it, expect } from 'vitest';
import { computeBalances, suggestSplit, type LedgerRecord } from '../src/ledger';

const base = { siteId: 'X', businessDate: '2026-12-01' } as const;
const rec = (r: Partial<LedgerRecord> & Pick<LedgerRecord, 'id' | 'kind' | 'status' | 'amountPaise'>): LedgerRecord => ({
  workerId: 'A', ...base, ...r,
});

describe('mandatory accounting case', () => {
  const records: LedgerRecord[] = [
    rec({ id: '1', kind: 'advance', status: 'posted', amountPaise: 1_000_000 }),
    rec({ id: '2', kind: 'worker_expense', status: 'approved', amountPaise: 300_000, advancePaise: 300_000, personalPaise: 0, categoryId: 'accommodation' }),
    rec({ id: '3', kind: 'worker_expense', status: 'approved', amountPaise: 100_000, advancePaise: 100_000, personalPaise: 0, categoryId: 'food' }),
    rec({ id: '4', kind: 'owner_expense', status: 'posted', amountPaise: 200_000, workerId: null, categoryId: 'materials' }),
    rec({ id: '5', kind: 'worker_expense', status: 'approved', amountPaise: 50_000, advancePaise: 0, personalPaise: 50_000, categoryId: 'travel' }),
  ];
  it('before return/reimbursement', () => {
    const b = computeBalances(records);
    expect(b.advancesGiven).toBe(1_000_000);
    expect(b.companyExpense).toBe(650_000);
    expect(b.advanceHeld).toBe(600_000);
    expect(b.reimbursementOwed).toBe(50_000);
  });
  it('after return ₹1,000 and reimbursement ₹500', () => {
    const b = computeBalances([
      ...records,
      rec({ id: '6', kind: 'advance_return', status: 'posted', amountPaise: 100_000 }),
      rec({ id: '7', kind: 'reimbursement', status: 'posted', amountPaise: 50_000 }),
    ]);
    expect(b.advanceHeld).toBe(500_000);
    expect(b.reimbursementOwed).toBe(0);
    expect(b.companyExpense).toBe(650_000);
  });
  it('pending and rejected do not affect approved totals', () => {
    const b = computeBalances([
      ...records,
      rec({ id: '8', kind: 'worker_expense', status: 'pending', amountPaise: 20_000, advancePaise: 20_000, personalPaise: 0 }),
      rec({ id: '9', kind: 'worker_expense', status: 'rejected', amountPaise: 90_000, advancePaise: 90_000, personalPaise: 0 }),
    ]);
    expect(b.companyExpense).toBe(650_000);
    expect(b.pendingExpense).toBe(20_000);
    expect(b.estimatedRemaining).toBe(580_000);
  });
  it('reversal undoes an approved expense', () => {
    const b = computeBalances([...records, rec({ id: 'r', kind: 'reversal', status: 'posted', amountPaise: 100_000, reversalOf: '3' })]);
    expect(b.companyExpense).toBe(550_000);
    expect(b.advanceHeld).toBe(700_000);
  });
  it('cross-site balances do not mix', () => {
    const b = computeBalances([...records, rec({ id: 'y', kind: 'advance', status: 'posted', amountPaise: 5000, siteId: 'Y' })], { siteId: 'Y' });
    expect(b.advanceHeld).toBe(5000);
    expect(b.companyExpense).toBe(0);
  });
});

describe('split suggestion', () => {
  it('splits over-advance expense', () => {
    expect(suggestSplit(1500, 1000)).toEqual({ advancePaise: 1000, personalPaise: 500, exceeds: true });
    expect(suggestSplit(500, 1000)).toEqual({ advancePaise: 500, personalPaise: 0, exceeds: false });
    expect(suggestSplit(500, -10)).toEqual({ advancePaise: 0, personalPaise: 500, exceeds: true });
  });
});
