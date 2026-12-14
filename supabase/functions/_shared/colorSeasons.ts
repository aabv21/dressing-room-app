// The color palette's 12 seasons (`public.color_season`), the fixed text a prompt gets for each, and their
// swatches: data hex like `PALETTE_HEX`, read by the app (docs/app.md#the-color-palette-srcpalette).

/** `public.color_season`, in its SQL order: spring, summer, autumn, winter. */
export const COLOR_SEASONS = [
  'light_spring',
  'warm_spring',
  'bright_spring',
  'light_summer',
  'cool_summer',
  'soft_summer',
  'soft_autumn',
  'warm_autumn',
  'deep_autumn',
  'deep_winter',
  'cool_winter',
  'bright_winter',
] as const;

export type ColorSeason = (typeof COLOR_SEASONS)[number];

// What each season favors, in the words seasonal color analysis uses: hue, depth and clarity.
const FAVORS = new Map<ColorSeason, string>([
  ['light_spring', 'light, warm, clear colors'],
  ['warm_spring', 'warm, clear, golden colors'],
  ['bright_spring', 'bright, clear, warm colors'],
  ['light_summer', 'light, cool, soft colors'],
  ['cool_summer', 'cool, soft, rosy colors'],
  ['soft_summer', 'soft, muted, cool colors'],
  ['soft_autumn', 'soft, muted, warm colors'],
  ['warm_autumn', 'warm, muted, earthy colors'],
  ['deep_autumn', 'deep, warm, rich colors'],
  ['deep_winter', 'deep, cool, rich colors'],
  ['cool_winter', 'cool, clear, icy colors'],
  ['bright_winter', 'bright, clear, cool colors'],
]);

/**
 * The season as a prompt reads it, e.g. "warm autumn, which favors warm, muted, earthy colors": fixed text
 * chosen by the enum value alone, so nothing a user typed reaches the model through it.
 */
export function colorSeasonText(season: ColorSeason): string {
  return `${season.replace('_', ' ')}, which favors ${FAVORS.get(season) ?? 'its own colors'}`;
}

/** Every swatch's UI hex (exact values); the app names each one (`palette.color.<id>`). */
export const SWATCH_HEX = {
  ivory: '#fff4dc',
  peach: '#ffcba4',
  light_coral: '#f4978e',
  apricot: '#f9b97f',
  butter_yellow: '#f8e08e',
  mint: '#a8e6cf',
  light_aqua: '#8fd8d2',
  sky_blue: '#87cbe8',
  light_periwinkle: '#a9b8ec',
  salmon_pink: '#f7a59a',
  light_camel: '#d8b48a',
  warm_beige: '#e8d2b0',
  golden_yellow: '#f6c343',
  coral: '#ff7f50',
  tomato_red: '#e5462e',
  orange: '#f28c28',
  warm_turquoise: '#2bc4b6',
  leaf_green: '#6bbf59',
  golden_brown: '#a86b32',
  camel: '#c19a6b',
  light_navy: '#3e5c8a',
  bright_coral: '#ff5a4e',
  poppy_red: '#e52b32',
  lemon_yellow: '#ffe135',
  kelly_green: '#4cbb17',
  bright_turquoise: '#00c2c7',
  royal_blue: '#2f5de3',
  hot_pink: '#ff4fa0',
  bright_violet: '#8e5be3',
  navy: '#1f3a68',
  warm_white: '#fffaf0',
  soft_white: '#f4f4f0',
  powder_blue: '#b0cbe6',
  lavender: '#c7b8e6',
  rose_pink: '#e8a8b8',
  dove_gray: '#c7c9ce',
  seafoam: '#a8d8c8',
  light_mauve: '#c9a3b9',
  light_teal: '#8cc3c0',
  gray_blue: '#7a8da0',
  light_taupe: '#c9bfb4',
  raspberry: '#b8336a',
  soft_fuchsia: '#c74b8f',
  slate_blue: '#6a7fb0',
  periwinkle: '#8c9fde',
  soft_teal: '#4e9a9a',
  soft_navy: '#3b4a6b',
  cool_gray: '#9aa0a6',
  plum: '#8e4585',
  dusty_rose: '#c4919b',
  mauve: '#b08b9f',
  gray_green: '#8fa39a',
  slate: '#708090',
  denim_blue: '#6f8faf',
  pewter: '#8e9297',
  pearl_gray: '#dcd5cc',
  rosewood: '#9e5f6b',
  cocoa: '#7d6559',
  sage: '#9caf88',
  khaki: '#b8a77a',
  dusty_peach: '#e3b59a',
  mushroom: '#a99a86',
  moss: '#8a9a5b',
  warm_taupe: '#9f8c76',
  soft_rust: '#b66a50',
  cream: '#f3e5c9',
  soft_gold: '#c9a75c',
  dusty_coral: '#d48c7a',
  rust: '#b7410e',
  mustard: '#d4a017',
  olive: '#708238',
  pumpkin: '#e1752d',
  chocolate: '#5c3a1e',
  teal: '#1f7a7a',
  forest_green: '#2e5e3a',
  terracotta: '#c8643c',
  bronze: '#a97142',
  brick_red: '#a0412d',
  espresso: '#3b2a20',
  oxblood: '#6b1c23',
  dark_teal: '#0f5257',
  dark_olive: '#4b5320',
  burnt_orange: '#cc5500',
  aubergine: '#472c4c',
  gold: '#c9a227',
  black: '#111111',
  pure_white: '#fafafa',
  charcoal: '#36454f',
  midnight_navy: '#1b2a49',
  wine: '#722f37',
  emerald: '#0b6e4f',
  pine_green: '#01796f',
  royal_purple: '#5b2a86',
  cherry_red: '#b0122c',
  sapphire: '#0f4c9a',
  icy_blue: '#d6e8f5',
  icy_pink: '#f6d6e2',
  true_red: '#c8102e',
  magenta: '#d1127c',
  cobalt: '#0047ab',
  cool_violet: '#6b3fa0',
  silver_gray: '#a7adb4',
  shocking_pink: '#fc0fc0',
  bright_emerald: '#009b77',
  icy_lemon: '#fff44f',
  electric_violet: '#7f00ff',
} as const;

