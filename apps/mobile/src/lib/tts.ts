import * as Speech from 'expo-speech';
import type { Lang } from '@rjps/translations';

let hindiVoice: string | null | undefined;

/** Finds an installed Hindi voice once; null means the device falls back to its default voice. */
export async function hindiVoiceAvailable(): Promise<boolean> {
  if (hindiVoice === undefined) {
    try {
      const voices = await Speech.getAvailableVoicesAsync();
      const hi = voices.find((v) => v.language?.toLowerCase().startsWith('hi'));
      hindiVoice = hi?.identifier ?? null;
    } catch {
      hindiVoice = null;
    }
  }
  return !!hindiVoice;
}

export async function speak(text: string, lang: Lang, onDone?: () => void) {
  await Speech.stop();
  if (lang === 'hi') await hindiVoiceAvailable();
  Speech.speak(text, {
    language: lang === 'hi' ? 'hi-IN' : 'en-IN',
    voice: lang === 'hi' ? hindiVoice ?? undefined : undefined,
    rate: lang === 'hi' ? 0.92 : 0.95,
    onDone,
    onStopped: onDone,
    onError: () => onDone?.(),
  });
}

export const stopSpeaking = () => Speech.stop();
