import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import { useQueryClient } from '@tanstack/react-query';
import { parseRupeesToPaise, todayIST } from '@rjps/shared';
import { useAuth } from '../../lib/auth';
import { useSync } from '../../lib/sync';
import { useSites } from '../../lib/queries';
import { addCategory, recordOwnerExpense, uploadProofs, type Method } from '../../lib/api';
import { errorKey } from '../../lib/errors';
import { invalidateFinance } from '../../lib/queryClient';
import { useProofs } from '../../hooks/useProofs';
import { useDraft } from '../../hooks/useDraft';
import { useCategoryOptions } from '../../hooks/useCategoryOptions';
import { Header, Screen } from '../../components/layout';
import { AmountField, Button, Checkbox, Field, Notice, Segmented, SectionTitle, T } from '../../components/ui';
import { CategoryGrid, DateField, ProofPicker, SelectField } from '../../components/inputs';
import { PromptSheet } from '../../components/sheets';
import { useToast } from '../../components/toast';
import { colors, space } from '../../theme/tokens';

interface Draft { amount: string; categoryId: string | null; siteId: string | null; date: string; method: Method; reference: string; note: string; noBill: boolean }

export default function OwnerExpense() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const uid = session?.user.id;
  const { online } = useSync();
  const toast = useToast();
  const qc = useQueryClient();
  const sites = useSites();
  const cats = useCategoryOptions();
  const [recordId] = useState(() => Crypto.randomUUID());
  const [form, setForm] = useState<Draft>({ amount: '', categoryId: null, siteId: null, date: todayIST(), method: 'upi', reference: '', note: '', noBill: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [addCat, setAddCat] = useState(false);
  const proofs = useProofs(uid);
  const draft = useDraft(uid, 'owner-expense', form);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setForm((f) => ({ ...f, [k]: v }));
  useEffect(() => { if (draft.restored?.amount) { setForm(draft.restored); toast(t('expense.draftRestored'), 'info'); } }, [draft.restored]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const e: Record<string, string> = {};
    const paise = parseRupeesToPaise(form.amount);
    if (!paise) e.amount = t('expense.invalidAmount');
    if (!form.categoryId) e.category = t('expense.required');
    if (!form.siteId) e.site = t('expense.chooseSite');
    setErrors(e);
    if (Object.keys(e).length || !uid) return;
    setBusy(true);
    try {
      const attachments = await uploadProofs(uid, recordId, proofs.ready);
      await recordOwnerExpense({ id: recordId, site_id: form.siteId!, category_id: form.categoryId!, amount_paise: paise!, business_date: form.date, payment_method: form.method, reference: form.reference.trim() || null, note: form.note.trim() || null, no_bill: form.noBill && !proofs.ready.length }, attachments);
      await draft.clear();
      invalidateFinance();
      toast(t('ownerExpense.saved'));
      router.back();
    } catch (err) { toast(t(errorKey(err)), 'error'); } finally { setBusy(false); }
  };

  const createCategory = async (name: string) => {
    try { const id = await addCategory(name, null); await qc.invalidateQueries({ queryKey: ['categories'] }); set('categoryId', id); setAddCat(false); }
    catch (err) { toast(t(errorKey(err)), 'error'); }
  };

  return (
    <Screen header={<Header title={t('ownerExpense.title')} subtitle={t('ownerExpense.hint')} />} footer={<Button label={t('common.save')} icon="check" large loading={busy} disabled={!online || proofs.busy} onPress={save} />}>
      <View style={{ gap: space.lg, paddingTop: space.sm }}>
        {!online ? <Notice text={t('common.onlineRequired')} /> : null}
        <AmountField label={t('common.amount')} value={form.amount} onChangeText={(v) => set('amount', v)} error={errors.amount} autoFocus />
        <View style={{ gap: space.xs }}>
          <T v="label" color={colors.ink2}>{t('common.category')}</T>
          <CategoryGrid options={cats} value={form.categoryId} onChange={(v) => set('categoryId', v)} />
          {errors.category ? <T v="caption" color={colors.danger}>{errors.category}</T> : null}
          <Button label={t('categories.addCustom')} icon="plus" variant="ghost" onPress={() => setAddCat(true)} />
        </View>
        <SelectField label={t('common.site')} placeholder={t('common.selectSite')} value={form.siteId} error={errors.site}
          options={(sites.data ?? []).filter((s) => !s.archived_at).map((s) => ({ value: s.id, label: s.name, icon: 'map-marker-outline' }))} onChange={(v) => set('siteId', v)} />
        <DateField label={t('common.date')} value={form.date} onChange={(v) => set('date', v)} />
        <View style={{ gap: space.xs }}>
          <T v="label" color={colors.ink2}>{t('common.method')}</T>
          <Segmented value={form.method} onChange={(v) => set('method', v)} options={(['upi', 'bank', 'cash', 'other'] as Method[]).map((m) => ({ value: m, label: t(`methods.${m}`) }))} />
        </View>
        {form.method !== 'cash' ? <Field label={t('common.reference')} value={form.reference} onChangeText={(v) => set('reference', v.toUpperCase())} maxLength={40} optional={t('common.optional')} /> : null}
        <Field label={t('common.note')} value={form.note} onChangeText={(v) => set('note', v)} maxLength={500} optional={t('common.optional')} />
        <SectionTitle title={t('records.proofs')} />
        <ProofPicker slots={proofs.slots} onAdd={proofs.add} onRemove={proofs.remove} onRetry={proofs.retry} />
        {!proofs.slots.length ? <Checkbox label={t('expense.noBill')} checked={form.noBill} onChange={(v) => set('noBill', v)} /> : null}
      </View>
      <PromptSheet visible={addCat} tone="primary" title={t('categories.addCustom')} label={t('categories.customName')} confirmLabel={t('common.save')} onConfirm={createCategory} onClose={() => setAddCat(false)} />
    </Screen>
  );
}
