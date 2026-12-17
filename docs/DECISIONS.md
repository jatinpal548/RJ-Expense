> **Historical document.** Written for the earlier React Native / wallet-based phase. The current product (Next.js PWA,
> simple expense recording, hosted Supabase) is described in `README.md` and `CLAUDE.md`, which take precedence.

# Decision log

| # | Decision | Why | Alternatives considered |
|---|---|---|---|
| 1 | npm workspaces monorepo (`apps/*`, `packages/*`) | Expo SDK 58 auto-configures Metro for monorepos; smallest tooling footprint | pnpm (symlink quirks with RN), Turborepo (unneeded) |
| 2 | Expo SDK 58 / RN 0.88 / React 19.3, New Architecture, Hermes | current stable SDK; versions resolved by `npx expo install` | — |
| 3 | Routes in `src/app`, owner under `/owner/*`, worker under `/worker/*` | the two roles share one APK; separate URL spaces avoid route collisions and allow per-role layout guards | route groups only (collide on `/home`) |
| 4 | Username login mapped to `<username>@users.rjps.invalid` | workers need no email/OTP; Supabase Auth keeps its own rate limiting and password hashing; `.invalid` can never receive mail | custom login function (re-implements rate limits), phone OTP (paid SMS) |
| 5 | Workers created only through the `admin-users` Edge Function | service-role key stays server-side; owner check inside the function | client-side admin API (insecure) |
| 6 | Money as `bigint` paise; append-only `ledger_postings`; balances computed, not cached | exact arithmetic; auditable; no stale cached balances to reconcile | numeric(12,2), balance columns |
| 7 | Expense funding stored as `advance_paise` + `personal_paise` | supports explicit split for over-advance expenses without extra tables | separate split records |
| 8 | Writes only via `SECURITY DEFINER` RPCs with `search_path=''`; reads via `security_invoker` views/functions | keeps validation/locking server-side; RLS automatically scopes every read model for workers | table INSERT policies (harder to validate atomically) |
| 9 | Client-generated UUID = record id = idempotency key | offline queue retries and double taps can never double-post | separate idempotency table |
| 10 | Advisory lock per (worker, site) for balance-checked actions | serializes the only operations that can overdraw; tested under parallel approvals | SERIALIZABLE isolation (retry handling in clients) |
| 11 | Reversal postings keep the original business date | period/site reports show corrected totals; `created_at` keeps when | post on reversal date (shifts expense between months) |
| 12 | Corrections create a new record with `supersedes`; rejected stays rejected | history preserved; no in-place edits of submitted data | editing pending rows |
| 13 | On-device ML Kit OCR via a local Expo module (Latin + Devanagari) | privacy, free, offline; no maintained Expo wrapper covered both scripts on the New Architecture | `@react-native-ml-kit/text-recognition` (legacy module), cloud OCR APIs (see API_DECISIONS.md) |
| 14 | Deterministic voice parser, no AI | predictable, testable, never invents amounts; spec forbids model output creating transactions | LLM parsing |
| 15 | Spoken prompt finishes before the mic opens | avoids the app's own TTS being transcribed | simultaneous |
| 16 | Session in SecureStore (chunked) | Keystore-backed; sessions exceed the 2 KB value guidance | AsyncStorage (plain text) |
| 17 | Offline queue only for worker expenses; owner money actions online-only | spec: owner financial actions need a live server commit | queue everything |
| 18 | XLSX written directly (Office Open XML + fflate) | npm `xlsx` is unmaintained with advisories; exceljs is heavy for RN | SheetJS CDN build |
| 19 | PDF via expo-print HTML with system Noto Devanagari | correct Hindi shaping without bundling a font | pdf-lib + embedded font (complex text shaping missing) |
| 20 | Local Supabase on ports 5532x | another project on this PC already uses the default 5432x ports | stop the other project (not ours) |
| 21 | Developer console session in `sessionStorage`, TOTP required (`aal2`), strict CSP in builds | small private tool; closing the tab ends the session | localStorage |
| 22 | Release APK signed with the debug key and labelled *preview* | no business keystore exists yet; must not invent signing identity | generate a keystore on this PC (owner should own it) |
| 23 | APK ABIs: arm64-v8a + x86_64 | modern phones + emulator; halves build time and size | all four ABIs |
| 24 | App native build uses SDK CMake 3.31.6 (`plugins/withShortCmakeObjectPaths.js`) | CMake 3.22.1 ships Ninja 1.10, which fails on >260-char object paths generated for RN codegen libraries on Windows; CMake 3.31.6 ships Ninja 1.12.1 (long-path aware; Windows `LongPathsEnabled` was already on) | `CMAKE_OBJECT_PATH_MAX` (tried — Ninja path not shortened), moving the repo to a shorter path (still >260) |

## Build network
On this Windows machine Java timed out downloading Gradle (`services.gradle.org` redirect) while `curl` worked.
The distribution was fetched with curl into `~/.gradle/wrapper/dists` and verified against the published SHA-256;
builds run with `-Djava.net.preferIPv4Stack=true`.

## Build tools installed on this PC during the build
- NDK 27.1.12297006 (auto-installed by Gradle; required by React Native 0.88).
- SDK CMake 3.31.6: downloaded from `dl.google.com/android/repository/cmake-3.31.6-windows.zip`, SHA-1
  verified against Google's `repository2-3.xml`, extracted to `%LOCALAPPDATA%\Android\Sdk\cmake\3.31.6`;
  `android/local.properties` gets `cmake.dir=…` (on other machines install it with
  `sdkmanager "cmake;3.31.6"` instead).
