export type ColorScheme = 'light' | 'dark';

const light = {
  ink: '#1d1b22',
  muted: '#68646f',
  hairline: '#ece6fb',
  accent: '#7c3aed',
  // The anchored commit button's fill and the label on it.
  commit: '#141317',
  onCommit: '#ffffff',
  // Selected labels and links; then the unfilled step-bar/slider track and the dashed outline.
  accentText: '#6d28d9',
  track: '#e6e0f5',
  dashed: '#cfc6e8',
  // An Off switch's track: 3:1 against the card, so the Off state shows.
  switchOff: '#8d889a',
  error: '#b8372b',
  // The processing / doubtful-attribute fill, and its border.
  tint: '#f3edff',
  tintBorder: '#d9c9ff',
  errorTint: '#fdecea',
  // A label on an `error` fill (the destructive confirm).
  onError: '#ffffff',
  // The rating's reason marks: ✓ and !.
  positive: '#16a34a',
  warning: '#e11d48',
  // `positive` is for icons (3:1); as text it falls short of 4.5:1 on white, so green text uses this.
  positiveText: '#15803d',
  // Chips and segments when chosen; Build's active slot row takes it as its border.
  selected: '#7c3aed',
  // Opaque cards, chips and fields; `onFill` is text and icons on a dark or colored fill.
  surface: '#ffffff',
  onFill: '#ffffff',
  // A tint at an alpha over the screen gradient, by opacity percent: the frosted cards and the tab bar.
  glass: {
    0: 'rgba(255,255,255,0)',
    42: 'rgba(255,255,255,0.42)',
    60: 'rgba(255,255,255,0.6)',
    65: 'rgba(255,255,255,0.65)',
    70: 'rgba(255,255,255,0.7)',
    75: 'rgba(255,255,255,0.75)',
    80: 'rgba(255,255,255,0.8)',
    85: 'rgba(255,255,255,0.85)',
    90: 'rgba(255,255,255,0.9)',
    95: 'rgba(255,255,255,0.95)',
  },
  // A frosted card's and the tab bar's 1 pt edge.
  rim: 'rgba(255,255,255,0.95)',
  // The tab bar's fill where nothing blurs behind it (Android).
  tabBarFill: 'rgba(255,255,255,0.85)',
  divider: '#eee9f8',
  // Behind an outfit's thumbnails: neutral, so a white garment doesn't vanish into a white or violet fill.
  thumbFill: '#f1f0f3',
  // An icon on `thumbFill` (a missing photo's placeholder).
  onThumbFill: '#68646f',
  // A closet cell behind its photo; light in both schemes, so a black cut-out or a white backdrop stays readable.
  photoTile: '#ffffff',
  accentBorder: '#e3d8ff',
  accentBright: '#8452f2',
  inkSoft: '#4a4656',
  tabInactive: '#5f5b6b',
  // A swatch's edge, so a white or pale color still shows against a white chip.
  swatchEdge: 'rgba(0,0,0,0.15)',
  swatchEdgeSoft: 'rgba(0,0,0,0.12)',
  silhouetteOff: '#d9cdf7',
  // The two squares of the checkerboard behind a cut-out photo.
  checkerBase: '#ffffff',
  checker: '#f1eef7',
  // The CTA zone's fade over the screen, from clear to the gradient's last stop.
  fadeClear: 'rgba(235,227,255,0)',
  // Android's pressed ripple.
  ripple: 'rgba(29,27,34,0.08)',
  // The camera's and the photo tools' dark screen, the same in both schemes.
  night: '#0e0d12',
  nightClear: 'rgba(14,13,18,0)',
  mutedOnDark: '#bdbac6',
  viewfinder: '#cfc4b2',
  scrimDark: 'rgba(0,0,0,0.55)',
  nightGlass: 'rgba(255,255,255,0.42)',
  nightTrack: '#4a4656',
  // Behind a bottom sheet: dims the screen without hiding it.
  scrim: 'rgba(20,19,23,0.35)',
  hud: 'rgba(20,19,23,0.85)',
  // Sign in with Apple's style on Android: Apple allows only black or white, so the dark palette flips both.
  appleFill: '#000000',
  onAppleFill: '#ffffff',
  gradients: {
    background: ['#ffffff', '#f6f2ff', '#ebe3ff'],
    ai: ['#8452f2', '#6d28d9'],
  },
  shadows: {
    card: '0 6px 18px rgba(60, 30, 120, 0.06)',
    goal: '0px 6px 18px rgba(60,30,120,0.08)',
    tabBar: '0px 12px 28px rgba(50,20,110,0.18)',
    tabLens: '0px 2px 8px rgba(80,40,160,0.16), inset 0px 1px 0px #ffffff',
  },
  // The selected card's halo.
  selectionRing: '0 0 0 3px rgba(124, 58, 237, 0.12)',
} as const;

