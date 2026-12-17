import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors } from '../theme/tokens';
import { T } from './ui';

/** Simple original wordmark tile (not an official logo). */
export function BrandMark({ size = 56, inverted = false }: { size?: number; inverted?: boolean }) {
  const bg = inverted ? colors.bg : colors.ink;
  const fg = inverted ? colors.ink : colors.bg;
  return (
    <View style={[st.tile, { width: size, height: size, borderRadius: size * 0.18, backgroundColor: bg }]} accessibilityLabel="RJ Power Solutions" accessibilityRole="image">
      <T style={{ color: fg, fontSize: size * 0.4, lineHeight: size * 0.48, fontWeight: '800', letterSpacing: -1 }}>RJ</T>
      <View style={{ position: 'absolute', bottom: size * 0.16, left: size * 0.22, right: size * 0.22, height: Math.max(2, size * 0.06), backgroundColor: colors.accent, borderRadius: 2 }} />
    </View>
  );
}

const st = StyleSheet.create({ tile: { alignItems: 'center', justifyContent: 'center', paddingBottom: 6 } });
