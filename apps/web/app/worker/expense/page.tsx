'use client';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Briefcase, MapPin, MessageSquareWarning, ScanText, SendHorizontal, Split, Wallet } from 'lucide-react';
import { parseRupeesToPaise, paiseToInput, suggestSplit, todayIST } from '@rjps/shared';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useCategoryOptions, useRecord, useWorkerSites } from '@/lib/hooks';
import { checkDuplicates, type Method } from '@/lib/api';
import { submitWorkerExpense } from '@/lib/queue';
import { readReceipt } from '@/lib/ocr';
import { invalidateFinance } from '@/lib/query';
import { inr } from '@/lib/format';
import { uuid } from '@/lib/files';
import { speak } from '@/lib/tts';
import { useDraft } from '@/lib/useDraft';
import { Page, TopBar } from '@/components/shell';
import { CategoryGrid, DateField, ProofPicker, SelectField, useProofs } from '@/components/inputs';
import { ConfirmSheet } from '@/components/sheet';
import { AmountField, Button, Checkbox, Field, Label, Notice, Segmented, SectionTitle, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';

type Funding = 'advance' | 'personal' | 'split';
interface Draft { amount: string; categoryId: string | null; siteId: string | null; date: string; method: Method; funding: Funding; advancePart: string; note: string; noBill: boolean }
const blank = (): Draft => ({ amount: '', categoryId: null, siteId: null, date: todayIST(), method: 'cash', funding: 'advance', advancePart: '', note: '', noBill: false });

function ExpenseForm({ initial, correct, reviewReason, scan }: { initial: Draft; correct?: string; reviewReason?: string | null; scan?: boolean }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const { session } = useSession();
  const uid = session?.user.id;
  const toast = useToast();
  const cats = useCategoryOptions();
  const ws = useWorkerSites();
  const [recordId] = useState(() => uuid());
  const [form, setForm] = useState<Draft>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [dup, setDup] = useState(false);
  const proofs = useProofs();
  const scanRef = useRef<HTMLInputElement>(null);
  const draft = useDraft(uid, 'worker-expense', form, !correct && !scan, (d) => { if (d.amount) { setForm(d); toast(t('expense.draftRestored'), 'info'); } });
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setForm((f) => ({ ...f, [k]: v }));
  const siteId = form.siteId && ws.sites.some((x) => x.id === form.siteId) ? form.siteId : ws.sites.length === 1 ? ws.sites[0]!.id : form.siteId;

  useEffect(() => { if (scan) scanRef.current?.click(); }, [scan]);
  const onScan = async (file: File) => {
    proofs.add(file);
    setScanNote(t('expense.scanReading'));
    try {
      const res = await readReceipt(file);
      if (res.amountPaise) { set('amount', paiseToInput(res.amountPaise)); setScanNote(t('expense.scanFound', { amount: inr(res.amountPaise) })); }
      else setScanNote(t('expense.scanNone'));
      if (res.date && res.date <= todayIST()) set('date', res.date);
    } catch { setScanNote(t('expense.scanNone')); }
  };

  const paise = parseRupeesToPaise(form.amount);
  const available = ws.available(siteId);
  const advancePaise = !paise ? 0 : form.funding === 'advance' ? paise : form.funding === 'personal' ? 0 : Math.min(paise, parseRupeesToPaise(form.advancePart) ?? 0);
  const exceeds = !!paise && advancePaise > Math.max(0, available);
  const split = paise ? suggestSplit(paise, available) : null;

  const submit = async (skipDup = false) => {
    const e: Record<string, string> = {};
    if (!paise) e.amount = t('expense.invalidAmount');
    if (!form.categoryId) e.category = t('expense.required');
    if (!siteId) e.site = t('expense.chooseSite');
    if (form.funding === 'split' && paise && (advancePaise <= 0 || advancePaise >= paise)) e.split = t('errors.allocation_mismatch');
    setErrors(e);
    if (Object.keys(e).length || !uid || !paise) return;
    if (!skipDup && navigator.onLine && proofs.ready.length) {
      const d = await checkDuplicates(null, proofs.ready.map((p) => p.sha256)).catch(() => null);
      if (d?.images.length) { setDup(true); return; }
    }
    setBusy(true); setServerError(null);
    const r = await submitWorkerExpense(uid, {
      id: recordId, site_id: siteId!, category_id: form.categoryId!, amount_paise: paise, advance_paise: advancePaise, personal_paise: paise - advancePaise,
      business_date: form.date, payment_method: form.method, note: form.note.trim() || null, no_bill: form.noBill && !proofs.ready.length, supersedes: correct ?? null,
    }, proofs.ready);
    setBusy(false);
    if (r.state === 'rejected') { setServerError(r.error); void speak(t('voice.errorSpeech'), lang); return; }
    await draft.clear();
    if (r.state === 'sent') invalidateFinance();
    toast(r.state === 'sent' ? t('expense.submitted') : t('expense.queued'), r.state === 'sent' ? 'success' : 'info');
    void speak(r.state === 'sent' ? t('voice.savedSpeech') : t('voice.queuedSpeech'), lang);
    router.back();
  };

  return (
    <>
      <TopBar title={correct ? t('expense.editTitle') : t('expense.title')} />
      <Page footer={<Button large full icon={SendHorizontal} loading={busy} disabled={proofs.busy} onClick={() => submit()}>{busy ? t('expense.submitting') : t('expense.submit')}</Button>}>
        <div className="flex flex-col gap-4 pt-4">
          {correct && reviewReason ? <Notice tone="danger" icon={MessageSquareWarning} text={reviewReason} /> : null}
          {scanNote ? <Notice tone="accent" icon={ScanText} text={scanNote} /> : null}
          <AmountField label={t('common.amount')} value={form.amount} onChange={(v) => set('amount', v)} error={errors.amount} autoFocus={!scan && !correct} />
          <div className="flex flex-col gap-1.5">
            <Label>{t('common.category')}</Label>
            <CategoryGrid large options={cats} value={form.categoryId} onChange={(v) => set('categoryId', v)} />
            {errors.category ? <p role="alert" className="text-sm text-danger">{errors.category}</p> : null}
          </div>
          {ws.sites.length > 1 || !siteId ? (
            ws.sites.length === 0 && !ws.loading ? <Notice text={t('worker.noSite')} /> :
            <SelectField label={t('common.site')} placeholder={t('expense.chooseSite')} value={siteId} error={errors.site} options={ws.sites.map((s) => ({ value: s.id, label: s.name, icon: MapPin }))} onChange={(v) => set('siteId', v)} />
          ) : <p className="text-sm text-muted">{t('worker.currentSite', { site: ws.sites[0]?.name ?? '' })}</p>}
          <DateField label={t('common.date')} value={form.date} onChange={(v) => set('date', v)} />
          <div className="flex flex-col gap-1.5"><Label>{t('funding.title')}</Label>
            <Segmented large label={t('funding.title')} value={form.funding} onChange={(v) => set('funding', v)} options={[
              { value: 'advance', label: t('funding.advance'), icon: Briefcase }, { value: 'personal', label: t('funding.personal'), icon: Wallet }, { value: 'split', label: t('funding.split'), icon: Split },
            ]} /></div>
          {form.funding === 'split' ? <Field label={t('funding.advancePart')} inputMode="decimal" value={form.advancePart} onChange={(e) => set('advancePart', e.target.value.replace(/[^0-9.]/g, ''))} error={errors.split} hint={paise ? `${t('funding.personalPart')}: ${inr(Math.max(0, paise - advancePaise))}` : undefined} /> : null}
          {exceeds && split ? (
            <Notice text={t('expense.exceedsAdvance', { available: inr(Math.max(0, available)) })}
              action={split.advancePaise > 0
                ? <Button variant="ghost" onClick={() => setForm((f) => ({ ...f, funding: 'split', advancePart: paiseToInput(split.advancePaise) }))}>{t('expense.useSplit', { advance: inr(split.advancePaise), personal: inr(split.personalPaise) })}</Button>
                : <Button variant="ghost" onClick={() => set('funding', 'personal')}>{t('funding.personal')}</Button>} />
          ) : null}
          <div className="flex flex-col gap-1.5"><Label>{t('expense.howPaid')}</Label>
            <Segmented label={t('expense.howPaid')} value={form.method} onChange={(v) => set('method', v)} options={(['cash', 'upi', 'other'] as Method[]).map((m) => ({ value: m, label: t(`methods.${m}`) }))} /></div>
          <Field label={t('common.note')} value={form.note} onChange={(e) => set('note', e.target.value)} maxLength={500} optional={t('common.optional')} />
          <SectionTitle title={t('expense.addProof')} />
          <ProofPicker proofs={proofs} />
          {!proofs.slots.length ? <Checkbox label={t('expense.noBill')} checked={form.noBill} onChange={(v) => set('noBill', v)} /> : null}
          {serverError ? <Notice tone="danger" text={t(serverError)} /> : null}
        </div>
        <input ref={scanRef} type="file" accept="image/*" capture="environment" className="hidden" aria-hidden tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; if (f) void onScan(f); e.target.value = ''; }} />
      </Page>
      <ConfirmSheet open={dup} onClose={() => setDup(false)} title={t('errors.duplicate')} message={t('payment.duplicateImage')} confirmLabel={t('payment.saveAnyway')} onConfirm={() => void submit(true)} />
    </>
  );
}

function Inner() {
  const params = useSearchParams();
  const correct = params.get('correct') ?? undefined;
  const original = useRecord(correct);
  if (correct) {
    const r = original.data;
    if (!r) return <Spinner />;
    return <ExpenseForm correct={r.id} reviewReason={r.review_reason} initial={{
      amount: paiseToInput(r.amount_paise), categoryId: r.category_id, siteId: r.site_id, date: r.business_date, method: r.payment_method ?? 'cash',
      funding: r.personal_paise && r.advance_paise ? 'split' : r.personal_paise ? 'personal' : 'advance', advancePart: r.advance_paise ? paiseToInput(r.advance_paise) : '', note: r.note ?? '', noBill: r.no_bill,
    }} />;
  }
  return <ExpenseForm initial={blank()} scan={params.get('mode') === 'scan'} />;
}

export default function WorkerExpensePage() { return <Suspense fallback={<Spinner />}><Inner /></Suspense>; }
