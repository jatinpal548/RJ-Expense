'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, FileText, History, Image as ImageIcon, MessageSquareWarning, Pencil, Undo2, Volume2, X } from 'lucide-react';
import { formatTimestampIST, spokenAmount } from '@rjps/shared';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useRecord, useRecordExtras } from '@/lib/hooks';
import { reviewExpense, reverseRecord, signedProofUrl } from '@/lib/api';
import { errorKey } from '@/lib/errors';
import { invalidateFinance } from '@/lib/query';
import { dateLabel, inr, kindLabel, recordCategory } from '@/lib/format';
import { uuid } from '@/lib/files';
import { speak } from '@/lib/tts';
import { Page, TopBar } from './shell';
import { StatusBadge } from './records';
import { ConfirmSheet, PromptSheet } from './sheet';
import { Button, IconButton, Notice, SectionTitle, Spinner } from './ui';
import { useToast } from './toast';

const Row = ({ label, value }: { label: string; value?: string | null }) =>
  value ? (
    <div className="flex min-h-11 items-center gap-3 border-b border-line py-2">
      <span className="flex-1 text-sm text-muted">{label}</span>
      <span className="flex-[1.4] text-right">{value}</span>
    </div>
  ) : null;

const EVENT_STATUS: Record<string, string> = { submitted: 'pending', resubmitted: 'pending', approved: 'approved', rejected: 'rejected', superseded: 'superseded', posted: 'posted', reversed: 'reversed' };

