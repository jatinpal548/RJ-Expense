# RJ Power Solutions — Expense Manager (PWA)

This file is the master specification and the handover for the next Claude Code session. Read it fully
before changing anything. It replaces all earlier requirements (React Native/APK, wallet balances,
mandatory advances, spending limits and funding splits are **no longer** requirements).

## 1. Architecture

| Part | Path | Notes |
|---|---|---|
| **PWA (active product)** | `apps/web` | Next.js 16.5 (App Router) + React 19.3 + TypeScript + Tailwind 4, same stack as DeadlineIQ. Installable on Android from Chrome; works in desktop/tablet browsers. |
| Shared domain logic | `packages/shared` | money (integer paise), IST business dates, deterministic Hindi/English/Hinglish voice parser, OCR parsers, zod schemas. Vitest tests. |
| Translations | `packages/translations` | `en.ts` (English) and `hi.ts` (**Hinglish**, code `hi`). Parity + key-coverage test. |
| Backend | `supabase/` | Postgres + RLS + security-definer RPCs, private `proofs` Storage bucket, Edge Functions `admin-users` (owner provisions workers) and `dev-console`. |
| Developer panel | `apps/developer-panel` | React + Vite, private technical console (allowlisted developer identity + TOTP MFA). No business operations, no amounts. |
| Frozen native app | `apps/mobile` | React Native/Expo. **Frozen — never modify, never build APKs.** Tag `pre-pwa-migration`; backup bundle `E:\RJPS-backup-pre-pwa.bundle`. |

PWA technical choices (keep): supabase-js in the browser (RLS enforces access, anon key only), small in-house
query cache (`lib/query.ts`), Dexie/IndexedDB offline queue + drafts (`lib/localDb.ts`, `lib/queue.ts`),
hand-written service worker (`public/sw.js`, never caches API data), `app/manifest.ts`, Tesseract.js OCR with
self-hosted `eng`+`hin` models copied to `public/vendor/tesseract` by `scripts/copy-assets.mjs`, Web Speech API
for speech-to-text and speech synthesis, XLSX via fflate, PDF via printable report page (`/owner/report`),
strict CSP and Permissions-Policy in `next.config.ts`.

## 2. Business requirements

- Exactly two business roles: **Owner** and **Worker**. Developer access is separate (not a business role).
- Owner creates sites, creates worker accounts (username = mobile number works well; no email/OTP) and assigns sites.
- Owner records a **payment** whenever money is given to a worker — manual entry or payment-screenshot OCR —
  selecting worker, site, amount, date and purpose. Owner can also record **direct company expenses**.
- Owner views all records and attached proofs, and approves/rejects worker expenses (existing review flow).
- Workers record **expenses independently, whenever convenient**: site, category, amount, date, optional note,
  optional proofs (bill photo, payment screenshot, PDF). Single or multiple entries at any time.
- **No** predefined/opening balance, mandatory advance, spending limit, insufficient-balance warning, funding
  split or compulsory daily submission. A worker can record expenses without any prior payment.
- Reports calculated from recorded data: total payments, total expenses, site-wise, worker-wise, category-wise and
  date-wise expenses, individual payment/expense history, PDF and Excel export.
- Payments and expenses are kept separate (an advance is never an expense — no double counting).
- "Payments − expenses" is shown **only as a reconciliation figure** and must never be presented as cash in hand.
- Money: integer paise everywhere; business dates in Asia/Kolkata; append-only ledger with linked reversals;
  idempotent writes via client-generated record ids.

## 3. Branding

- Official logo: original at `docs/brand-logo-original.png`; derived assets in `apps/web/public/brand/`
  (`logo.png` full, `mark.png` symbol, `wordmark.png`) and `apps/web/public/icons/` (192/512, maskable, apple, favicons).
- Use the full logo on light backgrounds (loading, language, login screens); use the symbol for small spaces
  (headers, nav, favicon, PWA icons, developer panel `apps/developer-panel/public/mark.png`). Never distort it.
  Components: `apps/web/components/brand.tsx` (`BrandLogo`, `BrandMark`).

## 4. Language and accessibility

- Two languages: **English** and **Hinglish (हिंग्लिश)** (stored as `hi`, preference in `localStorage` key `rjps-lang`).
- Hinglish = Roman everyday wording, then the **same words transliterated** in bracketed Devanagari where useful,
  e.g. `Bolkar Kharcha Add Karein (बोलकर खर्चा ऐड करें)`. No formal Hindi. Common English words (Login, Save,
  UPI, Cash, PDF, Excel…) stay in English without brackets.
