'use client';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Camera, Check, ChevronRight, FormInput, ImageUp, MapPin, ScanText, UserRound, UserSearch } from 'lucide-react';
import { parsePaymentScreenshot, parseRupeesToPaise, paiseToInput, todayIST, type PaymentOcrResult } from '@rjps/shared';
import { takeShared } from '@/lib/shareInbox';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useAssignments, useSites, useWorkers } from '@/lib/hooks';
import { checkDuplicates, recordAdvance, uploadProofs, type Method } from '@/lib/api';
import { readPaymentScreenshot } from '@/lib/ocr';
import { errorKey } from '@/lib/errors';
import { invalidateFinance } from '@/lib/query';
import { dateLabel, inr } from '@/lib/format';
import { uuid } from '@/lib/files';
import { useDraft } from '@/lib/useDraft';
import { Page, TopBar } from '@/components/shell';
import { DateField, ProofPicker, SelectField, useProofs } from '@/components/inputs';
import { ConfirmSheet } from '@/components/sheet';
import { AmountField, Button, Checkbox, Chip, Field, Label, Notice, Segmented, SectionTitle, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';

type Mode = 'choose' | 'reading' | 'form';

function OptionButton({ icon: Icon, title, sub, onClick }: { icon: typeof ScanText; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-24 items-center gap-4 rounded-2xl border border-line-strong bg-surface p-4 text-left transition-transform active:scale-[0.99]">
      <span className="flex size-13 items-center justify-center rounded-xl bg-accent-soft"><Icon className="size-7 text-accent" aria-hidden /></span>
      <span className="flex-1"><span className="block text-lg font-semibold">{title}</span><span className="block text-muted">{sub}</span></span>
      <ChevronRight className="size-5 text-faint" aria-hidden />
    </button>
  );
}
interface Draft { amount: string; date: string; method: Method; reference: string; workerId: string | null; siteId: string | null; note: string }

function PaymentForm() {
  const { t } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const presetWorker = params.get('worker');
  const { session, online } = useSession();
  const uid = session?.user.id;
  const toast = useToast();
  const workers = useWorkers();
  const sites = useSites();
  const [mode, setMode] = useState<Mode>('choose');
  const [recordId] = useState(() => uuid());
  const [form, setForm] = useState<Draft>({ amount: '', date: todayIST(), method: 'upi', reference: '', workerId: presetWorker, siteId: null, note: '' });
  const [ocr, setOcr] = useState<PaymentOcrResult | null>(null);
  const [ocrNote, setOcrNote] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dupMsg, setDupMsg] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const proofs = useProofs();
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const draft = useDraft(uid, 'owner-payment', form, !presetWorker, (d) => { if (d.amount) { setForm(d); setMode('form'); toast(t('expense.draftRestored'), 'info'); } });
  const assignments = useAssignments({ workerId: form.workerId ?? undefined, activeOnly: true });
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setForm((f) => ({ ...f, [k]: v }));
  const workerSites = useMemo(() => (assignments.data ?? []).map((a) => sites.data?.find((s) => s.id === a.site_id)).filter((s): s is NonNullable<typeof s> => !!s && !s.archived_at), [assignments.data, sites.data]);
  const siteId = workerSites.some((s) => s.id === form.siteId) ? form.siteId : workerSites.length === 1 ? workerSites[0]!.id : null;

  const applyOcr = (res: PaymentOcrResult) => {
    setOcr(res);
    setForm((f) => ({
      ...f,
      amount: res.amountPaise !== null ? paiseToInput(res.amountPaise) : f.amount,
      date: res.date && res.date <= todayIST() ? res.date : f.date,
      reference: res.reference ?? f.reference,
      method: res.method ?? f.method,
    }));
  };
  const onScreenshot = async (file: File) => {
    proofs.add(file);
    setMode('reading');
    setProgress(0);
    try { applyOcr(await readPaymentScreenshot(file, setProgress)); } catch { setOcrNote('payment.readFailed'); }
    setMode('form');
  };
  // shared from Android's share sheet: attach the original as proof and pre-fill from OCR / shared text
  const shareTaken = useRef(false);
  useEffect(() => {
    if (params.get('share') !== '1' || shareTaken.current) return;
    shareTaken.current = true;
    void takeShared().then((s) => {
      if (!s) return;
      if (s.file && s.file.type.startsWith('image/')) void onScreenshot(s.file);
      else {
        if (s.file) proofs.add(s.file);
        if (s.lines.length) applyOcr(parsePaymentScreenshot(s.lines.map((text) => ({ text }))));
        setMode('form');
      }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (skipDup = false) => {
    const e: Record<string, string> = {};
    const paise = parseRupeesToPaise(form.amount);
    if (!paise) e.amount = t('expense.invalidAmount');
    if (!form.workerId) e.worker = t('expense.required');
    if (!siteId) e.site = t('expense.chooseSite');
    if (ocr && ocr.status !== 'success' && !confirmed) e.confirm = t('payment.statusWarning');
    setErrors(e);
    if (Object.keys(e).length || !uid || !paise) return;
    setBusy(true);
    try {
      if (!skipDup) {
        const d = await checkDuplicates(form.reference.trim() || null, proofs.ready.map((p) => p.sha256));
        const ref = d.references[0];
        const msgs = [ref ? t('payment.duplicateRef', { date: dateLabel(ref.business_date, true), amount: inr(ref.amount_paise) }) : null, d.images.length ? t('payment.duplicateImage') : null].filter(Boolean);
        if (msgs.length) { setBusy(false); setDupMsg(msgs.join('\n\n')); return; }
      }
      const attachments = await uploadProofs(uid, recordId, proofs.ready);
      await recordAdvance({
        id: recordId, worker_id: form.workerId!, site_id: siteId!, amount_paise: paise, business_date: form.date, payment_method: form.method,
        reference: form.reference.trim() || null, note: form.note.trim() || null, ocr_status: ocr?.status ?? null,
        confirmed_success: ocr ? ocr.status === 'success' || confirmed : undefined,
      }, attachments);
      await draft.clear();
      invalidateFinance();
      toast(t('payment.saved'));
      router.back();
    } catch (err) { toast(t(errorKey(err)), 'error'); } finally { setBusy(false); }
  };

  const pickGallery = () => galleryRef.current?.click();
  const pickCamera = () => cameraRef.current?.click();
  const goManual = () => { set('method', 'cash'); setMode('form'); };

  if (mode === 'choose') {
    return (
      <>
        <TopBar title={t('payment.title')} />
        <Page>
          <h2 className="py-5 text-lg font-semibold">{t('payment.howTitle')}</h2>
          <div className="flex flex-col gap-3">
            <OptionButton icon={ScanText} title={t('payment.fromScreenshot')} sub={t('payment.fromScreenshotHint')} onClick={pickGallery} />
            <OptionButton icon={FormInput} title={t('payment.manual')} sub={t('payment.manualHint')} onClick={goManual} />
            <Button variant="ghost" icon={Camera} onClick={pickCamera}>{t('expense.camera')}</Button>
          </div>
          <input ref={galleryRef} type="file" accept="image/*" className="hidden" aria-hidden tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; if (f) void onScreenshot(f); e.target.value = ''; }} />
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" aria-hidden tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; if (f) void onScreenshot(f); e.target.value = ''; }} />
        </Page>
      </>
    );
  }
  if (mode === 'reading') return <><TopBar title={t('payment.title')} /><Spinner label={`${t('payment.reading')} ${progress}%`} /></>;

  const statusTone = ocr?.status === 'success' ? 'success' : ocr?.status === 'failed' ? 'danger' : 'warning';
  return (
    <>
      <TopBar title={t('payment.title')} />
      <Page footer={<Button large full icon={Check} loading={busy} disabled={!online || proofs.busy} onClick={() => save()}>{t('payment.review')}</Button>}>
        <div className="flex flex-col gap-4 pt-4">
          {!online ? <Notice text={t('common.onlineRequired')} /> : null}
          {ocrNote ? <Notice text={t(ocrNote)} /> : null}
          {ocr ? (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold tracking-[0.08em] text-muted uppercase">{t('payment.found')}</p>
              <Notice tone={statusTone} text={t(`payment.status${ocr.status[0]!.toUpperCase()}${ocr.status.slice(1)}`)} />
              {ocr.receiver ? <Notice tone="neutral" icon={UserSearch} text={`${t('payment.receiverSeen', { name: ocr.receiver })}. ${t('payment.receiverNote')}`} /> : null}
              {ocr.amountAmbiguous || (ocr.amountPaise === null && ocr.amountCandidates.length) ? (
                <div className="flex flex-col gap-2">
                  <Label>{t('payment.amountChoices')}</Label>
                  <div className="flex flex-wrap gap-2">{ocr.amountCandidates.map((c, i) => (
                    <Chip key={i} label={`${inr(c.paise)}${c.label === 'balance' ? ` (${t('payment.balanceLabel')})` : c.label === 'fee' ? ` (${t('payment.feeLabel')})` : ''}`} selected={parseRupeesToPaise(form.amount) === c.paise} onClick={() => set('amount', paiseToInput(c.paise))} />
                  ))}</div>
                </div>
              ) : null}
            </div>
          ) : null}
          <AmountField label={t('common.amount')} value={form.amount} onChange={(v) => set('amount', v)} error={errors.amount} autoFocus={!ocr} />
          <SelectField label={t('common.worker')} placeholder={t('common.selectWorker')} value={form.workerId} error={errors.worker}
            options={(workers.data ?? []).filter((w) => w.active).map((w) => ({ value: w.id, label: w.full_name, sub: w.login_phone ?? w.username, icon: UserRound }))} onChange={(v) => set('workerId', v)} />
          {form.workerId ? (workerSites.length === 0 && !assignments.isLoading ? <Notice text={t('errors.not_assigned')} /> :
            <SelectField label={t('common.site')} placeholder={t('common.selectSite')} value={siteId} error={errors.site} options={workerSites.map((s) => ({ value: s.id, label: s.name, icon: MapPin }))} onChange={(v) => set('siteId', v)} />) : null}
          <DateField label={t('common.date')} value={form.date} onChange={(v) => set('date', v)} />
          <div className="flex flex-col gap-1.5"><Label>{t('common.method')}</Label>
            <Segmented label={t('common.method')} value={form.method} onChange={(v) => set('method', v)} options={(['upi', 'bank', 'cash', 'other'] as Method[]).map((m) => ({ value: m, label: t(`methods.${m}`) }))} /></div>
          {form.method !== 'cash' ? <Field label={t('common.reference')} value={form.reference} onChange={(e) => set('reference', e.target.value.replace(/\s/g, '').toUpperCase())} maxLength={40} optional={t('common.optional')} /> : null}
          <Field label={t('payment.purpose')} value={form.note} onChange={(e) => set('note', e.target.value)} maxLength={500} optional={t('common.optional')} />
          <SectionTitle title={t('records.proofs')} action={<ImageUp className="size-5 text-faint" aria-hidden />} />
          <ProofPicker proofs={proofs} />
          {ocr && ocr.status !== 'success' ? (
            <div><Checkbox label={t('payment.confirmSuccess')} checked={confirmed} onChange={setConfirmed} />{errors.confirm ? <p className="text-sm text-danger">{errors.confirm}</p> : null}</div>
          ) : null}
        </div>
      </Page>
      <ConfirmSheet open={!!dupMsg} onClose={() => setDupMsg(null)} danger title={t('errors.duplicate')} message={dupMsg ?? ''} confirmLabel={t('payment.saveAnyway')} onConfirm={() => void save(true)} />
    </>
  );
}

export default function PaymentPage() { return <Suspense fallback={<Spinner />}><PaymentForm /></Suspense>; }
