import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const configured = !!url && !!key;

// Session lives in sessionStorage: closing the tab signs the developer out.
export const supabase = createClient(url ?? 'https://not-configured.invalid', key ?? 'missing', {
  auth: { storage: window.sessionStorage, persistSession: true, autoRefreshToken: true },
});

export async function devApi<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('dev-console', { body: { action, ...body } });
  if (error) {
    let code = error.message;
    try { code = ((await (error as { context?: Response }).context?.json()) as { error?: string })?.error ?? code; } catch { /* keep message */ }
    throw new Error(code);
  }
  return data as T;
}
