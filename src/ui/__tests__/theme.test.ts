import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { colors, fonts, fontSizes, layout } from '../theme';

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

// The cards and screens behind text are white or near-white; the screen gradient's lightest stop
// is white and its tinted stops sit behind the CTA zone, not behind body text.
test.each([
  ['ink', colors.ink],
  ['muted', colors.muted],
  ['accent', colors.accent],
  ['accentText', colors.accentText],
  ['error', colors.error],
  ['positiveText', colors.positiveText],
  ['warning', colors.warning],
])('%s text meets WCAG AA (4.5:1) on white', (_token, hex) => {
  expect(contrast(hex, '#ffffff')).toBeGreaterThanOrEqual(4.5);
});

test('error text meets WCAG AA on its own tint', () => {
  expect(contrast(colors.error, colors.errorTint)).toBeGreaterThanOrEqual(4.5);
});

test('the selected label meets WCAG AA on the selected fill', () => {
  expect(contrast(colors.onFill, colors.selected)).toBeGreaterThanOrEqual(4.5);
});

// Apple's rules for a custom Sign in with Apple button: black or white only, and the title at 43 % of the
// button's height (the height is 233 % of the title, rounded).
test("Android's Apple button is Apple's black style: a black fill, a white logo and title", () => {
  expect(colors.appleFill).toBe('#000000');
  expect(colors.onAppleFill).toBe('#ffffff');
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
