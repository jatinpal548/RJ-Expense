export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const isConfigured = SUPABASE_URL.length > 0 && SUPABASE_ANON_KEY.length > 0;
export const APP_VERSION = '1.0.0-web';
export const MAX_PROOF_BYTES = 10 * 1024 * 1024;
export const PROOF_BUCKET = 'proofs';
