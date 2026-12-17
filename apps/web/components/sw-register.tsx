'use client';
import { useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n';

/** Registers the service worker in production and offers a reload when a new version is waiting. */
export function SwRegister() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const { lang } = useI18n();
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((r) => {
      if (r.waiting && navigator.serviceWorker.controller) setWaiting(r.waiting);
      r.addEventListener('updatefound', () => {
        const nw = r.installing;
        nw?.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) setWaiting(nw); });
      });
    }).catch(() => {});
    let reloaded = false;
    const onChange = () => { if (!reloaded) { reloaded = true; window.location.reload(); } };
    navigator.serviceWorker.addEventListener('controllerchange', onChange);
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onChange);
  }, []);
  if (!waiting) return null;
  return (
    <div role="status" className="fixed inset-x-3 bottom-24 z-50 mx-auto flex max-w-md items-center gap-3 rounded-xl bg-ink px-4 py-3 text-sm text-hero-ink shadow-pop">
      <span className="flex-1">{lang === 'hi' ? 'App ka naya version ready hai' : 'A new version is ready.'}</span>
      <button type="button" className="min-h-10 rounded-lg bg-accent px-3 font-semibold text-white" onClick={() => waiting.postMessage({ type: 'SKIP_WAITING' })}>
        {lang === 'hi' ? 'Reload' : 'Reload'}
      </button>
    </div>
  );
}
