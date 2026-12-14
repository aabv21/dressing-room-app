import { DarkTheme, DefaultTheme, type Theme } from 'expo-router';

import type { ColorScheme, Palette } from './theme';

/** React Navigation's theme from the palette: what shows behind a screen during a transition, and its own chrome. */
export function navigationTheme(c: Palette, scheme: ColorScheme): Theme {
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return {
    ...base,
    colors: {
      primary: c.accent,
      background: c.gradients.background[0],
      card: c.surface,
      text: c.ink,
      border: c.hairline,
      notification: c.error,
    },
  };
}
