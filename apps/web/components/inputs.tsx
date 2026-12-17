'use client';
import { useRef, useState } from 'react';
import { clsx } from 'clsx';
import { Calendar, Camera, ChevronDown, FileText, Image as ImageIcon, Loader2, RotateCw, X, type LucideIcon } from 'lucide-react';
import { addDays, todayIST } from '@rjps/shared';
import { useI18n } from '@/lib/i18n';
import { dateLabel } from '@/lib/format';
import { prepareProof, ProofError, type LocalProof } from '@/lib/files';
import { Chip, Label } from './ui';
import { devanagari, rich, roman } from '@/lib/rich';
import { PickerSheet, type PickOption } from './sheet';
import { categoryIconFor } from './icons';

/* ------------------------------------------------------------------ IST business date */
export function DateField({ value, onChange, label }: { value: string; onChange: (d: string) => void; label: string }) {
  const { t } = useI18n();
  const today = todayIST();
  const yesterday = addDays(today, -1);
  const ref = useRef<HTMLInputElement>(null);
  const custom = value !== today && value !== yesterday;
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      <div className="flex flex-wrap gap-2">
        <Chip label={t('common.today')} selected={value === today} onClick={() => onChange(today)} />
        <Chip label={t('common.yesterday')} selected={value === yesterday} onClick={() => onChange(yesterday)} />
        <Chip label={custom ? dateLabel(value, true) : t('common.date')} icon={Calendar} selected={custom} onClick={() => ref.current?.showPicker?.() ?? ref.current?.click()} />
        <input ref={ref} type="date" aria-label={t('common.date')} max={today} min="2020-01-01" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} className="sr-only" tabIndex={-1} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ select opening a sheet */
export function SelectField({ label, value, options, onChange, placeholder, error }: { label: string; value: string | null; options: PickOption[]; onChange: (v: string) => void; placeholder: string; error?: string | null }) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.value === value);
  const Icon = cur?.icon;
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      <button type="button" aria-haspopup="listbox" aria-label={`${label}: ${cur?.label ?? placeholder}`} onClick={() => setOpen(true)}
        className={clsx('flex min-h-12 items-center gap-2 rounded-xl border bg-surface px-3.5 text-left hover:bg-sunken', error ? 'border-danger' : 'border-line-strong')}>
        {Icon ? <Icon className="size-5 text-ink-2" aria-hidden /> : null}
        <span className={clsx('min-w-0 flex-1 truncate', !cur && 'text-faint')}>{rich(cur?.label ?? placeholder)}</span>
        <ChevronDown className="size-5 text-muted" aria-hidden />
      </button>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <PickerSheet open={open} title={label} options={options} value={value} onPick={onChange} onClose={() => setOpen(false)} />
    </div>
  );
}

