import React, { useEffect, useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { parseRupeesToPaise, paiseToInput, suggestSplit, todayIST } from '@rjps/shared';
import { useAuth } from '../../lib/auth';
import { useSync } from '../../lib/sync';
import { useRecord } from '../../lib/queries';
import { checkDuplicates, type Method } from '../../lib/api';
import { submitWorkerExpense } from '../../lib/submit';
import { ocrAvailable, readReceipt } from '../../lib/ocr';
import { inr } from '../../lib/format';
import { currentLang } from '../../lib/i18n';
import { speak } from '../../lib/tts';
import { useProofs } from '../../hooks/useProofs';
import { useDraft } from '../../hooks/useDraft';
import { useCategoryOptions } from '../../hooks/useCategoryOptions';
import { useWorkerSites } from '../../hooks/useWorkerSites';
import { Header, Loading, Screen } from '../../components/layout';
import { AmountField, Button, Checkbox, Field, Notice, Segmented, SectionTitle, T } from '../../components/ui';
import { CategoryGrid, DateField, ProofPicker, SelectField } from '../../components/inputs';
import { useToast } from '../../components/toast';
import { colors, space } from '../../theme/tokens';

type Funding = 'advance' | 'personal' | 'split';
interface Draft { amount: string; categoryId: string | null; siteId: string | null; date: string; method: Method; funding: Funding; advancePart: string; note: string; noBill: boolean }

const BLANK: Draft = { amount: '', categoryId: null, siteId: null, date: todayIST(), method: 'cash', funding: 'advance', advancePart: '', note: '', noBill: false };

/** Route: waits for the record being corrected (if any), then mounts the form with initial values. */
export default function WorkerExpense() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ mode?: string; correct?: string }>();
  const original = useRecord(params.correct);
  if (params.correct) {
    const r = original.data;
    if (!r) return <Screen header={<Header title={t('expense.editTitle')} />}><Loading /></Screen>;
    return (
      <ExpenseForm
        correct={r.id}
        reviewReason={r.review_reason}
        initial={{
          amount: paiseToInput(r.amount_paise), categoryId: r.category_id, siteId: r.site_id, date: r.business_date, method: r.payment_method ?? 'cash',
          funding: r.personal_paise && r.advance_paise ? 'split' : r.personal_paise ? 'personal' : 'advance',
          advancePart: r.advance_paise ? paiseToInput(r.advance_paise) : '', note: r.note ?? '', noBill: r.no_bill,
        }}
      />
    );
  }
  return <ExpenseForm initial={{ ...BLANK, date: todayIST() }} scan={params.mode === 'scan'} />;
}

