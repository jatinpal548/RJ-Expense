> **Historical document.** Written for the earlier React Native / wallet-based phase. The current product (Next.js PWA,
> simple expense recording, hosted Supabase) is described in `README.md` and `CLAUDE.md`, which take precedence.

# Accounting rules

All amounts are integer **paise** (`bigint`). JavaScript converts user input with `parseRupeesToPaise` (string
parsing, no floats) and formats with Indian grouping (`₹12,34,567.50`). Business dates are Asia/Kolkata calendar
dates; timestamps are UTC.

## Accounts (per worker and site)

| Account | Meaning |
|---|---|
| `advance_held` | company money currently held by the worker for that site |
| `reimbursement_owed` | money the company owes the worker (personally funded expenses) |
| `company_expense` | actual company spending (worker expenses + owner direct expenses) |

## Posting rules (`supabase/migrations/…_rpc.sql`)

| Record | When it posts | Postings |
|---|---|---|
| Advance | on save (owner, online) | `advance_held +amount` — **not an expense** |
| Worker expense (pending) | — | none; shown separately as *pending* |
| Worker expense (approved) | owner approval | `company_expense +amount`, `advance_held −advance_part`, `reimbursement_owed +personal_part` |
| Worker expense (rejected / superseded) | — | none |
| Owner direct expense | on save | `company_expense +amount` (no worker) |
| Advance return | on save | `advance_held −amount` (blocked if more than held) |
| Reimbursement | on save | `reimbursement_owed −amount` (blocked if more than owed) |
| Reversal | owner, with reason | exact negation of the original's postings, linked by `reversal_of`; blocked if a balance would go negative; once per record |

Funding is stored as an allocation: `advance_paise + personal_paise = amount_paise` (DB constraint). An expense
larger than the available advance is never silently converted: the app warns and offers an explicit split; the
server refuses approval with `insufficient_advance` if the advance part exceeds what the worker holds.

## Derived figures

- **Available advance** = Σ `advance_held` for (worker, site).
- **Estimated remaining** = available − pending advance-funded claims (always labelled as an estimate).
- **Company actual expense** = Σ `company_expense` (net of reversals).
- **Reimbursement owed** = Σ `reimbursement_owed`.
- **Period flows** (dashboard / reports) filter postings by business date; **current balances** ignore the
  date filter and are labelled separately. Reports include opening and closing `advance_held` for the period;
  `closing − opening = Σ advance_held postings in the period` (tested).
- Reversal postings keep the original business date, so period and site totals are reported net of corrections;
  the reversal's own `created_at` records when it happened.
- Site wallets are independent: an advance for Site X cannot fund an expense at Site Y.

## Mandatory example (automated in `scripts/backend-tests.mjs` and `packages/shared/test/ledger.test.ts`)

Advance ₹10,000 → hotel ₹3,000 + food ₹1,000 from advance, owner pays materials ₹2,000, worker pays travel
₹500 personally, all approved: advances ₹10,000 · company expense ₹6,500 · advance balance ₹6,000 ·
owed ₹500. After return ₹1,000 and reimbursement ₹500: advance balance ₹5,000 · owed ₹0 · expense ₹6,500. ✔

## Duplicates

- Same client id → idempotent (no second posting).
- Owner: same UTR/reference on a non-reversed advance/expense/return/reimbursement → warning with date and amount;
  same screenshot hash → warning. The owner can still save (legitimate repeats exist).
- Worker: duplicate image check only over their own uploads; never reveals other workers' data.
- Equal amounts alone are never treated as duplicates (cash expenses repeat).