type Widen<T> = { readonly [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

/** The tokens one scheme defines: the light palette's shape, with each value typed as any color. */
export type Palette = Widen<typeof light>;

// Dark surfaces at the light glass's alphas, so the frosted cards keep their depth over a deep violet screen;
// the shadows turn into 1 pt hairlines, since a shadow doesn't read on dark (docs/app.md#shared-ui-srcui).
const dark: Palette = {
  ink: '#f4f2f8',
  muted: '#a9a5b6',
  hairline: '#2f2a3d',
  accent: '#8452f2',
  // The primary button turns light: a near-black pill would vanish into the screen.
  commit: '#f1eef8',
  onCommit: '#141317',
  accentText: '#c4b5fd',
  track: '#363049',
  dashed: '#4d4663',
  switchOff: '#726d83',
  error: '#ff8f80',
  tint: '#261e3d',
  tintBorder: '#4b3b78',
  errorTint: '#3b1f22',
  onError: '#141317',
  positive: '#4ade80',
  warning: '#fb7185',
  positiveText: '#5fe39a',
  // Brighter than light's violet, so a chosen chip still stands out from a dark card (3:1).
  selected: '#8452f2',
  surface: '#25212f',
  onFill: '#ffffff',
  glass: {
    0: 'rgba(38,34,54,0)',
    42: 'rgba(38,34,54,0.42)',
    60: 'rgba(38,34,54,0.6)',
    65: 'rgba(38,34,54,0.65)',
    70: 'rgba(38,34,54,0.7)',
    75: 'rgba(38,34,54,0.75)',
    80: 'rgba(38,34,54,0.8)',
    85: 'rgba(38,34,54,0.85)',
    90: 'rgba(38,34,54,0.9)',
    95: 'rgba(38,34,54,0.95)',
  },
  rim: 'rgba(255,255,255,0.09)',
  // Nearly opaque: light text scrolled under a dark glass would read through it.
  tabBarFill: 'rgba(38,34,54,0.98)',
  divider: '#2a2537',
  thumbFill: '#dcd9e2',
  onThumbFill: '#6c687a',
  photoTile: '#dcd9e2',
  accentBorder: '#45366e',
  accentBright: '#8452f2',
  inkSoft: '#d6d2e0',
  tabInactive: '#9e9aac',
  swatchEdge: 'rgba(255,255,255,0.22)',
  swatchEdgeSoft: 'rgba(255,255,255,0.16)',
  silhouetteOff: '#3f3559',
  // Mid-greys, so a black and a white cut-out both keep 3:1 against either square.
  checkerBase: '#8a8697',
  checker: '#76728a',
  fadeClear: 'rgba(30,23,51,0)',
  ripple: 'rgba(255,255,255,0.12)',
  night: '#0e0d12',
  nightClear: 'rgba(14,13,18,0)',
  mutedOnDark: '#bdbac6',
  viewfinder: '#cfc4b2',
  scrimDark: 'rgba(0,0,0,0.55)',
  nightGlass: 'rgba(255,255,255,0.42)',
  nightTrack: '#4a4656',
  scrim: 'rgba(0,0,0,0.6)',
  hud: 'rgba(20,19,23,0.85)',
  appleFill: '#ffffff',
  onAppleFill: '#000000',
  gradients: {
    background: ['#0f0d15', '#151221', '#1e1733'],
    ai: ['#8452f2', '#6d28d9'],
  },
  shadows: {
    card: '0 0 0 1px rgba(255,255,255,0.08)',
    goal: '0 0 0 1px rgba(255,255,255,0.08)',
    tabBar: '0 0 0 1px rgba(255,255,255,0.10)',
    tabLens: '0 0 0 1px rgba(255,255,255,0.10), inset 0px 1px 0px rgba(255,255,255,0.14)',
  },
  selectionRing: '0 0 0 3px rgba(167,139,250,0.30)',
};

/** Each scheme's palette. Only `useTheme.ts` reads it: a read anywhere else would freeze one scheme (themeUsage.test.ts). */
export const palettes: Readonly<Record<ColorScheme, Palette>> = { light, dark };

/** The few tokens the home-screen widget draws with. */
export type WidgetPalette = { surface: string; ink: string; muted: string; tile: string; tileText: string };

const widgetTokens = (palette: Palette): WidgetPalette => ({
  surface: palette.surface,
  ink: palette.ink,
  muted: palette.muted,
  tile: palette.thumbFill,
  // A piece's name on its empty tile, which stays light in either scheme.
  tileText: light.inkSoft,
});

/**
 * Both schemes for the home-screen widget, which draws outside React from its props and picks the phone's
 * scheme each time it's drawn (docs/app.md#home-screen-widget-srcwidget).
 */
export const widgetPalettes: Readonly<Record<ColorScheme, WidgetPalette>> = { light: widgetTokens(light), dark: widgetTokens(dark) };

/** The swatch for garment colors grouped as "other": a data color like the garment palette, the same in every scheme. */
export const OTHER_SWATCH = '#d4d0dc';

/** Font sizes: `micro` is the floor for any text, `body` the reading size. */
export const fontSizes = {
  micro: 11,
  caption: 12,
  bodySmall: 13,
  body: 15,
  title: 17,
  headline: 22,
  display: 28,
  // Welcome's two-line headline, about 1.3x the screen title.
  hero: 36,
  // Android's Sign in with Apple title: Apple keeps it at 43 % of the button's height (`layout.ctaHeight`).
  appleTitle: 20.6,
} as const;

const BRAND_FAMILY = 'Plus Jakarta Sans';

/**
 * The brand face by role, each a family and weight to spread into a text style; every other text keeps the
 * system font. `app.json`'s `expo-font` embeds exactly these faces (docs/app.md#shared-ui-srcui).
 */
export const fonts = {
  // Screen titles and big numbers.
  display: { fontFamily: BRAND_FAMILY, fontWeight: '800' },
  // Card, sheet and section titles.
  heading: { fontFamily: BRAND_FAMILY, fontWeight: '700' },
  // Filled pill buttons and the anchored CTAs.
  button: { fontFamily: BRAND_FAMILY, fontWeight: '700' },
} as const;

export const radii = {
  pill: 999,
  card: 20,
  cell: 12,
} as const;

// NOTE: an ad hoc 4pt scale covering the screens so far; upgrade path: replace it once a design scale is pinned.
export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

/**
 * `maxFontSizeMultiplier` caps, only for text in fixed-size chrome, where growing without limit would
 * clip or push it out of its box. Content text is never capped: above `LARGE_TEXT_FONT_SCALE`
 * (`layout.ts`) side-by-side layouts stack or take a full row instead.
 */
export const textScale = {
  // Tab bar and segment labels: iOS shows them enlarged on a long press (the large content viewer).
  compact: 1.3,
  // Anchored CTA labels: the zone floats over the content, so it can't grow without covering it.
  cta: 1.5,
  // The score ring's number and caption; the ring grows with them up to the same factor.
  ring: 1.2,
  // Calendar day numbers and weekday letters, inside square day cells (beside a shrinking thumbnail).
  calendar: 1.45,
  // The badge and wear count over a closet thumbnail; iOS enlarges the cell on a long press, and a
  // screen reader reads both in its label.
  overlay: 1.3,
  // Decorative emoji beside text, which would otherwise take the width the text needs.
  emoji: 1.3,
  // The Welcome headline: an ExtraBold hero breaks its longest word mid-word past this on a phone.
  hero: 2,
} as const;

export const layout = {
  tabBarHeight: 56,
  tabBarGap: 12,
  ctaGap: 10,
  ctaHeight: 48,
  // AnchoredCta's `zone` bottom padding; `useBottomChrome`'s chrome:'none' math subtracts it so the
  // button's own bottom edge, not the zone's, lands at exactly `insets.bottom + 22`.
  ctaZoneBottomPadding: 8,
  // AnchoredCta's `zone` padding above its buttons, where the fade starts.
  ctaZoneTopPadding: 22,
  minHitTarget: 44,
} as const;
