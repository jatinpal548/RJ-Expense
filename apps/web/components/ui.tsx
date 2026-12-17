'use client';
import { clsx } from 'clsx';
import { forwardRef, useId } from 'react';
import { rich, roman } from '@/lib/rich';
import { DictationHint, MicButton, useFieldDictation } from './dictation';
import { Check, AlertTriangle, CircleCheck, OctagonAlert, Info, Loader2, type LucideIcon } from 'lucide-react';

/* ------------------------------------------------------------------ Button */
type Variant = 'primary' | 'dark' | 'secondary' | 'ghost' | 'danger' | 'success';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-accent text-white hover:bg-accent-hover',
  dark: 'bg-ink text-hero-ink hover:bg-ink-2',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-sunken',
  ghost: 'bg-transparent text-accent hover:bg-accent-soft',
  danger: 'bg-surface text-danger border border-danger hover:bg-danger-soft',
  success: 'bg-ok text-white hover:brightness-95',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  icon?: LucideIcon;
  large?: boolean;
  loading?: boolean;
  full?: boolean;
}

export function Button({ variant = 'primary', icon: Icon, large, loading, full, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-xl px-4 font-semibold transition-[transform,background-color] duration-150 active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100',
        large ? 'min-h-14 text-[17px]' : 'min-h-12 text-[15px]',
        full && 'w-full',
        VARIANT[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-5 animate-spin" aria-hidden /> : Icon ? <Icon className={large ? 'size-6' : 'size-5'} aria-hidden /> : null}
      <span className="leading-tight">{rich(children)}</span>
    </button>
  );
}

export function IconButton({ icon: Icon, label, onClick, className, disabled }: { icon: LucideIcon; label: string; onClick?: () => void; className?: string; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
      className={clsx('inline-flex size-12 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-sunken active:scale-95 disabled:opacity-40', className)}>
      <Icon className="size-[22px]" aria-hidden />
    </button>
  );
}

/* ------------------------------------------------------------------ Fields */
export const Label = ({ children, hint, htmlFor }: { children: React.ReactNode; hint?: string; htmlFor?: string }) => (
  <div className="flex items-baseline justify-between gap-2">
    <label htmlFor={htmlFor} className="text-sm font-medium text-ink-2">{rich(children)}</label>
    {hint ? <span className="text-xs text-faint">{hint}</span> : null}
  </div>
);

export const inputCls = 'min-h-12 w-full rounded-xl border border-line-strong bg-surface px-3.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none';

export const Field = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string | null; hint?: string; optional?: string; noMic?: boolean }>(
  function Field({ label, error, hint, optional, id, className, noMic, ...rest }, ref) {
    const auto = useId();
    const fid = id ?? auto;
    // speech-to-text on ordinary text fields; never on passwords or credential fields (noMic)
    const mic = !noMic && rest.type !== 'password' && !rest.readOnly && !rest.disabled;
    const setValue = (v: string) => rest.onChange?.({ target: { value: v }, currentTarget: { value: v } } as unknown as React.ChangeEvent<HTMLInputElement>);
    const dict = useFieldDictation(String(rest.value ?? ''), setValue);
    return (
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={fid} hint={optional}>{label}</Label>
        <div className="relative">
          <input ref={ref} id={fid} aria-invalid={!!error || undefined} className={clsx(inputCls, error && 'border-danger', mic && 'pr-12', className)} {...rest} />
          {mic ? <MicButton listening={dict.listening} onClick={dict.toggle} className="absolute top-0.5 right-0.5" /> : null}
        </div>
        {mic ? <DictationHint listening={dict.listening} error={dict.error} /> : null}
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : hint ? <p className="text-sm text-muted">{hint}</p> : null}
      </div>
    );
  },
);

