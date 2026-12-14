import { en } from '../../i18n/en';
import { es } from '../../i18n/es';
import { Constants } from '../../lib/database.types';
import { COLOR_SEASONS, SEASON_PALETTES, SWATCH_HEX } from '../seasons';

test('the seasons have the members of the generated color_season enum', () => {
  expect([...COLOR_SEASONS].sort()).toEqual([...Constants.public.Enums.color_season].sort());
});

test('every season has a name and an about line in both languages', () => {
  for (const season of COLOR_SEASONS) {
    for (const key of [`palette.season.${season}`, `palette.about.${season}`]) {
      expect(Object.keys(en)).toContain(key);
      expect(Object.keys(es)).toContain(key);
    }
  }
});

test('every swatch has a name in both languages, so no color is told by its color alone', () => {
  const used = new Set(Object.values(SEASON_PALETTES).flat());
  expect(used.size).toBe(Object.keys(SWATCH_HEX).length);
  for (const id of used) {
    expect(Object.keys(en)).toContain(`palette.color.${id}`);
    expect(Object.keys(es)).toContain(`palette.color.${id}`);
  }
});
