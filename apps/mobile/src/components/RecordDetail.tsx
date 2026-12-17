import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';
import * as Crypto from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { formatTimestampIST, spokenAmount } from '@rjps/shared';
import { useRecord, useRecordExtras } from '../lib/queries';
import { reviewExpense, reverseRecord, signedProofUrl } from '../lib/api';
import { errorKey } from '../lib/errors';
import { invalidateFinance } from '../lib/queryClient';
import { dateLabel, inr, kindLabel, recordCategory } from '../lib/format';
import { currentLang } from '../lib/i18n';
import { speak } from '../lib/tts';
import { useSync } from '../lib/sync';
import { Header, Screen, ErrorState, Loading } from './layout';
import { Button, Divider, Icon, IconButton, Notice, SectionTitle, T } from './ui';
import { PromptSheet } from './sheets';
import { StatusBadge } from './records';
import { useToast } from './toast';
import { colors, radius, space } from '../theme/tokens';

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <View style={st.kv} accessible accessibilityLabel={`${label}: ${value}`}>
      <T v="label" color={colors.muted} style={{ flex: 1 }}>{label}</T>
      <T v="body" style={{ flex: 1.4, textAlign: 'right' }}>{value}</T>
    </View>
  );
}

export function RecordDetail({ id, owner }: { id: string; owner: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { online } = useSync();
  const rec = useRecord(id);
  const extras = useRecordExtras(id);
  const [busy, setBusy] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<'reject' | 'reverse' | null>(null);
  const [preview, setPreview] = useState<Record<string, string>>({});
  const [reversalId] = useState(() => Crypto.randomUUID());

  if (rec.isLoading) return <Screen header={<Header title={t('records.detail')} />}><Loading /></Screen>;
  const r = rec.data;
  if (!r) return <Screen header={<Header title={t('records.detail')} />}><ErrorState message={t('errors.not_found')} onRetry={() => rec.refetch()} /></Screen>;

  const isExpense = r.kind === 'worker_expense' || r.kind === 'owner_expense';
  const title = isExpense ? recordCategory(r) : kindLabel(r.kind);
  const canReview = owner && r.kind === 'worker_expense' && r.status === 'pending';
  const canReverse = owner && r.is_effective && !r.is_reversed && r.kind !== 'reversal';
  const canCorrect = !owner && r.kind === 'worker_expense' && (r.status === 'rejected' || r.status === 'pending') && !r.is_corrected;

  const done = (msg: string) => { invalidateFinance(); toast(msg); };
  const approve = () => Alert.alert(t('records.approve'), `${title} · ${inr(r.amount_paise)} · ${r.worker_name ?? ''}`, [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('records.approve'), onPress: async () => {
      setBusy('approve');
      try { await reviewExpense(r.id, true); done(t('records.approved')); }
      catch (e) { toast(t(errorKey(e)), 'error'); }
      finally { setBusy(null); }
    } },
  ]);
  const reject = async (reason: string) => {
    setBusy('reject');
    try { await reviewExpense(r.id, false, reason); setPrompt(null); done(t('records.rejected')); }
    catch (e) { toast(t(errorKey(e)), 'error'); }
    finally { setBusy(null); }
  };
  const reverse = async (reason: string) => {
    setBusy('reverse');
    try { await reverseRecord(reversalId, r.id, reason); setPrompt(null); done(t('records.reversed')); }
    catch (e) { toast(t(errorKey(e)), 'error'); }
    finally { setBusy(null); }
  };

  const openProof = async (a: { id: string; storage_path: string; mime: string }) => {
    try {
      const url = await signedProofUrl(a.storage_path);
      if (a.mime.startsWith('image/')) { setPreview((p) => ({ ...p, [a.id]: url })); return; }
      const dest = new File(Paths.cache, `proof-${a.id}.pdf`);
      if (dest.exists) dest.delete();
      const file = await File.downloadFileAsync(url, dest);
      await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf' });
    } catch { toast(t('records.proofFailed'), 'error'); }
  };

  const readAloud = () => {
    const lang = currentLang();
    speak(`${title}. ${spokenAmount(r.amount_paise, lang)}. ${r.site_name}. ${r.is_reversed ? t('statuses.reversed') : t(`statuses.${r.status}`)}. ${r.review_reason ?? ''}`, lang);
  };

  return (
    <Screen header={<Header title={t('records.detail')} right={<IconButton icon="volume-high" label={t('common.listen')} onPress={readAloud} />} />}
      footer={canReview ? (
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button label={t('records.reject')} icon="close" variant="danger" style={{ flex: 1 }} disabled={!online} loading={busy === 'reject'} onPress={() => setPrompt('reject')} />
          <Button label={t('records.approve')} icon="check" variant="success" style={{ flex: 1.3 }} disabled={!online} loading={busy === 'approve'} onPress={approve} />
        </View>
      ) : canCorrect ? (
        <Button label={t('records.correct')} icon="pencil-outline" large onPress={() => router.push({ pathname: '/worker/expense', params: { correct: r.id } })} />
      ) : undefined}>
      <View style={st.top}>
        <T v="label" color={colors.muted}>{kindLabel(r.kind)}</T>
        <T v="title">{title}</T>
        <T v="display" num style={r.is_reversed || r.status === 'rejected' ? { color: colors.subtle, textDecorationLine: 'line-through' } : null}>{inr(r.amount_paise)}</T>
        <StatusBadge r={r} />
      </View>

      {r.status === 'rejected' && r.review_reason ? <Notice tone="danger" icon="message-alert-outline" text={r.review_reason} /> : null}
      {r.ocr_status && r.ocr_status !== 'success' ? <Notice tone="warning" text={t('records.ocrFlag')} /> : null}
      {r.supersedes ? <Notice tone="neutral" icon="history" text={t('records.correctionOf')} action={<Button label={t('common.showMore')} variant="ghost" onPress={() => router.push(owner ? `/owner/record/${r.supersedes}` : `/worker/record/${r.supersedes}`)} />} /> : null}
      {r.reversal_of ? <Notice tone="neutral" icon="undo-variant" text={`${t('kinds.reversal')}: ${r.reversed_kind ? kindLabel(r.reversed_kind) : ''}`} action={<Button label={t('common.showMore')} variant="ghost" onPress={() => router.push(`/owner/record/${r.reversal_of}`)} />} /> : null}

      <View style={{ paddingTop: space.lg }}>
        <Row label={t('common.worker')} value={r.worker_name} />
        <Row label={t('common.site')} value={r.site_name} />
        <Row label={t('common.date')} value={dateLabel(r.business_date, true)} />
        <Row label={t('common.method')} value={r.payment_method ? t(`methods.${r.payment_method}`) : null} />
        <Row label={t('common.reference')} value={r.reference} />
        {r.kind === 'worker_expense' ? (
          <>
            <Row label={t('funding.advancePart')} value={r.advance_paise ? inr(r.advance_paise) : null} />
            <Row label={t('funding.personalPart')} value={r.personal_paise ? inr(r.personal_paise) : null} />
          </>
        ) : null}
        <Row label={t('common.note')} value={r.note} />
        <Row label={t('records.createdBy')} value={formatTimestampIST(r.created_at, currentLang())} />
      </View>

      <SectionTitle title={t('records.proofs')} />
      {r.no_bill && !r.attachment_count ? <T v="body" color={colors.muted}>{t('records.noProof')}</T> : null}
      {(extras.data?.attachments ?? []).map((a) => (
        <View key={a.id} style={{ gap: space.sm, paddingBottom: space.sm }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('records.openProof')} onPress={() => openProof(a)} style={st.proof}>
            <Icon name={a.mime === 'application/pdf' ? 'file-pdf-box' : 'image-outline'} color={colors.ink2} />
            <T v="label" style={{ flex: 1 }}>{t('records.openProof')}</T>
            <T v="caption" color={colors.muted}>{Math.ceil(a.size_bytes / 1024)} KB</T>
          </Pressable>
          {preview[a.id] ? <Image source={{ uri: preview[a.id] }} style={st.image} contentFit="contain" accessibilityLabel={t('records.proofs')} /> : null}
        </View>
      ))}

      <SectionTitle title={t('records.history')} />
      {(extras.data?.events ?? []).map((e, i) => (
        <View key={e.id}>
          {i > 0 ? <Divider /> : null}
          <View style={st.event}>
            <T v="label" style={{ flex: 1 }}>{t(`statuses.${({ submitted: 'pending', resubmitted: 'pending', approved: 'approved', rejected: 'rejected', superseded: 'superseded', posted: 'posted', reversed: 'reversed' } as Record<string, string>)[e.action] ?? 'posted'}`)}{e.reason ? ` — ${e.reason}` : ''}</T>
            <T v="caption" color={colors.muted}>{formatTimestampIST(e.created_at, currentLang())}</T>
          </View>
        </View>
      ))}

      {canReverse ? (
        <View style={{ paddingTop: space.xl }}>
          <Button label={t('records.reverse')} icon="undo-variant" variant="danger" disabled={!online} onPress={() => setPrompt('reverse')} />
        </View>
      ) : null}

      <PromptSheet visible={prompt === 'reject'} title={t('records.reject')} label={t('records.rejectReason')} hint={t('records.rejectReasonHint')} confirmLabel={t('records.reject')} busy={busy === 'reject'} onConfirm={reject} onClose={() => setPrompt(null)} />
      <PromptSheet visible={prompt === 'reverse'} title={t('records.reverse')} message={t('records.reverseConfirm')} label={t('records.reverseReason')} confirmLabel={t('records.reverse')} busy={busy === 'reverse'} onConfirm={reverse} onClose={() => setPrompt(null)} />
    </Screen>
  );
}

const st = StyleSheet.create({
  top: { alignItems: 'flex-start', gap: space.xs, paddingTop: space.md, paddingBottom: space.md },
  kv: { flexDirection: 'row', gap: space.md, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, minHeight: 44, alignItems: 'center' },
  proof: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface, minHeight: 52 },
  image: { width: '100%', height: 420, borderRadius: radius.md, backgroundColor: colors.sunken },
  event: { flexDirection: 'row', gap: space.md, paddingVertical: space.sm, alignItems: 'center' },
});
