'use client';
import { sb } from './supabase';

/**
 * Web Push on this device. Permission is requested only from a button press; a denial is respected (no re-prompt —
 * the browser remembers it). The private VAPID key and all sending live in the `push` Edge Function.
 */
const OFF_KEY = 'rjps-push-off'; // the user turned notifications off on this device
export type PushState = 'unsupported' | 'unavailable' | 'denied' | 'off' | 'on';

let publicKey: Promise<string | null> | null = null;
const getPublicKey = () => (publicKey ??= sb().functions.invoke('push', { body: { action: 'config' } })
  .then(({ data }) => (data as { publicKey?: string | null } | null)?.publicKey ?? null).catch(() => { publicKey = null; return null; }));

export const pushSupported = () =>
  typeof window !== 'undefined' && window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const keyBytes = (b64: string) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
const registration = () => navigator.serviceWorker.ready;

async function save(sub: PushSubscription) {
  const j = sub.toJSON();
  const { error } = await sb().functions.invoke('push', { body: { action: 'subscribe', endpoint: j.endpoint, keys: j.keys } });
  if (error) throw error;
}

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  if (!(await getPublicKey())) return 'unavailable';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted' || localStorage.getItem(OFF_KEY)) return 'off';
  return (await (await registration()).pushManager.getSubscription()) ? 'on' : 'off';
}

/** Called from the "Enable notifications" button (user gesture). */
export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const key = await getPublicKey();
  if (!key) return 'unavailable';
  const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';
  const reg = await registration();
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  await save(sub);
  localStorage.removeItem(OFF_KEY);
  return 'on';
}

/** Turn off on this device (keeps the browser permission; the server forgets this device). */
export async function disablePush(): Promise<PushState> {
  localStorage.setItem(OFF_KEY, '1');
  await detachDevice(true);
  return 'off';
}

/** After sign-in / app start: re-link this device to the current user if notifications were already allowed. */
export async function resumePush() {
  try {
    if (!pushSupported() || Notification.permission !== 'granted' || localStorage.getItem(OFF_KEY)) return;
    const sub = await (await registration()).pushManager.getSubscription();
    if (sub) await save(sub);
  } catch { /* best effort */ }
}

/** Logout: the server forgets this device for this user (bounded wait — logout never hangs on it). */
export async function detachDevice(unsubscribeBrowser = false) {
  try {
    if (!pushSupported()) return;
    const sub = await (await registration()).pushManager.getSubscription();
    if (!sub) return;
    await Promise.race([
      sb().functions.invoke('push', { body: { action: 'unsubscribe', endpoint: sub.endpoint } }),
      new Promise((r) => setTimeout(r, 3000)),
    ]);
    if (unsubscribeBrowser) await sub.unsubscribe();
  } catch { /* best effort */ }
}

type NotifyEvent = 'payment' | 'expense_submitted' | 'expense_approved' | 'expense_rejected' | 'assigned';
/** Fire-and-forget after a record was saved. Never throws, never delays or blocks saving. */
export function notify(event: NotifyEvent, ref: { id: string } | { worker_id: string; site_id: string }) {
  void sb().functions.invoke('push', { body: { action: 'notify', event, ...ref } }).catch(() => undefined);
}
