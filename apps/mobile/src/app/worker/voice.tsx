import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import { addDays, categoryIcon, parseExpenseSpeech, parseRupeesToPaise, paiseToInput, spokenAmount, todayIST, type VoiceIssue } from '@rjps/shared';
import { useAuth } from '../../lib/auth';
import { useSync } from '../../lib/sync';
import { useVoiceInput } from '../../lib/voice';
import { speak, stopSpeaking } from '../../lib/tts';
import { currentLang } from '../../lib/i18n';
import { inr } from '../../lib/format';
import { submitWorkerExpense } from '../../lib/submit';
import { useCategoryOptions } from '../../hooks/useCategoryOptions';
import { useWorkerSites } from '../../hooks/useWorkerSites';
import { Header, Screen } from '../../components/layout';
import { MicPulse } from '../../components/MicPulse';
import { AmountField, Button, Icon, Notice, Segmented, T } from '../../components/ui';
import { CategoryGrid, SelectField } from '../../components/inputs';
import { useToast } from '../../components/toast';
import { colors, radius, space } from '../../theme/tokens';

interface Item { id: string; amount: string; categoryId: string | null; issues: VoiceIssue[]; funding: 'advance' | 'personal' }

const ISSUE_KEY: Record<VoiceIssue, string> = {
  ambiguous_amount: 'voice.ambiguous', approximate_amount: 'voice.approximate', multiple_categories: 'voice.multipleCategories',
  missing_category: 'voice.missingCategory', missing_amount: 'voice.notUnderstood', too_many_items: 'voice.tooMany',
};

