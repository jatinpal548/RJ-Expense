import { en } from '@rjps/translations';

const KNOWN = new Set(Object.keys(en.errors));

/** Maps any thrown value (PostgREST, Auth, Storage, network) to an `errors.*` translation key. */
export function errorKey(e: unknown): string {
  const msg = typeof e === 'string' ? e : (e as { message?: string; error?: string } | null)?.message ?? (e as { error?: string })?.error ?? '';
  const code = String(msg).trim();
  if (KNOWN.has(code)) return `errors.${code}`;
  if (/network request failed|failed to fetch|network|timeout|fetch/i.test(code)) return 'errors.network';
  if (/row-level security|permission denied|not allowed|forbidden/i.test(code)) return 'errors.forbidden';
  if (/duplicate key/i.test(code)) return 'errors.duplicate';
  if (/reason_required/.test(code)) return 'records.rejectReasonHint';
  return 'errors.unknown';
}

/** True when the failure is transient and the request should be retried later. */
export function isRetryable(e: unknown): boolean {
  const msg = String((e as { message?: string })?.message ?? e ?? '');
  const status = (e as { status?: number })?.status;
  if (status && status >= 500) return true;
  return /network request failed|failed to fetch|network|timeout|aborted|503|502|504/i.test(msg);
}
