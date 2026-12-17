'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Copy, RefreshCw } from 'lucide-react';
import { usernameSchema } from '@rjps/shared';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useSites } from '@/lib/hooks';
import { createWorker } from '@/lib/api';
import { errorKey } from '@/lib/errors';
import { invalidate } from '@/lib/query';
import { generatePassword } from '@/lib/password';
import { Page, TopBar } from '@/components/shell';
import { Sheet } from '@/components/sheet';
import { Button, Checkbox, Field, Notice, SectionTitle } from '@/components/ui';
import { useToast } from '@/components/toast';

export default function NewWorker() {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const { online } = useSession();
  const sites = useSites();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState(() => generatePassword());
  const [siteIds, setSiteIds] = useState<string[]>([]);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);

  const onPhone = (v: string) => {
    const clean = v.replace(/[^0-9+ -]/g, '');
    if (!username || username === phone.replace(/\D/g, '')) setUsername(clean.replace(/\D/g, ''));
    setPhone(clean);
  };
  const save = async () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = t('expense.required');
    const u = usernameSchema.safeParse(username);
    if (!u.success) e.username = t('errors.invalid_username');
    if (password.length < 8) e.password = t('errors.password_too_short');
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true); setError(null);
    try {
      const res = await createWorker({ username: u.data!, full_name: name.trim(), phone: phone.trim() || null, password, site_ids: siteIds });
      invalidate(['workers', 'assignments']);
      setCreated(`${t('auth.username')}: ${String(res.username)}\n${t('auth.password')}: ${password}`);
    } catch (err) { setError(errorKey(err)); } finally { setBusy(false); }
  };
  return (
    <>
      <TopBar title={t('workersScreen.add')} />
      <Page footer={<Button large full loading={busy} disabled={!online} onClick={save}>{t('common.save')}</Button>}>
        <div className="flex flex-col gap-4 pt-4">
          {!online ? <Notice text={t('common.onlineRequired')} /> : null}
          <Field label={t('workersScreen.name')} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} error={errs.name} autoFocus />
          <Field noMic label={t('workersScreen.phone')} value={phone} onChange={(e) => onPhone(e.target.value)} inputMode="tel" maxLength={16} optional={t('common.optional')} />
          <Field noMic label={t('workersScreen.username')} value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ''))} autoCapitalize="none" hint={t('workersScreen.usernameHint')} error={errs.username} maxLength={32} />
          <div className="flex items-end gap-2">
            <div className="flex-1"><Field noMic label={t('workersScreen.password')} value={password} onChange={(e) => setPassword(e.target.value)} autoCapitalize="none" error={errs.password} maxLength={72} /></div>
            <Button variant="secondary" icon={RefreshCw} onClick={() => setPassword(generatePassword())}>{t('workersScreen.generate')}</Button>
          </div>
          <p className="text-sm text-muted">{t('workersScreen.passwordHint')}</p>
          <SectionTitle title={t('workersScreen.assignSites')} />
          {(sites.data ?? []).filter((s) => !s.archived_at).map((s) => (
            <Checkbox key={s.id} label={s.name} checked={siteIds.includes(s.id)} onChange={(c) => setSiteIds((x) => (c ? [...x, s.id] : x.filter((i) => i !== s.id)))} />
          ))}
          {error ? <Notice tone="danger" text={t(error)} /> : null}
        </div>
      </Page>
      <Sheet open={!!created} onClose={() => router.back()} title={t('workersScreen.created')}>
        <div className="flex flex-col gap-3 px-5 pb-2">
          <pre className="rounded-xl bg-surface p-4 font-sans text-lg whitespace-pre-wrap">{created}</pre>
          <p className="text-sm text-muted">{t('workersScreen.passwordHint')}</p>
          <Button icon={Copy} onClick={async () => { await navigator.clipboard.writeText(created ?? ''); toast(t('common.copied')); }}>{t('workersScreen.copyCredentials')}</Button>
          <Button variant="secondary" onClick={() => router.back()}>{t('common.done')}</Button>
        </div>
      </Sheet>
    </>
  );
}