export function RecordDetail({ id, owner }: { id: string; owner: boolean }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const { online } = useSession();
  const rec = useRecord(id);
  const extras = useRecordExtras(id);
  const [busy, setBusy] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<'reject' | 'reverse' | null>(null);
  const [approveOpen, setApproveOpen] = useState(false);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [reversalId] = useState(() => uuid());

  if (rec.isLoading) return <><TopBar title={t('records.detail')} /><Spinner /></>;
  const r = rec.data;
  if (!r) return <><TopBar title={t('records.detail')} /><Notice tone="danger" text={t('errors.not_found')} /></>;

  const isExpense = r.kind === 'worker_expense' || r.kind === 'owner_expense';
  const title = isExpense ? recordCategory(r) : kindLabel(r.kind);
  const canReview = owner && r.kind === 'worker_expense' && r.status === 'pending';
  const canReverse = owner && r.is_effective && !r.is_reversed && r.kind !== 'reversal';
  const canCorrect = !owner && r.kind === 'worker_expense' && (r.status === 'rejected' || r.status === 'pending') && !r.is_corrected;
  const base = owner ? '/owner' : '/worker';

  const done = (msg: string) => { invalidateFinance(); toast(msg); };
  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try { await fn(); setPrompt(null); done(ok); } catch (e) { toast(t(errorKey(e)), 'error'); } finally { setBusy(null); }
  };
  const openProof = async (a: { id: string; storage_path: string; mime: string }) => {
    try {
      const url = await signedProofUrl(a.storage_path);
      if (a.mime.startsWith('image/')) setPreviews((p) => ({ ...p, [a.id]: url }));
      else window.open(url, '_blank', 'noopener');
    } catch { toast(t('records.proofFailed'), 'error'); }
  };

  return (
    <>
      <TopBar title={t('records.detail')} right={<IconButton icon={Volume2} label={t('common.listen')} onClick={() => speak(`${title}. ${spokenAmount(r.amount_paise, lang)}. ${r.site_name}. ${r.is_reversed ? t('statuses.reversed') : t(`statuses.${r.status}`)}. ${r.review_reason ?? ''}`, lang)} />} />
      <Page footer={canReview ? (
        <>
          <Button variant="danger" icon={X} className="flex-1" disabled={!online} loading={busy === 'reject'} onClick={() => setPrompt('reject')}>{t('records.reject')}</Button>
          <Button variant="success" icon={Check} className="flex-[1.3]" disabled={!online} loading={busy === 'approve'} onClick={() => setApproveOpen(true)}>{t('records.approve')}</Button>
        </>
      ) : canCorrect ? <Button large full icon={Pencil} onClick={() => router.push(`/worker/expense?correct=${r.id}`)}>{t('records.correct')}</Button> : undefined}>
        <div className="flex flex-col items-start gap-1 py-5">
          <span className="text-sm text-muted">{kindLabel(r.kind)}</span>
          <h2 className="text-2xl font-semibold">{title}</h2>
          <p className={`num text-[36px] leading-tight font-bold ${r.is_reversed || r.status === 'rejected' ? 'text-faint line-through' : ''}`}>{inr(r.amount_paise)}</p>
          <StatusBadge r={r} />
        </div>
        <div className="flex flex-col gap-2">
          {r.status === 'rejected' && r.review_reason ? <Notice tone="danger" icon={MessageSquareWarning} text={r.review_reason} /> : null}
          {r.ocr_status && r.ocr_status !== 'success' ? <Notice text={t('records.ocrFlag')} /> : null}
          {r.supersedes ? <Notice tone="neutral" icon={History} text={t('records.correctionOf')} action={<Link className="font-semibold text-accent" href={`${base}/records/${r.supersedes}`}>{t('common.showMore')}</Link>} /> : null}
          {r.reversal_of ? <Notice tone="neutral" icon={Undo2} text={`${t('kinds.reversal')}: ${r.reversed_kind ? kindLabel(r.reversed_kind) : ''}`} action={<Link className="font-semibold text-accent" href={`/owner/records/${r.reversal_of}`}>{t('common.showMore')}</Link>} /> : null}
        </div>
        <div className="pt-3">
          <Row label={t('common.worker')} value={r.worker_name} />
          <Row label={t('common.site')} value={r.site_name} />
          <Row label={t('common.date')} value={dateLabel(r.business_date, true)} />
          <Row label={t('common.method')} value={r.payment_method ? t(`methods.${r.payment_method}`) : null} />
          <Row label={t('common.reference')} value={r.reference} />
          {r.kind === 'worker_expense' ? <><Row label={t('funding.advancePart')} value={r.advance_paise ? inr(r.advance_paise) : null} /><Row label={t('funding.personalPart')} value={r.personal_paise ? inr(r.personal_paise) : null} /></> : null}
          <Row label={t('common.note')} value={r.note} />
          <Row label={t('records.createdBy')} value={formatTimestampIST(r.created_at, lang)} />
        </div>
        <SectionTitle title={t('records.proofs')} />
        {r.no_bill && !r.attachment_count ? <p className="text-muted">{t('records.noProof')}</p> : null}
        <div className="flex flex-col gap-2">
          {(extras.data?.attachments ?? []).map((a) => (
            <div key={a.id} className="flex flex-col gap-2">
              <button type="button" onClick={() => openProof(a)} className="flex min-h-13 items-center gap-2 rounded-xl border border-line-strong bg-surface px-3.5 py-3 text-left font-medium">
                {a.mime === 'application/pdf' ? <FileText className="size-5" aria-hidden /> : <ImageIcon className="size-5" aria-hidden />}
                <span className="flex-1">{t('records.openProof')}</span><span className="text-sm text-muted">{Math.ceil(a.size_bytes / 1024)} KB</span>
              </button>
              {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
              {previews[a.id] ? <img src={previews[a.id]} alt={t('records.proofs')} className="max-h-[480px] w-full rounded-xl bg-sunken object-contain" /> : null}
            </div>
          ))}
        </div>
        <SectionTitle title={t('records.history')} />
        <ul className="divide-y divide-line">
          {(extras.data?.events ?? []).map((e) => (
            <li key={e.id} className="flex min-h-11 items-center gap-3 py-2">
              <span className="flex-1 text-[15px] font-medium">{t(`statuses.${EVENT_STATUS[e.action] ?? 'posted'}`)}{e.reason ? ` — ${e.reason}` : ''}</span>
              <span className="text-sm text-muted">{formatTimestampIST(e.created_at, lang)}</span>
            </li>
          ))}
        </ul>
        {canReverse ? <div className="pt-6"><Button variant="danger" full icon={Undo2} disabled={!online} onClick={() => setPrompt('reverse')}>{t('records.reverse')}</Button></div> : null}
      </Page>
      <ConfirmSheet open={approveOpen} onClose={() => setApproveOpen(false)} title={t('records.approve')} message={`${title} · ${inr(r.amount_paise)} · ${r.worker_name ?? ''}`} confirmLabel={t('records.approve')}
        onConfirm={() => void run('approve', () => reviewExpense(r.id, true), t('records.approved'))} />
      <PromptSheet open={prompt === 'reject'} title={t('records.reject')} label={t('records.rejectReason')} hint={t('records.rejectReasonHint')} confirmLabel={t('records.reject')} busy={busy === 'reject'}
        onConfirm={(reason) => void run('reject', () => reviewExpense(r.id, false, reason), t('records.rejected'))} onClose={() => setPrompt(null)} />
      <PromptSheet open={prompt === 'reverse'} title={t('records.reverse')} message={t('records.reverseConfirm')} label={t('records.reverseReason')} confirmLabel={t('records.reverse')} busy={busy === 'reverse'}
        onConfirm={(reason) => void run('reverse', () => reverseRecord(reversalId, r.id, reason), t('records.reversed'))} onClose={() => setPrompt(null)} />
    </>
  );
}
