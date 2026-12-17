# RJ Power Solutions — Android Expense Manager

## 1. Mission and execution instructions

Act as a senior product designer, Android engineer, React Native architect, backend engineer, database specialist, security engineer and QA engineer. Build a complete, polished, working expense-management **Progressive Web App** for **RJ Power Solutions** (installable on Android from Chrome, runs in any modern browser), with a small private developer web console.

> **Architecture change (Dec 2026):** the native React Native/Expo app is frozen (`apps/mobile`, tag `pre-pwa-migration`). All new product work happens in the Next.js PWA `apps/web`, following the proven stack of the DeadlineIQ project. Do not resume Gradle/APK work unless explicitly asked.

This is a real application for an electrical contracting business, not a college demo, a landing page, a PWA, or a collection of mock screens. The owner manages multiple concurrent project sites and sends money to staff for food, travel, accommodation, materials and other site expenses. The application must make every rupee traceable without making daily expense entry difficult for workers.

### Work autonomously

- Inspect the working directory, existing source code, configuration, available tools, MCP servers, plugins and installed skills before beginning. If a project already exists, preserve useful work and take a safe backup before major changes. If empty, initialize it.
- Discover and use relevant installed skills for mobile development, UI/UX, React Native, databases, security, testing, accessibility and performance. Read their instructions before using them. Do not invent skills or tools that are not installed.
- Create a concise implementation plan and then execute it. Do not stop after giving a plan, generating mockups, or scaffolding a project.
- Make ordinary engineering and visual-design decisions independently. Do not repeatedly ask for approval on routine implementation choices. Work within the permissions granted by the environment; never disable security controls or bypass tool permissions.
- Research current official documentation for dependencies and APIs, select mutually compatible stable versions, and lock dependencies. Avoid deprecated packages and experimental dependencies unless genuinely necessary.
- Iterate through implementation, real device/emulator checks, tests, bug fixes and packaging. Maintain a short implementation checklist and a decision log in `docs/`.
- Do not claim a feature, deployment, test or APK build is complete unless it actually works or has been verified. If external credentials, a device, signing material, network access or billing approval is unavailable, complete everything else, provide a runnable local path where possible, and document the exact remaining steps.
- Never purchase services, deploy publicly, expose business records, alter external production systems, or push to a remote repository without appropriate authorization. Do not commit secrets. No destructive reset of existing business data.

## 2. Fixed product scope

**Product name:** RJ Power Solutions — Expense Manager  
**Platform:** Next.js Progressive Web App (mobile-first, installable, standalone on Android); a separate lightweight developer web console.  
**Currency:** INR (₹), Indian number formatting.  
**Business timezone:** Asia/Kolkata; store timestamps in UTC.  
**Languages at launch:** Hindi and English for the full Android interface; Hindi, English and Hinglish speech input.  
**Audience:** One business owner and site workers. Some workers cannot read English or type comfortably; some may need audio guidance even in Hindi.

There are exactly **two business roles**: `owner` and `worker`. Both use the same Android APK. The developer console uses separately authorized technical access, not a third business role or a hidden owner account.

### In scope

- Owner creates sites and worker accounts, assigns workers to sites, and records money given to workers.
- Owner records advances via payment screenshot OCR or manual entry, including cash.
- Workers record expenses using voice, manual entry or receipt/screenshot scanning.
- Attach bills, photos, screenshots and PDF receipts as applicable.
- Owner reviews worker expenses and records direct company expenses.
- Accurate site-wise, worker-wise and category-wise expense summaries and individual balances.
- Basic return-of-advance and reimbursement recording so money can be reconciled.
- Hindi/English interface, speech-to-text and text-to-speech.
- Basic search, filters, reports, and reliable sync with safe offline drafts/queue.
- Private developer console for technical maintenance.

### Explicitly out of scope

Do not add payroll, attendance, inventory, task management, supervisor/accountant roles, GPS tracking, employee surveillance, chat, social feeds, AI chatbot, bank integrations, payment gateways, actual UPI transfers, invoicing, GST filing, multi-company SaaS billing, complex accounting screens, predictive analytics or speculative features. This app records payments made outside the app; it never initiates a payment. Do not expand scope merely because an API exists.

