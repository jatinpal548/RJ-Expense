'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Languages } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { Button, Field, Notice } from '@/components/ui';

export default function LoginPage() {
  const { t, lang } = useI18n();
  const { signIn, notice, clearNotice } = useSession();
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); clearNotice();
    const err = await signIn(username, password);
    setBusy(false);
    if (err) setError(err);
    else router.replace('/');
  };

  return (
    <main className="page-in mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pt-[max(env(safe-area-inset-top),24px)] pb-10">
      <div className="flex items-center gap-3 py-6">
        <span className="flex size-12 items-center justify-center rounded-xl border-b-[3px] border-accent bg-ink text-lg font-extrabold text-hero-ink">RJ</span>
        <div className="flex-1">
          <p className="text-lg font-semibold">{t('app.name')}</p>
          <p className="text-muted">{t('app.product')}</p>
        </div>
        <Link href="/language" className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line-strong px-3 text-sm font-medium">
          <Languages className="size-4" aria-hidden />{lang === 'hi' ? 'हिंदी' : 'English'}
        </Link>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-4 pt-8">
        <h1 className="text-3xl font-bold">{t('auth.title')}</h1>
        {notice ? <Notice text={t(notice)} /> : null}
        <Field label={t('auth.username')} name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" value={username} onChange={(e) => setUsername(e.target.value)} />
        <div className="relative">
          <Field label={t('auth.password')} name="password" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="pr-12" />
          <button type="button" onClick={() => setShow(!show)} aria-label={show ? t('auth.hidePassword') : t('auth.showPassword')} className="absolute right-1 bottom-0 flex size-12 items-center justify-center text-muted">
            {show ? <EyeOff className="size-5" aria-hidden /> : <Eye className="size-5" aria-hidden />}
          </button>
        </div>
        {error ? <Notice tone="danger" text={t(error)} /> : null}
        <Button type="submit" large loading={busy} disabled={!username || !password}>{busy ? t('auth.signingIn') : t('auth.signIn')}</Button>
        <p className="text-sm text-muted">{t('auth.help')}</p>
      </form>
    </main>
  );
}
