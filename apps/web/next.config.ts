import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV !== 'production';

// Exact Supabase origin (REST, auth, storage, functions + realtime websocket). No wildcards.
function supabaseOrigins(): string {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return '';
  try {
    const u = new URL(raw);
    return ` ${u.origin} ${u.protocol === 'https:' ? 'wss:' : 'ws:'}//${u.host}`;
  } catch {
    return '';
  }
}

// OCR worker, WASM core and language data are self-hosted under /vendor, so no third-party origins.
// 'wasm-unsafe-eval' is required by Tesseract's WebAssembly core.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' blob: data:${supabaseOrigins()}`,
  "font-src 'self' data:",
  `connect-src 'self' blob: data:${supabaseOrigins()}${isDev ? ' ws: wss:' : ''}`,
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false, // no Next.js badge, even when testing with `next dev`
  // dev only: lets a phone on the same Wi-Fi load the dev server (comma-separated hosts, e.g. 192.168.0.2)
  allowedDevOrigins: (process.env.DEV_LAN_HOSTS ?? '').split(',').filter(Boolean),
  transpilePackages: ['@rjps/shared', '@rjps/translations'],
  turbopack: {
    root: '../..',
    rules: { '*.css': { loaders: ['@tailwindcss/turbopack'], as: '*.css' } },
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          // camera + microphone only for this origin (bill photos, voice entry)
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), payment=()' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
        ],
      },
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }, { key: 'Service-Worker-Allowed', value: '/' }] },
    ];
  },
};

export default nextConfig;
