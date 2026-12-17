import { fromDb, type Paise } from '@rjps/shared';
import { notify } from './push';
import { sb } from './supabase';
import { PROOF_BUCKET } from './config';
import type { LocalProof } from './files';

/* ------------------------------------------------------------------ types */
export type Role = 'owner' | 'worker';
export type Kind = 'advance' | 'worker_expense' | 'owner_expense' | 'advance_return' | 'reimbursement' | 'reversal';
export type Status = 'pending' | 'approved' | 'rejected' | 'posted' | 'superseded';
export type Method = 'upi' | 'bank' | 'cash' | 'other';

export interface Profile { id: string; role: Role; full_name: string; username: string; phone: string | null; login_phone: string | null; must_change_password: boolean; language: 'hi' | 'en'; active: boolean; created_at: string }
export interface Site { id: string; name: string; location: string | null; archived_at: string | null; created_at: string }
export interface Assignment { id: string; worker_id: string; site_id: string; assigned_at: string; ended_at: string | null }
export interface Category { id: string; name_en: string; name_hi: string | null; icon: string; is_system: boolean; active: boolean; sort: number }

export interface RecordRow {
  id: string; kind: Kind; status: Status; worker_id: string | null; site_id: string; category_id: string | null;
  amount_paise: Paise; advance_paise: Paise | null; personal_paise: Paise | null; business_date: string;
  payment_method: Method | null; reference: string | null; note: string | null; no_bill: boolean; ocr_status: string | null;
  reversal_of: string | null; supersedes: string | null; created_by: string; created_at: string; reviewed_at: string | null;
  review_reason: string | null; worker_name: string | null; site_name: string; category_name_en: string | null;
  category_name_hi: string | null; category_icon: string | null; reversed_kind: Kind | null; attachment_count: number;
  is_reversed: boolean; is_corrected: boolean; is_effective: boolean;
}

export interface Wallet {
  worker_id: string; site_id: string; advances_received: Paise; approved_spend: Paise; advance_held: Paise;
  reimbursement_owed: Paise; pending_count: number; pending_amount: Paise; pending_advance: Paise;
}

export interface Summary {
  period: { advances: Paise; returns: Paise; company_expense: Paise; worker_expense: Paise; owner_expense: Paise; reimbursements: Paise; pending_amount: Paise; pending_count: number };
  balances: { advance_held: Paise; reimbursement_owed: Paise; pending_count: number; pending_amount: Paise; pending_advance: Paise };
  opening_advance_held: Paise;
  closing_advance_held: Paise;
  by_site: { site_id: string; name: string; company_expense: Paise }[];
  by_category: { category_id: string | null; name_en: string | null; name_hi: string | null; icon: string | null; company_expense: Paise }[];
  by_worker: { worker_id: string; name: string; payments: Paise; expenses: Paise; pending: Paise; difference: Paise }[];
  by_date: { date: string; company_expense: Paise }[];
}

export interface RecordFilters {
  from?: string | null; to?: string | null; siteId?: string | null; workerId?: string | null;
  kinds?: Kind[]; statuses?: Status[]; categoryId?: string | null; search?: string; pendingOnly?: boolean;
}

/* ------------------------------------------------------------------ helpers */
function unwrap<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error;
  return res.data as T;
}

const money = <T extends Record<string, unknown>>(row: T, keys: string[]): T => {
  const out: Record<string, unknown> = { ...row };
  for (const k of keys) if (k in out && out[k] !== null) out[k] = fromDb(out[k]);
  return out as T;
};

const RECORD_MONEY = ['amount_paise', 'advance_paise', 'personal_paise'];

/* ------------------------------------------------------------------ reads */
export async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await sb().from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data as Profile | null;
}

export const fetchSites = async (): Promise<Site[]> =>
  unwrap(await sb().from('sites').select('id, name, location, archived_at, created_at').order('name'));

export const fetchWorkers = async (): Promise<Profile[]> =>
  unwrap(await sb().from('profiles').select('*').eq('role', 'worker').order('full_name'));

