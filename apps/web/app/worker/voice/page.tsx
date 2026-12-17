'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import { Briefcase, Check, Keyboard, MapPin, Mic, Pencil, Square, Volume2, Wallet } from 'lucide-react';
import { addDays, parseExpenseSpeech, parseRupeesToPaise, paiseToInput, spokenAmount, todayIST, type VoiceIssue } from '@rjps/shared';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useCategoryOptions, useWorkerSites } from '@/lib/hooks';
import { speechRecognitionCtor, useVoiceInput } from '@/lib/voice';
import { speak, stopSpeaking } from '@/lib/tts';
import { submitWorkerExpense } from '@/lib/queue';
import { invalidateFinance } from '@/lib/query';
import { inr } from '@/lib/format';
import { uuid } from '@/lib/files';
import { Page, TopBar } from '@/components/shell';
import { CategoryGrid, SelectField } from '@/components/inputs';
import { categoryIconFor } from '@/components/icons';
import { AmountField, Button, Notice, Segmented } from '@/components/ui';
import { useToast } from '@/components/toast';

interface Item { id: string; amount: string; categoryId: string | null; issues: VoiceIssue[]; funding: 'advance' | 'personal' }
const ISSUE_KEY: Record<VoiceIssue, string> = {
  ambiguous_amount: 'voice.ambiguous', approximate_amount: 'voice.approximate', multiple_categories: 'voice.multipleCategories',
  missing_category: 'voice.missingCategory', missing_amount: 'voice.notUnderstood', too_many_items: 'voice.tooMany',
};

