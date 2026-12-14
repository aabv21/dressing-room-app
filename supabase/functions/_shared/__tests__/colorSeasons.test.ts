/** @jest-environment node */
// The color palette's seasons: the 12 values in SQL order, the fixed text a prompt gets, and the swatches.
import { COLOR_SEASONS, colorSeasonText, paletteOf, SEASON_PALETTES, SWATCH_HEX } from '../colorSeasons.ts';

test('the 12 seasons, spring to winter, in the enum order', () => {
  expect(COLOR_SEASONS).toEqual([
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
  ]);
});

test("a season's prompt text is its name and what it favors", () => {
  expect(colorSeasonText('warm_autumn')).toBe('warm autumn, which favors warm, muted, earthy colors');
  expect(colorSeasonText('bright_winter')).toMatch(/^bright winter, which favors /);
});

test('every prompt text is one short plain line: fixed data, nothing a model could read as an instruction', () => {
  const texts = COLOR_SEASONS.map(colorSeasonText);
  expect(new Set(texts).size).toBe(12);
  for (const text of texts) {
    expect(text).toMatch(/^[a-z ,]+$/);
    expect(text.length).toBeLessThanOrEqual(80);
  }
});

test('each season has 12 different swatches, each with a hex of its own', () => {
  expect(Object.keys(SEASON_PALETTES).sort()).toEqual([...COLOR_SEASONS].sort());
  for (const swatches of Object.values(SEASON_PALETTES)) {
    expect(swatches).toHaveLength(12);
    expect(new Set(swatches).size).toBe(12);
    for (const id of swatches) expect(Object.keys(SWATCH_HEX)).toContain(id);
  }
});

test('every swatch is used, its hex is a 6-digit lowercase color, and no two swatches share one', () => {
  const used = new Set(Object.values(SEASON_PALETTES).flat());
  expect([...used].sort()).toEqual(Object.keys(SWATCH_HEX).sort());
  const hexes = Object.values(SWATCH_HEX);
  for (const hex of hexes) expect(hex).toMatch(/^#[0-9a-f]{6}$/);
  expect(new Set(hexes).size).toBe(hexes.length);
});

test("paletteOf lists a season's swatches in order, each with its hex", () => {
  const palette = paletteOf('warm_autumn');
  expect(palette).toHaveLength(12);
  expect(palette[0]).toEqual({ id: 'cream', hex: '#f3e5c9' });
  expect(palette.map((swatch) => swatch.id)).toEqual(SEASON_PALETTES.warm_autumn);
});