export function TextArea({ label, optional, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; optional?: string }) {
  const fid = useId();
  const setValue = (v: string) => rest.onChange?.({ target: { value: v }, currentTarget: { value: v } } as unknown as React.ChangeEvent<HTMLTextAreaElement>);
  const dict = useFieldDictation(String(rest.value ?? ''), setValue);
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={fid} hint={optional}>{label}</Label>
      <div className="relative">
        <textarea id={fid} className={clsx(inputCls, 'min-h-20 py-2.5 pr-12')} {...rest} />
        <MicButton listening={dict.listening} onClick={dict.toggle} className="absolute top-0.5 right-0.5" />
      </div>
      <DictationHint listening={dict.listening} error={dict.error} />
    </div>
  );
}

export function AmountField({ label, value, onChange, error, autoFocus }: { label: string; value: string; onChange: (v: string) => void; error?: string | null; autoFocus?: boolean }) {
  const aid = useId();
  // spoken amounts: "Five hundred rupees", "ढाई सौ", "do hazaar" → number (never guessed when unclear)
  const dict = useFieldDictation(value, onChange, 'amount');
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={aid}>{label}</Label>
      <div className={clsx('flex min-h-[76px] items-center gap-2 rounded-xl border bg-surface px-4 focus-within:border-accent', error ? 'border-danger' : 'border-line-strong')}>
        <span className="text-3xl text-muted" aria-hidden>₹</span>
        <input
          id={aid} inputMode="decimal" autoComplete="off" placeholder="0" maxLength={12} autoFocus={autoFocus}
          value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'))}
          className="num w-full min-w-0 bg-transparent py-2 text-[34px] font-bold text-ink placeholder:text-line-strong focus:outline-none"
        />
        <MicButton listening={dict.listening} onClick={dict.toggle} />
      </div>
      <DictationHint listening={dict.listening} error={dict.error} />
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ choice controls */
export function Segmented<V extends string>({ options, value, onChange, large, label }: { options: { value: V; label: string; icon?: LucideIcon }[]; value: V | null; onChange: (v: V) => void; large?: boolean; label?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-xl bg-sunken p-1">
      {options.map((o) => {
        const on = o.value === value;
        const Icon = o.icon;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)}
            className={clsx('flex flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 text-center text-sm font-medium transition-colors', large ? 'min-h-14' : 'min-h-11',
              on ? 'bg-surface text-ink shadow-[0_0_0_1px_var(--line-strong)]' : 'text-muted hover:text-ink')}>
            {Icon ? <Icon className={clsx('size-[18px]', on ? 'text-accent' : '')} aria-hidden /> : null}
            <span className="leading-tight">{rich(o.label)}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Chip({ label, selected, onClick, icon: Icon, dark }: { label: string; selected?: boolean; onClick: () => void; icon?: LucideIcon; dark?: boolean }) {
  return (
    <button type="button" aria-pressed={!!selected} onClick={onClick}
      className={clsx('inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium whitespace-nowrap transition-colors',
        selected ? (dark ? 'border-accent bg-accent text-white' : 'border-ink bg-ink text-hero-ink') : dark ? 'border-hero-line text-hero-ink' : 'border-line-strong bg-surface text-ink-2 hover:bg-sunken')}>
      {Icon ? <Icon className="size-4" aria-hidden /> : null}
      {roman(label)}
    </button>
  );
}

export function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} onClick={() => onChange(!checked)} className="flex min-h-12 items-center gap-3 text-left">
      <span className={clsx('flex size-6 shrink-0 items-center justify-center rounded-md border-2', checked ? 'border-accent bg-accent' : 'border-line-strong bg-surface')}>
        {checked ? <Check className="size-4 text-white" aria-hidden /> : null}
      </span>
      <span className="text-[15px]">{rich(label)}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ status + layout bits */
type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'accent';
const TONE: Record<Tone, string> = {
  neutral: 'bg-sunken text-ink-2', success: 'bg-ok-soft text-ok', warning: 'bg-warn-soft text-warn', danger: 'bg-danger-soft text-danger', accent: 'bg-accent-soft text-accent',
};

export const Badge = ({ label, tone = 'neutral', icon: Icon }: { label: string; tone?: Tone; icon?: LucideIcon }) => (
  <span className={clsx('inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold', TONE[tone])}>
    {Icon ? <Icon className="size-3.5" aria-hidden /> : null}{roman(label)}
  </span>
);

export function Notice({ tone = 'warning', text, action, icon }: { tone?: Tone; text: string; action?: React.ReactNode; icon?: LucideIcon }) {
  const Icon = icon ?? (tone === 'danger' ? OctagonAlert : tone === 'success' ? CircleCheck : tone === 'accent' || tone === 'neutral' ? Info : AlertTriangle);
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={clsx('flex flex-wrap items-center gap-2 rounded-xl px-3.5 py-3 text-sm font-medium', TONE[tone])}>
      <Icon className="size-5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{rich(text)}</span>
      {action}
    </div>
  );
}

export const SectionTitle = ({ title, action }: { title: string; action?: React.ReactNode }) => (
  <div className="flex min-h-10 items-center justify-between pt-6 pb-2">
    <h2 className="text-xs font-semibold tracking-[0.08em] text-muted">{rich(title)}</h2>
    {action}
  </div>
);

export function ListRow({ title, subtitle, left, right, onClick, href }: { title: string; subtitle?: string; left?: React.ReactNode; right?: React.ReactNode; onClick?: () => void; href?: string }) {
  const body = (
    <>
      {left}
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{rich(title)}</p>
        {subtitle ? <p className="truncate text-sm text-muted">{subtitle}</p> : null}
      </div>
      {right}
    </>
  );
  const cls = 'flex min-h-16 w-full items-center gap-3 py-3 text-left';
  if (href) return <a href={href} className={clsx(cls, 'hover:bg-sunken/60')}>{body}</a>;
  if (onClick) return <button type="button" onClick={onClick} className={clsx(cls, 'hover:bg-sunken/60')}>{body}</button>;
  return <div className={cls}>{body}</div>;
}

export const Spinner = ({ label }: { label?: string }) => (
  <div role="status" className="flex flex-col items-center justify-center gap-3 py-14 text-muted">
    <Loader2 className="size-8 animate-spin text-accent" aria-hidden />
    {label ? <span className="text-sm">{label}</span> : null}
  </div>
);

export function Empty({ icon: Icon, title, action }: { icon: LucideIcon; title: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
      <span className="flex size-16 items-center justify-center rounded-full bg-sunken"><Icon className="size-7 text-muted" aria-hidden /></span>
      <p className="max-w-xs text-muted">{rich(title)}</p>
      {action}
    </div>
  );
}

export const Panel = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <div className={clsx('rounded-2xl border border-line bg-surface p-4', className)}>{children}</div>
);

/** Indian mobile number with a fixed +91 prefix (credentials field: no microphone). */
export function MobileField({ label, value, onChange, error, hint, autoFocus, autoComplete = 'tel-national' }: { label: string; value: string; onChange: (v: string) => void; error?: string | null; hint?: string; autoFocus?: boolean; autoComplete?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className={clsx('flex min-h-12 items-center rounded-xl border bg-surface focus-within:border-accent', error ? 'border-danger' : 'border-line-strong')}>
        <span className="num border-r border-line px-3 text-base font-semibold text-ink-2" aria-hidden>+91</span>
        <input id={id} type="tel" inputMode="numeric" autoComplete={autoComplete} maxLength={14} autoFocus={autoFocus} placeholder="98765 43210"
          value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d ]/g, ''))} aria-invalid={!!error || undefined}
          className="num min-w-0 flex-1 bg-transparent px-3 py-2 text-base tracking-wide focus:outline-none" />
      </div>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : hint ? <p className="text-sm text-muted">{hint}</p> : null}
    </div>
  );
}
