'use client';
import { Suspense, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, MapPin, UserRound } from 'lucide-react';
import { parseRupeesToPaise, paiseToInput, todayIST } from '@rjps/shared';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useSites, useWallets, useWorkers } from '@/lib/hooks';
import { recordReimbursement, recordReturn, type Method } from '@/lib/api';
import { errorKey } from '@/lib/errors';
import { invalidateFinance } from '@/lib/query';
import { inr } from '@/lib/format';
import { uuid } from '@/lib/files';
import { Page, TopBar } from './shell';
import { DateField, SelectField } from './inputs';
import { AmountField, Button, Field, Label, Notice, Segmented, Spinner } from './ui';
import { useToast } from './toast';

/** Advance return (worker → company) and reimbursement (company → worker), limited to the site wallet. */
function Form({ kind }: { kind: 'return' | 'reimburse' }) {
  const { t } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const { online } = useSession();
  const toast = useToast();
  const workers = useWorkers();
  const sites = useSites();
  const [recordId] = useState(() => uuid());
  const [workerId, setWorkerId] = useState<string | null>(params.get('worker'));
  const [picked, setPicked] = useState<string | null>(null);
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
  const siteId = options.some((o) => o.site_id === picked) ? picked : options.length === 1 ? options[0]!.site_id : null;
  const limit = options.find((w) => w.site_id === siteId)?.[field] ?? 0;
  const ns = kind === 'return' ? 'returnForm' : 'reimburseForm';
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
    <>
      <TopBar title={t(`${ns}.title`)} />
      <Page footer={<Button large full icon={Check} loading={busy} disabled={!online || !siteId} onClick={save}>{t('common.save')}</Button>}>
        <div className="flex flex-col gap-4 pt-4">
          {!online ? <Notice text={t('common.onlineRequired')} /> : null}
          <SelectField label={t('common.worker')} placeholder={t('common.selectWorker')} value={workerId} options={(workers.data ?? []).map((w) => ({ value: w.id, label: w.full_name, sub: w.username, icon: UserRound }))} onChange={setWorkerId} />
          {workerId && !wallets.isLoading && !options.length ? <Notice tone="neutral" text={kind === 'return' ? t('returnForm.tooMuch', { amount: inr(0) }) : t('reimburseForm.nothingOwed')} /> : null}
          {options.length ? <SelectField label={t('common.site')} placeholder={t('common.selectSite')} value={siteId} onChange={setPicked}
            options={options.map((w) => ({ value: w.site_id, label: sites.data?.find((s) => s.id === w.site_id)?.name ?? '—', sub: inr(w[field]), icon: MapPin }))} /> : null}
          {siteId ? (
            <div className="flex items-center gap-2">
              <p className="flex-1 text-sm text-muted">{kind === 'return' ? t('returnForm.available', { amount: inr(limit) }) : t('reimburseForm.owed', { amount: inr(limit) })}</p>
              <Button variant="secondary" onClick={() => setAmount(paiseToInput(limit))}>{inr(limit)}</Button>
            </div>
          ) : null}
          <AmountField label={t('common.amount')} value={amount} onChange={setAmount} />
          <DateField label={t('common.date')} value={date} onChange={setDate} />
          <div className="flex flex-col gap-1.5"><Label>{t('common.method')}</Label>
            <Segmented label={t('common.method')} value={method} onChange={setMethod} options={(['cash', 'upi', 'bank', 'other'] as Method[]).map((m) => ({ value: m, label: t(`methods.${m}`) }))} /></div>
          {method !== 'cash' ? <Field label={t('common.reference')} value={reference} onChange={(e) => setReference(e.target.value.toUpperCase())} maxLength={40} optional={t('common.optional')} /> : null}
          <Field label={t('common.note')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} optional={t('common.optional')} />
          {error ? <Notice tone="danger" text={error} /> : null}
        </div>
      </Page>
    </>
  );
}

export function SettleForm({ kind }: { kind: 'return' | 'reimburse' }) {
  return <Suspense fallback={<Spinner />}><Form kind={kind} /></Suspense>;
}
