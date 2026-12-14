import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { NIGHT_TOKENS } from '../../test/nightTokens';
import { fonts, fontSizes, layout, palettes, type Palette } from '../theme';

/** `#rrggbb` or `rgb(a)(r,g,b[,a])` as 0-255 channels and an alpha. */
function channels(color: string): { rgb: [number, number, number]; alpha: number } {
  if (color.startsWith('#')) {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
    return { rgb: [r, g, b], alpha: 1 };
  }
  const [r = 0, g = 0, b = 0, alpha = 1] = (/\(([^)]*)\)/.exec(color)?.[1] ?? '').split(',').map(Number);
  return { rgb: [r, g, b], alpha };
}

/** `top` painted over the opaque `bottom`, as `#rrggbb`. */
function over(top: string, bottom: string): string {
  const { rgb, alpha } = channels(top);
  const [r, g, b] = channels(bottom).rgb;
  const mix = (value: number, base: number): string => Math.round(value * alpha + base * (1 - alpha)).toString(16).padStart(2, '0');
  return `#${mix(rgb[0], r)}${mix(rgb[1], g)}${mix(rgb[2], b)}`;
}

function luminance(color: string): number {
  const [r = 0, g = 0, b = 0] = channels(color).rgb.map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

const TEXT = 4.5;
// WCAG 1.4.11: icons, spinners, switch tracks and a chosen chip's fill against what's around them.
const NON_TEXT = 3;

type Pair = { fg: string; bg: string; min: number; fgColor: string; bgColor: string };

// The alphas the frosted cards use as a fill; 42 and 65 only tint the tab bar's blur and sheen.
const CARD_GLASS: readonly string[] = ['60', '70', '75', '80', '85', '90', '95'];

/** Every text/background and non-text/background pair the screens draw, named, for one palette. */
function pairs(c: Palette): Pair[] {
  const list: Pair[] = [];
  const add = ([fg, fgColor]: readonly [string, string], [bg, bgColor]: readonly [string, string], min: number): void => {
    list.push({ fg, bg, min, fgColor, bgColor });
  };
  const stops = c.gradients.background.map((color, i) => [`screen stop ${String(i)}`, color] as const);
  const cards = Object.entries(c.glass).filter(([alpha]) => CARD_GLASS.includes(alpha));
  const surface = ['surface', c.surface] as const;
  const bodyText = [['ink', c.ink], ['muted', c.muted], ['accentText', c.accentText]] as const;
  for (const fg of [...bodyText, ['inkSoft', c.inkSoft], ['error', c.error], ['positiveText', c.positiveText], ['warning', c.warning]] as const) add(fg, surface, TEXT);
  for (const [name, color] of stops) {
    for (const fg of bodyText) {
      add(fg, [name, color], TEXT);
      for (const [alpha, glass] of cards) add(fg, [`glass ${alpha} card over ${name}`, over(glass, color)], TEXT);
    }
    add(['tabInactive', c.tabInactive], [`tab bar over ${name}`, over(c.tabBarFill, color)], TEXT);
    add(['accentText', c.accentText], [`tab bar over ${name}`, over(c.tabBarFill, color)], TEXT);
    add(['accent', c.accent], [name, color], NON_TEXT);
  }
  const onFill = ['onFill', c.onFill] as const;
  add(onFill, ['selected', c.selected], TEXT);
  add(onFill, ['accent', c.accent], TEXT);
  c.gradients.ai.forEach((color, i) => {
    add(onFill, [`ai stop ${String(i)}`, color], TEXT);
  });
  add(['onCommit', c.onCommit], ['commit', c.commit], TEXT);
  add(['error', c.error], ['errorTint', c.errorTint], TEXT);
  add(['onError', c.onError], ['error', c.error], TEXT);
  add(['accentText', c.accentText], ['tint', c.tint], TEXT);
  add(['ink', c.ink], ['tint', c.tint], TEXT);
  add(onFill, ['night', c.night], TEXT);
  add(['mutedOnDark', c.mutedOnDark], ['night', c.night], TEXT);
  add(['onAppleFill', c.onAppleFill], ['appleFill', c.appleFill], TEXT);
  add(['accent', c.accent], surface, NON_TEXT);
  add(['positive', c.positive], surface, NON_TEXT);
  add(['warning', c.warning], surface, NON_TEXT);
  add(['selected', c.selected], surface, NON_TEXT);
  return list;
}

describe.each(Object.entries(palettes))('the %s palette', (_scheme, palette) => {
  test.each(pairs(palette).map((pair) => [`${pair.fg} on ${pair.bg}`, pair] as const))('%s meets its contrast floor', (_name, pair) => {
    expect(contrast(pair.fgColor, pair.bgColor)).toBeGreaterThanOrEqual(pair.min);
  });
});

/** The leaf paths of a palette, e.g. `glass.60` or `gradients.background.0`. */
function leafPaths(value: unknown, prefix = ''): string[] {
  if (typeof value === 'string') return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => leafPaths(child, prefix === '' ? key : `${prefix}.${key}`));
}

test('both palettes define the same tokens', () => {
  expect(leafPaths(palettes.dark).sort()).toEqual(leafPaths(palettes.light).sort());
});

