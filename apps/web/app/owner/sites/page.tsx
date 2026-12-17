'use client';
import { useState } from 'react';
import Link from 'next/link';
import { ChevronRight, MapPin, MapPinPlus, Plus } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useAssignments, useSites } from '@/lib/hooks';
import { Page, TopBar, OfflineBanner } from '@/components/shell';
import { Empty, Segmented, Spinner } from '@/components/ui';

export default function SitesPage() {
  const { t } = useI18n();
  const [tab, setTab] = useState<'active' | 'archived'>('active');
  const sites = useSites();
  const assignments = useAssignments({ activeOnly: true });
  const list = (sites.data ?? []).filter((x) => (tab === 'active' ? !x.archived_at : !!x.archived_at));
  const count = (id: string) => (assignments.data ?? []).filter((a) => a.site_id === id).length;
  return (
    <>
      <TopBar back={false} title={t('tabs.sites')} right={<Link href="/owner/sites/new" className="mr-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-3 font-semibold text-accent hover:bg-accent-soft"><Plus className="size-5" aria-hidden />{t('sitesScreen.add')}</Link>} />
      <OfflineBanner />
      <Page>
        <div className="py-3"><Segmented label={t('tabs.sites')} value={tab} onChange={setTab} options={[{ value: 'active', label: t('sitesScreen.active') }, { value: 'archived', label: t('sitesScreen.archived') }]} /></div>
        {sites.isLoading ? <Spinner /> : !list.length ? (
          <Empty icon={MapPinPlus} title={tab === 'active' ? t('sitesScreen.empty') : t('sitesScreen.emptyArchived')} />
        ) : (
          <ul className="divide-y divide-line">
            {list.map((s) => (
              <li key={s.id}>
                <Link href={`/owner/sites/${s.id}`} className="flex min-h-16 items-center gap-3 py-3">
                  <span className="flex size-10 items-center justify-center rounded-xl bg-sunken"><MapPin className="size-5 text-ink-2" aria-hidden /></span>
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{s.name}</span><span className="block truncate text-sm text-muted">{[s.location, `${count(s.id)} ${t('common.workers')}`].filter(Boolean).join(' · ')}</span></span>
                  <ChevronRight className="size-5 text-faint" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Page>
    </>
  );
}
