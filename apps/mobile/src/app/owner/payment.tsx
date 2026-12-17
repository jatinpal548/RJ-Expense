import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { parseRupeesToPaise, paiseToInput, todayIST, type PaymentOcrResult } from '@rjps/shared';
import { useAuth } from '../../lib/auth';
import { useSync } from '../../lib/sync';
import { useAssignments, useSites, useWorkers } from '../../lib/queries';
import { checkDuplicates, recordAdvance, uploadProofs, type Method } from '../../lib/api';
import { ocrAvailable, readPaymentScreenshot } from '../../lib/ocr';
import { errorKey } from '../../lib/errors';
import { invalidateFinance } from '../../lib/queryClient';
import { dateLabel, inr } from '../../lib/format';
import { useProofs } from '../../hooks/useProofs';
import { useDraft } from '../../hooks/useDraft';
import { Header, Loading, Screen } from '../../components/layout';
import { AmountField, Button, Checkbox, Chip, Field, Icon, Notice, Segmented, SectionTitle, T } from '../../components/ui';
import { DateField, ProofPicker, SelectField } from '../../components/inputs';
import { useToast } from '../../components/toast';
import { colors, radius, space } from '../../theme/tokens';

type Mode = 'choose' | 'reading' | 'form';
interface Draft { amount: string; date: string; method: Method; reference: string; workerId: string | null; siteId: string | null; note: string }

