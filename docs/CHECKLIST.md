> **Historical document.** Written for the earlier React Native / wallet-based phase. The current product (Next.js PWA,
> simple expense recording, hosted Supabase) is described in `README.md` and `CLAUDE.md`, which take precedence.

# Implementation checklist

Status legend: ✅ done and verified · 🟡 done, partially verified (see note) · ⛔ blocked by external setup

## Foundation
- ✅ npm workspaces monorepo, Expo SDK 58 app, Vite console, shared + translations packages
- ✅ Design tokens (`apps/mobile/src/theme/tokens.ts`), component kit, original RJ wordmark/app icon (not an official logo)
- ✅ Complete `hi` / `en` dictionaries; parity + key-coverage test over all app source
- ✅ Lint (ESLint + React Compiler rules), typecheck, unit tests, backend integration tests

## Backend
- ✅ Migrations: profiles, developers, sites, historical assignments, categories, records, immutable ledger, attachments, review/audit history, diagnostics
- ✅ RLS on every table + private Storage bucket policies; security-definer RPCs with explicit `search_path`
- ✅ Idempotent, locked financial RPCs; reversal; duplicate checks; summaries via invoker functions
- ✅ Edge Functions `admin-users` (owner provisioning/reset/deactivate) and `dev-console` (allowlist + MFA)
- ✅ Synthetic seed script (local only), owner/developer provisioning scripts
- ⛔ Hosted Supabase project (needs the business's account) — README §7

## Owner (Android)
- ✅ Home: period flows vs all-time balances, site filter, record payment / company expense / return / reimburse, pending shortcut, site & category breakdowns, recent activity
- ✅ Sites: active/archived, add/edit, archive (never delete), assign/unassign with history, site detail
- ✅ Workers: add with generated password, sites, ledger per site, history, reset password, switch off
- ✅ Records: unified list, search (worker/site/category/amount/UTR/note), filters, pagination, detail, approve/reject, reversal, proofs via signed URL, PDF/XLSX export + share
- ✅ Record payment: screenshot OCR (amount/date/UTR/receiver hint/status) or manual; duplicate UTR/image warnings; FAILED/PENDING requires explicit confirmation

## Worker (Android)
- ✅ Home: balances (received / spent / pending / remaining / estimated / owed), large voice CTA, add, bill photo, recent, audio readout
- ✅ Voice: prompt → listen → transcript → parsed editable drafts → spoken confirmation → सही है / बदलें → submit or queue → spoken result
- ✅ Add expense: amount, category grid, site default, date, funding (company / own / split with suggestion), method, note, proofs (camera/gallery/PDF), no-bill
- ✅ Records: own only, statuses, rejection reason, correct & resubmit
- ✅ Offline drafts + durable queue with retry, conflict display, account isolation, unsynced warning at sign-out

## Verification
See [TEST_RESULTS.md](TEST_RESULTS.md) for what was executed and what could not be run in this environment.
