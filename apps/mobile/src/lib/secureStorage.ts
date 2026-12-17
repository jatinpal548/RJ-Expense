import * as SecureStore from 'expo-secure-store';

/**
 * Supabase session storage backed by Android Keystore (expo-secure-store).
 * Sessions exceed the recommended ~2 KB value size, so values are split into chunks.
 */
const CHUNK = 1800;
const safeKey = (k: string) => k.replace(/[^A-Za-z0-9._-]/g, '_');

export const chunkedSecureStorage = {
  async getItem(key: string): Promise<string | null> {
    const k = safeKey(key);
    const countRaw = await SecureStore.getItemAsync(`${k}.n`);
    if (!countRaw) return null;
    const n = Number(countRaw);
    let out = '';
    for (let i = 0; i < n; i++) {
      const part = await SecureStore.getItemAsync(`${k}.${i}`);
      if (part === null) return null;
      out += part;
    }
    return out;
  },
  async setItem(key: string, value: string): Promise<void> {
    const k = safeKey(key);
    const prev = Number((await SecureStore.getItemAsync(`${k}.n`)) ?? 0);
    const n = Math.ceil(value.length / CHUNK);
    for (let i = 0; i < n; i++) await SecureStore.setItemAsync(`${k}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK));
    await SecureStore.setItemAsync(`${k}.n`, String(n));
    for (let i = n; i < prev; i++) await SecureStore.deleteItemAsync(`${k}.${i}`);
  },
  async removeItem(key: string): Promise<void> {
    const k = safeKey(key);
    const n = Number((await SecureStore.getItemAsync(`${k}.n`)) ?? 0);
    for (let i = 0; i < n; i++) await SecureStore.deleteItemAsync(`${k}.${i}`);
    await SecureStore.deleteItemAsync(`${k}.n`);
  },
};

/** Small non-secret device preferences (language choice). */
export const prefs = {
  get: (k: string) => SecureStore.getItemAsync(`pref_${k}`),
  set: (k: string, v: string) => SecureStore.setItemAsync(`pref_${k}`, v),
};