export const fetchAssignments = async (opts: { workerId?: string; siteId?: string; activeOnly?: boolean } = {}): Promise<Assignment[]> => {
  let q = sb().from('site_assignments').select('id, worker_id, site_id, assigned_at, ended_at').order('assigned_at', { ascending: false });
  if (opts.workerId) q = q.eq('worker_id', opts.workerId);
  if (opts.siteId) q = q.eq('site_id', opts.siteId);
  if (opts.activeOnly) q = q.is('ended_at', null);
  return unwrap(await q);
};

export const fetchCategories = async (): Promise<Category[]> =>
  unwrap(await sb().from('categories').select('*').order('sort').order('name_en'));

export async function fetchSummary(f: { from?: string | null; to?: string | null; siteId?: string | null; workerId?: string | null }): Promise<Summary> {
  const data = unwrap(await sb().rpc('summary', { p_from: f.from ?? null, p_to: f.to ?? null, p_site: f.siteId ?? null, p_worker: f.workerId ?? null })) as Summary;
  const p = data.period; const b = data.balances;
  (Object.keys(p) as (keyof typeof p)[]).forEach((k) => ((p as Record<string, number>)[k] = fromDb(p[k])));
  (Object.keys(b) as (keyof typeof b)[]).forEach((k) => ((b as Record<string, number>)[k] = fromDb(b[k])));
  data.opening_advance_held = fromDb(data.opening_advance_held);
  data.closing_advance_held = fromDb(data.closing_advance_held);
  data.by_site = data.by_site.map((x) => ({ ...x, company_expense: fromDb(x.company_expense) }));
  data.by_category = data.by_category.map((x) => ({ ...x, company_expense: fromDb(x.company_expense) }));
  data.by_worker = data.by_worker.map((x) => ({ ...x, payments: fromDb(x.payments), expenses: fromDb(x.expenses), pending: fromDb(x.pending), difference: fromDb(x.difference) }));
  data.by_date = (data.by_date ?? []).map((x) => ({ ...x, company_expense: fromDb(x.company_expense) }));
  return data;
}

export async function fetchWallets(workerId?: string | null, siteId?: string | null): Promise<Wallet[]> {
  const rows = unwrap(await sb().rpc('wallet_balances', { p_worker: workerId ?? null, p_site: siteId ?? null })) as Record<string, unknown>[];
  return rows.map((r) => money(r, ['advances_received', 'approved_spend', 'advance_held', 'reimbursement_owed', 'pending_count', 'pending_amount', 'pending_advance']) as unknown as Wallet);
}

export const PAGE_SIZE = 30;

export async function fetchRecords(f: RecordFilters, page: number): Promise<RecordRow[]> {
  let q = sb().from('record_list').select('*').order('business_date', { ascending: false }).order('created_at', { ascending: false })
    .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
  if (f.from) q = q.gte('business_date', f.from);
  if (f.to) q = q.lte('business_date', f.to);
  if (f.siteId) q = q.eq('site_id', f.siteId);
  if (f.workerId) q = q.eq('worker_id', f.workerId);
  if (f.categoryId) q = q.eq('category_id', f.categoryId);
  if (f.kinds?.length) q = q.in('kind', f.kinds);
  if (f.statuses?.length) q = q.in('status', f.statuses);
  if (f.pendingOnly) q = q.eq('status', 'pending');
  const s = f.search?.trim();
  if (s) {
    const safe = s.replace(/[%,()*]/g, ' ').trim();
    const digits = safe.replace(/[₹,\s]/g, '');
    const parts = [`worker_name.ilike.*${safe}*`, `site_name.ilike.*${safe}*`, `reference.ilike.*${safe}*`, `note.ilike.*${safe}*`, `category_name_en.ilike.*${safe}*`, `category_name_hi.ilike.*${safe}*`];
    if (/^\d+(\.\d{1,2})?$/.test(digits)) parts.push(`amount_paise.eq.${Math.round(Number(digits) * 100)}`);
    q = q.or(parts.join(','));
  }
  const rows = unwrap(await q) as Record<string, unknown>[];
  return rows.map((r) => money(r, RECORD_MONEY) as unknown as RecordRow);
}

