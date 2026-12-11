// The palette for the phone's color scheme, read at render; `makeStyles` builds each scheme's stylesheet
// once. Only reads through these two follow a scheme change (docs/app.md#shared-ui-srcui).
import { useColorScheme } from 'react-native';

import { colors } from './theme';

type Widen<T> = { readonly [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

/** The color tokens one scheme defines: `theme.ts`'s `colors`, with each value typed as any color. */
export type Palette = Widen<typeof colors>;

export type ColorScheme = 'light' | 'dark';

/** `useColorScheme()`'s answer as a scheme: anything but `'dark'` (null without the Appearance module) is light. */
export function schemeOf(name: string | null | undefined): ColorScheme {
  return name === 'dark' ? 'dark' : 'light';
}

// Not exported: a module-scope call would freeze a palette, the way an import of `colors` does.
function paletteFor(scheme: ColorScheme): Palette {
  switch (scheme) {
    case 'light':
    // NOTE: dark answers the light palette (ceiling: light only); upgrade: its own palette here; trigger: dark mode.
    case 'dark':
      return colors;
  }
}

export function useTheme(): Palette {
  return paletteFor(schemeOf(useColorScheme()));
}

/** A hook that returns `factory`'s stylesheet for the current scheme, built once per scheme and shared by every caller. */
export function makeStyles<T>(factory: (c: Palette) => T): () => T {
  const byScheme = new Map<ColorScheme, T>();
  // Anonymous on purpose: react-hooks treats a named hook defined inside a function as a hook factory.
  return () => {
    const scheme = schemeOf(useColorScheme());
    let sheet = byScheme.get(scheme);
    if (sheet === undefined) {
      sheet = factory(paletteFor(scheme));
      byScheme.set(scheme, sheet);
    }
    return sheet;
  };
}
