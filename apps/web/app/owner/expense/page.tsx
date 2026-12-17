'use client';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, MapPin, Plus } from 'lucide-react';
import { parsePaymentScreenshot, parseRupeesToPaise, paiseToInput, todayIST, type PaymentOcrResult } from '@rjps/shared';
import { takeShared } from '@/lib/shareInbox';
import { readPaymentScreenshot } from '@/lib/ocr';
import { dateLabel, inr } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useCategoryOptions, useSites } from '@/lib/hooks';
import { addCategory, checkDuplicates, recordOwnerExpense, uploadProofs, type Method } from '@/lib/api';
import { errorKey } from '@/lib/errors';
import { invalidate, invalidateFinance } from '@/lib/query';
import { uuid } from '@/lib/files';
import { useDraft } from '@/lib/useDraft';
import { Page, TopBar } from '@/components/shell';
import { CategoryGrid, DateField, ProofPicker, SelectField, useProofs } from '@/components/inputs';
import { ConfirmSheet, PromptSheet } from '@/components/sheet';
import { AmountField, Button, Checkbox, Field, Label, Notice, Segmented, SectionTitle, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';

interface Draft { amount: string; categoryId: string | null; siteId: string | null; date: string; method: Method; reference: string; note: string; noBill: boolean }

function OwnerExpense() {
  const { t } = useI18n();
  const router = useRouter();
  const { session, online } = useSession();
  const uid = session?.user.id;
  const toast = useToast();
  const sites = useSites();
  const cats = useCategoryOptions();
  const [recordId] = useState(() => uuid());
  const [form, setForm] = useState<Draft>({ amount: '', categoryId: null, siteId: null, date: todayIST(), method: 'upi', reference: '', note: '', noBill: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [addCat, setAddCat] = useState(false);
  const proofs = useProofs();
  const draft = useDraft(uid, 'owner-expense', form, true, (d) => { if (d.amount) { setForm(d); toast(t('expense.draftRestored'), 'info'); } });
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setForm((f) => ({ ...f, [k]: v }));
  const params = useSearchParams();
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [dupMsg, setDupMsg] = useState<string | null>(null);
  const applyOcr = (res: PaymentOcrResult) => setForm((f) => ({
    ...f,
    amount: res.amountPaise !== null ? paiseToInput(res.amountPaise) : f.amount,
    date: res.date && res.date <= todayIST() ? res.date : f.date,
    reference: res.reference ?? f.reference,
    method: res.method ?? f.method,
  }));
  // shared from Android's share sheet: attach as proof and pre-fill; the owner still confirms with Save
  const shareTaken = useRef(false);
  useEffect(() => {
    if (params.get('share') !== '1' || shareTaken.current) return;
    shareTaken.current = true;
    void takeShared().then(async (s) => {
      if (!s) return;
      if (s.file) proofs.add(s.file);
      try {
        if (s.file?.type.startsWith('image/')) { setShareNote(t('payment.reading')); applyOcr(await readPaymentScreenshot(s.file, (p) => setShareNote(`${t('payment.reading')} ${p}%`))); }
        else if (s.lines.length) applyOcr(parsePaymentScreenshot(s.lines.map((text) => ({ text }))));
        setShareNote(t('payment.found'));
      } catch { setShareNote(t('payment.readFailed')); }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (skipDup = false) => {
    const e: Record<string, string> = {};
    const paise = parseRupeesToPaise(form.amount);
    if (!paise) e.amount = t('expense.invalidAmount');
    if (!form.categoryId) e.category = t('expense.required');
    if (!form.siteId) e.site = t('expense.chooseSite');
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
      const a = await uploadProofs(uid, recordId, proofs.ready);
      await recordOwnerExpense({ id: recordId, site_id: form.siteId!, category_id: form.categoryId!, amount_paise: paise, business_date: form.date, payment_method: form.method, reference: form.reference.trim() || null, note: form.note.trim() || null, no_bill: form.noBill && !proofs.ready.length }, a);
      await draft.clear();
      invalidateFinance();
      toast(t('ownerExpense.saved'));
      router.back();
    } catch (err) { toast(t(errorKey(err)), 'error'); } finally { setBusy(false); }
  };
  return (
    <>
      <TopBar title={t('ownerExpense.title')} subtitle={t('ownerExpense.hint')} />
      <Page footer={<Button large full icon={Check} loading={busy} disabled={!online || proofs.busy} onClick={() => save()}>{t('common.save')}</Button>}>
        <div className="flex flex-col gap-4 pt-4">
          {!online ? <Notice text={t('common.onlineRequired')} /> : null}
          {shareNote ? <Notice tone="accent" text={shareNote} /> : null}
          <AmountField label={t('common.amount')} value={form.amount} onChange={(v) => set('amount', v)} error={errors.amount} autoFocus={!shareNote} />
          <div className="flex flex-col gap-1.5">
            <Label>{t('common.category')}</Label>
            <CategoryGrid options={cats} value={form.categoryId} onChange={(v) => set('categoryId', v)} />
            {errors.category ? <p className="text-sm text-danger">{errors.category}</p> : null}
            <Button variant="ghost" icon={Plus} onClick={() => setAddCat(true)}>{t('categories.addCustom')}</Button>
          </div>
          <SelectField label={t('common.site')} placeholder={t('common.selectSite')} value={form.siteId} error={errors.site} options={(sites.data ?? []).filter((s) => !s.archived_at).map((s) => ({ value: s.id, label: s.name, icon: MapPin }))} onChange={(v) => set('siteId', v)} />
          <DateField label={t('common.date')} value={form.date} onChange={(v) => set('date', v)} />
          <div className="flex flex-col gap-1.5"><Label>{t('common.method')}</Label>
            <Segmented label={t('common.method')} value={form.method} onChange={(v) => set('method', v)} options={(['upi', 'bank', 'cash', 'other'] as Method[]).map((m) => ({ value: m, label: t(`methods.${m}`) }))} /></div>
          {form.method !== 'cash' ? <Field label={t('common.reference')} value={form.reference} onChange={(e) => set('reference', e.target.value.toUpperCase())} maxLength={40} optional={t('common.optional')} /> : null}
          <Field label={t('common.note')} value={form.note} onChange={(e) => set('note', e.target.value)} maxLength={500} optional={t('common.optional')} />
          <SectionTitle title={t('records.proofs')} />
          <ProofPicker proofs={proofs} />
          {!proofs.slots.length ? <Checkbox label={t('expense.noBill')} checked={form.noBill} onChange={(v) => set('noBill', v)} /> : null}
        </div>
      </Page>
      <ConfirmSheet open={!!dupMsg} onClose={() => setDupMsg(null)} danger title={t('errors.duplicate')} message={dupMsg ?? ''} confirmLabel={t('payment.saveAnyway')} onConfirm={() => void save(true)} />
      <PromptSheet open={addCat} danger={false} title={t('categories.addCustom')} label={t('categories.customName')} confirmLabel={t('common.save')} onClose={() => setAddCat(false)}
        onConfirm={async (name) => { try { const id = await addCategory(name, null); invalidate(['categories']); set('categoryId', id); setAddCat(false); } catch (err) { toast(t(errorKey(err)), 'error'); } }} />
    </>
  );
}

export default function OwnerExpensePage() { return <Suspense fallback={<Spinner />}><OwnerExpense /></Suspense>; }
