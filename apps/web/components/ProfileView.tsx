'use client';
import { Attribution } from '@/components/brand';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bell, BellOff, CloudUpload, Download, LogOut, Mic } from 'lucide-react';
import { disablePush, enablePush, pushState, type PushState } from '@/lib/push';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { changeOwnPassword, setMyLanguage } from '@/lib/api';
import { errorKey } from '@/lib/errors';
import { isStrongPassword } from '@rjps/shared';
import { localDb } from '@/lib/localDb';
import { removeQueued, retryItem } from '@/lib/queue';
import { getSpeechLang, setSpeechLang, speechRecognitionCtor, type SpeechLang } from '@/lib/voice';
import { APP_VERSION } from '@/lib/config';
import { dateLabel, inr, categoryName } from '@/lib/format';
import { Page, TopBar } from './shell';
import { ConfirmSheet } from './sheet';
import { Badge, Button, Field, Notice, Segmented, SectionTitle } from './ui';
import { useToast } from './toast';

interface InstallEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }

export function ProfileView({ tab }: { tab: boolean }) {
  const { t, lang, setLang } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const { profile, signOut, online, syncNow, syncing, unsynced, session } = useSession();
  const uid = session?.user.id;
  const items = useLiveQuery(() => (uid ? localDb().queue.where('userId').equals(uid).sortBy('createdAt') : []), [uid]) ?? [];
  const [pwd, setPwd] = useState('');
  const [pwd2, setPwd2] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [speechLang, setSpeechLangState] = useState<SpeechLang>('hi-IN');
  const [stt, setStt] = useState<boolean | null>(null);
  const [install, setInstall] = useState<InstallEvent | null>(null);
  const [confirm, setConfirm] = useState<null | 'logout' | { discard: string }>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser capability check after hydration
    setStt(!!speechRecognitionCtor());
    setSpeechLangState(getSpeechLang());
    const onPrompt = (e: Event) => { e.preventDefault(); setInstall(e as InstallEvent); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  const changeLang = (l: 'hi' | 'en') => { setLang(l); setMyLanguage(l).catch(() => undefined); };
  const changePassword = async () => {
    if (!isStrongPassword(pwd)) { toast(t('errors.weak_password'), 'error'); return; }
    if (pwd !== pwd2) { toast(t('auth.passwordMismatch'), 'error'); return; }
    setPwdBusy(true);
    try { await changeOwnPassword(pwd); setPwd(''); setPwd2(''); toast(t('auth.passwordChanged')); }
    catch (e) { toast(t(errorKey(e)), 'error'); }
    finally { setPwdBusy(false); }
  };

  return (
    <>
      <TopBar back={!tab} title={t('profile.title')} />
      <Page>
        <div className="pt-5">
          <p className="text-2xl font-semibold">{profile?.full_name}</p>
          <p className="text-muted">{profile?.login_phone ?? `@${profile?.username}`} · {profile ? t(`profile.role_${profile.role}`) : ''}</p>
        </div>
        <SectionTitle title={t('language.change')} />
        <Segmented large label={t('language.change')} value={lang} onChange={changeLang} options={[{ value: 'hi', label: 'Hinglish (हिंग्लिश)' }, { value: 'en', label: 'English' }]} />

        <NotificationsSection />

        <SectionTitle title={t('profile.sync')} action={unsynced ? <Button variant="ghost" icon={CloudUpload} loading={syncing} disabled={!online} onClick={async () => { const n = await syncNow(); if (n) toast(t('sync.sentCount', { count: n })); }}>{t('sync.retry')}</Button> : undefined} />
        {!items.length ? <Notice tone="success" text={t('profile.allSynced')} /> : (
          <ul className="divide-y divide-line">
            {items.map((it) => (
              <li key={it.id} className="flex flex-col gap-1 py-3">
                <div className="flex items-center gap-2">
                  <span className="flex-1 font-semibold">{inr(it.payload.amount_paise)} · {categoryName(it.payload.category_id)}</span>
                  <Badge tone={it.status === 'failed' ? 'danger' : 'warning'} label={t(`statuses.${it.status === 'failed' ? 'failed' : it.status === 'syncing' ? 'syncing' : 'queued'}`)} />
                </div>
                <span className="text-sm text-muted">{dateLabel(it.payload.business_date)}{it.status === 'failed' && it.lastError ? ` · ${t('sync.conflict', { reason: t(it.lastError) })}` : ''}</span>
                {it.status === 'failed' ? (
                  <div className="flex gap-2">
                    <Button variant="ghost" onClick={async () => { await retryItem(it.id); void syncNow(); }}>{t('common.retry')}</Button>
                    <Button variant="ghost" onClick={() => setConfirm({ discard: it.id })}>{t('sync.discard')}</Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        <SectionTitle title={t('profile.speechLang')} />
        <div className="flex flex-col gap-2">
          <Segmented large label={t('profile.speechLang')} value={speechLang} onChange={(v) => { setSpeechLang(v); setSpeechLangState(v); }}
            options={[{ value: 'hi-IN', label: t('profile.speechHi') }, { value: 'en-IN', label: 'English' }]} />
          <p className="text-sm text-muted">{t('profile.speechHint')}</p>
          {stt === false ? <Notice icon={Mic} text={t('voice.unavailable')} /> : null}
          {install ? <Button variant="secondary" icon={Download} onClick={async () => { await install.prompt(); setInstall(null); }}>{lang === 'hi' ? 'App Install Karein (ऐप इंस्टॉल करें)' : 'Install app on this phone'}</Button> : null}
        </div>

        <SectionTitle title={t('auth.changePassword')} />
        <div className="flex flex-col gap-3">
          <Field label={t('auth.currentPassword')} type="password" autoComplete="new-password" value={pwd} onChange={(e) => setPwd(e.target.value)} />
          <Field label={t('auth.repeatPassword')} type="password" autoComplete="new-password" value={pwd2} onChange={(e) => setPwd2(e.target.value)} />
          <Button variant="secondary" loading={pwdBusy} disabled={!online || !pwd} onClick={changePassword}>{t('auth.changePassword')}</Button>
        </div>

        <div className="flex flex-col gap-3 pt-8">
          <Button variant="danger" icon={LogOut} onClick={() => setConfirm('logout')}>{t('auth.logout')}</Button>
          <p className="text-center text-sm text-faint">{t('profile.appVersion', { version: APP_VERSION })}</p>
          <Attribution className="pt-4" />
        </div>
      </Page>
      <ConfirmSheet open={!!confirm} onClose={() => setConfirm(null)} danger
        title={confirm === 'logout' ? t('auth.logout') : t('sync.discard')}
        message={confirm === 'logout' ? (unsynced ? t('auth.logoutUnsynced', { count: unsynced }) : t('auth.logoutConfirm')) : t('sync.discardConfirm')}
        confirmLabel={confirm === 'logout' ? (unsynced ? t('auth.logoutAnyway') : t('auth.logout')) : t('sync.discard')}
        onConfirm={async () => {
          if (confirm === 'logout') { await signOut(); router.replace('/login'); }
          else if (confirm && uid) await removeQueued(uid, confirm.discard);
        }} />
    </>
  );
}

/** Enable / disable Web Push on this phone. Permission is asked only when the button is pressed. */
function NotificationsSection() {
  const { t } = useI18n();
  const { online } = useSession();
  const toast = useToast();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { pushState().then(setState).catch(() => setState('unavailable')); }, []);
  if (state === null || state === 'unavailable') return null; // server not configured: nothing to offer
  const run = async (fn: () => Promise<PushState>) => {
    setBusy(true);
    try { setState(await fn()); } catch (e) { toast(t(errorKey(e)), 'error'); } finally { setBusy(false); }
  };
  return (
    <>
      <SectionTitle title={t('profile.notifications')} />
      <div className="flex flex-col gap-2">
        {state === 'on' ? <Notice tone="success" icon={Bell} text={t('profile.notifyOn')} />
          : state === 'denied' ? <Notice icon={BellOff} text={t('profile.notifyDenied')} />
          : state === 'unsupported' ? <Notice icon={BellOff} text={t('profile.notifyUnsupported')} />
          : <p className="text-sm text-muted">{t('profile.notifyHint')}</p>}
        {state === 'off' ? <Button variant="secondary" icon={Bell} loading={busy} disabled={!online} onClick={() => run(enablePush)}>{t('profile.notifyEnable')}</Button> : null}
        {state === 'on' ? <Button variant="ghost" icon={BellOff} loading={busy} onClick={() => run(disablePush)}>{t('profile.notifyDisable')}</Button> : null}
      </div>
    </>
  );
}