- `apps/web/lib/rich.tsx`: `rich()` renders the bracket smaller/muted, `roman()` for tight spaces (tabs, pills,
  chips), `speakable()` so text-to-speech speaks each message once (Devanagari part only). Spoken-only keys
  (`voice.*Speech`, `voice.promptSpoken`, `voice.totalOf`, `profile.instructions`) are written in Devanagari.
- Speech-to-text: Web Speech API, `hi-IN`/`en-IN`; Hindi, English and Hinglish; deterministic parser extracts
  amount + category, flags ambiguity ("दो सौ या तीन सौ") and never guesses. Chrome's recognizer needs internet.
- Large touch targets (≥48px, worker CTAs larger), minimal typing, simple navigation (worker: Home, Hisaab, Profile).

## 5. Direct UPI sharing (Web Share Target) — NOT YET IMPLEMENTED

Reference: https://developer.chrome.com/docs/capabilities/web-apis/web-share-target
- Add `share_target` to `app/manifest.ts`: POST, `multipart/form-data`, params `title`, `text`, `url`,
  `files: [{ name: 'media', accept: ['image/*', 'application/pdf'] }]`, action e.g. `/share-target`.
- In `public/sw.js`, handle the POST: read `formData`, store files + text in IndexedDB (raw IDB in the worker,
  e.g. DB `rjps-share`, store `inbox`), then `Response.redirect('/share', 303)`. Bump the SW cache version.
- `/share` page: if logged out keep the item until login (the `/` gate should route to `/share` when an item is
  waiting); owner chooses Payment or Company expense, worker goes to Add expense. Forms load the shared file,
  attach it as proof, run existing OCR (`readPaymentScreenshot`; text shares → `parsePaymentScreenshot` on lines),
  prefill amount/receiver hint/UTR/date/status, then delete the inbox item.
- Always require the user's explicit save; reuse existing duplicate checks (`check_duplicates`: UTR + image hash).
- Keep manual screenshot upload as fallback. Share target works only in the **installed** PWA (HTTPS or localhost).
- Translation keys already exist: `share.title|question|asPayment|asExpense|asWorkerExpense|nothing|loginFirst`.

## 6. UI/UX

Premium, creative, professional, smooth, mobile-first, anti-AI-slop: restrained palette (ink navy, warm
off-white, electric-blue accent, semantic green/amber/red), no gradients or card clutter, subtle motion that
honours reduced-motion. Simple and useful — no complicated accounting screens. Reuse components in
`apps/web/components/` (`ui.tsx`, `sheet.tsx`, `inputs.tsx`, `shell.tsx`, `finance.tsx`, `records.tsx`).

## 7. External APIs

Only when genuinely required: research https://github.com/public-apis/public-apis first, verify official docs,
prefer free, reliable, open-source and on-device options (current OCR/speech/TTS need no external API).
Decisions are recorded in `docs/API_DECISIONS.md`.

## 8. Development rules

- Reuse working functionality; make only necessary changes; no unrequested features or dependencies.
- Preserve database records (never `supabase db reset` without explicit permission), financial accuracy, RLS and security.
  Add new SQL as a **new** migration file; apply locally with
  `docker exec -i supabase_db_rj-power-solutions psql -U postgres -v ON_ERROR_STOP=1 < <file>` and record it in
  `supabase_migrations.schema_migrations`.
- Use relevant installed skills where beneficial. Run only essential affected checks
  (`npx tsc --noEmit` and `npx eslint` in `apps/web`, `npx vitest run` in `packages/translations`/`packages/shared`).
- Do not deploy to Vercel and do not create hosted Supabase projects — production is configured manually by the owner.
- Keep the PWA and developer panel running for localhost testing. Commit locally with the attribution line; never push.

## 9. Handover — current status (2026-12-17)

### Verified (tested)
- Backend: 54 integration tests (`node scripts/backend-tests.mjs`) passed before the simplification migration
  (accounting, RLS isolation, storage path guessing, idempotency, concurrency, reversals, deactivation).
