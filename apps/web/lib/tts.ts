'use client';
import type { Lang } from '@rjps/translations';
import { speakable } from './rich';

/** Browser speech synthesis. Uses an installed Hindi voice when available (Android: Google TTS). */
function voices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    const v = speechSynthesis.getVoices();
    if (v.length) return resolve(v);
    const done = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 1200);
  });
}

export const ttsSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

export async function hindiVoiceAvailable(): Promise<boolean> {
  if (!ttsSupported()) return false;
  return (await voices()).some((v) => v.lang.toLowerCase().startsWith('hi'));
}

export async function speak(text: string, lang: Lang, onDone?: () => void) {
  if (!ttsSupported()) { onDone?.(); return; }
  speechSynthesis.cancel();
  // Hinglish labels carry a Devanagari transliteration: speak that part only, once
  const u = new SpeechSynthesisUtterance(lang === 'hi' ? speakable(text) : text);
  const want = lang === 'hi' ? 'hi' : 'en';
  const all = await voices();
  u.voice = all.find((v) => v.lang.toLowerCase() === (want === 'hi' ? 'hi-in' : 'en-in')) ?? all.find((v) => v.lang.toLowerCase().startsWith(want)) ?? null;
  u.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
  u.rate = lang === 'hi' ? 0.92 : 0.95;
  let finished = false;
  const end = () => { if (!finished) { finished = true; onDone?.(); } };
  u.onend = end;
  u.onerror = end;
  // some engines (Android Chrome, headless) never fire onend: continue after a generous estimate
  setTimeout(end, Math.min(15_000, 1_500 + text.length * 90));
  speechSynthesis.speak(u);
}

export const stopSpeaking = () => { if (ttsSupported()) speechSynthesis.cancel(); };
