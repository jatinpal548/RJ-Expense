import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'RJ Power Solutions — Expense Manager',
    short_name: 'RJ Expense',
    description: 'Site expenses, money given to workers and balances.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#ffffff',
    theme_color: '#0e1a2b',
    lang: 'hi-IN',
    categories: ['business', 'finance', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    // Android share sheet → RJ Expense (installed PWA only). Files are stored on the device by sw.js.
    share_target: {
      action: '/share-target',
      method: 'POST',
      enctype: 'multipart/form-data',
      params: { title: 'title', text: 'text', url: 'url', files: [{ name: 'media', accept: ['image/*', 'application/pdf'] }] },
    },
    shortcuts: [
      { name: 'बोलकर खर्च जोड़ें', url: '/worker/voice', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Record payment', url: '/owner/payment', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
