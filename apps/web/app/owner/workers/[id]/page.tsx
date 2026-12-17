'use client';
import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, Share2, KeyRound, ListOrdered, SendHorizontal, UserCheck, UserX } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useAssignments, useSites, useWallets, useWorkers } from '@/lib/hooks';
import { resetWorkerPassword, setWorkerActive, updateWorker } from '@/lib/api';
import { normalizeIndianMobile } from '@rjps/shared';
import { errorKey } from '@/lib/errors';
import { invalidate } from '@/lib/query';
import { dateLabel } from '@/lib/format';
import { generatePassword, shareCredentials } from '@/lib/password';
import { Page, TopBar } from '@/components/shell';
import { Figure } from '@/components/finance';
import { ConfirmSheet, Sheet } from '@/components/sheet';
import { Badge, Button, Field, MobileField, Notice, Panel, SectionTitle, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';

export default function WorkerDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const workers = useWorkers();
  const sites = useSites();
  const wallets = useWallets(id);
  const history = useAssignments({ workerId: id });
  const [confirm, setConfirm] = useState<'reset' | 'active' | null>(null);
  const [creds, setCreds] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ name: string; mobile: string; error: string | null; busy: boolean } | null>(null);
  const w = workers.data?.find((x) => x.id === id);
  if (!w) return <><TopBar title="" /><Spinner /></>;
  const ws = wallets.data ?? [];
  const sum = (k: 'advances_received' | 'approved_spend' | 'advance_held' | 'reimbursement_owed' | 'pending_amount' | 'pending_advance') => ws.reduce((a, x) => a + x[k], 0);
  const siteName = (sid: string) => sites.data?.find((s) => s.id === sid)?.name ?? '—';

  const reset = async () => {
    const pwd = generatePassword();
    try {
      await resetWorkerPassword(w.id, pwd);
      setCreds(`RJ Power Solutions — Expense app\n${t('auth.mobile')}: ${w.login_phone ?? w.username}\n${t('auth.password')}: ${pwd}\n${t('workersScreen.tempPasswordNote')}\n${window.location.origin}`);
    } catch (e) { toast(t(errorKey(e)), 'error'); }
  };
  const saveEdit = async () => {
    if (!edit) return;
    const m = normalizeIndianMobile(edit.mobile);
    if (!edit.name.trim() || !m) { setEdit({ ...edit, error: t(!m ? 'errors.invalid_mobile' : 'expense.required') }); return; }
    setEdit({ ...edit, busy: true, error: null });
    try { await updateWorker(w.id, { full_name: edit.name.trim(), mobile: m }); invalidate(['workers']); toast(t('workersScreen.saved')); setEdit(null); }
    catch (e) { setEdit({ ...edit, busy: false, error: t(errorKey(e)) }); }
  };
  const toggle = async () => {
    try { await setWorkerActive(w.id, !w.active); invalidate(['workers']); } catch (e) { toast(t(errorKey(e)), 'error'); }
  };

  return (
    <>
      <TopBar title={w.full_name} subtitle={w.login_phone ?? `@${w.username}`} />
      <Page>
        {!w.active ? <div className="pt-3"><Badge tone="danger" label={t('workersScreen.inactive')} /></div> : null}
        <SectionTitle title={t('workersScreen.ledger')} />
        <Panel>
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-4"><Figure label={t('owner.totalPayments')} amount={sum('advances_received')} /><Figure label={t('owner.totalExpenses')} amount={sum('approved_spend') + sum('pending_amount')} /></div>
            <div className="flex flex-wrap gap-4"><Figure label={t('workersScreen.spent')} amount={sum('approved_spend')} /><Figure tone="warning" label={t('workersScreen.pending')} amount={sum('pending_amount')} /></div>
            <Figure label={t('owner.difference')} amount={sum('advances_received') - sum('approved_spend')} sub={t('owner.differenceNote')} />
          </div>
        </Panel>
        <div className="flex flex-col gap-2 pt-6">
          <Button icon={SendHorizontal} disabled={!w.active} onClick={() => router.push(`/owner/payment?worker=${w.id}`)}>{t('owner.recordPayment')}</Button>
          <Button variant="secondary" icon={ListOrdered} onClick={() => router.push(`/owner/records?worker=${w.id}`)}>{t('records.title')}</Button>
        </div>
        <SectionTitle title={t('workersScreen.history')} />
        <ul className="divide-y divide-line">
          {(history.data ?? []).map((a) => (
            <li key={a.id} className="flex min-h-14 items-center gap-3 py-2">
              <span className="flex-1"><span className="block font-semibold">{siteName(a.site_id)}</span>
                <span className="text-sm text-muted">{[t('workersScreen.since', { date: dateLabel(a.assigned_at.slice(0, 10), true) }), a.ended_at ? t('workersScreen.until', { date: dateLabel(a.ended_at.slice(0, 10), true) }) : null].filter(Boolean).join(' · ')}</span></span>
              {!a.ended_at ? <Badge tone="success" label={t('workersScreen.active')} /> : null}
            </li>
          ))}
        </ul>
        <SectionTitle title={t('workersScreen.credentials')} />
        <div className="flex flex-col gap-2">
          <Button variant="secondary" icon={Pencil} onClick={() => setEdit({ name: w.full_name, mobile: (w.login_phone ?? '').replace('+91', ''), error: null, busy: false })}>{t('workersScreen.editDetails')}</Button>
          <Button variant="secondary" icon={KeyRound} onClick={() => setConfirm('reset')}>{t('workersScreen.resetPassword')}</Button>
          <Button variant={w.active ? 'danger' : 'secondary'} icon={w.active ? UserX : UserCheck} onClick={() => setConfirm('active')}>{w.active ? t('workersScreen.deactivate') : t('workersScreen.activate')}</Button>
        </div>
      </Page>
      <ConfirmSheet open={!!confirm} onClose={() => setConfirm(null)} danger={confirm === 'active' && w.active}
        title={confirm === 'reset' ? t('workersScreen.resetPassword') : w.active ? t('workersScreen.deactivate') : t('workersScreen.activate')}
        message={confirm === 'active' && w.active ? t('workersScreen.deactivateConfirm', { name: w.full_name }) : w.full_name}
        confirmLabel={t('common.confirm')} onConfirm={() => void (confirm === 'reset' ? reset() : toggle())} />
      <Sheet open={!!creds} onClose={() => setCreds(null)} title={t('workersScreen.credentials')}>
        <div className="flex flex-col gap-3 px-5 pb-2">
          <pre className="rounded-xl bg-surface p-4 font-sans text-lg whitespace-pre-wrap">{creds}</pre>
          <p className="text-sm text-muted">{t('workersScreen.passwordHint')}</p>
          <Button icon={Share2} onClick={async () => { const r = await shareCredentials(creds ?? ''); if (r === 'copied') toast(t('common.copied')); }}>{t('workersScreen.shareCredentials')}</Button>
          <Button variant="secondary" onClick={() => setCreds(null)}>{t('common.done')}</Button>
        </div>
      </Sheet>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={t('workersScreen.editDetails')}>
        {edit ? (
          <div className="flex flex-col gap-3 px-5 pb-2">
            <Field label={t('workersScreen.name')} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={80} />
            <MobileField label={t('auth.mobile')} value={edit.mobile} onChange={(v) => setEdit({ ...edit, mobile: v })} hint={t('workersScreen.mobileHint')} autoComplete="off" />
            {edit.error ? <Notice tone="danger" text={edit.error} /> : null}
            <Button loading={edit.busy} onClick={saveEdit}>{t('common.save')}</Button>
          </div>
        ) : null}
      </Sheet>
    </>
  );
}