/* ------------------------------------------------------------------ category icon grid */
export function CategoryGrid({ options, value, onChange, large }: { options: { id: string; label: string }[]; value: string | null; onChange: (id: string) => void; large?: boolean }) {
  return (
    <div role="radiogroup" className="grid grid-cols-3 gap-2">
      {options.map((c) => {
        const on = c.id === value;
        const Icon = categoryIconFor(c.id);
        return (
          <button key={c.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(c.id)}
            className={clsx('flex flex-col items-center justify-center gap-1.5 rounded-xl border p-2 text-center transition-[transform,background-color] active:scale-[0.97]',
              large ? 'min-h-24' : 'min-h-20', on ? 'border-2 border-accent bg-accent-soft' : 'border-line bg-surface hover:bg-sunken')}>
            <Icon className={clsx(large ? 'size-7' : 'size-6', on ? 'text-accent' : 'text-ink-2')} aria-hidden />
            <span className="text-sm leading-tight font-medium">{roman(c.label)}</span>
            {devanagari(c.label) ? <span className="hi-sub -mt-1 text-xs leading-tight">{devanagari(c.label)}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ proofs: camera / gallery / PDF */
export interface ProofSlot { key: string; state: 'processing' | 'ready' | 'error'; proof?: LocalProof; error?: string; file?: Blob; preview?: string }

export function useProofs() {
  const [slots, setSlots] = useState<ProofSlot[]>([]);
  const process = async (key: string, file: Blob) => {
    setSlots((s) => s.map((x) => (x.key === key ? { ...x, state: 'processing', error: undefined } : x)));
    try {
      const proof = await prepareProof(file);
      const preview = proof.mime.startsWith('image/') ? URL.createObjectURL(proof.blob) : undefined;
      setSlots((s) => s.map((x) => (x.key === key ? { ...x, state: 'ready', proof, preview } : x)));
    } catch (e) {
      setSlots((s) => s.map((x) => (x.key === key ? { ...x, state: 'error', error: e instanceof ProofError ? e.message : 'errors.upload_failed' } : x)));
    }
  };
  const add = (file: Blob) => {
    const key = crypto.randomUUID();
    setSlots((s) => [...s, { key, state: 'processing', file }]);
    void process(key, file);
  };
  const remove = (key: string) => setSlots((s) => {
    const hit = s.find((x) => x.key === key);
    if (hit?.preview) URL.revokeObjectURL(hit.preview);
    return s.filter((x) => x.key !== key);
  });
  const retry = (key: string) => { const hit = slots.find((x) => x.key === key); if (hit?.file) void process(key, hit.file); };
  return { slots, add, remove, retry, ready: slots.filter((x) => x.state === 'ready' && x.proof).map((x) => x.proof!), busy: slots.some((x) => x.state === 'processing') };
}

function FileButton({ icon: Icon, label, accept, capture, onFile }: { icon: LucideIcon; label: string; accept: string; capture?: boolean; onFile: (f: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <Chip label={label} icon={Icon} onClick={() => ref.current?.click()} />
      <input ref={ref} type="file" accept={accept} capture={capture ? 'environment' : undefined} className="hidden" aria-hidden tabIndex={-1}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
    </>
  );
}

export function ProofPicker({ proofs, max = 5, allowPdf = true }: { proofs: ReturnType<typeof useProofs>; max?: number; allowPdf?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-2">
      {proofs.slots.length ? (
        <div className="flex flex-wrap gap-2">
          {proofs.slots.map((s) => (
            <div key={s.key} className="relative flex size-24 items-center justify-center overflow-hidden rounded-xl border border-line bg-sunken">
              {s.state === 'processing' ? <Loader2 className="size-6 animate-spin text-accent" aria-label={t('common.loading')} /> :
                s.state === 'error' ? (
                  <button type="button" onClick={() => proofs.retry(s.key)} className="flex flex-col items-center gap-1 p-1 text-center text-xs text-danger">
                    <RotateCw className="size-5" aria-hidden />{t(s.error ?? 'errors.upload_failed')}
                  </button>
                ) : s.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element -- local blob preview
                  <img src={s.preview} alt={t('records.proofs')} className="size-full object-cover" />
                ) : <span className="flex flex-col items-center text-xs font-semibold text-danger"><FileText className="size-8" aria-hidden />PDF</span>}
              <button type="button" aria-label={t('common.remove')} onClick={() => proofs.remove(s.key)} className="absolute top-1 right-1 flex size-8 items-center justify-center rounded-full bg-ink/75 text-white">
                <X className="size-4" aria-hidden />
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {proofs.slots.length < max ? (
        <div className="flex flex-wrap gap-2">
          <FileButton icon={Camera} label={t('expense.camera')} accept="image/*" capture onFile={proofs.add} />
          <FileButton icon={ImageIcon} label={t('expense.gallery')} accept="image/jpeg,image/png,image/webp" onFile={proofs.add} />
          {allowPdf ? <FileButton icon={FileText} label={t('expense.pdf')} accept="application/pdf" onFile={proofs.add} /> : null}
        </div>
      ) : null}
    </div>
  );
}

export const categoryOptionIcon = categoryIconFor;
