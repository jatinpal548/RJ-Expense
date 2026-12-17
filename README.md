# RJ Power Solutions — Expense Manager

Mobile-first Progressive Web App for recording site payments and expenses. Owners give money to workers and record
it; workers record their expenses with bills whenever convenient; the owner reviews them and gets site-, worker-,
category- and date-wise reports with PDF/Excel export. English and Hinglish, speech-to-text in every input, on-device OCR
for bills and UPI screenshots, direct sharing from UPI apps, offline entry, push notifications.

Developed & Managed by **The3rdFloor Co.**

| Part | Path |
|---|---|
| PWA (Next.js 16, React 19, Tailwind 4) | `apps/web` |
| Developer console (React + Vite, MFA) | `apps/developer-panel` |
| Shared logic (money, dates, voice + OCR parsers) | `packages/shared` |
| Translations (English, Hinglish) | `packages/translations` |
| Database, RLS, RPCs, Edge Functions | `supabase/` |
| Frozen earlier native app (not built) | `apps/mobile` |

Full specification, architecture and handover: [`CLAUDE.md`](CLAUDE.md).

## Roles

- **Owner** — mobile number + password. Sites, workers (temporary password shared once, forced change at first login),
  site assignment, payments (manual or UPI screenshot OCR), company expenses, expense review, records, reports.
- **Worker** — mobile number + password. Expenses (single, multiple, voice, OCR, "Save & add another"), proofs, own
  payment and expense history.
- **Developer** — separate console identity with authenticator-app MFA; technical maintenance only, no business data.

It is an expense register, not a wallet: no balances, advances, limits or funding splits. Payments and expenses are
kept separate; "payments − expenses" is shown only as a reconciliation figure.

## Configuration

| Where | Variable | Notes |
|---|---|---|
| `apps/web/.env.production.local` / Vercel | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | public (publishable key) |
| `apps/developer-panel/.env.production.local` / Vercel | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | public (publishable key) |
| Supabase → Edge Functions → Secrets | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | set by `node scripts/push-keys.mjs --hosted` |
| Supabase → Edge Functions → Secrets (optional) | `ALLOWED_ORIGINS`, `DEV_REQUIRE_MFA` | CORS restriction for deployed URLs; MFA is on by default |

The secret/service-role key is never stored in the apps or the repository; it is typed (hidden) into
`scripts/setup-accounts.mjs` / `scripts/prod-cleanup.mjs` only when needed. `.env.example` files list the names.

## New Supabase project (summary — details in CLAUDE.md §9a)

1. Free project (Mumbai). Auth: sign-ups **off**, Email provider on, min password 8 with letters + digits, TOTP MFA on.
2. SQL Editor → run `supabase/setup.sql` (schema, RLS, grants, private `proofs` bucket, 9 categories — no data).
   Deploy functions: `npx supabase functions deploy admin-users --no-verify-jwt` (same for `dev-console`, `push`);
   push keys: `node scripts/push-keys.mjs --hosted`.
3. Create the env files above.
4. `node scripts/setup-accounts.mjs` — creates the Owner and the Developer, prints temporary passwords once, checks the database.
5. `npm run build -w apps/web && npm run start -w apps/web` → http://localhost:3000 ·
   `npm run build -w apps/developer-panel && npm run preview -w apps/developer-panel` → http://127.0.0.1:5173

## Deploying to Vercel (two projects from the same repository)

Repository `jatinpal548/RJ-Expense`, branch `main`. Both projects: Node.js 20 or 22, "Include files outside the root
directory" **enabled** (npm workspaces: `packages/shared`, `packages/translations`).

| Setting | PWA | Developer console |
|---|---|---|
| Framework preset | Next.js | Vite |
| Root directory | `apps/web` | `apps/developer-panel` |
| Install command | `cd ../.. && npm ci` | `cd ../.. && npm ci` |
| Build command | `npm run build` (copies the OCR engine to `public/vendor` first) | `npm run build` |
| Output directory | default (`.next`) | `dist` |
| Environment variables | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` |

No server-side secrets go into Vercel. After the first deployment:
- Supabase → Authentication → URL Configuration → **Site URL** = the PWA URL (e.g. `https://rj-expense.vercel.app`).
- Optional: `npx supabase secrets set "ALLOWED_ORIGINS=https://<pwa-domain>,https://<console-domain>"` to restrict
  browser origins (calls are authorised by the user's token either way; localhost stays allowed for maintenance).
- Optional: `VAPID_SUBJECT` = a real contact, e.g. `mailto:support@<your-domain>`.
- The CSP is generated from the Supabase URL at build time (`apps/web/next.config.ts`, `apps/developer-panel/vite.config.ts`).
- HTTPS (provided by Vercel) is required for installing the PWA, microphone, camera, Android share target and push.
  The share target and closed-app notifications work from the **installed** app (Chrome → Install app).
- `public/sw.js` is served from the site root with no caching of API data; bump `VERSION` when changing it.

## Development

Local stack (Docker): see CLAUDE.md §10. Tests (local stack only — they refuse hosted URLs):
`npm test` (unit), `npm run test:backend`, `npm run test:e2e`, `npx tsx apps/web/scripts/ocr-eval.ts` (OCR set).
Dev-only scripts are in `scripts/dev/`.
