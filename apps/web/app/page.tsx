'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';

/** Entry gate: language → login → role home. Never waits more than the session guard (≤4 s). */
export default function Home() {
  const { chosen } = useI18n();
  const { ready, session, profile } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (chosen === null || !ready) return;
    if (!chosen) router.replace('/language');
    else if (!session || !profile) router.replace('/login');
    else router.replace(profile.role === 'owner' ? '/owner' : '/worker');
  }, [chosen, ready, session, profile, router]);
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-hero text-hero-ink">
      <span className="flex size-16 items-center justify-center rounded-2xl border-b-4 border-accent bg-bg text-2xl font-extrabold text-ink">RJ</span>
      <span className="text-sm text-hero-muted">RJ Power Solutions</span>
    </div>
  );
}