- Shared logic: 49 unit tests; translations parity/key coverage: 3 tests (re-run after Hinglish rewrite: pass).
- PWA: 14 Playwright E2E tests (`apps/web/tests/e2e/flows.spec.ts`, Pixel 7 profile, production build) passed
  before branding/Hinglish/simplification: owner login, dashboard, site + worker creation via Edge Function, manual
  payment, worker expense with bill photo, approval, offline queue survives reload and syncs, voice flow with a
  simulated speech engine, ambiguity refusal, real Tesseract OCR of a sample UPI screenshot, XLSX export, language switch.
- Developer panel: sign-in + TOTP enrolment + health/accounts pages verified in the browser.
- Branding + Hinglish: typecheck, lint and translation coverage pass; login and worker home visually checked at 360px.

### Done in code but NOT re-tested
- **Simplified recording workflow — complete (committed).** Migration
  `supabase/migrations/20261217000006_simplified_recording.sql` (applied locally): approval no longer needs an
  available advance, reversals are not blocked by negative balances, `summary()` adds `by_worker` and `by_date`.
  Frontend: owner dashboard (total payments, total expenses, reconciliation difference with "not cash in hand" note,
  by site/worker/category/date; return/reimburse menu removed), workers list/detail (payments vs expenses),
  site detail (no balances), worker home (only "Aapka Kharcha" and "Mile Paise", no balance card), worker expense
  form (no funding/split/over-advance; always `advance_paise = amount`; "Save & add another"), voice flow (no funding
  or limit checks), report summary (payments, approved expenses, pending, difference).
  Checks run: `tsc`, `eslint`, translation coverage — pass. Not run: backend tests and Playwright E2E.
- **Remaining for this workflow:** update `scripts/backend-tests.mjs` (the `insufficient_advance` and
  `reversal_negative` cases now succeed by design) and `apps/web/tests/e2e/flows.spec.ts` (₹750 balance and split
  suggestion steps), then re-run both. Old return/reimburse pages (`/owner/return`, `/owner/reimburse`) still exist
  but are no longer linked.
- **Direct UPI sharing (section 5): not started.**

### Never tested
- Real Hindi/Hinglish speech recognition and Hindi TTS voices on an Android phone; Hindi bill OCR; camera capture
  and PWA install on a phone over HTTPS; printed PDF reports.

## 10. Local startup (Windows)

Prerequisite: Docker Desktop running. From `E:\RJ Power Solutions`:
```powershell
npx supabase start -x studio,imgproxy,logflare,vector,supavisor,mailpit   # ports 5532x (another project uses 5432x)
npx supabase functions serve --env-file supabase/functions/.env --no-verify-jwt
npm run dev -w apps/web -- -H 0.0.0.0        # PWA (or Browser-pane config "web" in .claude/launch.json)
npm run dev -w apps/developer-panel           # developer panel
```
- PWA: http://localhost:3000 — phone on same Wi-Fi: http://192.168.0.3:3000 (PC IP may change; then update
  `NEXT_PUBLIC_SUPABASE_URL` and `DEV_LAN_HOSTS` in `apps/web/.env.local` and `ALLOWED_ORIGINS` in
  `supabase/functions/.env`, and restart the dev server and functions).
- Developer panel: http://127.0.0.1:5173 · Supabase API: http://127.0.0.1:55321
- Phone HTTPS-like testing: Chrome flag `chrome://flags/#unsafely-treat-insecure-origin-as-secure` with
  `http://192.168.0.3:3000`, or USB `adb reverse tcp:3000 tcp:3000` and open `http://localhost:3000`.
  Windows Firewall may need an inbound rule for ports 3000 and 55321 (owner decides).
- Local test accounts (synthetic): owner `owner`, workers `ramesh`, `suresh`, developer `developer@example.com`;
  passwords in `supabase/dev-credentials.local.json` (gitignored). Playwright runs also created `e2e…` workers.
- Re-seed only on an empty DB: `node scripts/seed-dev.mjs`. Tests: `npm test`, `npm run test:backend`, `npm run test:e2e`.

## 11. Known limitations

- Production not configured: hosted Supabase project, Vercel deployment, `ALLOWED_ORIGINS`, real owner/developer
  accounts (`scripts/create-owner.mjs`, `scripts/create-developer.mjs`) — to be done manually by the owner.
- Supabase free plan has no managed backups (see `docs/HANDOVER.md`). Free plan allows 2 active projects per org.
- Chrome speech recognition sends audio to Google's service and needs internet; Hindi TTS depends on installed voices.
- Web Share Target, camera, microphone and install require HTTPS (or localhost).
- Push notifications not implemented (in-app statuses only).
