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
for speech-to-text only (no speech synthesis), XLSX via fflate, PDF via printable report page (`/owner/report`),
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

## 2a. Authentication (mobile number + password)

- One login screen for Owner and Worker: Indian mobile (+91 prefix field) + password, show/hide, language chip.
  No role selection — the role comes from `profiles.role` on the server and routing follows it.
- Identity: `profiles.login_phone` (unique, E.164 `+91XXXXXXXXXX`, normalised by `normalizeIndianMobile` in
  `packages/shared/src/schemas.ts`). The Supabase Auth email is derived server-side as `<digits>@phone.rjps.invalid`
  (no mailbox, no lookup, no SMS/OTP). User ids, assignments and records never change.
- Owner: created only by `node scripts/setup-accounts.mjs` (temporary password, must change at first login). No public registration (`enable_signup=false`). Recovery: developer console → Accounts → Reset
  password (reason required, audited, MFA-protected) gives a temporary password and ends existing sessions.
- Workers: owner creates them in Workers → Add worker (name, unique mobile, sites, generated temporary password) via
  the `admin-users` Edge Function; credentials are shared with the Android share sheet (shown once, never stored or
  displayed again). Owner can edit name/mobile, reset to a new temporary password, deactivate/reactivate.
- `profiles.must_change_password` (temporary password): every RLS policy/RPC treats the account as inactive until
  the user sets their own password on `/change-password` (server-side `change_password` action, policy: 8–72 chars
  with letters and digits). Reset and deactivation revoke sessions (`public.admin_revoke_sessions`, service role only);
  deactivation also bans sign-in. Sessions otherwise persist (refresh tokens in localStorage).
- Owner/worker identities can never use the developer console (allowlist + no business profile + MFA).
- Migrating old username accounts: `node scripts/dev/migrate-mobile-login.mjs --map username=mobile,…` (keeps id,
  password, history; only numbers you supply). Production: also set Auth password requirements to letters+digits.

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
- `apps/web/lib/rich.tsx`: `rich()` renders the bracket smaller/muted, `roman()` for tight spaces (tabs, pills, chips).
- **Speech-to-Text is REQUIRED; Text-to-Speech is EXPLICITLY EXCLUDED.** No read-aloud, spoken prompts,
  spoken confirmations or audio playback anywhere (`lib/tts.ts` was removed — do not re-add it).
- Speech-to-text engine: browser Web Speech API (`SpeechRecognition`/`webkitSpeechRecognition`), shared engine in
  `apps/web/lib/voice.ts` with a global single-session lock (starting a mic aborts any other; sessions stop on unmount).
  Recognition language is a separate user setting (Profile → "Speech language", `localStorage` `rjps-stt-lang`):
  `hi-IN` = Hindi/Hinglish (default; also accepts common English words) or `en-IN` = English. Not tied to the
  display language. Chrome on Android uses Google's speech service (internet needed unless an offline pack exists).
- Field dictation: `apps/web/components/dictation.tsx` (`useFieldDictation`, `MicButton`, `DictationHint`) is built into
  `Field`, `TextArea` and `AmountField` (`components/ui.tsx`), the records search, picker-sheet search and the
  reject/reverse/custom-category prompt. Text fields show the live transcript and append to existing text; amount
  fields convert speech with the shared parser ("Five hundred rupees" → 500, "ढाई सौ" → 250, unclear → not filled).
  Excluded: passwords (`type=password`) and credential fields marked `noMic` (login username, worker username,
  temporary password, phone). Users can always edit the text. Nothing is ever submitted automatically.
- Dedicated voice expense (`app/worker/voice`): opens the mic immediately, parses amount + category (+ multiple
  expenses), shows a **visual** confirmation (Sahi Hai / Badlein) — no audio.
- Deterministic parser flags ambiguity ("दो सौ या तीन सौ") and never guesses.
- Large touch targets (≥48px, worker CTAs larger), minimal typing, simple navigation (worker: Home, Hisaab, Profile).

## 4a. OCR (bills, receipts, UPI/bank screenshots)

- Engine: Tesseract.js (WASM, on device, self-hosted `eng`+`hin`) — kept after root-cause analysis; PaddleOCR /
  cloud OCR not needed for the measured cases (see `docs/API_DECISIONS.md`). No financial image leaves the phone.
- Pipeline `apps/web/lib/ocr.ts` + pure `apps/web/lib/ocrImage.ts`: EXIF-aware decode → resize (long side ~1400–2600 px)
  → grayscale, dark-mode inversion, contrast stretch → recognise; retry 90°/270° when confidence < 70; one sparse-text
  (PSM 11) pass when no amount was found; progress %. Original file is attached as proof unchanged.