## 3. Recommended architecture

Use a small TypeScript workspace/monorepo unless the existing repo has a sensible compatible structure.

| Layer | Preferred implementation |
|---|---|
| App | Next.js 16 (App Router) + React 19 + TypeScript, deployable on Vercel |
| UI | Tailwind CSS 4 design tokens, lucide-react icons, CSS transitions honouring reduced motion |
| PWA | `app/manifest.ts`, hand-written `public/sw.js` (static + network-first pages, never caches API data), maskable icons |
| Data and forms | supabase-js in the browser (RLS-enforced), small in-house query cache, Zod schemas from `packages/shared` |
| Local persistence | IndexedDB via Dexie for drafts and the durable offline queue (including proof blobs); session in localStorage |
| Backend | Supabase Auth, PostgreSQL, Storage, server functions/RPCs, targeted Realtime |
| Localization | i18next/react-i18next with complete `hi` and `en` dictionaries |
| OCR | Tesseract.js (WebAssembly) with self-hosted `eng` + `hin` models under `/vendor/tesseract` — on device, no CDN |
| Speech input | Web Speech API (`SpeechRecognition`, hi-IN / en-IN; Chrome uses Google's service, needs internet) with typed fallback |
| Speech output | Web Speech Synthesis (`speechSynthesis`) with Hindi voice when installed |
| Reports | XLSX written directly (fflate) and shared via Web Share/download; PDF via printable report page (browser "Save as PDF") |
| Developer console | React + Vite + TypeScript, minimal responsive UI |
| Testing | Vitest (shared logic), Node backend integration tests, Playwright E2E on a Pixel 7 profile against the production build |
| Hosting | Vercel (HTTPS is required for camera, microphone and install) |

This stack is a starting decision, not an instruction to install unverified packages. Validate browser support on Android Chrome (speech, camera via `<input capture>`, Web Share, install prompt) and always provide manual fallbacks. Keep dependency count and operational complexity low.

Suggested layout:

```text
RJ-Power-Solutions/
  apps/
    web/                    # Next.js PWA (owner + worker) — active
    mobile/                 # React Native app — frozen, kept for reference
    developer-panel/        # private technical web console
  packages/
    shared/                 # validated domain types, money logic, schemas
    translations/           # Hindi and English resources
  supabase/
    migrations/
    functions/
    seed.sql                # synthetic data, development only
  docs/
  .env.example
  README.md
  CLAUDE.md
```

## 4. API research and selection (mandatory when needed)

If any feature needs an API, search this GitHub repository first as a discovery source:

**https://github.com/public-apis/public-apis**

Inspect relevant categories, links and entries for OCR, translation, speech recognition, document processing or other in-scope requirements. Search repository contents using available browsing/GitHub tools or a local clone if allowed. Then verify candidate services in their official documentation; the directory is not proof of current availability or suitability.

- Prefer native/on-device or maintained open-source implementations when they are reliable and lower cost. Do not force external APIs into features that do not need them.
- Check whether services are genuinely free, require a key or billing account, have commercial-use restrictions, support Hindi/Hinglish, have quotas, or retain uploaded data. A free trial is not the same as a sustainable free tier.
- Payment screenshots, receipts and voice clips may contain sensitive information. Never send them to an arbitrary public service. Prefer local OCR and device speech where suitable. External speech/OCR requires documented processing behavior, appropriate business authorization and secure backend credentials.
- Never hardcode keys in the mobile app or web console. Use server-side secrets and `.env.example` placeholders. Supabase public client configuration may be included where intended, with properly enforced RLS; never expose service-role keys.
- Provide manual entry when OCR or voice is unsupported, offline, inaccurate or unavailable. Do not silently substitute fake API results.
- In `docs/API_DECISIONS.md`, record candidates reviewed, official documentation links, selected implementation, cost/limits, privacy implications, setup and fallback. If no suitable API is listed in the repository, use verified official sources and explain why.

## 5. UX and visual direction — high priority

Design a distinctive, professional Android product that feels intentionally designed for an Indian contracting business. Avoid generic AI-generated dashboards, excessive cards, glossy gradients, glassmorphism, unnecessary illustrations, excessive rounded corners, crowded screens, tiny text and animation for animation's sake.

### Visual language

- Use any genuine brand assets available in the project. If none exist, use a clean `RJ Power Solutions` wordmark and a simple original app mark; do not present a fabricated logo as official. Use a restrained electrical/industrial identity: deep ink/slate or navy, warm off-white surfaces, a controlled electric-blue accent, and semantic green/amber/red. Adapt if actual brand assets specify a different palette.
- Establish design tokens for spacing, typography, colors, radii, elevation, icon sizes and motion. Use consistent 8-point spacing, clear hierarchy and generous whitespace.
- Use legible Latin and Devanagari typography; test Hindi wrapping and font scaling. Use tabular numerals for money where supported.
- Keep amounts prominent. Prefer readable grouped lists and clean dividers over dozens of identical nested cards.
- Design real empty, loading, error, offline, upload, success and permission-denied states. Provide useful retry paths.
- Use coherent icons paired with labels; no emoji as the main UI icon system. Use meaningful accessibility labels and status text rather than color alone.
- Support Android safe areas, edge-to-edge behavior, system back, keyboard avoidance, orientation/size changes and accessible font sizes. Worker primary touch targets should be at least 48dp, preferably larger.

### Smooth interaction

- Target fluid scrolling and responsive input on modest Android phones; avoid unnecessary re-renders, blocking OCR on the JS thread, expensive shadows and redundant fetches.
- Use virtualized lists for records and thumbnails, pagination for long histories, query caching and targeted refetch/realtime invalidation. Do not download all original receipts for a list screen.
- Use subtle native-feeling transitions, brief success feedback and optional haptics. Honor reduced-motion preferences. Avoid fake progress and long splash screens.
- Preserve in-progress forms when navigating back or recovering from errors. Use immediate local feedback for taps, but never display an unconfirmed financial write as committed.
- Measure startup, navigation, recording, OCR, upload and list scrolling on a real or emulated Android device where possible. Report actual measurements and environment, not invented benchmarks.

### Owner vs worker design

Owner screens prioritize financial clarity, quick actions and drill-down. Worker screens prioritize voice, simple Hindi labels, recognizable icons and confirmation by sound. Keep primary tasks within roughly 2–3 steps where feasible; do not remove necessary review steps to meet a tap count.

Before finalizing, review the actual rendered Android screens at multiple widths (e.g. 360dp and 412dp), in Hindi and English, including enlarged font scale. Capture screenshots for handoff and fix clipping/overflows.

## 6. Android screens and workflows

### Shared authentication

- Language choice available before login and changeable later.
- Simple login; choose a secure, practical Supabase-backed credential strategy that supports owner-created worker accounts. Workers should not need personal email knowledge or a paid OTP flow by default. A server-managed username-to-auth-identity mapping is acceptable if secure and documented.
- Only the owner can provision worker accounts through a protected backend action; do not expose privileged auth APIs in clients. No public signup or client-controlled role changes.
- Unique worker credentials, secure reset/deactivation flow, persistent session, logout and clear localized errors. Do not use shared passwords or predictable defaults in production.
- Role-specific routing after login, plus backend authorization on every relevant operation.

### Owner navigation

Use four primary tabs: **Home, Sites, Workers, Records**. Profile/language settings can live behind the header/profile action. Avoid additional tabs.

**Home:** Date-range and site filters, total money given, recorded/approved company expenses, pending worker expenses, available staff funds and any amount owed to workers. A clear primary `Record payment` action and secondary `Add expense` action. Compact site/category breakdowns, recent activity and pending review shortcut. Show all-time balances separately from period flows and label both clearly.

**Sites:** Active/archived sites, add/edit name and optional location, assign workers, open site details, see site expenses by worker/category and period. Archive rather than delete sites with history. Preserve old transactions when a worker moves sites.

**Workers:** Add worker name, mobile number or appropriate identifier and assigned site(s), manage access and see individual ledger, received advances, submitted expenses, pending amounts, remaining advance and reimbursements due. Filter by worker or site. A worker may have one or more active assignments; default to their only site if exactly one, otherwise require a site selection. Keep reassignment history.

**Records:** Unified chronological records with distinguishable types: advance, worker expense, owner-paid expense, return, reimbursement. Search by worker/site/category/amount/reference and filter by date/status. Open detail, view/download proofs securely, and review pending expenses. Provide PDF/XLSX export and Android sharing for the selected filters. Reports must use the same authoritative calculations as the dashboard.

### Record payment (owner)

1. Select `Upload screenshot` or `Manual entry`.
2. Screenshot: select/capture image, run OCR and propose amount, transaction date, reference/UTR, receiver and method when recognized. Manual: amount, date, payment method (UPI/bank/cash/other), optional reference and evidence.
3. Confirm worker, site and purpose (short note/category optional as appropriate). Never assume the OCR receiver is definitely a particular worker; suggest matches only.
4. Review and save. The worker's advance balance updates after server commit. Keep the proof linked to the record.

Show duplicate-reference or repeated-image warnings, and distinguish debit amount from balance, fees and other numbers. Do not infer missing values as zero. Screenshot OCR does not prove payment success; explicitly flag failed/pending/unclear screenshot status for review. Record a confirmed successful payment only after owner confirmation.

### Worker navigation

Use three primary tabs: **Home / होम, Records / हिसाब, Profile / प्रोफाइल**.

**Home:** Worker name, current site, money received, total recorded spending, pending/approved state and remaining advance. Large microphone CTA `बोलकर खर्च जोड़ें`, secondary `खर्च जोड़ें` and `बिल की फोटो` actions. Show recent expenses and money received. Include a speaker/help action that reads key instructions or balances aloud without exposing them by default.

**Add expense:** Manual or voice/scan-prefilled form with amount, category, site, date, payment method, funding source (company advance or own pocket), optional note and proofs. Default date to today and site to sole active assignment. Ask only for necessary data. Use category icon grid or accessible picker. Allow optional proof and a simple no-bill indication. Support photo capture, gallery screenshot and PDF bill upload, with preview/remove/retry. No receipt required for ordinary small cash expenses.

**Records:** Own payments and expenses, visible review status, feedback if rejected, ability to correct and resubmit, and own ledger. Never show another worker's data. Provide understandable Hindi status labels and optional audio readout.

### Default expense categories

Use stable category IDs, translated names, and icons: Food (खाना), Accommodation (रहना / होटल), Travel (आना-जाना), Fuel (पेट्रोल / डीजल), Materials (सामान), Tools (औजार), Utilities (बिजली / पानी), Labour (मजदूरी), Other (अन्य खर्च). Owner may add a simple custom category if needed; no category-management subsystem beyond this. Preserve historical category references.

## 7. Voice and accessibility — non-negotiable

The speech feature is core, not a decorative microphone icon. Implement recording/recognition, transcription, parsing, correction, localized spoken confirmation and save flow end to end.

Examples that must be tested (also test varied accents, noisy audio and spoken numerals):

- `आज खाने के ढाई सौ रुपये खर्च हुए` → Food, ₹250.
- `होटल के आठ सौ रुपये दिए` → Accommodation, ₹800.
- `Aaj travel mein 150 rupaye kharch hue` → Travel, ₹150.
- `होटल के 800 और खाने के 200 रुपये दिए` → two draft expenses, ₹800 and ₹200; total ₹1,000.
- `दो सौ या तीन सौ रुपये` → ambiguous; require correction, never guess.

Implement a deterministic validated parser for common Hindi/English/Hinglish numbers, rupee expressions, category synonyms, dates and multiple clear amount/category pairs. If an optional AI parser is used, treat all output as untrusted suggestions, enforce strict schema and never let model output directly create a transaction. If multi-expense parsing is uncertain, guide the worker to record expenses individually.

### Worker voice flow

1. Tap large microphone; request runtime permission in the selected language when needed.
2. Provide audible/visual prompt, listening state, stop/cancel and clear no-speech/timeout feedback.
3. Show transcript and editable proposed entries with amount, category and site. Preserve the draft if recognition fails.
4. Speak the proposed amount/category/site in the selected language, e.g. `खाने का खर्च दो सौ पचास रुपये, इंदौर साइट। क्या यह सही है?`.
5. Provide large accessible `सही है` and `बदलें` controls (and optional voice correction if reliable). Worker explicitly confirms; only then submit or queue.
6. Speak a concise success message only when saved, or clearly say it is waiting for internet if queued.

Test actual Hindi and Hinglish recognition quality, native recognition availability and installed TTS language voices. Device speech availability varies and may require connectivity; do not promise offline voice or flawless recognition. Offer manual number pad, category icons and receipt scanning when voice is unavailable. Use local processing where supported; disclose network-based speech behavior when applicable. Avoid retaining raw audio by default. No always-on microphone.

Translate every app-controlled screen, error, validation message, confirmation, status, notification and permission explanation. Store language preference per user/device as appropriate. User-entered site names/notes remain original; do not require automatic text translation. No English-only critical buttons in Hindi mode.

## 8. Financial model — correctness over visual polish

Use an auditable ledger and authoritative database operations. Advances are money entrusted to a worker, **not company expenses**. Never add both an advance and its resulting expenses to actual expenditure.

Use integer paise (`bigint` or a carefully constrained exact representation) or PostgreSQL exact numeric with validated two-decimal precision; never perform monetary arithmetic with binary floating point. Validate positive amounts, dates, enum values, worker/site assignment and funding source server-side. Serialize amounts safely in JavaScript and use consistent currency helpers.

### Record semantics

| Type | Effect |
|---|---|
| Advance | Increases money held by worker for a specific site; not an expense |
| Worker expense paid from advance | On approval, increases actual company expense and reduces worker's advance balance |
| Worker expense paid personally | On approval, increases actual company expense and amount owed to worker; does not reduce advance balance |
| Owner direct expense | Increases actual company expense; no worker advance effect |
| Advance return | Reduces worker's advance held; not an expense |
| Reimbursement payment | Reduces amount owed to worker; not an additional expense |
| Reversal/correction | Linked auditable adjustment; never silently overwrite a posted entry |

### Approval and balance behavior

- Worker submissions begin as pending; owner approves or rejects with a short reason. Rejected submissions do not affect approved totals. Worker can resubmit corrections with history preserved.
- Owner-created advances/direct expenses/returns/reimbursements are posted after confirmation; review status and posting rules must be explicit. A worker cannot self-approve.
- Worker available advance = posted advances − approved advance-funded expenses − posted returns, accounting for valid reversals. Also show pending advance-funded expenses separately and `estimated remaining` after those pending expenses when helpful. Never imply pending claims have already been approved.
- Company actual expense = approved worker expenses (both funding sources) + posted direct owner expenses, net of reversals. Display pending expenses separately. Reimbursement owed = approved personally funded expenses − posted reimbursements, net of corrections.
- Site/worker balances must not mix funds across sites silently. Prevent over-return and over-reimbursement. For an expense exceeding available advance, warn and require a valid split into advance/personal funding or correction; never silently convert it or create a misleading negative balance. Keep the UI simple; an over-balance worker may submit a corrected expense with explicit funding allocation. Validate at posting as well as entry.
- Show date-filtered flows separately from cumulative/current balances. A monthly report must have consistent opening/closing balances if it includes balances. Retain original site attribution after reassignment. Use business-date boundaries in Asia/Kolkata.
- Use atomic database transactions, row locks/appropriate concurrency control and idempotency keys for financial writes and approvals. Prevent duplicate posting on retries and simultaneous actions. Prefer append-only financial postings with linked reversals; keep audit records for status/correction changes.
- Duplicate UPI reference or content-hash detection should warn/block according to confirmed match rules; cash and legitimate repeated equal amounts are not duplicates solely because amounts match. Do not expose another worker's records in duplicate errors.

### Mandatory accounting test case

Owner advances ₹10,000 to Worker A for Site X. Worker spends ₹3,000 on hotel and ₹1,000 on food from advance. Owner directly pays ₹2,000 for materials. Worker personally spends ₹500 on travel. All expenses approved/posted.

Expected: advances ₹10,000; actual company expense ₹6,500; advance balance ₹6,000; reimbursement owed ₹500. After worker returns ₹1,000 and owner reimburses ₹500: advance balance ₹5,000; reimbursement owed ₹0; actual company expense remains ₹6,500. Add pending/rejected expenses, reversals, duplicate retries, cross-site and date-boundary tests.

## 9. Backend, security and sync

Design normalized migrations, constraints and indexes. Suggested entities: profiles/business roles, sites, site assignments (historical), categories, financial records, immutable ledger postings/allocations, attachments, review history and minimal audit events. Use the smallest coherent schema; avoid redundant cached balances unless consistency is proven. SQL views/RPCs for summaries must respect authorization; review `security definer` functions, explicit `search_path`, grants and view security settings.

- Enable RLS for all business tables and private Storage buckets. Owner can access company data, worker only own authorized records and eligible sites/categories. Protect object paths, signed URLs, uploads and attachment metadata. Worker A must not be able to read Worker B's receipts by guessing paths or IDs.
- Enforce roles and ownership on the server. No direct client writes to immutable postings, audit logs or privileged columns. Service-role key only in protected server runtime. Separate developer access from business roles.
- Protect auth flows with rate limits, safe errors, secure credential handling and explicit authorization. Never log passwords, auth tokens, raw voice, private payment information or full receipt content.
- Accept only validated supported image/PDF types and reasonable configurable size limits. Validate actual file type where feasible; compress images without destroying text legibility, generate thumbnails and handle interrupted/orphan uploads. Keep files private and strip unnecessary metadata where practical.
- Offline: save expense drafts and proof copies in app-private durable local storage, with explicit pending-sync status and retry. Queue confirmed expenses with unique IDs; persist through app restarts. Revalidate on sync and resolve server conflicts visibly. Never claim local-only entries are posted. Protect/purge local financial data on account switch/logout; warn about unsynced entries before removal. Do not allow account A's drafts to be sent as account B.
- Owner financial actions and approvals require a valid server session and online commit; drafts can be local if helpful. Use Realtime or focused refresh for active views; ensure refresh also works if Realtime fails.
- Provide basic localized notifications for newly recorded payments and review decisions if delivery is supported/configured; in-app statuses must work without push. Do not request notification permissions unnecessarily.

## 10. Developer console (small, private)

Build a responsive React/Vite web console strictly for developer maintenance. Business operations remain in Android. No public registration, no public financial dashboard, no arbitrary SQL interface and no unrestricted transaction edits.

Minimum scope: protected developer login (separate allowlisted identity, ideally MFA where supported), app/backend connectivity and version information, account status counts and authorized account-support actions, aggregate storage/record counts, sanitized error/sync diagnostics, and links or instructions for existing provider backup/monitoring controls. Show only metadata needed for support; do not grant access to receipt contents or worker finances by default. Any exceptional support action must be explicitly authorized, server-enforced and auditable. If a metric cannot be obtained securely, omit it or label unavailable; do not fake charts or health indicators. Keep it lightweight; do not build a second accounting product.

## 11. Reports

Owner can export filtered PDF and XLSX reports by site, worker, category and date range. Include company name, report period/filters, generation timestamp, amounts in INR, transaction type, worker/site/category, review status, totals and clearly labeled advance/expense/balance figures where applicable. Do not embed private attachment URLs in exported reports by default. Ensure Hindi text renders correctly in PDF if generating Hindi reports (embed a legally usable compatible font or use a verified rendering method). Reports must reconcile exactly with database calculations. Use Android document/file APIs and native share sheet; no automatic WhatsApp sending. Do not make report generation a blocking UI task.

## 12. Implementation sequence

1. Inspect workspace, tools/skills, docs and native/API options. Set up project, lint/typecheck/test scripts and environment examples.
2. Build design tokens, navigation, complete localization skeleton, auth, migrations, RLS and synthetic development seed.
3. Implement owner site/worker management and actual payment recording with manual entry first.
4. Implement worker expense entry, proofs, reviews, ledger, returns/reimbursements and owner direct expenses. Verify accounting with automated tests before analytics.
5. Build dashboard, record filters, site/worker details, reports and sync/retry behavior.
6. Integrate native OCR, Hindi/Hinglish STT, parser, TTS and permission flows. Verify with real or synthetic non-sensitive sample inputs. Complete all translations.
7. Implement minimal developer console, secure technical endpoints and diagnostics.
8. Run tests, inspect actual Android screens, fix accessibility/performance/UX issues and build artifacts. Document deployment and remaining external setup if blocked.

## 13. Acceptance and QA checklist

Do not mark a step complete just because a button exists. Verify persistence, permissions, error states and correct balances after app restart and from separate owner/worker sessions.

- [ ] Android application builds with real native modules, launches and signs into both roles.
- [ ] Owner creates two or more sites/workers, assigns/reassigns, records payment via manual entry and screenshot OCR review.
- [ ] Worker sees only own advance and assigned sites; records manual, voice and OCR-prefilled expenses with actual attachments.
- [ ] Hindi/English switching covers all critical screens, validations and statuses; no text clipping; Hindi/Hinglish speech and spoken confirmation tested with actual engine where available.
- [ ] Pending, approved, rejected, corrected and resubmitted expense states work; owner direct expenses, returns and reimbursements reconcile with the ledger.
- [ ] Mandatory accounting example passes; test concurrency, duplicate idempotency, cash entries, cross-site balances, partial reimbursements and reversals.
- [ ] Unauthorized role changes, direct posting attempts, other workers' data/attachment access and unauthenticated API calls are denied by backend tests.
- [ ] Offline queue survives restart; retry does not create duplicate records; attachment failure recoverable; account isolation maintained.
- [ ] Site/worker/category filters, dashboard and exports show the same verified totals; exported PDF/XLSX open correctly.
- [ ] Denied mic/camera permissions, no speech, ambiguous amounts, OCR failures, slow network, expired session and empty lists have usable recovery.
- [ ] Developer panel protected independently; no exposed secrets, fake monitoring or unrestricted financial mutation.
- [ ] Run lint, typecheck, unit, integration, backend authorization tests and Android E2E/smoke tests available in the environment (e.g. Maestro if appropriate). Fix failures and record real results.
- [ ] Inspect UI screenshots at representative phone sizes and Hindi font scaling. Verify scroll, keyboard, system back, upload states and app restart. Document real-device testing limitations if applicable.
- [ ] Build installable APK and AAB when toolchain/signing access permits. Test the actual APK installation if possible. No placeholder screens, unimplemented core actions or production mock data.

## 14. Required final deliverables

- Complete Next.js PWA source (`apps/web`) and private developer web console source.
- A Vercel-deployable production build; installable from Android Chrome (Add to Home screen / Install app). The frozen native APK remains in `artifacts/` for reference only.
- Supabase migrations, secure policies, server functions, synthetic seed and local setup instructions; do not embed live credentials.
- `README.md`: exact prerequisites, environment setup, database deployment, native development/build commands, developer panel commands, provisioning first owner and test users, and release steps. Provide development-only demo credentials only when actually configured; never hardcode real production passwords.
- `docs/API_DECISIONS.md`, brief architecture/security notes, accounting rules, and test results with pass/fail/not-run evidence. Include actual Android screenshots and artifact paths where available.
- `docs/HANDOVER.md`: owner/worker quick guide in simple Hindi/English, backups/restore instructions using supported provider tools, release/update procedure, costs/quotas, and any outstanding configuration requirements.

At completion, give a concise handoff with implemented scope, actual test/build outcomes, APK path, setup commands, external credentials or approvals still required and known limitations. Do not call an untested build production-ready. If the environment cannot produce the APK, leave a buildable project and the precise next command rather than a fake artifact.

**Final product principle:** The owner should know where each rupee went. A worker should be able to record an expense without reading English or typing a paragraph. Everything else is secondary. Build a smooth, creative, reliable native Android app within this scope; do not add features for the sake of adding features.
