'use client';
import { presetRange, type RangePreset } from '@rjps/shared';
import { clsx } from 'clsx';
import type { LucideIcon } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { inr } from '@/lib/format';
import { Chip } from './ui';
import { rich } from '@/lib/rich';

export const RANGES: RangePreset[] = ['today', 'week', 'month', 'last_month', 'all'];
export const rangeOf = (p: RangePreset) => presetRange(p);

export function RangeChips({ value, onChange, dark }: { value: RangePreset; onChange: (r: RangePreset) => void; dark?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
      {RANGES.map((r) => <Chip key={r} dark={dark} label={t(`ranges.${r}`)} selected={value === r} onClick={() => onChange(r)} />)}
    </div>
  );
}

export function Figure({ label, amount, hero, tone, sub, big }: { label: string; amount: number; hero?: boolean; tone?: 'warning' | 'success'; sub?: string; big?: boolean }) {
  const color = tone === 'warning' ? (hero ? 'text-[#f5c26b]' : 'text-warn') : tone === 'success' ? (hero ? 'text-[#7fd8a4]' : 'text-ok') : hero ? 'text-hero-ink' : 'text-ink';
  return (
    <div className="min-w-[140px] flex-1">
      <p className={clsx('text-sm leading-snug', hero ? 'text-hero-muted' : 'text-muted')}>{rich(label)}</p>
      <p className={clsx('num font-bold tracking-tight', big ? 'text-[34px] leading-tight' : 'text-2xl leading-snug', color)}>{inr(amount)}</p>
      {sub ? <p className={clsx('text-xs', hero ? 'text-hero-muted' : 'text-muted')}>{sub}</p> : null}
    </div>
  );
}

/** Proportional breakdown with plain bars — no chart library. */
export function Breakdown({ items, empty }: { items: { key: string; label: string; amount: number; icon?: LucideIcon }[]; empty: string }) {
  const max = Math.max(1, ...items.map((i) => Math.abs(i.amount)));
  if (!items.length) return <p className="py-2 text-muted">{empty}</p>;
  return (
    <ul className="flex flex-col gap-3.5">
      {items.map((i) => (
        <li key={i.key} className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 text-[15px]">
            {i.icon ? <i.icon className="size-[18px] text-ink-2" aria-hidden /> : null}
            <span className="min-w-0 flex-1 truncate font-medium">{rich(i.label)}</span>
            <span className="num font-semibold">{inr(i.amount)}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(2, (Math.abs(i.amount) / max) * 100)}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}
