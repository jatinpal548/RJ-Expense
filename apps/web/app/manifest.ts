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
    background_color: '#0e1a2b',
    theme_color: '#0e1a2b',
    lang: 'hi-IN',
    categories: ['business', 'finance', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
    shortcuts: [
      { name: 'बोलकर खर्च जोड़ें', url: '/worker/voice', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Record payment', url: '/owner/payment', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
