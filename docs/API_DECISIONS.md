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