function ExpenseForm({ initial, correct, reviewReason, scan }: { initial: Draft; correct?: string; reviewReason?: string | null; scan?: boolean }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const uid = session?.user.id;
  const { online, refresh } = useSync();
  const toast = useToast();
  const cats = useCategoryOptions();
  const ws = useWorkerSites();
  const [recordId] = useState(() => Crypto.randomUUID());
  const [form, setForm] = useState<Draft>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const proofs = useProofs(uid);
  // unfinished entries are kept on the phone (not for corrections, which start from the server record)
  const draft = useDraft(uid, 'worker-expense', form, !correct && !scan, (d) => { if (d.amount) { setForm(d); toast(t('expense.draftRestored'), 'info'); } });
  const scanned = useRef(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setForm((f) => ({ ...f, [k]: v }));
  // default to the only active site (derived, not stored)
  const siteId = form.siteId && ws.sites.some((x) => x.id === form.siteId) ? form.siteId : ws.sites.length === 1 ? ws.sites[0]!.id : form.siteId;

  // bill scan entry point
  useEffect(() => {
    if (!scan || scanned.current) return;
    scanned.current = true;
    (async () => {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      const r = perm.granted ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1, exif: false }) : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      if (r.canceled || !r.assets[0]) return;
      const uri = r.assets[0].uri;
      proofs.add(uri);
      if (!ocrAvailable()) { setScanNote(t('payment.ocrUnavailable')); return; }
      setScanNote(t('expense.scanReading'));
      try {
        const res = await readReceipt(uri);
        if (res.amountPaise) { set('amount', paiseToInput(res.amountPaise)); setScanNote(t('expense.scanFound', { amount: inr(res.amountPaise) })); }
        else setScanNote(t('expense.scanNone'));
        if (res.date && res.date <= todayIST()) set('date', res.date);
      } catch { setScanNote(t('expense.scanNone')); }
    })();
  }, [scan]); // eslint-disable-line react-hooks/exhaustive-deps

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
    if (form.date > todayIST()) e.date = t('expense.futureDate');
    if (form.funding === 'split' && paise && (advancePaise <= 0 || advancePaise >= paise)) e.split = t('errors.allocation_mismatch');
    setErrors(e);
    if (Object.keys(e).length || !uid || !paise) return;
    if (!skipDup && online && proofs.ready.length) {
      // repeated-photo warning, limited server-side to this worker's own uploads
      const d = await checkDuplicates(null, proofs.ready.map((p) => p.sha256)).catch(() => null);
      if (d?.images.length) {
        Alert.alert(t('errors.duplicate'), t('payment.duplicateImage'), [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('payment.saveAnyway'), onPress: () => submit(true) },
        ]);
        return;
      }
    }
    setBusy(true); setServerError(null);
    const payload = {
      id: recordId, site_id: siteId!, category_id: form.categoryId!, amount_paise: paise, advance_paise: advancePaise, personal_paise: paise - advancePaise,
      business_date: form.date, payment_method: form.method, note: form.note.trim() || null, no_bill: form.noBill && !proofs.ready.length,
      supersedes: correct ?? null,
    };
    const r = await submitWorkerExpense(uid, payload, proofs.ready, online);
    setBusy(false);
    refresh();
    if (r.state === 'rejected') { setServerError(r.error); speak(t('voice.errorSpeech'), currentLang()); return; }
    await draft.clear();
    const msg = r.state === 'sent' ? t('expense.submitted') : t('expense.queued');
    toast(msg, r.state === 'sent' ? 'success' : 'info');
    speak(r.state === 'sent' ? t('voice.savedSpeech') : t('voice.queuedSpeech'), currentLang());
    router.back();
  };

  return (
    <Screen header={<Header title={correct ? t('expense.editTitle') : t('expense.title')} />}
      footer={<Button large icon="send" label={busy ? t('expense.submitting') : t('expense.submit')} loading={busy} disabled={proofs.busy} onPress={() => submit()} />}>
      <View style={{ gap: space.lg, paddingTop: space.sm }}>
        {correct && reviewReason ? <Notice tone="danger" icon="message-alert-outline" text={reviewReason} /> : null}
        {scanNote ? <Notice tone="accent" icon="text-recognition" text={scanNote} /> : null}
        <AmountField label={t('common.amount')} value={form.amount} onChangeText={(v) => set('amount', v)} error={errors.amount} autoFocus={!scan && !correct} />
        <View style={{ gap: space.xs }}>
          <T v="label" color={colors.ink2}>{t('common.category')}</T>
          <CategoryGrid large options={cats} value={form.categoryId} onChange={(v) => set('categoryId', v)} />
          {errors.category ? <T v="caption" color={colors.danger}>{errors.category}</T> : null}
        </View>
        {ws.sites.length > 1 || !siteId ? (
          ws.sites.length === 0 && !ws.loading ? <Notice tone="warning" text={t('worker.noSite')} /> :
          <SelectField label={t('common.site')} placeholder={t('expense.chooseSite')} value={siteId} error={errors.site}
            options={ws.sites.map((s) => ({ value: s.id, label: s.name, icon: 'map-marker-outline' }))} onChange={(v) => set('siteId', v)} />
        ) : <T v="label" color={colors.muted}>{t('worker.currentSite', { site: ws.sites[0]?.name ?? '' })}</T>}
        <DateField label={t('common.date')} value={form.date} onChange={(v) => set('date', v)} />
        <View style={{ gap: space.xs }}>
          <T v="label" color={colors.ink2}>{t('funding.title')}</T>
          <Segmented large value={form.funding} onChange={(v) => set('funding', v)} options={[
            { value: 'advance', label: t('funding.advance'), icon: 'briefcase-outline' },
            { value: 'personal', label: t('funding.personal'), icon: 'wallet-outline' },
            { value: 'split', label: t('funding.split'), icon: 'call-split' },
          ]} />
        </View>
        {form.funding === 'split' ? (
          <Field label={t('funding.advancePart')} value={form.advancePart} onChangeText={(v) => set('advancePart', v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" error={errors.split}
            hint={paise ? `${t('funding.personalPart')}: ${inr(Math.max(0, paise - advancePaise))}` : undefined} />
        ) : null}
        {exceeds && split ? (
          <Notice tone="warning" text={t('expense.exceedsAdvance', { available: inr(Math.max(0, available)) })}
            action={split.advancePaise > 0 ? <Button label={t('expense.useSplit', { advance: inr(split.advancePaise), personal: inr(split.personalPaise) })} variant="ghost"
              onPress={() => setForm((f) => ({ ...f, funding: 'split', advancePart: paiseToInput(split.advancePaise) }))} /> : <Button label={t('funding.personal')} variant="ghost" onPress={() => set('funding', 'personal')} />} />
        ) : null}
        <View style={{ gap: space.xs }}>
          <T v="label" color={colors.ink2}>{t('expense.howPaid')}</T>
          <Segmented value={form.method} onChange={(v) => set('method', v)} options={(['cash', 'upi', 'other'] as Method[]).map((m) => ({ value: m, label: t(`methods.${m}`) }))} />
        </View>
        <Field label={t('common.note')} value={form.note} onChangeText={(v) => set('note', v)} maxLength={500} optional={t('common.optional')} />
        <SectionTitle title={t('expense.addProof')} />
        <ProofPicker slots={proofs.slots} onAdd={proofs.add} onRemove={proofs.remove} onRetry={proofs.retry} />
        {!proofs.slots.length ? <Checkbox label={t('expense.noBill')} checked={form.noBill} onChange={(v) => set('noBill', v)} /> : null}
        {serverError ? <Notice tone="danger" text={t(serverError)} /> : null}
      </View>
    </Screen>
  );
}
