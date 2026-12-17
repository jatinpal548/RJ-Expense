'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw, Share2 } from 'lucide-react';
import { isStrongPassword, normalizeIndianMobile } from '@rjps/shared';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useSites } from '@/lib/hooks';
import { createWorker } from '@/lib/api';
import { errorKey } from '@/lib/errors';
import { invalidate } from '@/lib/query';
import { generatePassword, shareCredentials } from '@/lib/password';
import { Page, TopBar } from '@/components/shell';
import { Sheet } from '@/components/sheet';
import { Button, Checkbox, Field, MobileField, Notice, SectionTitle } from '@/components/ui';
import { useToast } from '@/components/toast';

export default function NewWorker() {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const { online } = useSession();
  const sites = useSites();
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState(() => generatePassword());
  const [siteIds, setSiteIds] = useState<string[]>([]);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);

  const save = async () => {
    const e: Record<string, string> = {};
    const m = normalizeIndianMobile(mobile);
    if (!name.trim()) e.name = t('expense.required');
    if (!m) e.mobile = t('errors.invalid_mobile');
    if (!isStrongPassword(password)) e.password = t('errors.weak_password');
    setErrs(e);
    if (Object.keys(e).length || !m) return;
    setBusy(true); setError(null);
    try {
      await createWorker({ mobile: m, full_name: name.trim(), password, site_ids: siteIds });
      invalidate(['workers', 'assignments']);
      setCreated(`RJ Power Solutions — Expense app\n${t('auth.mobile')}: ${m}\n${t('auth.password')}: ${password}\n${t('workersScreen.tempPasswordNote')}\n${window.location.origin}`);
    } catch (err) { setError(errorKey(err)); } finally { setBusy(false); }
  };

  return (
    <>
      <TopBar title={t('workersScreen.add')} />
      <Page footer={<Button large full loading={busy} disabled={!online} onClick={save}>{t('common.save')}</Button>}>
        <div className="flex flex-col gap-4 pt-4">
          {!online ? <Notice text={t('common.onlineRequired')} /> : null}
          <Field label={t('workersScreen.name')} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} error={errs.name} />
          <MobileField label={t('auth.mobile')} value={mobile} onChange={setMobile} error={errs.mobile} hint={t('workersScreen.mobileHint')} autoComplete="off" />
          <div className="flex items-end gap-2">
            <div className="flex-1"><Field noMic label={t('workersScreen.password')} value={password} onChange={(e) => setPassword(e.target.value)} autoCapitalize="none" error={errs.password} maxLength={72} /></div>
            <Button variant="secondary" icon={RefreshCw} onClick={() => setPassword(generatePassword())}>{t('workersScreen.generate')}</Button>
          </div>
          <p className="text-sm text-muted">{t('workersScreen.tempPasswordNote')}</p>
          <SectionTitle title={t('workersScreen.assignSites')} />
          {(sites.data ?? []).filter((s) => !s.archived_at).map((s) => (
            <Checkbox key={s.id} label={s.name} checked={siteIds.includes(s.id)} onChange={(c) => setSiteIds((x) => (c ? [...x, s.id] : x.filter((i) => i !== s.id)))} />
          ))}
          {error ? <Notice tone="danger" text={t(error)} /> : null}
        </div>
      </Page>
      <Sheet open={!!created} onClose={() => router.back()} title={t('workersScreen.created')}>
        <div className="flex flex-col gap-3 px-5 pb-2">
          <pre className="rounded-xl bg-surface p-4 font-sans text-base whitespace-pre-wrap">{created}</pre>
          <p className="text-sm text-muted">{t('workersScreen.passwordHint')}</p>
          <Button icon={Share2} onClick={async () => { const r = await shareCredentials(created ?? ''); if (r === 'copied') toast(t('common.copied')); }}>{t('workersScreen.shareCredentials')}</Button>
          <Button variant="secondary" onClick={() => router.back()}>{t('common.done')}</Button>
        </div>
      </Sheet>
    </>
  );
}
