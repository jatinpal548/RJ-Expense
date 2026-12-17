> **Historical document.** Written for the earlier React Native / wallet-based phase. The current product (Next.js PWA,
> simple expense recording, hosted Supabase) is described in `README.md` and `CLAUDE.md`, which take precedence.

# Architecture and security

## Overview

```
Android app (owner | worker)                Developer console (web)
  Expo Router screens                         React + Vite
  TanStack Query cache                        sessionStorage session, TOTP MFA
  expo-sqlite: drafts + offline queue              │
  SecureStore: session (chunked, Keystore)         │ functions.invoke('dev-console')
  ML Kit OCR (native module, on device)            ▼
  SpeechRecognizer / TextToSpeech          ┌──────────────────────────────┐
        │  supabase-js (anon key + JWT)    │ Edge Functions (Deno)        │
        ▼                                  │  admin-users  (owner only)   │
┌──────────────────────────────┐          │  dev-console  (developers,   │
│ PostgREST  → RLS-protected   │◄─────────│               aal2)          │
│   views / invoker functions  │ service  └──────────────────────────────┘
│ RPC (security definer)       │ role
│ Storage: private "proofs"    │
│ Auth: username→hidden email  │
└──────────────────────────────┘
```

## Data model (supabase/migrations)

| Table | Purpose | Client write path |
|---|---|---|
| `profiles` | business users, role `owner`/`worker`, single owner (unique index), `active` | Edge Function only; user may change own `language` |
| `developers` | allowlist for the console (no profile, no business access) | service role only |
| `sites` | name, location, `archived_at` (never deleted) | `save_site`, `set_site_archived` |
| `site_assignments` | historical assignments (`assigned_at`/`ended_at`) | `assign_worker`, `unassign_worker` |
| `categories` | stable ids, en/hi names, icons; owner can add custom | `add_category` |
| `records` | every financial document; client-generated UUID = idempotency key | RPCs only |
| `ledger_postings` | append-only signed postings per account/worker/site | RPCs only; immutable trigger |
| `attachments` | links to private storage objects, sha256, mime, size | via RPC with path validation |
| `review_events` | submitted / approved / rejected / superseded / posted / reversed | RPCs only; immutable |
| `audit_events` | site/assignment/category/account/support actions | definer functions / service role; immutable |
| `client_diagnostics` | sanitized error codes + app version | insert-only for authenticated users |

Read models (`security_invoker`, so RLS applies): `record_list` view, `wallet_balances()`, `summary()`.
The dashboard, record lists and exported reports all read these same functions.

## Authorization

- **RLS on every business table.** Owner (active) reads company data; a worker reads only rows where
  `worker_id = auth.uid()` and sites they are/were assigned to. Inactive users read nothing.
- **No direct writes.** `authenticated` has `SELECT` only (plus `profiles.language` and diagnostics insert).
  All financial writes go through `SECURITY DEFINER` functions with `search_path = ''`, an explicit role check
  (`private.require_owner()` / `require_worker()`), input validation, and grants limited to `authenticated`.
  Helper functions live in a `private` schema that PostgREST does not expose.
- **Immutability.** Triggers block UPDATE/DELETE on postings, review events, audit events and attachments, and
  block any change to a record's financial fields; status may only move `pending → approved|rejected|superseded`.
  Even the service role cannot edit a posted ledger row (tested).
- **Role changes.** A trigger forbids changing `role`/`username`; there is no signup (`enable_signup=false`).
- **Storage.** Bucket `proofs` is private, 10 MB limit, JPEG/PNG/WebP/PDF only. Upload only into
  `proofs/<own uid>/<record id>/…`; read by owner, by the uploader, or by the worker whose record the file is
  attached to. Paths are validated again when attaching (`private.attach`), and the object must exist.
  Owner/worker open proofs through 5-minute signed URLs; lists never download originals.
- **Edge Functions.** Use the service role key from the function runtime only. `admin-users` verifies the
  caller's JWT and that they are the active owner; `dev-console` verifies the caller is in `developers`, has no
  business profile, and holds an `aal2` (MFA) session.
- **Deactivation.** Sets `profiles.active=false` (RLS cuts access immediately) and bans the auth user (no new
  sessions or refreshes).

## Concurrency and idempotency

- Every money RPC takes the client-generated record id. A retry with the same id returns the existing record
  (`duplicate: true`) instead of posting twice; another user reusing an id gets `duplicate`.
- Balance-checked operations (approve, return, reimburse, reverse) take `pg_advisory_xact_lock(worker, site)`
  and re-read the wallet inside the transaction, so parallel approvals cannot overdraw (tested with 3 parallel
  approvals → exactly 2 succeed).

## Offline behaviour (worker)

1. The expense form and the voice review are saved as drafts in SQLite (scoped by user id).
2. On submit the entry is written to the durable `queue` table *before* any network call, then sent:
   proofs upload first (idempotent paths), then `submit_expense`.
3. Transient failures keep the item queued; it is retried when the network returns or the app is foregrounded.
   Server rejections are marked `failed` with the reason; the worker can retry or discard. Nothing is shown as
   approved until the server says so.
4. Queue items carry the user id; another account on the same phone never sends them. Sign-out warns about
   unsent entries, then deletes that user's drafts, queue and local proof copies.
- Owner money actions and approvals require a live connection (buttons disabled offline).

## Sessions and secrets

- Session tokens are stored in Android Keystore-backed SecureStore (chunked, since sessions exceed 2 KB).
- `allowBackup=false` keeps app data out of device backups.
- No secrets in the repo: `.env` files are gitignored; `.env.example` files hold placeholders only.
  The service-role key exists only in Supabase's function runtime and in the developer's shell for scripts.
- Cleartext HTTP is enabled only when the configured backend URL is `http://` (local development); production
  builds against `https://` keep Android's default cleartext block (`app.config.js`).
- Diagnostics contain codes and app version only — no amounts, names, tokens, audio or receipt text.

## Performance choices

- Virtualised `FlatList` with pagination (30 rows) for records; lists show an attachment icon, not images.
- Query caching with focused invalidation after writes; Realtime `postgres_changes` (RLS-scoped) invalidates
  finance queries; foregrounding the app refetches if the socket dropped.
- OCR and speech run natively off the JS thread; images are downscaled to ≤2000 px JPEG q0.72 before upload
  (keeps printed text legible, strips EXIF/location).
- Animations: only the listening pulse (Reanimated, disabled under reduced-motion) and toast fade.
