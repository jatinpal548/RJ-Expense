/**
 * Design tokens. Restrained industrial palette: deep ink navy, warm off-white surfaces,
 * one controlled electric-blue accent, semantic green / amber / red. 8-point spacing.
 */
export const colors = {
  ink: '#0E1A2B',
  ink2: '#2B3A52',
  muted: '#5A6A80',
  subtle: '#8592A3',
  line: '#E4DFD4',
  lineStrong: '#CFC8BA',
  bg: '#F6F3EC',
  surface: '#FFFFFF',
  sunken: '#EFEBE2',
  accent: '#1B5FE0',
  accentPressed: '#1449B3',
  accentSoft: '#E5EDFC',
  onAccent: '#FFFFFF',
  success: '#1D7A4C',
  successSoft: '#E2F1E8',
  warning: '#9A5B00',
  warningSoft: '#FAEFD9',
  danger: '#B3261E',
  dangerSoft: '#FBE6E4',
  overlay: 'rgba(14,26,43,0.45)',
  // owner hero band
  heroBg: '#0E1A2B',
  heroText: '#F6F3EC',
  heroMuted: '#A9B4C4',
  heroLine: '#23344D',
} as const;

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

export const radius = { sm: 6, md: 10, lg: 14, pill: 999 } as const;

export const font = {
  // Roboto / Noto Sans Devanagari are the Android system faces; both render Hindi correctly.
  regular: { fontWeight: '400' as const },
  medium: { fontWeight: '500' as const },
  semibold: { fontWeight: '600' as const },
  bold: { fontWeight: '700' as const },
};

export const type = {
  display: { fontSize: 34, lineHeight: 42, ...font.bold, letterSpacing: -0.5 },
  title: { fontSize: 22, lineHeight: 30, ...font.semibold },
  heading: { fontSize: 18, lineHeight: 26, ...font.semibold },
  body: { fontSize: 16, lineHeight: 24, ...font.regular },
  bodyStrong: { fontSize: 16, lineHeight: 24, ...font.semibold },
  label: { fontSize: 14, lineHeight: 20, ...font.medium },
  caption: { fontSize: 13, lineHeight: 18, ...font.regular },
  overline: { fontSize: 12, lineHeight: 16, ...font.semibold, letterSpacing: 0.6, textTransform: 'uppercase' as const },
} as const;

/** Money is always tabular so columns of figures line up. */
export const tabular = { fontVariant: ['tabular-nums' as const] };

export const size = {
  touch: 48,
  touchWorker: 56,
  icon: 22,
  iconLg: 28,
  micCta: 132,
} as const;

export const motion = {
  fast: 140,
  base: 220,
  slow: 320,
} as const;

export const elevation = {
  // flat by default; a single soft shadow for floating surfaces only
  float: { elevation: 6, shadowColor: '#0E1A2B', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
} as const;
