import { palettes } from '../theme';
import { navigationTheme } from '../navigationTheme';

test.each(['light', 'dark'] as const)("the %s navigation theme takes the palette's colors", (scheme) => {
  const c = scheme === 'dark' ? palettes.dark : palettes.light;

  const theme = navigationTheme(c, scheme);

  expect(theme.dark).toBe(scheme === 'dark');
  expect(theme.colors).toEqual({
    primary: c.accent,
    background: c.gradients.background[0],
    card: c.surface,
    text: c.ink,
    border: c.hairline,
    notification: c.error,
  });
});

test('the theme keeps React Navigation’s fonts', () => {
  expect(navigationTheme(palettes.light, 'light').fonts.regular.fontWeight).toBeDefined();
});
