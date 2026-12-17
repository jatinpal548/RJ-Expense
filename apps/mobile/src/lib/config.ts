import Constants from 'expo-constants';

/**
 * Public client configuration. The anon/publishable key is designed to be shipped in apps;
 * all authorization is enforced server-side by RLS and RPC checks. Never put the service-role key here.
 */
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const isConfigured = SUPABASE_URL.length > 0 && SUPABASE_ANON_KEY.length > 0;

export const APP_VERSION = Constants.expoConfig?.version ?? '0.0.0';
export const LOGIN_DOMAIN = 'users.rjps.invalid';
export const emailForUsername = (u: string) => `${u.trim().toLowerCase()}@${LOGIN_DOMAIN}`;

export const MAX_PROOF_BYTES = 10 * 1024 * 1024;
export const PROOF_BUCKET = 'proofs';