export default function RecordPayment() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ worker?: string }>();
  const { session } = useAuth();
  const uid = session?.user.id;
  const { online } = useSync();
  const toast = useToast();
  const workers = useWorkers();
  const sites = useSites();
  const [mode, setMode] = useState<Mode>('choose');
  const [recordId] = useState(() => Crypto.randomUUID());
  const [form, setForm] = useState<Draft>({ amount: '', date: todayIST(), method: 'upi', reference: '', workerId: params.worker ?? null, siteId: null, note: '' });
  const [ocr, setOcr] = useState<PaymentOcrResult | null>(null);
  const [ocrNote, setOcrNote] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const proofs = useProofs(uid);
  const draft = useDraft(uid, 'owner-payment', form, mode === 'form' && !ocr);
  const assignments = useAssignments({ workerId: form.workerId ?? undefined, activeOnly: true });

  useEffect(() => {
    if (draft.restored && !params.worker && mode === 'choose' && draft.restored.amount) { setForm(draft.restored); setMode('form'); toast(t('expense.draftRestored'), 'info'); }
  }, [draft.restored]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setForm((f) => ({ ...f, [k]: v }));

  const workerSites = useMemo(() => (assignments.data ?? []).map((a) => sites.data?.find((s) => s.id === a.site_id)).filter((s): s is NonNullable<typeof s> => !!s && !s.archived_at), [assignments.data, sites.data]);
  useEffect(() => {
    if (workerSites.length === 1) set('siteId', workerSites[0]!.id);
    else if (form.siteId && !workerSites.some((s) => s.id === form.siteId)) set('siteId', null);
  }, [workerSites]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickScreenshot = async (camera: boolean) => {
    const r = camera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1, exif: false })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, exif: false });
    if (r.canceled || !r.assets[0]) return;
    const uri = r.assets[0].uri;
    proofs.add(uri);
    if (!ocrAvailable()) { setOcrNote('payment.ocrUnavailable'); setMode('form'); return; }
    setMode('reading');
    try {
      const res = await readPaymentScreenshot(uri);
      setOcr(res);
      setForm((f) => ({
        ...f,
        amount: res.amountPaise !== null ? paiseToInput(res.amountPaise) : f.amount,
        date: res.date && res.date <= todayIST() ? res.date : f.date,
        reference: res.reference ?? f.reference,
        method: res.method ?? f.method,
      }));
    } catch {
      setOcrNote('payment.readFailed');
    }
    setMode('form');
  };

  const save = async (skipDupCheck = false) => {
    const e: Record<string, string> = {};
    const paise = parseRupeesToPaise(form.amount);
    if (!paise || paise <= 0) e.amount = t('expense.invalidAmount');
    if (!form.workerId) e.worker = t('expense.required');
    if (!form.siteId) e.site = t('expense.chooseSite');
    if (ocr && ocr.status !== 'success' && !confirmed) e.confirm = t('payment.statusWarning');
    setErrors(e);
    if (Object.keys(e).length || !uid) return;
    setBusy(true);
    try {
      if (!skipDupCheck) {
        const dups = await checkDuplicates(form.reference.trim() || null, proofs.ready.map((p) => p.sha256));
        const ref = dups.references[0];
        const msgs = [ref ? t('payment.duplicateRef', { date: dateLabel(ref.business_date, true), amount: inr(ref.amount_paise) }) : null, dups.images.length ? t('payment.duplicateImage') : null].filter(Boolean);
        if (msgs.length) {
          setBusy(false);
          Alert.alert(t('errors.duplicate'), msgs.join('\n\n'), [
            { text: t('common.cancel'), style: 'cancel' },
            { text: t('payment.saveAnyway'), style: 'destructive', onPress: () => save(true) },
          ]);
          return;
        }
      }
      const attachments = await uploadProofs(uid, recordId, proofs.ready);
      await recordAdvance({
        id: recordId, worker_id: form.workerId!, site_id: form.siteId!, amount_paise: paise!, business_date: form.date,
        payment_method: form.method, reference: form.reference.trim() || null, note: form.note.trim() || null,
        ocr_status: ocr?.status ?? null, confirmed_success: ocr ? ocr.status === 'success' || confirmed : undefined,
      }, attachments);
      await draft.clear();
      invalidateFinance();
      toast(t('payment.saved'));
      router.back();
    } catch (err) {
      toast(t(errorKey(err)), 'error');
    } finally { setBusy(false); }
  };

  if (mode === 'choose') {
    return (
      <Screen header={<Header title={t('payment.title')} />}>
        <T v="heading" style={{ paddingVertical: space.lg }}>{t('payment.howTitle')}</T>
        <View style={{ gap: space.md }}>
          {[
            { icon: 'cellphone-screenshot', title: t('payment.fromScreenshot'), sub: t('payment.fromScreenshotHint'), onPress: () => pickScreenshot(false) },
            { icon: 'form-textbox', title: t('payment.manual'), sub: t('payment.manualHint'), onPress: () => { set('method', 'cash'); setMode('form'); } },
          ].map((o) => (
            <Pressable key={o.title} accessibilityRole="button" accessibilityLabel={o.title} onPress={o.onPress} style={({ pressed }) => [st.option, pressed && { backgroundColor: colors.sunken }]}>
              <View style={st.optIcon}><Icon name={o.icon} size={28} color={colors.accent} /></View>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="heading">{o.title}</T>
                <T v="body" color={colors.muted}>{o.sub}</T>
              </View>
              <Icon name="chevron-right" color={colors.subtle} />
            </Pressable>
          ))}
          <Button label={t('expense.camera')} icon="camera-outline" variant="ghost" onPress={() => pickScreenshot(true)} />
        </View>
      </Screen>
    );
  }
  if (mode === 'reading') return <Screen header={<Header title={t('payment.title')} />}><Loading label={t('payment.reading')} /></Screen>;

  const statusTone = ocr?.status === 'success' ? 'success' : ocr?.status === 'failed' ? 'danger' : 'warning';
  const statusText = ocr ? t(`payment.status${ocr.status[0]!.toUpperCase()}${ocr.status.slice(1)}`) : null;

  return (
    <Screen header={<Header title={t('payment.title')} />} footer={<Button label={t('payment.review')} icon="check" large loading={busy} disabled={!online || proofs.busy} onPress={() => save()} />}>
      <View style={{ gap: space.lg, paddingTop: space.sm }}>
        {!online ? <Notice text={t('common.onlineRequired')} /> : null}
        {ocrNote ? <Notice tone="warning" text={t(ocrNote)} /> : null}
        {ocr ? (
          <View style={{ gap: space.sm }}>
            <T v="overline" color={colors.muted}>{t('payment.found')}</T>
            {statusText ? <Notice tone={statusTone} text={statusText} /> : null}
            {ocr.receiver ? <Notice tone="neutral" icon="account-question-outline" text={`${t('payment.receiverSeen', { name: ocr.receiver })}. ${t('payment.receiverNote')}`} /> : null}
            {ocr.amountAmbiguous || (ocr.amountPaise === null && ocr.amountCandidates.length) ? (
              <View style={{ gap: space.xs }}>
                <T v="label">{t('payment.amountChoices')}</T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  {ocr.amountCandidates.map((c, i) => (
                    <Chip key={i} label={`${inr(c.paise)}${c.label === 'balance' ? ` (${t('payment.balanceLabel')})` : c.label === 'fee' ? ` (${t('payment.feeLabel')})` : ''}`} selected={parseRupeesToPaise(form.amount) === c.paise} onPress={() => set('amount', paiseToInput(c.paise))} />
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        ) : null}
        <AmountField label={t('common.amount')} value={form.amount} onChangeText={(v) => set('amount', v)} error={errors.amount} autoFocus={!ocr} />
        <SelectField label={t('common.worker')} placeholder={t('common.selectWorker')} value={form.workerId} error={errors.worker}
          options={(workers.data ?? []).filter((w) => w.active).map((w) => ({ value: w.id, label: w.full_name, sub: w.username, icon: 'account-outline' }))}
          onChange={(v) => set('workerId', v)} />
        {form.workerId ? (
          workerSites.length === 0 ? <Notice tone="warning" text={t('errors.not_assigned')} /> :
          <SelectField label={t('common.site')} placeholder={t('common.selectSite')} value={form.siteId} error={errors.site}
            options={workerSites.map((s) => ({ value: s.id, label: s.name, icon: 'map-marker-outline' }))} onChange={(v) => set('siteId', v)} />
        ) : null}
        <DateField label={t('common.date')} value={form.date} onChange={(v) => set('date', v)} />
        <View style={{ gap: space.xs }}>
          <T v="label" color={colors.ink2}>{t('common.method')}</T>
          <Segmented value={form.method} onChange={(v) => set('method', v)} options={(['upi', 'bank', 'cash', 'other'] as Method[]).map((m) => ({ value: m, label: t(`methods.${m}`) }))} />
        </View>
        {form.method !== 'cash' ? <Field label={t('common.reference')} value={form.reference} onChangeText={(v) => set('reference', v.replace(/\s/g, '').toUpperCase())} autoCapitalize="characters" maxLength={40} optional={t('common.optional')} /> : null}
        <Field label={t('payment.purpose')} value={form.note} onChangeText={(v) => set('note', v)} maxLength={500} optional={t('common.optional')} />
        <SectionTitle title={t('records.proofs')} />
        <ProofPicker slots={proofs.slots} onAdd={proofs.add} onRemove={proofs.remove} onRetry={proofs.retry} />
        {ocr && ocr.status !== 'success' ? (
          <View style={{ gap: space.xs }}>
            <Checkbox label={t('payment.confirmSuccess')} checked={confirmed} onChange={setConfirmed} />
            {errors.confirm ? <T v="caption" color={colors.danger}>{errors.confirm}</T> : null}
          </View>
        ) : null}
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  option: { flexDirection: 'row', alignItems: 'center', gap: space.lg, padding: space.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface, minHeight: 96 },
  optIcon: { width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
});