export default function VoicePage() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const { session } = useSession();
  const uid = session?.user.id;
  const toast = useToast();
  const cats = useCategoryOptions();
  const ws = useWorkerSites();
  const [items, setItems] = useState<Item[]>([]);
  const [issues, setIssues] = useState<VoiceIssue[]>([]);
  const [transcript, setTranscript] = useState('');
  const [date, setDate] = useState(todayIST());
  const [picked, setPicked] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onFinal = (text: string) => {
    const r = parseExpenseSpeech(text);
    setTranscript(r.transcript);
    setIssues(r.issues);
    setItems(r.drafts.map((d) => ({ id: uuid(), amount: d.amountPaise ? paiseToInput(d.amountPaise) : '', categoryId: d.categoryId, issues: d.issues, funding: 'advance' })));
    if (r.dayOffset !== null) setDate(addDays(todayIST(), r.dayOffset));
    setEditing(r.status !== 'ok');
    if (r.status === 'no_amount' || r.status === 'empty') void speak(t('voice.notUnderstood'), lang);
  };
  const voice = useVoiceInput(lang, onFinal);
  const mounted = useRef(true);
  const autoStart = useRef(true);
  const started = useRef(false);
  const siteId = ws.sites.some((s) => s.id === picked) ? picked : ws.sites.length === 1 ? ws.sites[0]!.id : null;

  const listen = () => { autoStart.current = false; stopSpeaking(); setError(null); voice.start(); };
  // spoken prompt first, then the mic opens once (never both together, so the prompt is not transcribed)
  useEffect(() => {
    mounted.current = true;
    if (!started.current) {
      started.current = true;
      if (speechRecognitionCtor()) void speak(t('voice.promptSpoken'), lang, () => { if (mounted.current && autoStart.current) { autoStart.current = false; voice.start(); } });
    }
    return () => { mounted.current = false; autoStart.current = false; stopSpeaking(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const catLabel = (id: string | null) => cats.find((c) => c.id === id)?.label ?? '';
  const siteName = ws.sites.find((s) => s.id === siteId)?.name ?? '';
  const parsed = items.map((i) => ({ ...i, paise: parseRupeesToPaise(i.amount) }));
  const total = parsed.reduce((a, i) => a + (i.paise ?? 0), 0);
  const available = ws.available(siteId);
  const exceeds = parsed.filter((i) => i.funding === 'advance').reduce((a, i) => a + (i.paise ?? 0), 0) > Math.max(0, available);
  const complete = parsed.length > 0 && parsed.every((i) => i.paise && i.categoryId) && !!siteId;
  const confirmText = !complete ? '' : parsed.length === 1
    ? t('voice.confirmSpeech', { category: catLabel(parsed[0]!.categoryId), amount: spokenAmount(parsed[0]!.paise!, lang), site: siteName })
    : `${parsed.map((i) => `${catLabel(i.categoryId)} ${spokenAmount(i.paise!, lang)}`).join(', ')}. ${t('voice.totalOf', { amount: spokenAmount(total, lang), count: parsed.length })}, ${siteName}. ${t('voice.isCorrect')}`;
  useEffect(() => { if (confirmText && !editing && !saving) void speak(confirmText, lang); }, [confirmText, editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (id: string, patch: Partial<Item>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch, issues: [] } : x)));

  const submit = async () => {
    if (!uid || !complete || exceeds) return;
    setSaving(true); setError(null); stopSpeaking();
    let queued = 0;
    for (const i of parsed) {
      const r = await submitWorkerExpense(uid, {
        id: i.id, site_id: siteId!, category_id: i.categoryId!, amount_paise: i.paise!, advance_paise: i.funding === 'advance' ? i.paise! : 0,
        personal_paise: i.funding === 'personal' ? i.paise! : 0, business_date: date, payment_method: 'cash', note: transcript.slice(0, 200), no_bill: false,
      }, []);
      if (r.state === 'queued') queued++;
      if (r.state === 'rejected') {
        setError(t(r.error)); void speak(t('voice.errorSpeech'), lang); setSaving(false);
        setItems((xs) => xs.slice(xs.findIndex((x) => x.id === i.id)));
        return;
      }
    }
    invalidateFinance();
    void speak(queued ? t('voice.queuedSpeech') : t('voice.savedSpeech'), lang);
    toast(queued ? t('expense.queued') : t('expense.submitted'), queued ? 'info' : 'success');
    router.replace('/worker');
  };

  const listening = voice.state === 'listening';
  if (!items.length || listening) {
    const errKey = !voice.supported ? 'voice.unavailable' : voice.error === 'permission' ? 'voice.permissionDenied' : voice.error === 'no_speech' ? 'voice.noSpeech'
      : voice.error === 'unavailable' || voice.error === 'language' ? 'voice.unavailable' : voice.error === 'network' ? 'voice.networkNote' : voice.error ? 'voice.notUnderstood' : null;
    return (
      <>
        <TopBar title={t('voice.title')} />
        <Page footer={listening ? (
          <><Button large variant="secondary" className="flex-1" onClick={voice.cancel}>{t('voice.cancel')}</Button><Button large variant="dark" icon={Square} className="flex-1" onClick={voice.stop}>{t('voice.stop')}</Button></>
        ) : (
          <><Button large icon={Mic} className="flex-1" disabled={!voice.supported} onClick={listen}>{t('voice.tryAgain')}</Button><Button large variant="secondary" icon={Keyboard} className="flex-1" onClick={() => router.replace('/worker/expense')}>{t('voice.typeInstead')}</Button></>
        )}>
          <div className="flex flex-col items-center gap-5 py-8 text-center">
            <p aria-live="polite" className="text-xl font-semibold">{listening ? t('voice.listening') : t('voice.tapToStart')}</p>
            <button type="button" onClick={() => (listening ? voice.stop() : listen())} disabled={!voice.supported} aria-label={listening ? t('voice.stop') : t('voice.tapToStart')}
              className="relative flex size-44 items-center justify-center disabled:opacity-40">
              {listening ? <span className="halo absolute inset-0 rounded-full bg-accent" aria-hidden /> : null}
              <span className={clsx('relative flex size-36 items-center justify-center rounded-full text-white transition-colors', listening ? 'bg-danger' : 'bg-accent')}><Mic className="size-16" aria-hidden /></span>
            </button>
            <p className="max-w-xs text-muted">{t('voice.prompt')}</p>
            {voice.partial ? <p className="text-2xl font-semibold">“{voice.partial}”</p> : null}
            {voice.state === 'done' && !items.length ? <Notice text={t('voice.notUnderstood')} /> : null}
            {errKey && !listening ? <Notice tone={voice.error === 'network' ? 'accent' : 'warning'} text={t(errKey)} /> : null}
            {transcript && !items.length ? <p className="text-muted">{t('voice.youSaid')}: “{transcript}”</p> : null}
            <p className="text-xs text-faint">{t('voice.networkNote')}</p>
          </div>
        </Page>
      </>
    );
  }

  return (
    <>
      <TopBar title={t('voice.isCorrect')} />
      <Page footer={
        <>
          <Button large variant="secondary" icon={editing ? Check : Pencil} className="min-h-16 flex-1" onClick={() => setEditing(!editing)}>{editing ? t('common.done') : t('voice.change')}</Button>
          <Button large variant="success" icon={Check} className="min-h-16 flex-[1.3]" loading={saving} disabled={!complete || exceeds} onClick={submit}>{t('voice.correct')}</Button>
        </>
      }>
        <div className="flex flex-col gap-4 pt-4">
          <div className="rounded-xl bg-sunken p-3">
            <p className="text-xs text-muted">{t('voice.youSaid')}</p>
            <p className="font-semibold">“{transcript}”</p>
            <Button variant="ghost" icon={Mic} onClick={() => { setItems([]); listen(); }}>{t('voice.tryAgain')}</Button>
          </div>
          {[...new Set([...issues, ...items.flatMap((i) => i.issues)])].map((iss) => <Notice key={iss} text={t(ISSUE_KEY[iss])} />)}
          {ws.sites.length > 1 ? <SelectField label={t('common.site')} placeholder={t('expense.chooseSite')} value={siteId} options={ws.sites.map((s) => ({ value: s.id, label: s.name, icon: MapPin }))} onChange={setPicked} /> : null}
          {parsed.map((i) => {
            const Icon = categoryIconFor(i.categoryId);
            return (
              <div key={i.id} className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
                {editing || !i.paise || !i.categoryId ? (
                  <>
                    <AmountField label={t('common.amount')} value={i.amount} onChange={(v) => update(i.id, { amount: v })} />
                    <CategoryGrid options={cats} value={i.categoryId} onChange={(v) => update(i.id, { categoryId: v })} />
                  </>
                ) : (
                  <div className="flex items-center gap-3">
                    <span className="flex size-14 items-center justify-center rounded-xl bg-accent-soft"><Icon className="size-8 text-accent" aria-hidden /></span>
                    <span className="flex-1"><span className="block text-lg font-semibold">{catLabel(i.categoryId)}</span><span className="text-sm text-muted">{siteName}</span></span>
                    <span className="num text-2xl font-bold">{inr(i.paise)}</span>
                  </div>
                )}
                {exceeds ? <Segmented label={t('funding.title')} value={i.funding} onChange={(v) => update(i.id, { funding: v })} options={[{ value: 'advance', label: t('funding.advance'), icon: Briefcase }, { value: 'personal', label: t('funding.personal'), icon: Wallet }]} /> : null}
              </div>
            );
          })}
          {parsed.length > 1 ? <p className="num text-right text-lg font-semibold">{t('common.total')}: {inr(total)}</p> : null}
          {exceeds ? <Notice text={t('expense.exceedsAdvance', { available: inr(Math.max(0, available)) })} /> : null}
          {error ? <Notice tone="danger" text={error} /> : null}
          <Button variant="ghost" icon={Volume2} disabled={!confirmText} onClick={() => void speak(confirmText, lang)}>{t('common.listen')}</Button>
        </div>
      </Page>
    </>
  );
}
