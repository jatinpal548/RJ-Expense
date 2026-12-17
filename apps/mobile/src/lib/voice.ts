import { useCallback, useEffect, useRef, useState } from 'react';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import type { Lang } from '@rjps/translations';

export type VoiceState = 'idle' | 'listening' | 'done' | 'error';
export type VoiceError = 'permission' | 'no_speech' | 'unavailable' | 'network' | 'language' | 'other';

/**
 * Wraps Android SpeechRecognizer via expo-speech-recognition.
 * No always-on mic: recognition runs only between start() and the end event. Audio is not persisted.
 */
export function useVoiceInput(lang: Lang, onFinal?: (text: string) => void) {
  const [state, setState] = useState<VoiceState>('idle');
  const [partial, setPartial] = useState('');
  const [finalText, setFinalText] = useState('');
  const [error, setError] = useState<VoiceError | null>(null);
  const gotResult = useRef(false);
  const cancelled = useRef(false);
  const finalCb = useRef(onFinal);
  useEffect(() => { finalCb.current = onFinal; });

  useSpeechRecognitionEvent('start', () => { setState('listening'); gotResult.current = false; cancelled.current = false; });
  useSpeechRecognitionEvent('result', (e) => {
    const text = e.results[0]?.transcript ?? '';
    if (e.isFinal) { gotResult.current = true; setFinalText(text); setPartial(''); if (text.trim()) finalCb.current?.(text); }
    else setPartial(text);
  });
  useSpeechRecognitionEvent('error', (e) => {
    const map: Record<string, VoiceError> = {
      'not-allowed': 'permission', 'service-not-allowed': 'unavailable', 'no-speech': 'no_speech', 'speech-timeout': 'no_speech',
      network: 'network', 'language-not-supported': 'language', aborted: 'other',
    };
    if (e.error === 'aborted') { setState('idle'); return; }
    setError(map[e.error] ?? 'other');
    setState('error');
  });
  useSpeechRecognitionEvent('end', () => {
    if (cancelled.current) { setState('idle'); return; }
    setState((s) => (s === 'error' ? s : gotResult.current ? 'done' : 'error'));
    if (!gotResult.current) setError((x) => x ?? 'no_speech');
  });

  const start = useCallback(async () => {
    setError(null); setPartial(''); setFinalText('');
    if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) { setError('unavailable'); setState('error'); return; }
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) { setError('permission'); setState('error'); return; }
    ExpoSpeechRecognitionModule.start({
      lang: lang === 'hi' ? 'hi-IN' : 'en-IN',
      interimResults: true,
      continuous: false,
      maxAlternatives: 1,
      addsPunctuation: false,
      requiresOnDeviceRecognition: false,
      // helps recognizers bias toward expense vocabulary (Hindi, English, Hinglish)
      contextualStrings: ['रुपये', 'खाना', 'होटल', 'पेट्रोल', 'डीजल', 'सामान', 'मजदूरी', 'rupaye', 'travel', 'hotel', 'petrol'],
      androidIntentOptions: { EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 1800 },
      recordingOptions: { persist: false },
    });
  }, [lang]);

  const stop = useCallback(() => ExpoSpeechRecognitionModule.stop(), []);
  const cancel = useCallback(() => { cancelled.current = true; ExpoSpeechRecognitionModule.abort(); setState('idle'); setPartial(''); setError(null); }, []);

  useEffect(() => () => { try { ExpoSpeechRecognitionModule.abort(); } catch { /* not running */ } }, []);

  return { state, partial, finalText, error, start, stop, cancel, setFinalText };
}
