'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Lang } from '@rjps/translations';

/**
 * Web Speech API speech-to-text (Chrome on Android/desktop: `webkitSpeechRecognition`).
 * Chrome sends audio to Google's speech service, so it needs internet; the app says so on screen.
 * Recognition runs only between start() and the end event — no always-on microphone, no audio stored.
 */
export type VoiceState = 'idle' | 'listening' | 'done' | 'error';
export type VoiceError = 'permission' | 'no_speech' | 'unavailable' | 'network' | 'language' | 'other';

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

export function useVoiceInput(lang: Lang, onFinal?: (text: string) => void) {
  const [state, setState] = useState<VoiceState>('idle');
  const [partial, setPartial] = useState('');
  const [error, setError] = useState<VoiceError | null>(null);
  const rec = useRef<Recognition | null>(null);
  const got = useRef(false);
  const cancelled = useRef(false);
  const finalCb = useRef(onFinal);
  const [supported, setSupported] = useState(true);
  useEffect(() => { finalCb.current = onFinal; });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- browser capability, known only after hydration
  useEffect(() => { setSupported(!!speechRecognitionCtor()); }, []);

  const start = useCallback(() => {
    const Ctor = speechRecognitionCtor();
    setError(null); setPartial('');
    if (!Ctor) { setError('unavailable'); setState('error'); return; }
    const r = new Ctor();
    r.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    got.current = false; cancelled.current = false;
    r.onstart = () => setState('listening');
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]!;
        if (res.isFinal) {
          const text = res[0].transcript.trim();
          if (text) { got.current = true; setPartial(''); finalCb.current?.(text); }
        } else interim += res[0].transcript;
      }
      if (interim) setPartial(interim);
    };
    r.onerror = (e) => {
      if (e.error === 'aborted') return;
      const map: Record<string, VoiceError> = { 'not-allowed': 'permission', 'service-not-allowed': 'permission', 'no-speech': 'no_speech', network: 'network', 'language-not-supported': 'language', 'audio-capture': 'permission' };
      setError(map[e.error] ?? 'other');
    };
    r.onend = () => {
      rec.current = null;
      if (cancelled.current) { setState('idle'); return; }
      setState(got.current ? 'done' : 'error');
      if (!got.current) setError((x) => x ?? 'no_speech');
    };
    rec.current = r;
    try { r.start(); } catch { setError('other'); setState('error'); }
  }, [lang]);

  const stop = useCallback(() => rec.current?.stop(), []);
  const cancel = useCallback(() => { cancelled.current = true; rec.current?.abort(); setState('idle'); setPartial(''); setError(null); }, []);
  useEffect(() => () => { cancelled.current = true; rec.current?.abort(); }, []);
  return { state, partial, error, start, stop, cancel, supported };
}
