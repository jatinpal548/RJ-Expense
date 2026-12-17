'use client';
import { useRef } from 'react';
import { clsx } from 'clsx';
import { Mic, Square } from 'lucide-react';
import { parseExpenseSpeech, paiseToInput } from '@rjps/shared';
import { useI18n } from '@/lib/i18n';
import { useDictation, type VoiceError } from '@/lib/voice';

const ERROR_KEY: Record<VoiceError, string> = {
  permission: 'voice.permissionDenied', no_speech: 'voice.noSpeech', unavailable: 'voice.unavailable',
  network: 'voice.serviceUnreachable', language: 'voice.unavailable', blocked: 'voice.browserBlocked', other: 'voice.notUnderstood',
};

/** A single spoken amount ("Five hundred rupees for petrol", "ढाई सौ") → "500" / "250"; null if unclear. */
export function amountFromSpeech(text: string): string | null {
  const r = parseExpenseSpeech(text);
  if (r.issues.includes('ambiguous_amount') || r.issues.includes('approximate_amount')) return null;
  const amounts = r.drafts.map((d) => d.amountPaise).filter((a): a is number => !!a);
  return amounts.length === 1 ? paiseToInput(amounts[0]!) : null;
}

/**
 * Speech-to-text for one field. `mode="text"` writes the transcript (appending to existing text), live while
 * speaking; `mode="amount"` converts the final transcript to a number. The user can always edit afterwards.
 * Nothing is ever submitted automatically.
 */
export function useFieldDictation(value: string, setValue: (v: string) => void, mode: 'text' | 'amount' = 'text') {
  const base = useRef('');
  const d = useDictation((text, final) => {
    if (mode === 'amount') {
      if (!final) return;
      const amt = amountFromSpeech(text);
      if (amt) setValue(amt);
      return;
    }
    setValue(base.current ? `${base.current} ${text}` : text);
  });
  const toggle = () => { if (!d.listening) base.current = value.trim(); d.toggle(); };
  return { ...d, toggle };
}

export function MicButton({ listening, onClick, className }: { listening: boolean; onClick: () => void; className?: string }) {
  const { t } = useI18n();
  return (
    <button type="button" onClick={onClick} aria-pressed={listening} aria-label={listening ? t('voice.stop') : t('voice.tapToStart')}
      className={clsx(className?.includes('absolute') ? '' : 'relative', 'flex size-11 shrink-0 items-center justify-center rounded-full transition-colors', listening ? 'text-white' : 'text-accent hover:bg-accent-soft', className)}>
      {listening ? <span className="halo absolute inset-1 rounded-full bg-danger" aria-hidden /> : null}
      <span className={clsx('relative flex size-9 items-center justify-center rounded-full', listening && 'bg-danger')}>
        {listening ? <Square className="size-4 fill-current" aria-hidden /> : <Mic className="size-5" aria-hidden />}
      </span>
    </button>
  );
}

/** Status line under a dictation field: "listening…" or a friendly error. */
export function DictationHint({ listening, error }: { listening: boolean; error: VoiceError | null }) {
  const { t } = useI18n();
  if (listening) return <p aria-live="polite" className="text-sm font-medium text-danger">{t('voice.listening')}</p>;
  if (error) return <p role="status" className="text-sm text-warn">{t(ERROR_KEY[error])}</p>;
  return null;
}
