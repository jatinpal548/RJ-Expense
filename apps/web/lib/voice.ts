'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Speech-to-text via the browser Web Speech API (Chrome/Android: Google speech service; on recent Android it can
 * run on-device when the language pack is installed). One shared engine for field dictation and voice expenses:
 * - only ONE microphone session at a time (starting a new one aborts the previous),
 * - sessions stop when the owning component unmounts (leaving a screen),
 * - no audio is stored, nothing is submitted automatically.
 * Recognition language is a separate setting from the display language (default: Hindi + Hinglish).
 */
export type VoiceState = 'idle' | 'listening' | 'done' | 'error';
export type VoiceError = 'permission' | 'no_speech' | 'unavailable' | 'network' | 'language' | 'blocked' | 'other';
export type SpeechLang = 'hi-IN' | 'en-IN';

interface RecResult { isFinal: boolean; 0: { transcript: string } }
interface RecEvent { resultIndex: number; results: ArrayLike<RecResult> }
interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  start(): void; stop(): void; abort(): void;
  onstart: (() => void) | null; onend: (() => void) | null;
  onresult: ((e: RecEvent) => void) | null; onerror: ((e: { error: string }) => void) | null;
}
type RecCtor = new () => Recognition;

export function speechRecognitionCtor(): RecCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Brave ships the API but no speech service: every session fails with a "network" error. */
export const isBlockingBrowser = () => typeof navigator !== 'undefined' && !!(navigator as unknown as { brave?: unknown }).brave;

const LANG_KEY = 'rjps-stt-lang';
export const getSpeechLang = (): SpeechLang => (typeof localStorage !== 'undefined' && localStorage.getItem(LANG_KEY) === 'en-IN' ? 'en-IN' : 'hi-IN');
export const setSpeechLang = (l: SpeechLang) => localStorage.setItem(LANG_KEY, l);

/* ------------------------------------------------------------------ single global session */
let active: { rec: Recognition; cancel: () => void } | null = null;

interface Handlers { onStart(): void; onPartial(text: string): void; onFinal(text: string): void; onError(e: VoiceError): void; onEnd(gotFinal: boolean, cancelled?: boolean): void }

function startSession(h: Handlers): { stop(): void; abort(): void } | null {
  const Ctor = speechRecognitionCtor();
  if (!Ctor) { h.onError('unavailable'); h.onEnd(false); return null; }
  if (isBlockingBrowser()) { h.onError('blocked'); h.onEnd(false); return null; }
  active?.cancel(); // never two microphones at once
  const rec = new Ctor();
  rec.lang = getSpeechLang();
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let got = false;
  let cancelled = false;
  let finalText = '';
  rec.onstart = () => h.onStart();
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i]!;
      if (r.isFinal) finalText = `${finalText} ${r[0].transcript}`.trim();
      else interim += r[0].transcript;
    }
    if (interim) h.onPartial(`${finalText} ${interim}`.trim());
    else if (finalText) { got = true; h.onFinal(finalText); }
  };
  rec.onerror = (e) => {
    if (e.error === 'aborted' || cancelled) return;
    const map: Record<string, VoiceError> = { 'not-allowed': 'permission', 'service-not-allowed': 'permission', 'audio-capture': 'permission', 'no-speech': 'no_speech', network: 'network', 'language-not-supported': 'language' };
    h.onError(map[e.error] ?? 'other');
  };
  rec.onend = () => {
    if (active?.rec === rec) active = null;
    if (!cancelled) h.onEnd(got);
  };
  const session = { rec, cancel: () => { cancelled = true; try { rec.abort(); } catch { /* not running */ } h.onEnd(false, true); } };
  active = session;
  try { rec.start(); } catch { active = null; h.onError('other'); h.onEnd(false); return null; }
  return { stop: () => rec.stop(), abort: () => session.cancel() };
}

/* ------------------------------------------------------------------ dedicated voice-expense hook */
export function useVoiceInput(onFinal?: (text: string) => void) {
  const [state, setState] = useState<VoiceState>('idle');
  const [partial, setPartial] = useState('');
  const [error, setError] = useState<VoiceError | null>(null);
  const [supported, setSupported] = useState(true);
  const session = useRef<{ stop(): void; abort(): void } | null>(null);
  const cb = useRef(onFinal);
  useEffect(() => { cb.current = onFinal; });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- browser capability, known only after hydration
  useEffect(() => { setSupported(!!speechRecognitionCtor()); }, []);

  const start = useCallback(() => {
    setError(null); setPartial('');
    let finalText = '';
    session.current = startSession({
      onStart: () => setState('listening'),
      onPartial: setPartial,
      onFinal: (t) => { finalText = t; setPartial(t); },
      onError: (e) => setError(e),
      onEnd: (got, cancelled) => {
        session.current = null;
        if (cancelled) { setState('idle'); setPartial(''); return; }
        if (got && finalText) { setState('done'); setPartial(''); cb.current?.(finalText); }
        else { setState((s) => (s === 'listening' ? 'error' : s === 'idle' ? 'idle' : 'error')); setError((x) => x ?? 'no_speech'); }
      },
    });
  }, []);
  const stop = useCallback(() => session.current?.stop(), []);
  const cancel = useCallback(() => { session.current?.abort(); session.current = null; setState('idle'); setPartial(''); setError(null); }, []);
  useEffect(() => () => { session.current?.abort(); }, []);
  return { state, partial, error, start, stop, cancel, supported };
}

/* ------------------------------------------------------------------ field dictation hook */
export function useDictation(apply: (text: string, final: boolean) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<VoiceError | null>(null);
  const session = useRef<{ stop(): void; abort(): void } | null>(null);
  const cb = useRef(apply);
  useEffect(() => { cb.current = apply; });

  const toggle = useCallback(() => {
    if (session.current) { session.current.stop(); return; }
    setError(null);
    session.current = startSession({
      onStart: () => setListening(true),
      onPartial: (t) => cb.current(t, false),
      onFinal: (t) => cb.current(t, true),
      onError: (e) => setError(e),
      onEnd: (got, cancelled) => { session.current = null; setListening(false); if (!got && !cancelled) setError((x) => x ?? 'no_speech'); },
    });
  }, []);
  useEffect(() => () => { session.current?.abort(); }, []);
  return { listening, error, toggle, clearError: () => setError(null) };
}
