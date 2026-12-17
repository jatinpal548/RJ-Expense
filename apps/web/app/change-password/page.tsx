'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, LogOut } from 'lucide-react';
import { isStrongPassword } from '@rjps/shared';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { changeOwnPassword } from '@/lib/api';
import { errorKey } from '@/lib/errors';
import { BrandMark } from '@/components/brand';
import { Button, Field, Notice, Spinner } from '@/components/ui';

/** First sign-in with a temporary password: the user must choose their own before any business data. */
export default function ChangePasswordPage() {
  const { t } = useI18n();
  const router = useRouter();
  const { ready, session, profile, reloadProfile, signOut } = useSession();
  const [pwd, setPwd] = useState('');
  const [pwd2, setPwd2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (!session || !profile) router.replace('/login');
    else if (!profile.must_change_password) router.replace('/');
  }, [ready, session, profile, router]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isStrongPassword(pwd)) { setError(t('errors.weak_password')); return; }
    if (pwd !== pwd2) { setError(t('auth.passwordMismatch')); return; }
    setBusy(true); setError(null);
    try {
      await changeOwnPassword(pwd);
      await reloadProfile();
      router.replace('/');
    } catch (err) { setError(t(errorKey(err))); } finally { setBusy(false); }
  };

  if (!ready || !profile) return <div className="flex min-h-dvh items-center justify-center"><Spinner /></div>;
  return (
    <main className="page-in mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-5 py-8">
      <BrandMark size={52} className="h-auto" />
      <h1 className="text-2xl font-bold">{t('auth.firstLoginTitle')}</h1>
      <p className="text-muted">{t('auth.firstLoginHint')}</p>
      <form onSubmit={save} className="flex flex-col gap-4">
        <Field label={t('auth.currentPassword')} type="password" autoComplete="new-password" value={pwd} onChange={(e) => setPwd(e.target.value)} hint={t('auth.passwordRule')} />
        <Field label={t('auth.repeatPassword')} type="password" autoComplete="new-password" value={pwd2} onChange={(e) => setPwd2(e.target.value)} />
        {error ? <Notice tone="danger" text={error} /> : null}
        <Button type="submit" large icon={KeyRound} loading={busy} disabled={!pwd || !pwd2}>{t('auth.savePassword')}</Button>
      </form>
      <Button variant="ghost" icon={LogOut} onClick={async () => { await signOut(); router.replace('/login'); }}>{t('auth.logout')}</Button>
    </main>
  );
}
