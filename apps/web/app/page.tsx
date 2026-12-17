'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { BrandLogo } from '@/components/brand';
import { getShared } from '@/lib/shareInbox';

/** Entry gate: language → login → role home. Never waits more than the session guard (≤4 s). */
export default function Home() {
  const { chosen } = useI18n();
  const { ready, session, profile } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (chosen === null || !ready) return;
    if (!chosen) router.replace('/language');
    else if (!session || !profile) router.replace('/login');
    else if (profile.must_change_password) router.replace('/change-password');
    // a screenshot shared while logged out waits on the device; continue it after login
    else void getShared().then((sh) => router.replace(sh ? '/share' : profile.role === 'owner' ? '/owner' : '/worker'));
  }, [chosen, ready, session, profile, router]);
  return (
    <div className="flex min-h-dvh items-center justify-center bg-white">
      <BrandLogo width={180} className="fade-in h-auto" />
    </div>
  );
}
