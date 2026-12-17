'use client';
import { I18nProvider } from '@/lib/i18n';
import { SessionProvider } from '@/lib/session';
import { ToastProvider } from './toast';
import { SwRegister } from './sw-register';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <I18nProvider>
      <SessionProvider>
        <ToastProvider>
          {children}
          <SwRegister />
        </ToastProvider>
      </SessionProvider>
    </I18nProvider>
  );
}
