'use client';
import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, Info } from 'lucide-react';

type Tone = 'success' | 'error' | 'info';
const Ctx = createContext<(text: string, tone?: Tone) => void>(() => undefined);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [msg, setMsg] = useState<{ id: number; text: string; tone: Tone } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((text: string, tone: Tone = 'success') => {
    if (timer.current) clearTimeout(timer.current);
    setMsg({ id: Date.now(), text, tone });
    timer.current = setTimeout(() => setMsg(null), tone === 'error' ? 5000 : 3200);
  }, []);
  const Icon = msg?.tone === 'error' ? CircleAlert : msg?.tone === 'info' ? Info : CircleCheck;
  const tint = msg?.tone === 'error' ? 'text-[#ff8a80]' : msg?.tone === 'info' ? 'text-[#9ec2ff]' : 'text-[#7fd8a4]';
  return (
    <Ctx.Provider value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-3 bottom-24 z-50 flex justify-center md:bottom-6">
        {msg ? (
          <div key={msg.id} role="status" className="fade-in flex w-full max-w-md items-center gap-3 rounded-xl bg-ink px-4 py-3 text-[15px] font-medium text-hero-ink shadow-pop">
            <Icon className={`size-5 shrink-0 ${tint}`} aria-hidden />
            <span>{msg.text}</span>
          </div>
        ) : null}
      </div>
    </Ctx.Provider>
  );
}
export const useToast = () => useContext(Ctx);
