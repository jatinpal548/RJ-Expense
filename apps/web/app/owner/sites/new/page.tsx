'use client';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useI18n } from '@/lib/i18n';
import { useSites } from '@/lib/hooks';
import { saveSite } from '@/lib/api';
import { errorKey } from '@/lib/errors';
import { invalidate } from '@/lib/query';
import { uuid } from '@/lib/files';
import { Page, TopBar } from '@/components/shell';
import { Button, Field, Notice, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';

function SiteForm({ id, initial }: { id?: string; initial?: { name: string; location: string | null } }) {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const [siteId] = useState(() => id ?? uuid());
  const [name, setName] = useState(initial?.name ?? '');
  const [location, setLocation] = useState(initial?.location ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (!name.trim()) { setError('expense.required'); return; }
    setBusy(true); setError(null);
    try {
      await saveSite(siteId, name.trim(), location.trim() || null);
      invalidate(['sites']);
      toast(t('sitesScreen.created'));
      router.back();
    } catch (e) { setError(errorKey(e)); } finally { setBusy(false); }
  };
  return (
    <>
      <TopBar title={id ? t('sitesScreen.edit') : t('sitesScreen.add')} />
      <Page footer={<Button large full loading={busy} onClick={save}>{t('common.save')}</Button>}>
        <div className="flex flex-col gap-4 pt-4">
          <Field label={t('sitesScreen.name')} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus={!id} />
          <Field label={t('sitesScreen.location')} value={location} onChange={(e) => setLocation(e.target.value)} maxLength={120} />
          {error ? <Notice tone="danger" text={t(error)} /> : null}
        </div>
      </Page>
    </>
  );
}

function Inner() {
  const id = useSearchParams().get('id') ?? undefined;
  const sites = useSites();
  if (!id) return <SiteForm />;
  const s = sites.data?.find((x) => x.id === id);
  if (!s) return <Spinner />;
  return <SiteForm id={id} initial={{ name: s.name, location: s.location }} />;
}

export default function Page_() { return <Suspense fallback={<Spinner />}><Inner /></Suspense>; }
