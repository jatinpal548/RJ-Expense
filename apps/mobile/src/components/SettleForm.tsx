import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import { parseRupeesToPaise, paiseToInput, todayIST } from '@rjps/shared';
import { useSync } from '../lib/sync';
import { useSites, useWallets, useWorkers } from '../lib/queries';
import { recordReimbursement, recordReturn, type Method } from '../lib/api';
import { errorKey } from '../lib/errors';
import { invalidateFinance } from '../lib/queryClient';
import { inr } from '../lib/format';
import { Header, Screen } from './layout';
import { AmountField, Button, Field, Notice, Segmented, T } from './ui';
import { DateField, SelectField } from './inputs';
import { useToast } from './toast';
import { colors, space } from '../theme/tokens';

/** Advance return (worker → company) and reimbursement (company → worker), validated against the site wallet. */
export function SettleForm({ kind }: { kind: 'return' | 'reimburse' }) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ worker?: string }>();
  const { online } = useSync();
  const toast = useToast();
  const workers = useWorkers();
  const sites = useSites();
  const [recordId] = useState(() => Crypto.randomUUID());
  const [workerId, setWorkerId] = useState<string | null>(params.worker ?? null);
  const [siteId, setSiteId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIST());
  const [method, setMethod] = useState<Method>('cash');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wallets = useWallets(workerId, null);
  const field = kind === 'return' ? 'advance_held' : 'reimbursement_owed';
  const options = useMemo(() => (wallets.data ?? []).filter((w) => w[field] > 0), [wallets.data, field]);
  const wallet = options.find((w) => w.site_id === siteId);
  const limit = wallet?.[field] ?? 0;
  const ns = kind === 'return' ? 'returnForm' : 'reimburseForm';

  useEffect(() => { if (options.length === 1) setSiteId(options[0]!.site_id); else if (!options.some((o) => o.site_id === siteId)) setSiteId(null); }, [options]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const paise = parseRupeesToPaise(amount);
    if (!workerId || !siteId) { setError(t('expense.required')); return; }
    if (!paise) { setError(t('expense.invalidAmount')); return; }
    if (paise > limit) { setError(t(`${ns}.tooMuch`, { amount: inr(limit) })); return; }
    setBusy(true); setError(null);
    try {
      const p = { id: recordId, worker_id: workerId, site_id: siteId, amount_paise: paise, business_date: date, payment_method: method, reference: reference.trim() || null, note: note.trim() || null };
      await (kind === 'return' ? recordReturn(p) : recordReimbursement(p));
      invalidateFinance();
      toast(t(`${ns}.saved`));
      router.back();
    } catch (e) { setError(t(errorKey(e))); } finally { setBusy(false); }
  };

  return (
    <Screen header={<Header title={t(`${ns}.title`)} />} footer={<Button label={t('common.save')} icon="check" large loading={busy} disabled={!online || !siteId} onPress={save} />}>
      <View style={{ gap: space.lg, paddingTop: space.sm }}>
        {!online ? <Notice text={t('common.onlineRequired')} /> : null}
        <SelectField label={t('common.worker')} placeholder={t('common.selectWorker')} value={workerId}
          options={(workers.data ?? []).map((w) => ({ value: w.id, label: w.full_name, sub: w.username, icon: 'account-outline' }))} onChange={setWorkerId} />
        {workerId && !wallets.isLoading && options.length === 0 ? <Notice tone="neutral" text={kind === 'return' ? t('returnForm.tooMuch', { amount: inr(0) }) : t('reimburseForm.nothingOwed')} /> : null}
        {options.length ? (
          <SelectField label={t('common.site')} placeholder={t('common.selectSite')} value={siteId}
            options={options.map((w) => ({ value: w.site_id, label: sites.data?.find((s) => s.id === w.site_id)?.name ?? '—', sub: inr(w[field]), icon: 'map-marker-outline' }))} onChange={setSiteId} />
        ) : null}
        {wallet ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <T v="label" color={colors.muted} style={{ flex: 1 }}>{kind === 'return' ? t('returnForm.available', { amount: inr(limit) }) : t('reimburseForm.owed', { amount: inr(limit) })}</T>
            <Button label={inr(limit)} variant="secondary" onPress={() => setAmount(paiseToInput(limit))} />
          </View>
        ) : null}
        <AmountField label={t('common.amount')} value={amount} onChangeText={setAmount} />
        <DateField label={t('common.date')} value={date} onChange={setDate} />
        <View style={{ gap: space.xs }}>
          <T v="label" color={colors.ink2}>{t('common.method')}</T>
          <Segmented value={method} onChange={setMethod} options={(['cash', 'upi', 'bank', 'other'] as Method[]).map((m) => ({ value: m, label: t(`methods.${m}`) }))} />
        </View>
        {method !== 'cash' ? <Field label={t('common.reference')} value={reference} onChangeText={(v) => setReference(v.toUpperCase())} maxLength={40} optional={t('common.optional')} /> : null}
        <Field label={t('common.note')} value={note} onChangeText={setNote} maxLength={500} optional={t('common.optional')} />
        {error ? <Notice tone="danger" text={error} /> : null}
      </View>
    </Screen>
  );
}
