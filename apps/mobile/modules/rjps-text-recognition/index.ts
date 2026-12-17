import { requireOptionalNativeModule } from 'expo';

export interface RecognizedLine { text: string; top: number; left: number; width: number; height: number }
export interface RecognitionResult { text: string; lines: RecognizedLine[]; width: number; height: number }

interface NativeModule {
  isAvailable(): boolean;
  recognize(uri: string, script: 'latin' | 'devanagari'): Promise<RecognitionResult>;
}

const native = requireOptionalNativeModule<NativeModule>('RjpsTextRecognition');

export const isTextRecognitionAvailable = (): boolean => !!native && native.isAvailable();

/** Recognizes text with both Latin and Devanagari models and merges lines in reading order. */
export async function recognizeText(uri: string): Promise<RecognitionResult> {
  if (!native) throw new Error('ocr_unavailable');
  const [latin, deva] = await Promise.allSettled([native.recognize(uri, 'latin'), native.recognize(uri, 'devanagari')]);
  const base = latin.status === 'fulfilled' ? latin.value : null;
  const hi = deva.status === 'fulfilled' ? deva.value : null;
  if (!base && !hi) throw new Error('ocr_failed');
  const seen = new Set<string>();
  const lines: RecognizedLine[] = [];
  for (const l of [...(base?.lines ?? []), ...(hi?.lines ?? [])]) {
    const key = `${Math.round(l.top / 8)}:${l.text.replace(/\s+/g, '')}`;
    if (seen.has(key)) continue;
    // keep Devanagari lines only if they add script the Latin model cannot read
    if (base && hi?.lines.includes(l) && !/[ऀ-ॿ]/.test(l.text)) continue;
    seen.add(key);
    lines.push(l);
  }
  lines.sort((a, b) => a.top - b.top || a.left - b.left);
  return { text: lines.map((l) => l.text).join('\n'), lines, width: (base ?? hi)!.width, height: (base ?? hi)!.height };
}
