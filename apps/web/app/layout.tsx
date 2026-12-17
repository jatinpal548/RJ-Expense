import type { Metadata, Viewport } from 'next';
import { Hind } from 'next/font/google';
import './globals.css';
import { Providers } from '@/components/providers';

// Hind covers Latin and Devanagari with matching metrics, so Hindi and English sit on one baseline.
const hind = Hind({ subsets: ['latin', 'devanagari'], weight: ['400', '500', '600', '700'], variable: '--font-hind', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'RJ Power Solutions — Expense Manager', template: '%s · RJ Expense' },
  description: 'Site expense manager for RJ Power Solutions: money given to workers, expenses, approvals and balances.',
  applicationName: 'RJ Expense',
  manifest: '/manifest.webmanifest',
  icons: { icon: [{ url: '/icons/favicon-32.png', sizes: '32x32' }, { url: '/icons/favicon-48.png', sizes: '48x48' }, { url: '/icons/icon-192.png', sizes: '192x192' }], apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'RJ Expense', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: '#0e1a2b',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="hi-IN" className={hind.variable} suppressHydrationWarning>
      <body className="min-h-dvh antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
