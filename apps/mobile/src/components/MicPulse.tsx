import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming, Easing } from 'react-native-reanimated';
import { colors } from '../theme/tokens';
import { Icon } from './ui';

/** Listening indicator. A slow halo pulse; static when the system asks for reduced motion. */
export function MicPulse({ active, size = 148 }: { active: boolean; size?: number }) {
  const reduce = useReducedMotion();
  const p = useSharedValue(0);
  useEffect(() => {
    if (active && !reduce) p.value = withRepeat(withTiming(1, { duration: 1300, easing: Easing.out(Easing.quad) }), -1, false);
    else { cancelAnimation(p); p.value = 0; }
  }, [active, reduce, p]);
  const halo = useAnimatedStyle(() => ({ opacity: active ? 0.35 * (1 - p.value) : 0, transform: [{ scale: 1 + p.value * 0.45 }] }));
  return (
    <View style={{ width: size * 1.5, height: size * 1.5, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[StyleSheet.absoluteFill, { margin: size * 0.25, borderRadius: size, backgroundColor: colors.accent }, halo]} />
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: active ? colors.danger : colors.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={active ? 'microphone' : 'microphone-outline'} size={size * 0.42} color="#fff" />
      </View>
    </View>
  );
}
