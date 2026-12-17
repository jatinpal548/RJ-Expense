import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, space, elevation } from '../theme/tokens';
import { Icon, T } from './ui';

type Tone = 'success' | 'error' | 'info';
interface ToastMsg { id: number; text: string; tone: Tone }
const Ctx = createContext<(text: string, tone?: Tone) => void>(() => undefined);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const show = useCallback((text: string, tone: Tone = 'success') => {
    if (timer.current) clearTimeout(timer.current);
    setMsg({ id: Date.now(), text, tone });
    timer.current = setTimeout(() => setMsg(null), tone === 'error' ? 5000 : 3200);
  }, []);
  const icon = msg?.tone === 'error' ? 'alert-circle' : msg?.tone === 'info' ? 'information' : 'check-circle';
  const tint = msg?.tone === 'error' ? '#FF8A80' : msg?.tone === 'info' ? '#9EC2FF' : '#7FD8A4';
  return (
    <Ctx.Provider value={show}>
      {children}
      <View pointerEvents="none" style={[st.wrap, { bottom: insets.bottom + 88 }]}>
        {msg ? (
          <Animated.View
            key={msg.id}
            entering={FadeInDown.duration(180).reduceMotion(ReduceMotion.System)}
            exiting={FadeOutDown.duration(160).reduceMotion(ReduceMotion.System)}
            style={st.toast}
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
          >
            <Icon name={icon} color={tint} size={20} />
            <T v="label" color={colors.bg} style={{ flex: 1 }}>{msg.text}</T>
          </Animated.View>
        ) : null}
      </View>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);

const st = StyleSheet.create({
  wrap: { position: 'absolute', left: space.lg, right: space.lg, alignItems: 'center' },
  toast: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: colors.ink, borderRadius: radius.md, paddingHorizontal: space.lg, paddingVertical: space.md, maxWidth: 520, alignSelf: 'stretch', ...elevation.float },
});