export async function fetchAllRecordsForReport(f: RecordFilters): Promise<RecordRow[]> {
  const out: RecordRow[] = [];
  for (let page = 0; page < 200; page++) {
    const rows = await fetchRecords(f, page);
    out.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return out;
}

export async function fetchRecord(id: string): Promise<RecordRow | null> {
  const { data, error } = await sb().from('record_list').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? (money(data as Record<string, unknown>, RECORD_MONEY) as unknown as RecordRow) : null;
}

export async function fetchRecordExtras(id: string) {
  const [att, ev] = await Promise.all([
    sb().from('attachments').select('id, storage_path, mime, size_bytes, created_at').eq('record_id', id),
    sb().from('review_events').select('id, action, reason, created_at').eq('record_id', id).order('created_at'),
  ]);
  return {
    attachments: unwrap(att) as { id: string; storage_path: string; mime: string; size_bytes: number; created_at: string }[],
    events: unwrap(ev) as { id: number; action: string; reason: string | null; created_at: string }[],
  };
}

export async function signedProofUrl(path: string): Promise<string> {
  const { data, error } = await sb().storage.from(PROOF_BUCKET).createSignedUrl(path, 300);
  if (error || !data) throw error ?? new Error('proof');
  return data.signedUrl;
}

/* ------------------------------------------------------------------ uploads */
export interface AttachmentPayload { id: string; path: string; mime: string; size: number; sha256: string }

/** Uploads proofs into proofs/<uid>/<recordId>/<id>.<ext>. Idempotent: an existing object counts as uploaded. */
export async function uploadProofs(userId: string, recordId: string, proofs: LocalProof[]): Promise<AttachmentPayload[]> {
  const out: AttachmentPayload[] = [];
  for (const p of proofs) {
    const path = `${userId}/${recordId}/${p.id}.${p.ext}`;
    const { error } = await sb().storage.from(PROOF_BUCKET).upload(path, p.blob, { contentType: p.mime, upsert: false });
    if (error && !/exists|duplicate|409/i.test(`${error.message} ${(error as { statusCode?: string }).statusCode ?? ''}`)) throw error;
    out.push({ id: p.id, path, mime: p.mime, size: p.size, sha256: p.sha256 });
  }
  return out;
}

/* ------------------------------------------------------------------ writes (RPC) */
const rpc = async (fn: string, args: Record<string, unknown>) => unwrap(await sb().rpc(fn, args)) as { id: string; status: Status; duplicate: boolean };

export interface ExpensePayload {
  id: string; site_id: string; category_id: string; amount_paise: Paise; advance_paise: Paise; personal_paise: Paise;
  business_date: string; payment_method: Method; note?: string | null; no_bill?: boolean; supersedes?: string | null;
}

export const submitExpenseRpc = async (p: ExpensePayload, attachments: AttachmentPayload[]) => {
  const r = await rpc('submit_expense', { p: { ...p, attachments } });
  notify('expense_submitted', { id: p.id }); // de-duplicated server-side across retries / re-sync
  return r;
};
export const reviewExpense = async (recordId: string, approve: boolean, reason?: string) => {
  const r = await rpc('review_expense', { p_record: recordId, p_approve: approve, p_reason: reason ?? null });
  notify(approve ? 'expense_approved' : 'expense_rejected', { id: recordId });
  return r;
};

export interface OwnerMoneyPayload {
  id: string; worker_id?: string; site_id: string; category_id?: string; amount_paise: Paise; business_date: string;
  payment_method: Method; reference?: string | null; note?: string | null; no_bill?: boolean; ocr_status?: string | null; confirmed_success?: boolean;
}
export const recordAdvance = async (p: OwnerMoneyPayload, a: AttachmentPayload[]) => {
  const r = await rpc('record_advance', { p: { ...p, attachments: a } });
  notify('payment', { id: p.id });
  return r;
};
export const recordOwnerExpense = (p: OwnerMoneyPayload, a: AttachmentPayload[]) => rpc('record_owner_expense', { p: { ...p, attachments: a } });
export const recordReturn = (p: OwnerMoneyPayload) => rpc('record_return', { p });
export const recordReimbursement = (p: OwnerMoneyPayload) => rpc('record_reimbursement', { p });
export const reverseRecord = (id: string, originalId: string, reason: string) => rpc('reverse_record', { p_id: id, p_original: originalId, p_reason: reason });

export async function checkDuplicates(reference: string | null, hashes: string[]) {
  const data = unwrap(await sb().rpc('check_duplicates', { p_reference: reference, p_hashes: hashes.length ? hashes : null })) as {
    references: { id: string; kind: Kind; amount_paise: number; business_date: string }[];
    images: { id: string; business_date: string }[];
  };
  return { references: data.references.map((r) => ({ ...r, amount_paise: fromDb(r.amount_paise) })), images: data.images };
}

export const saveSite = async (id: string, name: string, location: string | null) =>
  unwrap(await sb().rpc('save_site', { p_id: id, p_name: name, p_location: location }));
export const setSiteArchived = async (id: string, archived: boolean) => unwrap(await sb().rpc('set_site_archived', { p_id: id, p_archived: archived }));
export const assignWorker = async (workerId: string, siteId: string) => {
  unwrap(await sb().rpc('assign_worker', { p_worker: workerId, p_site: siteId }));
  notify('assigned', { worker_id: workerId, site_id: siteId });
};
export const unassignWorker = async (workerId: string, siteId: string) => unwrap(await sb().rpc('unassign_worker', { p_worker: workerId, p_site: siteId }));
export const addCategory = async (nameEn: string, nameHi: string | null) => unwrap(await sb().rpc('add_category', { p_name_en: nameEn, p_name_hi: nameHi })) as string;
export const setMyLanguage = async (lang: 'hi' | 'en') => { await sb().rpc('set_my_language', { p_language: lang }); };

/* ------------------------------------------------------------------ owner account admin (edge function) */
async function adminUsers(body: Record<string, unknown>) {
  const { data, error } = await sb().functions.invoke('admin-users', { body });
  if (error) {
    const ctx = (error as { context?: unknown }).context;
    let code = ctx instanceof Response ? 'unknown' : 'service_unreachable'; // no HTTP response = blocked or offline
    if (ctx instanceof Response) { try { code = ((await ctx.json()) as { error?: string }).error ?? `http_${ctx.status}`; } catch { /* non-JSON */ } }
    if (code !== 'service_unreachable') console.warn('admin-users:', code);
    throw new Error(code);
  }
  return data as Record<string, unknown>;
}
export const createWorker = (p: { mobile: string; full_name: string; password: string; site_ids: string[] }) =>
  adminUsers({ action: 'create_worker', ...p });
export const updateWorker = (userId: string, p: { full_name: string; mobile: string }) => adminUsers({ action: 'update_worker', user_id: userId, ...p });
/** Replaces a temporary password (or changes one's own password) server-side and clears the first-login flag. */
export const changeOwnPassword = (password: string) => adminUsers({ action: 'change_password', password });
export const resetWorkerPassword = (userId: string, password: string) => adminUsers({ action: 'reset_password', user_id: userId, password });
export const setWorkerActive = (userId: string, active: boolean) => adminUsers({ action: 'set_active', user_id: userId, active });

/* ------------------------------------------------------------------ diagnostics (sanitized) */
export async function reportDiagnostic(code: string, message: string | null, appVersion: string) {
  try {
    await sb().from('client_diagnostics').insert({ code: code.slice(0, 60).toLowerCase().replace(/[^a-z0-9_.:-]/g, '_'), message: message?.slice(0, 300) ?? null, app_version: appVersion, platform: 'web' });
  } catch { /* diagnostics are best-effort */ }
}