- Parser `packages/shared/src/ocrParser.ts`: failed/pending words always outrank success (never treat a failed or
  pending screenshot as successful); "Paid to"/"if debited" are not success; ₹ misread as %, F, z, = handled; bare
  number only counts on the largest-text line; balance/fee/cashback/GST/subtotal are not the paid amount; bills
  prefer "Grand Total/Total/कुल"; unclear amounts → candidates chips, nothing guessed; missing values stay empty.
- Evaluation: `npm run ocr:eval -w apps/web` on 11 synthetic anonymized fixtures in `apps/web/tests/fixtures/ocr`
  (GPay light, PhonePe dark, Paytm with balance/cashback, BHIM failed, pending, bank IMPS, hotel bill with GST/discount,
  low-res food bill, Hindi invoice, rotated 90°, skewed 4°). Baseline 27/36 fields → now 36/36. This is a small
  synthetic set — real screenshots from workers' phones still need testing before calling OCR reliable.

## 5. Direct UPI sharing (Web Share Target) — IMPLEMENTED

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

### Verified by automated tests (latest run)
- Backend: **55/55** (`node scripts/dev/backend-tests.mjs`) — accounting example, simplified rules (expenses without any
  prior payment, approval without balance limits, payment reversal after expenses), worker/date summaries, RLS
  isolation, storage path guessing, idempotency, concurrent approvals, deactivation. The script now signs in with the
  seeded owner password from `supabase/dev-credentials.local.json` instead of resetting it.
- Unit: shared 49/49, translations 3/3 (parity + every `t()` key exists).
- Playwright E2E: **15/15** on the production build (Pixel 7 profile): PWA config, Hinglish labels, owner dashboard
  (payments / expenses / reconciliation note, no balances), site + worker creation, manual payment, worker expense
  with bill photo + approval, expenses independent of payments + "Save & add another", offline queue, voice flow
  (simulated speech engine) and ambiguity refusal, Tesseract OCR, Excel export, language switch, **share target**
  (multipart POST through the service worker → /share → payment form pre-filled, proof attached, item consumed).
- Production build (`next build`) and `next start` succeed.

### Implemented
- Simplified recording workflow (migration `20261217000006_simplified_recording.sql`, applied locally).
- Direct sharing: `app/manifest.ts` `share_target` → `public/sw.js` stores the shared file/text in IndexedDB
  (`rjps-share`/`inbox`, ≤10 MB, image/PDF only) and redirects to `/share` (`app/share/page.tsx`). Owner picks
  Payment or Company expense; worker goes to Add expense. Forms (`app/owner/payment`, `app/owner/expense`,
  `app/worker/expense`, `?share=1`) attach the original as proof, run OCR (or parse shared text) and pre-fill;
  nothing is saved until the user presses Save. Duplicate UTR/image warnings on all three forms; the shared item is
  deleted once taken. Logged-out shares wait on the device; the `/` gate resumes `/share` after login.
- Return/reimbursement pages and `SettleForm` removed (no longer in the workflow). Historical records of those
  kinds still display; the backend RPCs remain.

### Speech update (latest)
- Text-to-speech removed everywhere (worker home read-aloud, record-detail listen, language-screen listen, profile
  voice check/Hindi-voice warning, spoken voice-expense prompts/confirmations/results) and its translation keys.
- Universal field-level speech-to-text added (see section 4). Playwright: **16/16** pass, including a new test for
  note dictation, spoken amount → 500, no mic on credential fields, and no automatic submission (simulated engine).
- Translations key check no longer scans the frozen `apps/mobile` (it still references removed keys; it is not built).

### OCR + mobile login update (latest)
- Backend tests **60/60** (adds temporary-password lockout, weak password refused, duplicate/invalid mobile, owner and
  worker refused by dev console, reset revokes refresh tokens + forces new password, mobile change keeps records).
- Unit tests 53/53 (mobile normalisation, password policy, OCR status priority, ₹ misreads, noisy dates).
- Playwright **17/17** (login by mobile, worker first-login password change, browser OCR on dark-mode, rotated and
  failed screenshots, plus all earlier flows). OCR evaluation 36/36 fields on the synthetic set.
- Local test accounts migrated to fictional numbers: owner `9000000001`, workers `9000000002` (ramesh) and
  `9000000003` (suresh); passwords unchanged, in `supabase/dev-credentials.local.json`.

### Not tested (needs a real phone)
- Sharing from PhonePe/Google Pay/Paytm/BHIM/gallery into the **installed** PWA (requires HTTPS or the Chrome
  insecure-origin flag / `adb reverse`; Android only lists installed PWAs that declare `share_target`).
- Real speech recognition quality for Hindi, English and mixed Hinglish (only a simulated engine was tested —
  do not claim reliable Hinglish support until tested on devices), Hindi bill OCR, camera capture, PDF printing.

