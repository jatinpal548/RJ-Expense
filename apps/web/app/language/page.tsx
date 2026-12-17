'use client';
import { useRouter } from 'next/navigation';
import { Volume2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { setMyLanguage } from '@/lib/api';
import { speak } from '@/lib/tts';
import { BrandLogo } from '@/components/brand';

/** Bilingual on purpose: shown before a language is known. */
export default function LanguagePage() {
  const { setLang } = useI18n();
  const { session } = useSession();
  const router = useRouter();
  const choose = (l: 'hi' | 'en') => {
    setLang(l);
    if (session) setMyLanguage(l).catch(() => undefined);
    router.replace('/');
  };
  return (
    <main className="flex min-h-dvh flex-col bg-white text-ink">
      <div className="page-in flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <BrandLogo width={200} className="h-auto" />
        <h1 className="pt-4 text-xl font-semibold">Choose language <span className="font-normal text-muted">(भाषा चुनें)</span></h1>
      </div>
      <div className="mx-auto flex w-full max-w-md flex-col gap-3 p-4 pb-[max(env(safe-area-inset-bottom),32px)]">
        {([['hi', 'Hinglish', 'Hinglish mein chalayein (हिंग्लिश में चलाएं)', 'हिंग्लिश चुनने के लिए यहाँ दबाएं'], ['en', 'English', 'Use the app in English', 'Tap here for English']] as const).map(([code, name, sub, said]) => (
          <div key={code} className="flex gap-2">
            <button type="button" onClick={() => choose(code)} className="flex min-h-24 flex-1 flex-col justify-center rounded-2xl border border-line-strong bg-surface px-6 text-left text-ink transition-transform active:scale-[0.98]">
              <span className="text-2xl font-semibold">{name}</span>
              <span className="text-muted">{sub}</span>
            </button>
            <button type="button" aria-label={code === 'hi' ? 'Suniye (सुनिए)' : 'Listen'} onClick={() => speak(said, code)} className="flex w-16 items-center justify-center rounded-2xl border border-line-strong text-accent">
              <Volume2 className="size-6" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </main>
  );
}
