'use client';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { MapPin, MessageSquareWarning, Plus, ScanText, SendHorizontal } from 'lucide-react';
import { parsePaymentScreenshot, parseRupeesToPaise, paiseToInput, todayIST } from '@rjps/shared';
import { takeShared } from '@/lib/shareInbox';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useCategoryOptions, useRecord, useWorkerSites } from '@/lib/hooks';
import { checkDuplicates, type Method } from '@/lib/api';
import { submitWorkerExpense } from '@/lib/queue';
import { readPaymentScreenshot, readReceipt } from '@/lib/ocr';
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

interface Draft { amount: string; categoryId: string | null; siteId: string | null; date: string; method: Method; note: string; noBill: boolean }
const blank = (): Draft => ({ amount: '', categoryId: null, siteId: null, date: todayIST(), method: 'cash', note: '', noBill: false });

function ExpenseForm({ initial, correct, reviewReason, scan, shared }: { initial: Draft; correct?: string; reviewReason?: string | null; scan?: boolean; shared?: boolean }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const { session } = useSession();
  const uid = session?.user.id;
  const toast = useToast();
  const cats = useCategoryOptions();
  const ws = useWorkerSites();
  const [recordId, setRecordId] = useState(() => uuid());
  const [form, setForm] = useState<Draft>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [dup, setDup] = useState<false | 'single' | 'another'>(false);
  const proofs = useProofs();
  const scanRef = useRef<HTMLInputElement>(null);
  const draft = useDraft(uid, 'worker-expense', form, !correct && !scan, (d) => { if (d.amount) { setForm(d); toast(t('expense.draftRestored'), 'info'); } });
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setForm((f) => ({ ...f, [k]: v }));
  const siteId = form.siteId && ws.sites.some((x) => x.id === form.siteId) ? form.siteId : ws.sites.length === 1 ? ws.sites[0]!.id : form.siteId;

  useEffect(() => { if (scan) scanRef.current?.click(); }, [scan]);
  // shared from Android's share sheet (UPI screenshot / bill / payment text): attach and pre-fill; worker confirms
  const shareTaken = useRef(false);
  useEffect(() => {
    if (!shared || shareTaken.current) return;
    shareTaken.current = true;
    void takeShared().then(async (s) => {
      if (!s) return;
      if (s.file) proofs.add(s.file);
      setScanNote(t('expense.scanReading'));
      try {
        const res = s.file?.type.startsWith('image/') ? await readPaymentScreenshot(s.file) : s.lines.length ? parsePaymentScreenshot(s.lines.map((text) => ({ text }))) : null;
        let amount = res?.amountPaise ?? null;
        if (amount === null && s.file?.type.startsWith('image/')) amount = (await readReceipt(s.file)).amountPaise;
        if (amount) { set('amount', paiseToInput(amount)); setScanNote(t('expense.scanFound', { amount: inr(amount) })); } else setScanNote(t('expense.scanNone'));
        if (res?.date && res.date <= todayIST()) set('date', res.date);
        if (res?.method === 'upi') set('method', 'upi');
      } catch { setScanNote(t('expense.scanNone')); }
    });
  }, [shared]); // eslint-disable-line react-hooks/exhaustive-deps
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

  const submit = async (skipDup = false, another = false) => {
    const e: Record<string, string> = {};
    if (!paise) e.amount = t('expense.invalidAmount');
    if (!form.categoryId) e.category = t('expense.required');
    if (!siteId) e.site = t('expense.chooseSite');
    setErrors(e);
    if (Object.keys(e).length || !uid || !paise) return;
    if (!skipDup && navigator.onLine && proofs.ready.length) {
      const d = await checkDuplicates(null, proofs.ready.map((p) => p.sha256)).catch(() => null);
      if (d?.images.length) { setDup(another ? 'another' : 'single'); return; }
    }
    setBusy(true); setServerError(null);
    const r = await submitWorkerExpense(uid, {
      // recorded independently of payments: no funding split, no balance check
      id: recordId, site_id: siteId!, category_id: form.categoryId!, amount_paise: paise, advance_paise: paise, personal_paise: 0,
      business_date: form.date, payment_method: form.method, note: form.note.trim() || null, no_bill: form.noBill && !proofs.ready.length, supersedes: correct ?? null,
    }, proofs.ready);
    setBusy(false);
    if (r.state === 'rejected') { setServerError(r.error); void speak(t('voice.errorSpeech'), lang); return; }
    await draft.clear();
    if (r.state === 'sent') invalidateFinance();
    toast(r.state === 'sent' ? t('expense.submitted') : t('expense.queued'), r.state === 'sent' ? 'success' : 'info');
    void speak(r.state === 'sent' ? t('voice.savedSpeech') : t('voice.queuedSpeech'), lang);
    if (another) {
      setForm((f) => ({ ...blank(), siteId: f.siteId, date: f.date }));
      setRecordId(uuid());
      proofs.slots.forEach((x) => proofs.remove(x.key));
      setScanNote(null);
      toast(t('expense.addedAnother'), 'info');
      return;
    }
    router.back();
  };

  return (
    <>
      <TopBar title={correct ? t('expense.editTitle') : t('expense.title')} />
      <Page footer={<div className="flex w-full flex-col gap-2">
        <Button large full icon={SendHorizontal} loading={busy} disabled={proofs.busy} onClick={() => submit()}>{busy ? t('expense.submitting') : t('expense.submit')}</Button>
        {!correct ? <Button full variant="secondary" icon={Plus} disabled={busy || proofs.busy} onClick={() => submit(false, true)}>{t('expense.saveAndAdd')}</Button> : null}
      </div>}>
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
      <ConfirmSheet open={!!dup} onClose={() => setDup(false)} title={t('errors.duplicate')} message={t('payment.duplicateImage')} confirmLabel={t('payment.saveAnyway')} onConfirm={() => void submit(true, dup === 'another')} />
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
      note: r.note ?? '', noBill: r.no_bill,
    }} />;
  }
  return <ExpenseForm initial={blank()} scan={params.get('mode') === 'scan'} shared={params.get('share') === '1'} />;
}

export default function WorkerExpensePage() { return <Suspense fallback={<Spinner />}><Inner /></Suspense>; }
