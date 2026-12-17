# API decisions

Rule followed (CLAUDE.md §4): search the [public-apis](https://github.com/public-apis/public-apis) directory
first, verify candidates in official docs, prefer on-device processing because payment screenshots, receipts and
voice may contain private financial data, and always keep manual entry as a fallback.

Directory checked on 2026-12-17 (README, 3,307 lines; categories *Documents & Productivity*, *Machine Learning*,
*Text Analysis*, *Development*, *Dictionaries*).

## 1. OCR — payment screenshots and bills

| Candidate (from public-apis) | Notes | Verdict |
|---|---|---|
| OCR.Space — ocr.space/ocrapi | Cloud OCR, API key, free tier with quotas; images leave the phone | Rejected: uploads UPI screenshots/bills to a third party |
| Optiic — optiic.dev | Cloud OCR + translation, API key | Rejected: same privacy issue, no Devanagari guarantee |
| Eden AI — edenai.co | Aggregator for OCR/speech/LLMs, paid key | Rejected: data passes through an aggregator and sub-processors |
| FynePDF / KaijuConverter / Filestack | Document conversion + OCR, cloud | Rejected: cloud upload, not needed |

**Selected: Google ML Kit Text Recognition v2, on-device, bundled models** — not an external API.
- Official docs: https://developers.google.com/ml-kit/vision/text-recognition/v2/android (Latin, Devanagari,
  Chinese, Japanese, Korean; `DevanagariTextRecognizerOptions`; bundled vs unbundled models).
- Implementation: local Expo module `apps/mobile/modules/rjps-text-recognition` (Kotlin) using
  `com.google.mlkit:text-recognition:16.0.1` and `com.google.mlkit:text-recognition-devanagari:16.0.1`.
  Both recognizers run on ML Kit's worker threads; lines are merged and parsed in TypeScript
  (`packages/shared/src/ocrParser.ts`).
- Cost / limits: free, no quota, works offline. APK size grows by the bundled models (~a few MB per script/ABI).
- Privacy: images never leave the device for OCR. Proof files are uploaded only to the business's own private
  Supabase bucket, after the user saves a record.
- Parsing rules: amount candidates are scored (₹/Rs prefix, "paid/total" labels, text height); balance, fee and
  cashback lines are excluded; two equally plausible amounts → *no* amount filled, owner picks. Status is
  `success` / `failed` / `pending` / `unclear` ("unsuccessful" is not success). Missing values stay empty, never 0.
  Receiver name is shown only as a hint; the owner always chooses the worker.
- Fallback: manual entry always available; if the module is unavailable the app says so and opens the form.

## 2. Speech-to-text (Hindi, English, Hinglish)

| Candidate (from public-apis) | Notes | Verdict |
|---|---|---|
| Audexum | Cloud STT/TTS, 25 languages, API key | Rejected: raw voice to a third party; Hindi quality unverified |
| Speak AI | Cloud transcription 100+ languages, API key | Rejected: built for media transcription, data retention |
| Eden AI / Suprsonic | Aggregators | Rejected: sub-processors, keys, cost |
| Voicedex | Price/language catalogue (not an STT) | Used only as context |

