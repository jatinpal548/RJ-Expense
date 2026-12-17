'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';
import { Spinner } from './ui';
import { AppShell } from './shell';

/** Role gate for /owner and /worker. Always resolves: login, the right home, or the page. */
export function RoleGate({ role, children }: { role: 'owner' | 'worker'; children: React.ReactNode }) {
  const { ready, session, profile } = useSession();
  const router = useRouter();
  const wrongRole = profile && profile.role !== role;
  useEffect(() => {
    if (!ready) return;
    if (!session || !profile) router.replace('/login');
    else if (profile.must_change_password) router.replace('/change-password');
    else if (wrongRole) router.replace(profile.role === 'owner' ? '/owner' : '/worker');
  }, [ready, session, profile, wrongRole, router]);
  if (!ready || !session || !profile || wrongRole || profile.must_change_password) return <div className="flex min-h-dvh items-center justify-center bg-bg"><Spinner /></div>;
  return <AppShell role={role}>{children}</AppShell>;
}
