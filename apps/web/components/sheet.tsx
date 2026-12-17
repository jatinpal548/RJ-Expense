'use client';
import { useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { Check, type LucideIcon } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { Button, inputCls } from './ui';
import { DictationHint, MicButton, useFieldDictation } from './dictation';
import { rich } from '@/lib/rich';

/** Bottom sheet built on <dialog>: focus trap, Esc/back to close, backdrop tap to close. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }} aria-label={title}
      className="m-0 mt-auto max-h-[88dvh] w-full max-w-none rounded-t-2xl bg-bg p-0 text-ink backdrop:bg-[rgb(14_26_43/0.45)] md:m-auto md:max-w-lg md:rounded-2xl">
      {open ? (
        <div className="sheet-in flex max-h-[88dvh] flex-col pb-[max(env(safe-area-inset-bottom),12px)]">
          <div className="mx-auto mt-2 mb-3 h-1 w-10 rounded-full bg-line-strong md:hidden" aria-hidden />
          <h2 className="px-5 pb-2 text-lg font-semibold">{rich(title)}</h2>
          <div className="min-h-0 overflow-y-auto">{children}</div>
        </div>
      ) : null}
    </dialog>
  );
}

export interface PickOption { value: string; label: string; sub?: string; icon?: LucideIcon }

export function PickerSheet({ open, title, options, value, onPick, onClose }: { open: boolean; title: string; options: PickOption[]; value?: string | null; onPick: (v: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const qd = useFieldDictation(q, setQ);
  const close = () => { setQ(''); onClose(); };
  const list = q ? options.filter((o) => `${o.label} ${o.sub ?? ''}`.toLowerCase().includes(q.toLowerCase())) : options;
  return (
    <Sheet open={open} onClose={close} title={title}>
      {options.length > 8 ? (
        <div className="px-5 pb-2">
          <div className="relative"><input aria-label={t('common.search')} placeholder={t('common.search')} value={q} onChange={(e) => setQ(e.target.value)} className={clsx(inputCls, 'pr-12')} />
            <MicButton listening={qd.listening} onClick={qd.toggle} className="absolute top-0.5 right-0.5" /></div>
          <DictationHint listening={qd.listening} error={qd.error} />
        </div>
      ) : null}
      <ul role="listbox" aria-label={title}>
        {list.map((o) => {
          const on = o.value === value;
          const Icon = o.icon;
          return (
            <li key={o.value}>
              <button type="button" role="option" aria-selected={on} onClick={() => { onPick(o.value); close(); }}
                className="flex min-h-14 w-full items-center gap-3 border-b border-line px-5 py-2 text-left hover:bg-sunken">
                {Icon ? <Icon className="size-5 text-ink-2" aria-hidden /> : null}
                <span className="min-w-0 flex-1"><span className="block font-semibold">{rich(o.label)}</span>{o.sub ? <span className="block text-sm text-muted">{o.sub}</span> : null}</span>
                {on ? <Check className="size-5 text-accent" aria-hidden /> : null}
              </button>
            </li>
          );
        })}
        {!list.length ? <li className="px-5 py-6 text-muted">{t('common.nothingHere')}</li> : null}
      </ul>
    </Sheet>
  );
}

export function PromptSheet({ open, title, label, hint, confirmLabel, danger = true, busy, message, onConfirm, onClose }: {
  open: boolean; title: string; label: string; hint?: string; confirmLabel: string; danger?: boolean; busy?: boolean; message?: string;
  onConfirm: (text: string) => void; onClose: () => void;
}) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const td = useFieldDictation(text, setText);
  const close = () => { setText(''); onClose(); };
  return (
    <Sheet open={open} onClose={close} title={title}>
      <div className="flex flex-col gap-3 px-5 pb-2">
        {message ? <p className="text-ink-2">{message}</p> : null}
        <label className="text-sm font-medium text-ink-2" htmlFor="prompt-text">{label}</label>
        <div className="relative">
          <textarea id="prompt-text" autoFocus maxLength={300} value={text} onChange={(e) => setText(e.target.value)} className={clsx(inputCls, 'min-h-24 py-2.5 pr-12')} />
          <MicButton listening={td.listening} onClick={td.toggle} className="absolute top-0.5 right-0.5" />
        </div>
        <DictationHint listening={td.listening} error={td.error} />
        {hint ? <p className="text-sm text-muted">{hint}</p> : null}
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={close}>{t('common.cancel')}</Button>
          <Button variant={danger ? 'danger' : 'primary'} className="flex-1" loading={busy} disabled={text.trim().length < 2} onClick={() => { const v = text.trim(); setText(''); onConfirm(v); }}>{confirmLabel}</Button>
        </div>
      </div>
    </Sheet>
  );
}

export function ActionSheet({ open, title, actions, onClose }: { open: boolean; title: string; actions: { label: string; icon: LucideIcon; onClick: () => void }[]; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {actions.map((a) => (
        <button key={a.label} type="button" onClick={() => { onClose(); a.onClick(); }} className="flex min-h-14 w-full items-center gap-3 border-b border-line px-5 text-left font-semibold hover:bg-sunken">
          <a.icon className="size-5 text-ink-2" aria-hidden /><span>{rich(a.label)}</span>
        </button>
      ))}
    </Sheet>
  );
}

/** Promise-based confirm dialog (replaces window.confirm, which is blocked in some standalone PWAs). */
export function ConfirmSheet({ open, title, message, confirmLabel, danger, onConfirm, onClose }: { open: boolean; title: string; message?: string; confirmLabel: string; danger?: boolean; onConfirm: () => void; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-4 px-5 pb-2">
        {message ? <p className="whitespace-pre-line text-ink-2">{message}</p> : null}
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant={danger ? 'danger' : 'primary'} className="flex-1" onClick={() => { onClose(); onConfirm(); }}>{confirmLabel}</Button>
        </div>
      </div>
    </Sheet>
  );
}
