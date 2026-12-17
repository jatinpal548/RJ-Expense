import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { configured, devApi, supabase } from './supabase';

/* ------------------------------------------------------------------ types */
interface Overview {
  db: { ok: boolean; latency_ms?: number };
  function_version: string;
  require_mfa: boolean;
  server_time?: string;
  postgres_version?: string;
  schema_version?: string;
  accounts?: { owners: number; workers_active: number; workers_inactive: number; developers: number };
  sites?: { active: number; archived: number };
  records?: Record<string, number>;
  ledger_postings?: number;
  attachments?: { count: number; bytes: number };
  storage?: { objects: number; orphans_older_than_24h: number };
  diagnostics_7d?: number;
  app_versions_7d?: Record<string, number>;
}
interface Account { id: string; username: string; login_phone: string | null; must_change_password: boolean; role: 'owner' | 'worker'; active: boolean; language: string; created_at: string; last_sign_in_at: string | null }
interface Diagnostic { id: number; app_version: string | null; platform: string | null; code: string; message: string | null; created_at: string }
interface AuditEvent { id: number; action: string; entity: string; entity_id: string | null; created_at: string }

const fmtTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : '—');
const fmtBytes = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(2)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e3)} KB`);

/* ------------------------------------------------------------------ auth gate */
export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [aal, setAal] = useState<{ current: string | null; next: string | null } | null>(null);
  const [ready, setReady] = useState(false);

  const refreshAal = useCallback(async () => {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    setAal(data ? { current: data.currentLevel, next: data.nextLevel } : null);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); if (data.session) refreshAal(); });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => { setSession(s); if (s) refreshAal(); else setAal(null); });
    return () => data.subscription.unsubscribe();
  }, [refreshAal]);

  if (!configured) return <Shell><Panel title="Not configured"><p>Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in <code>.env</code>.</p></Panel></Shell>;
  if (!ready) return <Shell><p className="muted">Loading…</p></Shell>;
  if (!session) return <Shell><Login /></Shell>;
  if (!aal) return <Shell><p className="muted">Checking second factor…</p></Shell>;
  if (aal.current !== 'aal2') return <Shell onSignOut><Mfa hasFactor={aal.next === 'aal2'} onDone={refreshAal} /></Shell>;
  return <Shell onSignOut email={session.user.email}><Console /></Shell>;
}

function Shell({ children, onSignOut, email }: { children: React.ReactNode; onSignOut?: boolean; email?: string }) {
  return (
    <div className="shell">
      <header className="top">
        <div className="brand"><img src="/mark.png" alt="RJ Power Solutions" width={44} height={37} /><div><strong>Developer console</strong><small>Technical maintenance only · no business operations</small></div></div>
        {onSignOut ? <div className="who">{email ? <span className="muted">{email}</span> : null}<button className="ghost" onClick={() => supabase.auth.signOut()}>Sign out</button></div> : null}
      </header>
      <main>{children}</main>
      <footer className="credit">Developed &amp; Managed by <strong>The3rdFloor Co.</strong></footer>
    </div>
  );
}

function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) setError(error.status === 429 ? 'Too many attempts. Wait a few minutes.' : 'Sign-in failed.');
  };
  return (
    <Panel title="Developer sign-in">
      <form onSubmit={submit} className="form">
        <label>Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label>Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="muted small">Access requires an allowlisted developer identity and an authenticator app (TOTP). Business owner and worker accounts cannot use this console.</p>
      </form>
    </Panel>
  );
}

function Mfa({ hasFactor, onDone }: { hasFactor: boolean; onDone: () => void }) {
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const started = useRef(false);
  useEffect(() => {
    if (hasFactor || started.current) return;
    started.current = true;
    (async () => {
      // drop abandoned, never-verified enrolments before starting a fresh one
      const { data: list } = await supabase.auth.mfa.listFactors();
      for (const f of list?.all ?? []) if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id });
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `console-${Date.now()}` });
      if (error || !data) setError('Could not start enrolment.');
      else setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    })();
  }, [hasFactor]);

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    let factorId = enroll?.id;
    if (!factorId) {
      const { data } = await supabase.auth.mfa.listFactors();
      factorId = data?.totp.find((f) => f.status === 'verified')?.id;
    }
    if (!factorId) { setError('No authenticator factor found.'); return; }
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    if (error) setError('Code not accepted.');
    else onDone();
  };

  return (
    <Panel title={hasFactor ? 'Second factor' : 'Set up authenticator'}>
      <form onSubmit={verify} className="form">
        {enroll ? (
          <div className="enroll">
            <img src={enroll.qr} alt="Authenticator QR code" width={180} height={180} />
            <p className="small">Scan with an authenticator app, or enter the secret: <code>{enroll.secret}</code></p>
          </div>
        ) : null}
        <label>6-digit code<input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} required autoFocus /></label>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <button>Verify</button>
      </form>
    </Panel>
  );
}

/* ------------------------------------------------------------------ console */
type Tab = 'health' | 'accounts' | 'diagnostics' | 'audit' | 'backups';

function Console() {
  const [tab, setTab] = useState<Tab>('health');
  return (
    <>
      <nav className="tabs" role="tablist">
        {(['health', 'accounts', 'diagnostics', 'audit', 'backups'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t[0]!.toUpperCase() + t.slice(1)}</button>
        ))}
      </nav>
      {tab === 'health' ? <Health /> : tab === 'accounts' ? <Accounts /> : tab === 'diagnostics' ? <Diagnostics /> : tab === 'audit' ? <Audit /> : <Backups />}
    </>
  );
}

function useApi<T>(action: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setData(await devApi<T>(action)); } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }, [action]);
  useEffect(() => { load(); }, [load]);
  return { data, error, loading, reload: load };
}

function Health() {
  const { data, error, loading, reload } = useApi<Overview>('overview');
  if (loading && !data) return <p className="muted">Loading…</p>;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const d = data!;
  return (
    <div className="grid">
      <Panel title="Connectivity" action={<button className="ghost" onClick={reload}>Refresh</button>}>
        <Kv k="Database" v={d.db.ok ? <span className="ok">reachable · {d.db.latency_ms} ms round-trip via function</span> : <span className="bad">query failed</span>} />
        <Kv k="Console function" v={d.function_version} />
        <Kv k="Schema migration" v={d.schema_version ?? 'unavailable'} />
        <Kv k="Postgres" v={d.postgres_version ?? 'unavailable'} />
        <Kv k="Server time (IST)" v={fmtTime(d.server_time)} />
        <Kv k="MFA enforced" v={d.require_mfa ? 'yes' : <span className="bad">no (DEV_REQUIRE_MFA=false)</span>} />
      </Panel>
      <Panel title="Accounts">
        <Kv k="Owner" v={d.accounts?.owners ?? '—'} />
        <Kv k="Workers active" v={d.accounts?.workers_active ?? '—'} />
        <Kv k="Workers switched off" v={d.accounts?.workers_inactive ?? '—'} />
        <Kv k="Developers" v={d.accounts?.developers ?? '—'} />
        <Kv k="Sites active / archived" v={`${d.sites?.active ?? '—'} / ${d.sites?.archived ?? '—'}`} />
      </Panel>
      <Panel title="Record counts (no amounts)">
        {Object.entries(d.records ?? {}).sort().map(([k, v]) => <Kv key={k} k={k.replace('.', ' · ')} v={v} />)}
        <Kv k="Ledger postings" v={d.ledger_postings ?? '—'} />
      </Panel>
      <Panel title="Storage">
        <Kv k="Linked attachments" v={`${d.attachments?.count ?? 0} · ${fmtBytes(d.attachments?.bytes ?? 0)}`} />
        <Kv k="Objects in proofs bucket" v={d.storage?.objects ?? '—'} />
        <Kv k="Orphan uploads > 24 h" v={d.storage?.orphans_older_than_24h ?? '—'} />
        <p className="muted small">Orphans are files uploaded by an interrupted submission that never committed. They are private; remove them from the Supabase dashboard Storage view if the count grows.</p>
      </Panel>
      <Panel title="App versions in use (last 7 days)">
        {Object.keys(d.app_versions_7d ?? {}).length ? Object.entries(d.app_versions_7d!).map(([k, v]) => <Kv key={k} k={k} v={`${v} user(s)`} />) : <p className="muted">No reports yet.</p>}
        <Kv k="Diagnostics reports" v={d.diagnostics_7d ?? 0} />
      </Panel>
    </div>
  );
}

function Accounts() {
  const { data, error, loading, reload } = useApi<{ accounts: Account[] }>('accounts');
  const [action, setAction] = useState<{ acc: Account; kind: 'reset_password' | 'set_active' } | null>(null);
  const [reason, setReason] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const run = async (e: FormEvent) => {
    e.preventDefault();
    if (!action) return;
    setBusy(true); setErr(null);
    try {
      const r = await devApi<{ temporary_password?: string }>('support_action', { kind: action.kind, user_id: action.acc.id, reason, active: action.kind === 'set_active' ? !action.acc.active : undefined });
      setResult(r.temporary_password ? `Temporary password for ${action.acc.username}: ${r.temporary_password} — share privately; ask the user to change it.` : 'Done.');
      setAction(null); setReason(''); reload();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };

  if (loading && !data) return <p className="muted">Loading…</p>;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <Panel title="Accounts (metadata only)">
      {result ? <p className="notice" role="status">{result} <button className="ghost" onClick={() => setResult(null)}>Dismiss</button></p> : null}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Mobile / user</th><th>Role</th><th>Status</th><th>Language</th><th>Created</th><th>Last sign-in</th><th>Support actions</th></tr></thead>
          <tbody>
            {data!.accounts.map((a) => (
              <tr key={a.id}>
                <td>{a.login_phone ?? a.username}{a.must_change_password ? <span className="muted small"> · temp password</span> : null}</td><td>{a.role}</td><td>{a.active ? <span className="ok">active</span> : <span className="bad">off</span>}</td>
                <td>{a.language}</td><td>{fmtTime(a.created_at)}</td><td>{fmtTime(a.last_sign_in_at)}</td>
                <td className="actions">
                  <button className="ghost" onClick={() => setAction({ acc: a, kind: 'reset_password' })}>Reset password</button>
                  {a.role === 'worker' || !a.active ? <button className="ghost" onClick={() => setAction({ acc: a, kind: 'set_active' })}>{a.active ? 'Switch off' : 'Switch on'}</button> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {action ? (
        <form className="form dialog" onSubmit={run}>
          <strong>{action.kind === 'reset_password' ? 'Reset password' : action.acc.active ? 'Switch off login' : 'Switch on login'} — {action.acc.username}</strong>
          <label>Reason (recorded in the audit log, min 10 characters)<textarea value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} maxLength={300} required /></label>
          {err ? <p className="error">{err}</p> : null}
          <div className="row"><button type="button" className="ghost" onClick={() => setAction(null)}>Cancel</button><button disabled={busy || reason.trim().length < 10}>Confirm</button></div>
        </form>
      ) : null}
    </Panel>
  );
}

function Diagnostics() {
  const { data, error, loading, reload } = useApi<{ diagnostics: Diagnostic[] }>('diagnostics');
  if (loading && !data) return <p className="muted">Loading…</p>;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <Panel title="Sanitized client diagnostics (latest 100)" action={<button className="ghost" onClick={reload}>Refresh</button>}>
      {data!.diagnostics.length === 0 ? <p className="muted">No reports.</p> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Time (IST)</th><th>Code</th><th>Message</th><th>App</th><th>Platform</th></tr></thead>
          <tbody>{data!.diagnostics.map((d) => <tr key={d.id}><td>{fmtTime(d.created_at)}</td><td><code>{d.code}</code></td><td>{d.message ?? ''}</td><td>{d.app_version}</td><td>{d.platform}</td></tr>)}</tbody>
        </table></div>
      )}
    </Panel>
  );
}

function Audit() {
  const { data, error, loading, reload } = useApi<{ events: AuditEvent[] }>('audit');
  if (loading && !data) return <p className="muted">Loading…</p>;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <Panel title="Developer support actions (latest 50)">
      {data!.events.length === 0 ? <p className="muted">No developer actions recorded.</p> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Time (IST)</th><th>Action</th><th>Target</th></tr></thead>
          <tbody>{data!.events.map((e) => <tr key={e.id}><td>{fmtTime(e.created_at)}</td><td>{e.action}</td><td><code>{e.entity_id?.slice(0, 8)}…</code></td></tr>)}</tbody>
        </table></div>
      )}
    </Panel>
  );
}

function Backups() {
  return (
    <div className="grid">
      <Panel title="Backups (provider-managed)">
        <ol className="steps">
          <li>Supabase dashboard → <em>Database → Backups</em>: daily backups are included on paid plans; Point-in-Time Recovery is an add-on.</li>
          <li>Free plan has no managed backups: run <code>npx supabase db dump --linked -f backup.sql</code> (schema + data with <code>--data-only</code>) on a schedule and store it encrypted off-site.</li>
          <li>Storage files (proof images) are not in database dumps. Copy the <code>proofs</code> bucket with the S3-compatible API or the Storage view.</li>
          <li>Restore: create a new project, apply <code>supabase/migrations</code>, then load the data dump; never restore over the live project without a fresh backup.</li>
        </ol>
      </Panel>
      <Panel title="Monitoring">
        <ul className="steps">
          <li><em>Reports</em> and <em>Logs Explorer</em> in the Supabase dashboard (API, Postgres, Auth, Edge Functions).</li>
          <li>Edge Function logs: <code>npx supabase functions logs dev-console</code> / <code>admin-users</code>.</li>
          <li>Database advisors: dashboard → <em>Advisors</em> (security & performance lints).</li>
        </ul>
        <p className="muted small">This console intentionally shows no money amounts, receipts or transaction editing. Business operations happen only in the Android app.</p>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ bits */
function Panel({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return <section className="panel"><div className="panel-head"><h2>{title}</h2>{action}</div>{children}</section>;
}
const Kv = ({ k, v }: { k: string; v: React.ReactNode }) => <div className="kv"><span>{k}</span><span>{v}</span></div>;
function ErrorBox({ error, onRetry }: { error: string; onRetry: () => void }) {
  const msg = error === 'forbidden' ? 'This identity is not an allowlisted developer.' : error === 'mfa_required' ? 'Second factor required. Sign out and in again.' : /Failed to send a request|fetch/i.test(error) ? 'Cannot reach the dev-console function (network, or the function is not deployed). Check the connection and the Supabase dashboard → Edge Functions.' : error === 'unauthorized' ? 'Session ended. Sign out and sign in again.' : `Request failed (${error}).`;
  return <Panel title="Unavailable"><p className="error">{msg}</p><button onClick={onRetry}>Retry</button></Panel>;
}