## 9a. Production setup (hosted Supabase, clean database) — 5 steps

Only two values go in the apps: **Project URL** and **publishable/anon key**. The **secret key** is used once, typed
hidden into the account script, and never stored. Edge Function secrets are optional (`ALLOWED_ORIGINS` restricts CORS
if set; `DEV_REQUIRE_MFA` defaults to on); `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` are provided to functions by Supabase.

1. **Project** — Supabase dashboard, Free plan, region Mumbai. Auth settings: "Allow new users to sign up" **off**, Email
   provider **on** (confirm email off), min password 8 + letters and digits, TOTP MFA **on**, Site URL = app URL.
2. **Database** — SQL Editor → paste `supabase/setup.sql` → Run (all migrations in one transaction: tables, functions,
   RLS, API grants, private `proofs` bucket, 9 categories; no users or data; refuses to run twice).
   Alternative with the CLI: `npx supabase link --project-ref <ref>` + `npx supabase db push --remote`.
   Functions: `npx supabase functions deploy admin-users --no-verify-jwt` and `… dev-console --no-verify-jwt`.
3. **Env files** (gitignored): `apps/web/.env.production.local` → `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`;
   `apps/developer-panel/.env.production.local` → `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. (`next dev` keeps
   using `.env.local` = local stack; `next build/start` and `vite build/preview` use the production files.)
4. **Accounts** — `node scripts/setup-accounts.mjs`: reads the URL from the web env file, asks for the secret key
   (hidden), owner mobile + name and developer email, prints both temporary passwords once, then checks the database
   (9 categories, one owner, one developer, zero records/proofs, private bucket, sign-up off). Re-runnable; `--check`
   is read-only.
5. **Run** — `npm run build -w apps/web` + `npm run start -w apps/web` (http://localhost:3000);
   `npm run build -w apps/developer-panel` + `npm run preview -w apps/developer-panel` (http://localhost:5173).
   Owner signs in → sets own password → creates sites and workers. Developer signs in → enrols TOTP.

Hosted permission fix: new Supabase projects no longer give the API roles (`service_role`, `authenticated`) default
privileges on new tables (the local CLI stack still does, which hid it) → "permission denied for table profiles".
Migration `20261218000008_api_role_grants.sql` grants exactly the privileges the local stack had (verified by a
before/after privilege diff); `anon` gets nothing, RLS unchanged. `supabase/setup.sql` is regenerated from the
migrations by `node scripts/dev/build-setup-sql.mjs` — keep adding SQL as new migrations, then regenerate.

Edge Functions CORS: the token is the security boundary (no cookies), so localhost/127.0.0.1/LAN origins on any port
are always accepted and `ALLOWED_ORIGINS` is optional (only needed to restrict deployed origins). The developer panel
is pinned to http://127.0.0.1:5173 (`strictPort`, dev and preview) — if 5173 is busy it fails instead of drifting.
`admin-users` validates sites, reuses an Auth user left without a profile by an interrupted attempt, logs the real cause
(`console.error`, visible in Dashboard → Edge Functions → Logs) and returns specific codes the PWA translates
(`service_unreachable`, `unauthorized`, `create_failed`, `update_failed`, `invalid_site`, `required`, …).

Dev-only tooling lives in `scripts/dev/` (`seed-dev`, `backend-tests`, `migrate-mobile-login`, `build-setup-sql`);
seed, backend tests and Playwright refuse non-local backends. Never reset the local DB (it is the dev backup).
Later (not yet): Vercel deployment; then set Auth Site URL (and optionally `ALLOWED_ORIGINS`) to the real URLs.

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
- Local test accounts (synthetic, sign in with mobile): owner `9000000001`, workers `9000000002`, `9000000003`;
  developer `developer@example.com` (console). Passwords in `supabase/dev-credentials.local.json` (gitignored).
  Test runs also created extra workers with random 9xxxxxxxxx numbers.
- Re-seed only on an empty DB: `node scripts/dev/seed-dev.mjs`. Tests: `npm test`, `npm run test:backend`, `npm run test:e2e`.

## 11. Known limitations

- Production: hosted project `wxjetymazrymzzgiduvg` (client-owned) has migrations 1–7 + functions; needs migration 08,
  env files and `scripts/setup-accounts.mjs`. Vercel deployment not done.
- Supabase free plan has no managed backups (see `docs/HANDOVER.md`). Free plan allows 2 active projects per org.
- Chrome speech recognition sends audio to Google's service and needs internet (on-device only where the language
  pack is installed); Firefox has no SpeechRecognition (mic shows 'not available', typing still works).
- Web Share Target, camera, microphone and install require HTTPS (or localhost).
- Push notifications not implemented (in-app statuses only).