export default function VoiceExpense() {
  const { t } = useTranslation();
  const lang = currentLang();
  const { session } = useAuth();
  const uid = session?.user.id;
  const { online, refresh } = useSync();
  const toast = useToast();
  const cats = useCategoryOptions();
  const ws = useWorkerSites();
  const voice = useVoiceInput(lang);
  const [items, setItems] = useState<Item[]>([]);
  const [issues, setIssues] = useState<VoiceIssue[]>([]);
  const [transcript, setTranscript] = useState('');
  const [date, setDate] = useState(todayIST());
  const [siteId, setSiteId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const mounted = useRef(true);
  const autoStart = useRef(true);

  useEffect(() => { if (!siteId && ws.sites.length === 1) setSiteId(ws.sites[0]!.id); }, [ws.sites, siteId]);

  const listen = () => { autoStart.current = false; stopSpeaking(); setError(null); voice.start(); };
  // spoken prompt first, then open the mic (never both at once, so the prompt is not transcribed).
  // The mic opens automatically only once, only if the screen is still open and the user has not acted.
  useEffect(() => {
    mounted.current = true;
    if (!started.current) {
      started.current = true;
      speak(t('voice.promptSpoken'), lang, () => {
        if (mounted.current && autoStart.current) { autoStart.current = false; voice.start(); }
      });
    }
    return () => { mounted.current = false; autoStart.current = false; stopSpeaking(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // parse a final transcript into editable drafts
  useEffect(() => {
    if (voice.state !== 'done' || !voice.finalText) return;
    const r = parseExpenseSpeech(voice.finalText);
    setTranscript(r.transcript);
    setIssues(r.issues);
    setItems(r.drafts.map((d) => ({ id: Crypto.randomUUID(), amount: d.amountPaise ? paiseToInput(d.amountPaise) : '', categoryId: d.categoryId, issues: d.issues, funding: 'advance' })));
    if (r.dayOffset !== null) setDate(addDays(todayIST(), r.dayOffset));
    setEditing(r.status !== 'ok');
    if (r.status === 'no_amount' || r.status === 'empty') speak(t('voice.notUnderstood'), lang);
  }, [voice.state, voice.finalText]); // eslint-disable-line react-hooks/exhaustive-deps

  const catLabel = (id: string | null) => cats.find((c) => c.id === id)?.label ?? '';
  const siteName = ws.sites.find((s) => s.id === siteId)?.name ?? '';
  const parsed = items.map((i) => ({ ...i, paise: parseRupeesToPaise(i.amount) }));
  const total = parsed.reduce((a, i) => a + (i.paise ?? 0), 0);
  const available = ws.available(siteId);
  const advanceTotal = parsed.filter((i) => i.funding === 'advance').reduce((a, i) => a + (i.paise ?? 0), 0);
  const exceeds = advanceTotal > Math.max(0, available);
  const complete = parsed.length > 0 && parsed.every((i) => i.paise && i.categoryId) && !!siteId;
  const canConfirm = complete && !exceeds && !saving;

  const confirmText = useMemo(() => {
    if (!complete) return '';
    const parts = parsed.map((i) => t('voice.confirmSpeech', { category: catLabel(i.categoryId), amount: spokenAmount(i.paise!, lang), site: siteName }).replace(/[?।]?\s*$/, ''));
    if (parsed.length === 1) return t('voice.confirmSpeech', { category: catLabel(parsed[0]!.categoryId), amount: spokenAmount(parsed[0]!.paise!, lang), site: siteName });
    return `${parts.join('. ')}. ${t('voice.totalOf', { amount: spokenAmount(total, lang), count: parsed.length })}. ${t('voice.isCorrect')}`;
  }, [complete, JSON.stringify(parsed), siteName, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  // speak the proposal once it is complete and not being edited
  useEffect(() => { if (confirmText && !editing && !saving) speak(confirmText, lang); }, [confirmText, editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (id: string, patch: Partial<Item>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch, issues: [] } : x)));

  const submit = async () => {
    if (!uid || !canConfirm) return;
    setSaving(true); setError(null); stopSpeaking();
    let sent = 0; let queued = 0;
    for (const i of parsed) {
      const r = await submitWorkerExpense(uid, {
        id: i.id, site_id: siteId!, category_id: i.categoryId!, amount_paise: i.paise!, advance_paise: i.funding === 'advance' ? i.paise! : 0,
        personal_paise: i.funding === 'personal' ? i.paise! : 0, business_date: date, payment_method: 'cash', note: transcript.slice(0, 200), no_bill: false,
      }, [], online);
      if (r.state === 'sent') sent++;
      else if (r.state === 'queued') queued++;
      else { setError(t(r.error)); speak(t('voice.errorSpeech'), lang); setSaving(false); setItems((xs) => xs.filter((x) => !parsed.slice(0, sent + queued).some((p) => p.id === x.id))); refresh(); return; }
    }
    refresh();
    const msg = queued ? t('voice.queuedSpeech') : t('voice.savedSpeech');
    speak(msg, lang);
    toast(queued ? t('expense.queued') : t('expense.submitted'), queued ? 'info' : 'success');
    router.back();
  };

  /* ------------------------------------------------------------------ render */
  const listening = voice.state === 'listening';
  if (!items.length || listening) {
    const errKey = voice.error === 'permission' ? 'voice.permissionDenied' : voice.error === 'no_speech' ? 'voice.noSpeech'
      : voice.error === 'unavailable' || voice.error === 'language' ? 'voice.unavailable' : voice.error === 'network' ? 'voice.networkNote' : voice.error ? 'voice.notUnderstood' : null;
    return (
      <Screen header={<Header title={t('voice.title')} />}>
        <View style={st.center}>
          <T v="heading" style={{ textAlign: 'center' }} accessibilityLiveRegion="polite">{listening ? t('voice.listening') : t('voice.tapToStart')}</T>
          <Pressable accessibilityRole="button" accessibilityLabel={listening ? t('voice.stop') : t('voice.tapToStart')} onPress={() => (listening ? voice.stop() : listen())}>
            <MicPulse active={listening} />
          </Pressable>
          <T v="body" color={colors.muted} style={{ textAlign: 'center' }}>{t('voice.prompt')}</T>
          {voice.partial ? <T v="title" style={{ textAlign: 'center' }}>“{voice.partial}”</T> : null}
          {voice.state === 'done' && !items.length ? <Notice tone="warning" text={t('voice.notUnderstood')} /> : null}
          {errKey && !listening ? <Notice tone={voice.error === 'network' ? 'accent' : 'warning'} text={t(errKey)}
            action={voice.error === 'permission' ? <Button label={t('voice.openSettings')} variant="ghost" onPress={() => Linking.openSettings()} /> : undefined} /> : null}
          {voice.state === 'done' && transcript ? <T v="body" color={colors.muted}>{t('voice.youSaid')}: “{transcript}”</T> : null}
        </View>
        <View style={{ gap: space.sm }}>
          {listening ? (
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button large label={t('voice.cancel')} variant="secondary" style={{ flex: 1 }} onPress={voice.cancel} />
              <Button large label={t('voice.stop')} icon="stop" variant="dark" style={{ flex: 1 }} onPress={voice.stop} />
            </View>
          ) : (
            <>
              <Button large label={t('voice.tryAgain')} icon="microphone" onPress={listen} />
              <Button large label={t('voice.typeInstead')} icon="keyboard-outline" variant="secondary" onPress={() => router.replace('/worker/expense')} />
            </>
          )}
          <T v="caption" color={colors.subtle} style={{ textAlign: 'center' }}>{t('voice.networkNote')}</T>
        </View>
      </Screen>
    );
  }

  return (
    <Screen header={<Header title={t('voice.isCorrect')} />}
      footer={
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <Button large label={editing ? t('common.done') : t('voice.change')} icon={editing ? 'check' : 'pencil-outline'} variant="secondary" style={{ flex: 1, minHeight: 64 }} onPress={() => setEditing(!editing)} />
          <Button large label={t('voice.correct')} icon="check-bold" variant="success" style={{ flex: 1.3, minHeight: 64 }} loading={saving} disabled={!canConfirm} onPress={submit} />
        </View>
      }>
      <View style={{ gap: space.lg, paddingTop: space.sm }}>
        <View style={st.said}>
          <T v="caption" color={colors.muted}>{t('voice.youSaid')}</T>
          <T v="bodyStrong">“{transcript}”</T>
          <Button label={t('voice.tryAgain')} icon="microphone" variant="ghost" onPress={() => { setItems([]); listen(); }} />
        </View>
        {[...new Set([...issues, ...items.flatMap((i) => i.issues)])].map((iss) => <Notice key={iss} tone="warning" text={t(ISSUE_KEY[iss])} />)}
        {ws.sites.length > 1 ? (
          <SelectField label={t('common.site')} placeholder={t('expense.chooseSite')} value={siteId} options={ws.sites.map((s) => ({ value: s.id, label: s.name, icon: 'map-marker-outline' }))} onChange={setSiteId} />
        ) : null}
        {parsed.map((i) => (
          <View key={i.id} style={st.card}>
            {editing || !i.paise || !i.categoryId ? (
              <View style={{ gap: space.md }}>
                <AmountField label={t('common.amount')} value={i.amount} onChangeText={(v) => update(i.id, { amount: v })} />
                <CategoryGrid options={cats} value={i.categoryId} onChange={(v) => update(i.id, { categoryId: v })} />
              </View>
            ) : (
              <View style={st.summary} accessible accessibilityLabel={`${catLabel(i.categoryId)}, ${inr(i.paise)}, ${siteName}`}>
                <View style={st.catIcon}><Icon name={categoryIcon(i.categoryId)} size={30} color={colors.accent} /></View>
                <View style={{ flex: 1 }}>
                  <T v="heading">{catLabel(i.categoryId)}</T>
                  <T v="caption" color={colors.muted}>{siteName}</T>
                </View>
                <T v="title" num>{inr(i.paise)}</T>
              </View>
            )}
            {exceeds ? (
              <Segmented value={i.funding} onChange={(v) => update(i.id, { funding: v })} options={[
                { value: 'advance', label: t('funding.advance'), icon: 'briefcase-outline' },
                { value: 'personal', label: t('funding.personal'), icon: 'wallet-outline' },
              ]} />
            ) : null}
          </View>
        ))}
        {parsed.length > 1 ? <T v="heading" num style={{ textAlign: 'right' }}>{t('common.total')}: {inr(total)}</T> : null}
        {exceeds ? <Notice tone="warning" text={t('expense.exceedsAdvance', { available: inr(Math.max(0, available)) })} /> : null}
        {error ? <Notice tone="danger" text={error} /> : null}
        <Button label={t('common.listen')} icon="volume-high" variant="ghost" disabled={!confirmText} onPress={() => speak(confirmText, lang)} />
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  center: { alignItems: 'center', gap: space.lg, paddingVertical: space.xl },
  said: { backgroundColor: colors.sunken, borderRadius: radius.md, padding: space.md, gap: space.xs },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong, padding: space.lg, gap: space.md },
  summary: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  catIcon: { width: 56, height: 56, borderRadius: radius.md, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
});