const nightTokens = (palette: Palette): [string, unknown][] =>
  Object.entries(palette).filter(([token]) => (NIGHT_TOKENS as readonly string[]).includes(token));

test("the always-dark screens' tokens are the same in both palettes", () => {
  expect(nightTokens(palettes.light)).toHaveLength(NIGHT_TOKENS.length);
  expect(nightTokens(palettes.dark)).toEqual(nightTokens(palettes.light));
});

// A white-background photo or a black cut-out stays readable on a light neutral tile in either scheme.
test.each(Object.entries(palettes))('garment tiles stay light in the %s palette', (_scheme, palette) => {
  expect(luminance(palette.photoTile)).toBeGreaterThanOrEqual(0.6);
  expect(luminance(palette.thumbFill)).toBeGreaterThanOrEqual(0.6);
});

test('the AI gradient stays on brand in both palettes', () => {
  expect(palettes.dark.gradients.ai).toEqual(palettes.light.gradients.ai);
});

// Apple's rules for a custom Sign in with Apple button: black or white only, and the title at 43 % of the
// button's height (the height is 233 % of the title, rounded).
test("Android's Apple button is Apple's black style on light and its white style on dark", () => {
  expect([palettes.light.appleFill, palettes.light.onAppleFill]).toEqual(['#000000', '#ffffff']);
  expect([palettes.dark.appleFill, palettes.dark.onAppleFill]).toEqual(['#ffffff', '#000000']);
});

test("the Apple button's title keeps Apple's proportion to the button's height", () => {
  expect(Math.round(fontSizes.appleTitle * 2.33)).toBe(layout.ctaHeight);
  expect(fontSizes.appleTitle / layout.ctaHeight).toBeCloseTo(0.43, 2);
});

type FontPluginOptions = {
  android?: { fonts?: { fontFamily: string; fontDefinitions: { path: string; weight: number }[] }[] };
  ios?: { fonts?: string[] };
};

const ROOT = join(__dirname, '..', '..', '..');

/** `app.json`'s `expo-font` options: the faces built into the app. */
function embeddedFonts(): FontPluginOptions {
  const app = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')) as { expo: { plugins: unknown[] } };
  const entry = app.expo.plugins.find((plugin): plugin is [string, FontPluginOptions] => Array.isArray(plugin) && plugin[0] === 'expo-font');
  return entry?.[1] ?? {};
}

test('the brand roles: ExtraBold for display, Bold for headings and button labels, one family', () => {
  expect(fonts.display.fontWeight).toBe('800');
  expect(fonts.heading.fontWeight).toBe('700');
  expect(fonts.button.fontWeight).toBe('700');
  expect(new Set(Object.values(fonts).map((role) => role.fontFamily))).toEqual(new Set(['Plus Jakarta Sans']));
});

// A weight with no embedded face renders a neighbor or a synthesized bold, never the real cut.
test.each(Object.entries(fonts))('the %s role is a face app.json embeds, on Android by family and weight and on iOS by file', (_role, style) => {
  const { android, ios } = embeddedFonts();
  const family = android?.fonts?.find((candidate) => candidate.fontFamily === style.fontFamily);
  const face = family?.fontDefinitions.find((definition) => definition.weight === Number(style.fontWeight));
  expect(face).toBeDefined();
  expect(ios?.fonts).toContain(face?.path);
  expect(existsSync(join(ROOT, face?.path ?? ''))).toBe(true);
});

test('app.json embeds no face a role leaves unused', () => {
  const { android, ios } = embeddedFonts();
  const used = new Set(Object.values(fonts).map((role) => `${role.fontFamily}/${role.fontWeight}`));
  const embedded = (android?.fonts ?? []).flatMap((family) => family.fontDefinitions.map((definition) => `${family.fontFamily}/${String(definition.weight)}`));
  expect(new Set(embedded)).toEqual(used);
  expect(ios?.fonts).toHaveLength(embedded.length);
});

type AppConfig = { expo: { userInterfaceStyle?: string; plugins: unknown[] } };
const appConfig = (): AppConfig => JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')) as AppConfig;

test('the app follows the system appearance (expo-system-ui applies it on Android)', () => {
  expect(appConfig().expo.userInterfaceStyle).toBe('automatic');
});

type SplashOptions = { backgroundColor?: string; image?: string; dark?: { backgroundColor?: string; image?: string } };

// The native splash shows before any JavaScript, so its colors are the screens' first stops.
test("the splash's light and dark backgrounds are each palette's first screen stop", () => {
  const entry = appConfig().expo.plugins.find((plugin): plugin is [string, SplashOptions] => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen');
  const splash = entry?.[1] ?? {};
  expect(splash.backgroundColor).toBe(palettes.light.gradients.background[0]);
  expect(splash.dark?.backgroundColor).toBe(palettes.dark.gradients.background[0]);
  expect(splash.dark?.image).toBe(splash.image);
});

// Android has no blur behind the tab bar, so light text scrolled under it would show through a dark glass.
test('the tab bar fill keeps its light glass and turns nearly opaque in dark', () => {
  expect(palettes.light.tabBarFill).toBe(palettes.light.glass[85]);
  expect(channels(palettes.dark.tabBarFill).alpha).toBeGreaterThanOrEqual(0.94);
});
