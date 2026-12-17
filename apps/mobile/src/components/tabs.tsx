import { colors } from '../theme/tokens';

export const tabScreenOptions = {
  headerShown: false,
  tabBarActiveTintColor: colors.accent,
  tabBarInactiveTintColor: colors.muted,
  tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.lineStrong, minHeight: 64, paddingTop: 6 },
  tabBarLabelStyle: { fontSize: 12, fontWeight: '600' as const, paddingBottom: 4 },
  tabBarAllowFontScaling: true,
  sceneStyle: { backgroundColor: colors.bg },
};
