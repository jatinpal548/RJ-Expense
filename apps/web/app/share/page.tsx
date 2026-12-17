'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, LogIn, SendHorizontal } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { getShared } from '@/lib/shareInbox';
import { BrandMark } from '@/components/brand';
import { Button, Notice, Spinner } from '@/components/ui';

/**
 * Landing page for Android's share sheet. The shared item stays on the device (IndexedDB) until a
 * signed-in user opens a form; nothing is saved until the user confirms in that form.
 */
export default function SharePage() {
  const { t } = useI18n();
  const { ready, session, profile } = useSession();
  const router = useRouter();
  const [preview, setPreview] = useState<{ url: string | null; text: string } | null | undefined>(undefined);

  useEffect(() => {
    let url: string | null = null;
    getShared().then((s) => {
      if (!s) { setPreview(null); return; }
      const f = s.files[0];
      url = f && f.type.startsWith('image/') ? URL.createObjectURL(f.blob) : null;
      setPreview({ url, text: s.text });
    });
    return () => { if (url) URL.revokeObjectURL(url); };
  }, []);

  useEffect(() => {
    if (ready && preview && profile?.role === 'worker') router.replace('/worker/expense?share=1');
  }, [ready, preview, profile, router]);

  if (!ready || preview === undefined || (preview && profile?.role === 'worker')) return <div className="flex min-h-dvh items-center justify-center"><Spinner /></div>;
  return (
    <main className="page-in mx-auto flex min-h-dvh w-full max-w-md flex-col gap-4 px-5 py-8">
      <div className="flex items-center gap-3"><BrandMark size={44} className="h-auto" /><h1 className="text-xl font-semibold">{t('share.title')}</h1></div>
      {!preview ? <Notice tone="neutral" text={t('share.nothing')} action={<Button variant="ghost" onClick={() => router.replace('/')}>Home</Button>} /> : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
          {preview.url ? <img src={preview.url} alt={t('share.title')} className="max-h-[45dvh] w-full rounded-2xl border border-line bg-sunken object-contain" /> : null}
          {preview.text ? <pre className="max-h-40 overflow-auto rounded-xl bg-sunken p-3 font-sans text-sm whitespace-pre-wrap">{preview.text}</pre> : null}
          {!session || !profile ? (
            <>
              <Notice text={t('share.loginFirst')} />
              <Button large icon={LogIn} onClick={() => router.push('/login')}>{t('auth.signIn')}</Button>
            </>
          ) : (
            <>
              <p className="font-semibold">{t('share.question')}</p>
              <Button large icon={SendHorizontal} onClick={() => router.replace('/owner/payment?share=1')}>{t('share.asPayment')}</Button>
              <Button large variant="secondary" icon={Building2} onClick={() => router.replace('/owner/expense?share=1')}>{t('share.asExpense')}</Button>
            </>
          )}
        </>
      )}
    </main>
  );
}
