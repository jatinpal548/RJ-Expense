'use client';
import Link from 'next/link';
import { clsx } from 'clsx';
import { CheckCircle2, Clock, Paperclip, Undo2, XCircle } from 'lucide-react';
import type { RecordRow } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { dateLabel, inr, kindLabel, recordCategory } from '@/lib/format';
import { Badge } from './ui';
import { GlyphIcon } from './icons';
import { rich } from '@/lib/rich';

export function StatusBadge({ r }: { r: Pick<RecordRow, 'status' | 'is_reversed'> }) {
  const { t } = useI18n();
  if (r.is_reversed) return <Badge label={t('statuses.reversed')} icon={Undo2} />;
  if (r.status === 'pending') return <Badge label={t('statuses.pending')} tone="warning" icon={Clock} />;
  if (r.status === 'rejected') return <Badge label={t('statuses.rejected')} tone="danger" icon={XCircle} />;
  if (r.status === 'approved') return <Badge label={t('statuses.approved')} tone="success" icon={CheckCircle2} />;
  return <Badge label={t(`statuses.${r.status}`)} />;
}

export function RecordListItem({ r, href, showWorker = true }: { r: RecordRow; href: string; showWorker?: boolean }) {
  useI18n();
  const isExpense = r.kind === 'worker_expense' || r.kind === 'owner_expense';
  const title = isExpense ? recordCategory(r) : kindLabel(r.kind);
  const meta = [showWorker ? r.worker_name : null, r.site_name, dateLabel(r.business_date)].filter(Boolean).join(' · ');
  const struck = r.is_reversed || r.status === 'rejected' || r.status === 'superseded';
  return (
    <Link href={href} className="flex min-h-[72px] items-center gap-3 px-4 py-3 hover:bg-sunken/60" aria-label={`${kindLabel(r.kind)}, ${title}, ${inr(r.amount_paise)}, ${meta}`}>
      <span className={clsx('flex size-10 shrink-0 items-center justify-center rounded-xl', r.kind === 'advance' ? 'bg-accent-soft text-accent' : r.kind === 'advance_return' ? 'bg-ok-soft text-ok' : 'bg-sunken text-ink-2')}>
        <GlyphIcon className="size-5" category={isExpense ? r.category_id : undefined} kind={isExpense ? undefined : r.kind} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-semibold">{rich(title)}</span>
        <span className="truncate text-sm text-muted">{meta}</span>
        {r.status !== 'posted' || r.is_reversed ? <StatusBadge r={r} /> : isExpense ? null : <span className="text-xs text-faint">{kindLabel(r.kind)}</span>}
      </span>
      <span className="flex flex-col items-end gap-1">
        <span className={clsx('num font-semibold', struck ? 'text-faint line-through' : r.kind === 'advance_return' ? 'text-ok' : '')}>{r.kind === 'advance_return' ? '+' : ''}{inr(r.amount_paise)}</span>
        {r.attachment_count > 0 ? <Paperclip className="size-3.5 text-faint" aria-label="proof" /> : null}
      </span>
    </Link>
  );
}
