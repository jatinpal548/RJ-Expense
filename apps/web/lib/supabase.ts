'use client';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL, isConfigured } from './config';

let client: SupabaseClient | null = null;

/** Browser client. Session persists in localStorage (stays signed in after the PWA is reopened). */
export function sb(): SupabaseClient {
  if (!client) {
    client = createClient(isConfigured ? SUPABASE_URL : 'https://not-configured.invalid', isConfigured ? SUPABASE_ANON_KEY : 'missing', {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'rjps-auth' },
    });
  }
  return client;
}