**Selected: Android `SpeechRecognizer` via [`expo-speech-recognition`](https://github.com/jamsch/expo-speech-recognition) 58.x.**
- Official platform docs: https://developer.android.com/reference/android/speech/SpeechRecognizer
- Locales: `hi-IN` (Hindi mode) and `en-IN` (English mode). Hinglish sentences are recognised by both; the
  deterministic parser handles romanised Hindi number words.
- Privacy / network: on most phones recognition is performed by Google's speech service and may require internet.
  The app states this on the voice screen. `requiresOnDeviceRecognition` is off because offline Hindi models are
  not installed on many devices. Raw audio is not persisted (`recordingOptions.persist=false`), no always-on mic.
- Cost: free (device service).
- Parser: `packages/shared/src/voiceParser.ts` — deterministic, no AI. Supports Devanagari and romanised numbers
  1–99, सौ/हज़ार/लाख, डेढ़/ढाई/सवा/साढ़े/पौने, digits with Indian grouping, `2k`, Devanagari digits, rupee words,
  category synonyms, आज/कल/परसों, multiple amount–category pairs. Ranges, alternatives (या) and approximations
  (लगभग) are flagged and never filled.
- Fallback: number-pad form, category icon grid and bill scan; clear messages for no-speech, permission denied,
  unavailable service and network errors.

## 3. Text-to-speech

| Candidate | Verdict |
|---|---|
| IBM Text to Speech (public-apis) | Rejected: cloud, key, cost; not needed |
| eidosSpeech, Fish Audio (public-apis) | Rejected: cloud, key |

**Selected: Android TextToSpeech via `expo-speech` 58.x** (https://docs.expo.dev/versions/v58.0.0/sdk/speech/).
Uses an installed `hi-*` voice when present (`getAvailableVoicesAsync`); otherwise the device default, and the
Profile screen warns that a Hindi voice is not installed. Amounts are spoken as Hindi words
(`rupeesToHindiWords`). Free, on-device.

## 4. Reports (PDF / XLSX)

No external API. PDF: `expo-print` renders HTML through Android's print framework; Devanagari uses the system
Noto fonts (no font file bundled, so no licensing question). XLSX: written directly as Office Open XML and
zipped with `fflate` 0.8.4 (MIT) — avoids the unmaintained npm `xlsx` package. Shared with `expo-sharing`.
No attachment URLs are embedded.

## 5. Backend

Supabase (Auth, Postgres, Storage, Edge Functions) as specified. Free tier is enough to start; paid plan
recommended for daily backups (see HANDOVER.md). No payment, banking or messaging APIs are used.

## 6. PWA speech-to-text (Dec 2026 update) — text-to-speech removed

Re-evaluated for field-level dictation in the Next.js PWA.

| Option | Free | Hindi / Hinglish | Privacy | Latency on phones | Verdict |
|---|---|---|---|---|---|
| Browser Web Speech API (Chrome Android → Google speech service) | yes, no key | `hi-IN` handles Hindi and Hinglish with English words; `en-IN` for English | audio processed by Google; nothing stored by the app | streaming, ~real time | **Selected** |
| Whisper in the browser (whisper.cpp WASM / transformers.js, open source) | yes | multilingual, but tiny/base models are weak for Hindi; small model ≈ 250 MB+ download | fully on device | several seconds per clip on mid-range phones; heavy memory | Rejected for now (download size, speed on site phones) |
| Self-hosted Whisper server | software free, hosting not | good with small/medium models | stays on own server | needs a GPU/CPU server | Rejected (paid hosting, ops burden) |
| Cloud STT from public-apis (Audexum, Speak AI, Eden AI, Suprsonic) | trials / paid keys | varies | third-party processing, keys | network | Rejected (paid, keys, privacy) |

Implementation: `apps/web/lib/voice.ts` (single shared engine, one session at a time, language setting
`hi-IN`/`en-IN` independent of the UI language), `apps/web/components/dictation.tsx`. Manual typing is always
available. Not yet measured on real devices for mixed Hinglish accuracy. Text-to-speech is out of scope.

## 7. OCR re-evaluation (Dec 2026)

Root cause of poor results was the pipeline, not the engine: raw images were sent to Tesseract (dark-mode and
low-resolution screenshots, sideways photos), and the parser mis-classified status ("Paid to"/"if debited" counted as
success, outranking "Failed"/"Pending") and trusted amounts whose "₹" was misread as a digit. After preprocessing and
parser fixes, Tesseract.js reads all fields of the synthetic set (36/36 vs 27/36).

| Option | Hindi | Mobile | Privacy | Cost | Verdict |
|---|---|---|---|---|---|
| Tesseract.js (current, improved) | `hin` model | WASM, 2–5 s per image on phones | on device | free | **Kept** |
| PaddleOCR (PP-OCR, open source) | Devanagari model available | needs ONNX/Paddle runtime; ~10–20 MB models; no maintained browser build for our stack | on device or own server | free | Not needed now; revisit if real-phone tests fail |
| OCR.Space / Optiic / Eden AI (public-apis) | partial | network | sends financial images to third parties | keys / quotas | Rejected without explicit approval |

## 8. Push notifications (2026-12-18)

- **Chosen:** standard Web Push (RFC 8030/8291/8292) with VAPID, sent from the Supabase Edge Function `push` using the
  open-source `web-push` library (MIT, via `npm:` in Deno; only its encryption/VAPID part — requests go out with `fetch`).
  Free, no account, no SDK in the browser; Chrome on Android delivers through its own push service.
- **Not chosen:** Firebase Cloud Messaging SDK (extra project, config and client SDK not needed for a PWA), OneSignal and
  similar hosted services (third-party data processing, accounts, free-tier limits). The public-apis list has no
  better-fitting free option; nothing external is required.
- Privacy: payloads are encrypted end-to-end and contain only generic text plus an in-app path.
