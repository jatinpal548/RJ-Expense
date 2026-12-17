'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import { ArrowLeft, Home, MapPin, NotebookText, UserRound, Users, WifiOff, ListOrdered, type LucideIcon } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { IconButton } from './ui';
import { BrandMark } from './brand';
import { rich, roman } from '@/lib/rich';

export function TopBar({ title, subtitle, back = true, right }: { title: string; subtitle?: string; back?: boolean; right?: React.ReactNode }) {
  const router = useRouter();
  const { t } = useI18n();
  return (
    <header className="sticky top-0 z-30 flex min-h-14 items-center gap-1 border-b border-line bg-bg/95 px-1 pt-[env(safe-area-inset-top)] backdrop-blur no-print">
      {back ? <IconButton icon={ArrowLeft} label={t('common.back')} onClick={() => (history.length > 1 ? router.back() : router.replace('/'))} /> : <span className="w-3" />}
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-lg font-semibold">{rich(title)}</h1>
        {subtitle ? <p className="truncate text-sm text-muted">{subtitle}</p> : null}
      </div>
      {right}
    </header>
  );
}

export function OfflineBanner() {
  const { online } = useSession();
  const { t } = useI18n();
  if (online) return null;
  return (
    <div role="status" className="flex items-center gap-2 bg-warn-soft px-4 py-2 text-sm font-medium text-warn no-print">
      <WifiOff className="size-4 shrink-0" aria-hidden /><span>{rich(t('common.offline'))}</span>
    </div>
  );
}

/** Page body + optional sticky footer action area. */
export function Page({ children, footer, className }: { children: React.ReactNode; footer?: React.ReactNode; className?: string }) {
  return (
    <>
      <main className={clsx('page-in mx-auto w-full max-w-2xl px-4 pb-8', className)}>{children}</main>
      {footer ? (
        <div className="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] z-20 border-t border-line bg-bg/95 px-4 py-3 backdrop-blur md:bottom-0 no-print">
          <div className="mx-auto flex max-w-2xl gap-2">{footer}</div>
        </div>
      ) : null}
    </>
  );
}

interface Tab { href: string; label: string; icon: LucideIcon; match: (p: string) => boolean }

export function AppShell({ role, children }: { role: 'owner' | 'worker'; children: React.ReactNode }) {
  const { t } = useI18n();
  const path = usePathname();
  const tabs: Tab[] = role === 'owner'
    ? [
        { href: '/owner', label: t('tabs.home'), icon: Home, match: (p) => p === '/owner' },
        { href: '/owner/sites', label: t('tabs.sites'), icon: MapPin, match: (p) => p.startsWith('/owner/sites') },
        { href: '/owner/workers', label: t('tabs.workers'), icon: Users, match: (p) => p.startsWith('/owner/workers') },
        { href: '/owner/records', label: t('tabs.records'), icon: ListOrdered, match: (p) => p.startsWith('/owner/records') },
      ]
    : [
        { href: '/worker', label: t('tabs.home'), icon: Home, match: (p) => p === '/worker' },
        { href: '/worker/records', label: t('tabs.records'), icon: NotebookText, match: (p) => p.startsWith('/worker/records') },
        { href: '/worker/profile', label: t('tabs.profile'), icon: UserRound, match: (p) => p.startsWith('/worker/profile') },
      ];
  return (
    <div className="flex min-h-dvh md:pl-56">
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line-strong bg-surface pb-[env(safe-area-inset-bottom)] md:inset-x-auto md:top-0 md:left-0 md:w-56 md:flex-col md:border-t-0 md:border-r md:pt-4 no-print">
        <div className="hidden items-center gap-2 px-5 pb-6 md:flex">
          <BrandMark size={40} className="h-auto" />
          <span className="text-sm leading-tight font-semibold">RJ Power<br /><span className="font-normal text-muted">{t('app.product')}</span></span>
        </div>
        {tabs.map((tab) => {
          const on = tab.match(path);
          return (
            <Link key={tab.href} href={tab.href} aria-current={on ? 'page' : undefined}
              className={clsx('flex min-h-16 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors md:min-h-12 md:flex-none md:flex-row md:justify-start md:gap-3 md:px-5 md:text-[15px]',
                on ? 'text-accent' : 'text-muted hover:text-ink')}>
              <tab.icon className={clsx(role === 'worker' ? 'size-7' : 'size-6', 'md:size-5')} aria-hidden strokeWidth={on ? 2.4 : 2} />
              {roman(tab.label)}
            </Link>
          );
        })}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0">{children}</div>
    </div>
  );
}
