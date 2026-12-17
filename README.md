# RJ Power Solutions — Expense Manager

Android expense manager for an electrical contracting business: the owner records money given to site
workers and reviews their expenses; workers record expenses by voice (Hindi / English / Hinglish), by
typing, or from a bill photo. Every rupee is posted to an append-only ledger so the owner can see where it went.

| Part | Path | Stack |
|---|---|---|
| Android app (owner + worker, one APK) | `apps/mobile` | Expo SDK 58 · React Native 0.88 · Expo Router · TanStack Query · expo-sqlite |
| On-device OCR native module | `apps/mobile/modules/rjps-text-recognition` | Kotlin · Google ML Kit (Latin + Devanagari, bundled) |
| Developer console (private) | `apps/developer-panel` | React 19 · Vite 8 |
| Domain logic (money, voice parser, OCR parser, ledger model) | `packages/shared` | TypeScript · Vitest |
| Hindi / English dictionaries | `packages/translations` | i18next resources |
| Backend | `supabase/` | Postgres 17 · RLS · SQL RPCs · Storage · Edge Functions (Deno) |

Docs: [architecture & security](docs/ARCHITECTURE.md) · [accounting rules](docs/ACCOUNTING.md) ·
[API decisions](docs/API_DECISIONS.md) · [decision log](docs/DECISIONS.md) · [checklist](docs/CHECKLIST.md) ·
[test results](docs/TEST_RESULTS.md) · [handover / owner & worker guide](docs/HANDOVER.md)

---

## 1. Prerequisites

| Tool | Version used | Notes |
|---|---|---|
| Node.js | 24.x (npm 11) | workspaces |
| JDK | 17 | Android Gradle builds |
| Android SDK | platform 36, build-tools 36, NDK 27.1.12297006, **CMake 3.31.6** | set `ANDROID_HOME`; `sdkmanager "cmake;3.31.6" "ndk;27.1.12297006"` (CMake 3.22's Ninja fails on long Windows paths) |
| Docker Desktop | 29.x | only for the local Supabase stack |
| Supabase CLI | 3.6 via `npx supabase` | no global install needed |

Windows note: if Java cannot download Gradle/Maven artifacts while `curl` can, run builds with
`GRADLE_OPTS=-Djava.net.preferIPv4Stack=true` (see [DECISIONS.md](docs/DECISIONS.md#build-network)).

## 2. Install

```powershell
npm install
```

## 3. Local backend (development)

```powershell
npx supabase start -x studio,imgproxy,logflare,vector,supavisor,mailpit
npx supabase functions serve --env-file supabase/functions/.env --no-verify-jwt
node scripts/seed-dev.mjs
```

- Ports are `5532x` (API `http://127.0.0.1:55321`) so they don't collide with other local Supabase projects.
- `supabase/functions/.env` — copy from `supabase/functions/.env.local.example` (`ALLOWED_ORIGINS`, `DEV_REQUIRE_MFA`).
- `seed-dev.mjs` creates **synthetic** sites, an owner, two workers, a developer identity and sample records,
  and writes their generated passwords to `supabase/dev-credentials.local.json` (gitignored). It refuses to
  run against a non-local URL.
- Reset local data: `npx supabase db reset` (local only).

## 4. Android app

```powershell
cd apps/mobile
copy .env.example .env    # then set EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY
```

| Target | `EXPO_PUBLIC_SUPABASE_URL` |
|---|---|
| Android emulator → local stack | `http://10.0.2.2:55321` |
| Phone on same Wi-Fi → local stack | `http://<PC LAN IP>:55321` |
| Production | `https://<project-ref>.supabase.co` |

The anon (publishable) key is meant to ship in the app; RLS and RPC checks enforce access. Never put the
service-role key in the app or the console.

**Development build** (custom dev client; Expo Go cannot load the OCR/speech native modules):

```powershell
npx expo run:android
```

**Release APK (local Gradle):**

```powershell
cd apps/mobile
npx expo prebuild --platform android --clean
cd android
.\gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64
# → android/app/build/outputs/apk/release/app-release.apk
```

**Release AAB for Play:** `.\gradlew bundleRelease` after configuring a real upload keystore (see §8).
**EAS alternative:** `npx eas-cli build -p android --profile preview` (needs an Expo account).

## 5. Developer console

```powershell
cd apps/developer-panel
copy .env.example .env    # VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
npm run dev               # http://127.0.0.1:5173
npm run build             # static files in dist/ (strict CSP, no source maps)
```

Sign in with an allowlisted developer identity; the first sign-in enrols an authenticator app (TOTP). The
`dev-console` function refuses requests without `aal2` unless `DEV_REQUIRE_MFA=false`.

## 6. Provision real accounts (hosted project)

```powershell
$env:SUPABASE_URL="https://<ref>.supabase.co"; $env:SUPABASE_SERVICE_ROLE_KEY="<service role key>"
node scripts/create-owner.mjs --username owner --name "Owner Name"
node scripts/create-developer.mjs --email you@yourdomain.com
```

Both print a one-time temporary password. Workers are created **only by the owner inside the app**
(Workers → Add worker), through the `admin-users` Edge Function.

Login identity: usernames map to `<username>@users.rjps.invalid` (reserved TLD, no mailbox). Workers never
need an email address or OTP; the owner resets forgotten passwords in the app.

## 7. Deploy the backend (hosted Supabase)

```powershell
npx supabase login
npx supabase link --project-ref <ref>
npx supabase db push                       # applies supabase/migrations
npx supabase functions deploy admin-users
npx supabase functions deploy dev-console
npx supabase secrets set ALLOWED_ORIGINS=https://<console host> DEV_REQUIRE_MFA=true
```

Then in the dashboard: **Auth → disable sign-ups**, enable **TOTP MFA**, minimum password length 8; confirm the
`proofs` bucket is private (created by the migration). Deployed functions verify JWTs at the gateway by default
and again inside the function.

## 8. Release signing

The APK in `artifacts/` is a **preview build signed with the Android debug key** — installable for testing,
not for Play. For a signed release:

1. `keytool -genkeypair -v -keystore rjps-upload.jks -alias rjps -keyalg RSA -keysize 2048 -validity 10000`
   (keep it out of git; back it up — losing it blocks updates).
2. Add a `release` signing config (or use EAS managed credentials), bump `android.versionCode` in `app.json`.
3. `.\gradlew bundleRelease` → upload the AAB to Play Console (verify ownership of `com.rjpowersolutions.expensemanager`).

## 9. Tests

```powershell
npm test                          # shared logic + translations (Vitest)
npm run typecheck                 # all workspaces
npm run test:backend              # integration tests against the running local stack
```

See [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md) for the latest recorded results.
