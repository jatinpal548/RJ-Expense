import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2.120.1';

/** Login identity for a username. Not a mailbox: `.invalid` is a reserved TLD and never delivers mail. */
export const LOGIN_DOMAIN = 'users.rjps.invalid';
export const emailForUsername = (u: string) => `${u}@${LOGIN_DOMAIN}`;

const allowedOrigins = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const isLocal = (o: string) => /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+)(:\d+)?$/.test(o);

export function cors(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  // ALLOWED_ORIGINS is optional. Calls are authorised by the bearer token (no cookies), so CORS is not the security
  // boundary; when the secret is set, only those origins are allowed.
  const allow = allowedOrigins.length === 0 || allowedOrigins.includes(origin) || isLocal(origin) ? origin || '*' : allowedOrigins[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });
}

export const fail = (req: Request, code: string, status = 400) => json(req, { error: code }, status);

export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Verifies the bearer token and returns the user plus the raw JWT claims we need (aal). */
export async function authenticate(req: Request, admin: SupabaseClient): Promise<{ user: User; aal: string } | null> {
  const header = req.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  let aal = 'aal1';
  try {
    const payload = JSON.parse(atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')));
    aal = payload.aal ?? 'aal1';
  } catch { /* keep aal1 */ }
  return { user: data.user, aal };
}

export const USERNAME_RE = /^[a-z0-9][a-z0-9_.]{2,31}$/;

export function randomPassword(): string {
  // 12 chars from an unambiguous alphabet, cryptographically random; always contains a letter and a digit
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    const p = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    if (/[A-Za-z]/.test(p) && /\d/.test(p)) return p;
  }
}
