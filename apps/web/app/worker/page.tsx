'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Camera, CloudUpload, Mic, PencilLine, Square, Volume2 } from 'lucide-react';
import { spokenAmount } from '@rjps/shared';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useAssignments, useRecordsPage, useSites, useWallets } from '@/lib/hooks';
import { inr } from '@/lib/format';
import { speak, stopSpeaking } from '@/lib/tts';
import { OfflineBanner } from '@/components/shell';
import { devanagari, rich, roman } from '@/lib/rich';
import { RecordListItem } from '@/components/records';
import { Button, IconButton, Notice, SectionTitle } from '@/components/ui';

export default function WorkerHome() {
  const { t, lang } = useI18n();
  const { profile, unsynced, online, syncNow, syncing } = useSession();
  const wallets = useWallets(profile?.id);
  const assignments = useAssignments({ activeOnly: true });
  const sites = useSites();
  const recent = useRecordsPage({}, 0);
  const [speaking, setSpeaking] = useState(false);
  const totals = useMemo(() => {
    const w = wallets.data ?? [];
    const sum = (k: 'advances_received' | 'approved_spend' | 'advance_held' | 'reimbursement_owed' | 'pending_amount' | 'pending_advance') => w.reduce((a, x) => a + x[k], 0);
    return { received: sum('advances_received'), spent: sum('approved_spend'), held: sum('advance_held'), owed: sum('reimbursement_owed'), pending: sum('pending_amount'), pendingAdv: sum('pending_advance') };
  }, [wallets.data]);
  const mySites = (assignments.data ?? []).map((a) => sites.data?.find((s) => s.id === a.site_id)?.name).filter(Boolean) as string[];

  const readAloud = () => {
    if (speaking) { stopSpeaking(); setSpeaking(false); return; }
    const text = [
      t('worker.hello', { name: profile?.full_name ?? '' }),
      mySites.length ? t('worker.currentSite', { site: mySites.join(', ') }) : t('worker.noSite'),
      `${t('worker.myExpenses')}: ${spokenAmount(totals.spent + totals.pending, lang)}`,
      `${t('worker.received')}: ${spokenAmount(totals.received, lang)}`,
      t('profile.instructions'),
    ].filter(Boolean).join('. ');
    setSpeaking(true);
    void speak(text, lang, () => setSpeaking(false));
  };

  return (
    <>
      <OfflineBanner />
      <main className="page-in mx-auto w-full max-w-2xl px-4 pt-[max(env(safe-area-inset-top),16px)] pb-10">
        <div className="flex items-center gap-2 py-3">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-semibold">{t('worker.hello', { name: profile?.full_name ?? '' })}</h1>
            <p className="truncate text-muted">{mySites.length ? t('worker.currentSite', { site: mySites.join(', ') }) : t('worker.noSite')}</p>
          </div>
          <IconButton icon={speaking ? Square : Volume2} label={speaking ? t('worker.stopReading') : t('worker.readAloud')} onClick={readAloud} className="text-accent" />
        </div>

        {unsynced ? (
          <div className="pb-3"><Notice icon={CloudUpload} text={t('worker.unsynced', { count: unsynced })} action={online ? <Button variant="ghost" loading={syncing} onClick={() => void syncNow()}>{t('worker.sendNow')}</Button> : undefined} /></div>
        ) : null}

        <section aria-label={roman(t('worker.myExpenses'))} className="grid grid-cols-2 gap-3 rounded-2xl bg-hero p-5 text-hero-ink">
          <div><p className="text-sm leading-tight text-hero-muted">{rich(t('worker.myExpenses'))}</p><p className="num text-[28px] leading-tight font-bold">{inr(totals.spent + totals.pending)}</p>
            {totals.pending ? <p className="text-xs text-hero-muted">{roman(t('worker.pending'))}: {inr(totals.pending)}</p> : null}</div>
          <div><p className="text-sm leading-tight text-hero-muted">{rich(t('worker.received'))}</p><p className="num text-[28px] leading-tight font-bold">{inr(totals.received)}</p></div>
        </section>

        <div className="flex flex-col gap-3 pt-4">
          <Link href="/worker/voice" className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl bg-accent p-5 text-white transition-[transform,background-color] hover:bg-accent-hover active:scale-[0.98]">
            <span className="flex size-16 items-center justify-center rounded-full bg-white/15"><Mic className="size-9" aria-hidden /></span>
            <span className="text-center text-xl leading-tight font-semibold">{roman(t('worker.speakCta'))}</span>
            {devanagari(t('worker.speakCta')) ? <span className="text-base opacity-85">{devanagari(t('worker.speakCta'))}</span> : null}
          </Link>
          <div className="grid grid-cols-2 gap-3">
            <Link href="/worker/expense" className="flex min-h-16 items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-3 font-semibold active:scale-[0.98]"><PencilLine className="size-6 shrink-0" aria-hidden /><span className="flex flex-col leading-tight"><span>{roman(t('worker.addCta'))}</span>{devanagari(t('worker.addCta')) ? <span className="hi-sub">{devanagari(t('worker.addCta'))}</span> : null}</span></Link>
            <Link href="/worker/expense?mode=scan" className="flex min-h-16 items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-3 font-semibold active:scale-[0.98]"><Camera className="size-6 shrink-0" aria-hidden /><span className="flex flex-col leading-tight"><span>{roman(t('worker.scanCta'))}</span>{devanagari(t('worker.scanCta')) ? <span className="hi-sub">{devanagari(t('worker.scanCta'))}</span> : null}</span></Link>
          </div>
        </div>

        <SectionTitle title={t('worker.recent')} action={<Link href="/worker/records" className="px-2 py-2 text-sm font-semibold text-accent">{t('common.showMore')}</Link>} />
        <div className="-mx-4 divide-y divide-line border-y border-line bg-surface">
          {(recent.data ?? []).slice(0, 5).map((r) => <RecordListItem key={r.id} r={r} showWorker={false} href={`/worker/records/${r.id}`} />)}
          {!recent.isLoading && !recent.data?.length ? <p className="px-4 py-5 text-muted">{t('common.nothingHere')}</p> : null}
        </div>
      </main>
    </>
  );
}