export type SwatchId = keyof typeof SWATCH_HEX;

/** Each season's 12 swatches, light and neutral ones first. */
export const SEASON_PALETTES: Record<ColorSeason, readonly SwatchId[]> = {
  light_spring: [
    'ivory', 'warm_beige', 'light_camel', 'peach', 'apricot', 'salmon_pink',
    'light_coral', 'butter_yellow', 'mint', 'light_aqua', 'sky_blue', 'light_periwinkle',
  ],
  warm_spring: [
    'ivory', 'camel', 'golden_brown', 'peach', 'coral', 'salmon_pink',
    'tomato_red', 'orange', 'golden_yellow', 'leaf_green', 'warm_turquoise', 'light_navy',
  ],
  bright_spring: [
    'warm_white', 'navy', 'bright_coral', 'poppy_red', 'hot_pink', 'orange',
    'golden_yellow', 'lemon_yellow', 'kelly_green', 'bright_turquoise', 'royal_blue', 'bright_violet',
  ],
  light_summer: [
    'soft_white', 'dove_gray', 'light_taupe', 'rose_pink', 'light_mauve', 'lavender',
    'light_periwinkle', 'powder_blue', 'sky_blue', 'seafoam', 'light_teal', 'gray_blue',
  ],
  cool_summer: [
    'soft_white', 'cool_gray', 'soft_navy', 'rose_pink', 'raspberry', 'soft_fuchsia',
    'plum', 'lavender', 'periwinkle', 'slate_blue', 'powder_blue', 'soft_teal',
  ],
  soft_summer: [
    'pearl_gray', 'pewter', 'slate', 'cocoa', 'dusty_rose', 'rosewood',
    'mauve', 'gray_blue', 'denim_blue', 'soft_navy', 'soft_teal', 'gray_green',
  ],
  soft_autumn: [
    'cream', 'mushroom', 'warm_taupe', 'camel', 'khaki', 'dusty_peach',
    'dusty_coral', 'soft_rust', 'soft_gold', 'sage', 'moss', 'soft_teal',
  ],
  warm_autumn: [
    'cream', 'camel', 'bronze', 'chocolate', 'rust', 'terracotta',
    'pumpkin', 'brick_red', 'mustard', 'olive', 'forest_green', 'teal',
  ],
  deep_autumn: [
    'espresso', 'chocolate', 'oxblood', 'rust', 'burnt_orange', 'tomato_red',
    'mustard', 'gold', 'dark_olive', 'forest_green', 'dark_teal', 'aubergine',
  ],
  deep_winter: [
    'black', 'pure_white', 'charcoal', 'midnight_navy', 'icy_blue', 'wine',
    'cherry_red', 'royal_purple', 'sapphire', 'emerald', 'pine_green', 'dark_teal',
  ],
  cool_winter: [
    'pure_white', 'black', 'charcoal', 'silver_gray', 'icy_blue', 'icy_pink',
    'true_red', 'magenta', 'cool_violet', 'cobalt', 'midnight_navy', 'emerald',
  ],
  bright_winter: [
    'pure_white', 'black', 'charcoal', 'icy_blue', 'icy_lemon', 'true_red',
    'shocking_pink', 'electric_violet', 'royal_blue', 'bright_turquoise', 'bright_emerald', 'midnight_navy',
  ],
};

export type PaletteSwatch = { id: SwatchId; hex: string };

const HEX = new Map<string, string>(Object.entries(SWATCH_HEX));
const PALETTES = new Map<string, readonly SwatchId[]>(Object.entries(SEASON_PALETTES));

/** A season's 12 swatches, in order, each with its hex. */
export function paletteOf(season: ColorSeason): PaletteSwatch[] {
  return (PALETTES.get(season) ?? []).map((id) => ({ id, hex: HEX.get(id) ?? '' }));
}
