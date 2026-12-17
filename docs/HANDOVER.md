> **Historical document.** Written for the earlier React Native / wallet-based phase. The current product (Next.js PWA,
> simple expense recording, hosted Supabase) is described in `README.md` and `CLAUDE.md`, which take precedence.

# Handover — RJ Power Solutions Expense Manager

## 1. Quick guide for the owner / मालिक के लिए

| Task / काम | Steps / तरीका |
|---|---|
| Add a site / साइट जोड़ें | **Sites → Add site** · नाम और जगह लिखें → Save |
| Add a worker / कर्मचारी जोड़ें | **Workers → Add worker** · नाम, मोबाइल, यूज़रनेम (मोबाइल नंबर ठीक रहता है), साइट चुनें → Save. The temporary password is shown **once** — copy it and tell the worker privately. |
| Give money / पैसे दिए | **Home → Record payment** → *Upload screenshot* (UPI/bank) or *Manual entry* (cash) → check amount, worker, site → **Check and save**. If the screenshot says FAILED/PENDING, save only if you are sure the money reached the worker. |
| Review expenses / खर्च जांचें | Home shows "Review N expenses" → open each → **Approve** or **Reject** with a short reason (worker sees it). |
| Pay a bill yourself / खुद खर्च | **Home → Company expense**. |
| Worker returns money / पैसे लौटाए | **Home → More → Money returned**. |
| Pay back a worker / खर्च वापस दें | **Home → More → Reimburse worker** (only up to what is owed). |
| Fix a mistake / गलती सुधारें | Open the record → **Reverse entry** with a reason, then enter it correctly. Entries are never deleted. |
| Reports / रिपोर्ट | **Records → filters → Export → PDF or Excel** → share. |
| Worker left / कर्मचारी चला गया | Worker → **Switch off login**. Records stay. |
| Forgot password (worker) | Worker → **Reset password** → share the new one privately. |
| Language / भाषा | Profile (top-right on Home) → हिंदी / English. |

**What the numbers mean / आंकड़ों का मतलब**
- *Money given* — advances in the selected period. This is **not** spending.
- *Company expense* — approved worker expenses + your direct expenses.
- *Money with workers* — company money still with workers right now (all time).
- *Owed to workers* — what you must pay back to workers (they spent their own money).
- *Waiting for review* — not counted anywhere until you approve.

## 2. Quick guide for workers / कर्मचारियों के लिए

1. ऐप खोलें → भाषा चुनें → यूज़रनेम (मोबाइल नंबर) और पासवर्ड डालें।
2. **बोलकर खर्च जोड़ें** (बड़ा नीला बटन) दबाएं और बोलें, जैसे: *“आज खाने के ढाई सौ रुपये”*।
   एक साथ दो खर्च भी बोल सकते हैं: *“होटल के 800 और खाने के 200 रुपये”*।
3. ऐप रकम और खर्च का प्रकार बोलकर बताएगा। सही हो तो **सही है**, नहीं तो **बदलें**।
4. बिल हो तो **बिल की फोटो** दबाएं। बिल न हो तो “इसका बिल नहीं है” चुनें — छोटे नकद खर्च के लिए ठीक है।
5. अपनी जेब से पैसे दिए हों तो **पैसे किसके थे → अपनी जेब से** चुनें। मालिक बाद में वापस देगा।
6. इंटरनेट न हो तो भी एंट्री फ़ोन में सेव रहती है और इंटरनेट आने पर अपने आप चली जाती है ("अभी भेजा नहीं" दिखेगा)।
7. **हिसाब** टैब में अपनी हर एंट्री की स्थिति देखें: *मंज़ूरी बाकी / मंज़ूर / नामंज़ूर*। नामंज़ूर एंट्री खोलकर **सुधारकर फिर भेजें**।
8. होम पर 🔊 बटन दबाने से आपका बैलेंस और तरीका बोलकर सुनाया जाता है।

Workers (English): tap the big microphone, say the expense, check, tap **Correct**. Use "Own pocket" if you paid
with your own money. Entries made offline are sent automatically later.

## 3. Backups and restore

- **Paid Supabase plan:** daily backups (dashboard → Database → Backups); add Point-in-Time Recovery if needed.
- **Free plan (no managed backups):** weekly at minimum:
  ```powershell
  npx supabase db dump --linked -f backup-schema.sql
  npx supabase db dump --linked --data-only -f backup-data.sql
  ```
  Store encrypted, off-site. Proof images are in Storage, not in the dump — copy the `proofs` bucket
  (dashboard Storage view or the S3-compatible API).
- **Restore:** new project → `npx supabase db push` (migrations) → `psql -f backup-data.sql` → upload bucket
  files → update app/console URLs. Test a restore once before relying on it.

## 4. Releases and updates

1. Change code → `npm test`, `npm run typecheck`, `npm run test:backend` against a local stack.
2. DB changes: add a **new** migration file (never edit applied ones) → `npx supabase db push`.
3. App: bump `version` and `android.versionCode` in `apps/mobile/app.json` → build AAB/APK (README §4, §8).
4. Functions: `npx supabase functions deploy <name>`.
5. Console: `npm run build -w apps/developer-panel` → host `dist/` on any static host behind HTTPS; add the
   origin to `ALLOWED_ORIGINS`.

## 5. Costs and quotas (as of Dec 2026 — check current pricing)

| Item | Cost |
|---|---|
| Supabase Free | ₹0; 500 MB DB, 1 GB storage, project pauses after inactivity, **no backups** |
| Supabase Pro | ~US$25/month; daily backups, no pausing — recommended for real business data |
| OCR (ML Kit), speech (Android), TTS | ₹0, on device |
| Google Play developer account | one-time US$25 |
| EAS Build (optional) | free tier available; local Gradle builds cost nothing |

## 6. Outstanding configuration (needs the business / developer)

- [ ] Create a Supabase project, apply migrations, deploy both functions, set secrets (README §7).
- [ ] Create the owner and developer identity: `node scripts/setup-accounts.mjs` (CLAUDE.md 9a).
- [ ] Rebuild the APK with the production `EXPO_PUBLIC_SUPABASE_URL` / anon key (the provided preview APK points at
      a local development server and will not reach a backend on a real phone outside this PC's network).
- [ ] Generate and safely store a release keystore; build a signed AAB for Play.
- [ ] Host the developer console over HTTPS and set `ALLOWED_ORIGINS`.
- [ ] Optional push notifications: not configured (needs Firebase project + EAS credentials). In-app statuses work
      without push.
- [ ] Test voice on the actual phones the workers use (Hindi recognition quality varies by device and Google app version).
