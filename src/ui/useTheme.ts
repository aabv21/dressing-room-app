// The palette for the app's color scheme, read at render; `makeStyles` builds each scheme's stylesheet
// once. Only reads through these follow a scheme change (docs/app.md#shared-ui-srcui).
import { createContext, createElement, useContext, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { palettes, type ColorScheme, type Palette } from './theme';

export type { ColorScheme, Palette };

/** `useColorScheme()`'s answer as a scheme: anything but `'dark'` (null without the Appearance module) is light. */
export function schemeOf(name: string | null | undefined): ColorScheme {
  return name === 'dark' ? 'dark' : 'light';
}

const FixedScheme = createContext<ColorScheme | null>(null);

/** The subtree's scheme: the phone's, unless an override above pins one (Profile's choice, or `LightOnly`). */
export function useScheme(): ColorScheme {
  const fixed = useContext(FixedScheme);
  const phone = schemeOf(useColorScheme());
  return fixed ?? phone;
}

/** Pins `children` to `scheme`, or with `null` lets them follow the phone; the nearest override wins. */
export function SchemeOverride({ scheme, children }: { scheme: ColorScheme | null; children: ReactNode }): React.JSX.Element {
  return createElement(FixedScheme.Provider, { value: scheme }, children);
}

/** Renders `children` with the light palette whatever the scheme: the shared pictures are light images. */
export function LightOnly({ children }: { children: ReactNode }): React.JSX.Element {
  return createElement(SchemeOverride, { scheme: 'light', children });
}

/** Renders `children` with the dark palette whatever the scheme: the camera and the photo tools are dark screens. */
export function DarkOnly({ children }: { children: ReactNode }): React.JSX.Element {
  return createElement(SchemeOverride, { scheme: 'dark', children });
}

const paletteFor = (scheme: ColorScheme): Palette => (scheme === 'dark' ? palettes.dark : palettes.light);

export function useTheme(): Palette {
  return paletteFor(useScheme());
}

/** A hook that returns `factory`'s stylesheet for the current scheme, built once per scheme and shared by every caller. */
export function makeStyles<T>(factory: (c: Palette) => T): () => T {
  const byScheme = new Map<ColorScheme, T>();
  // Anonymous on purpose: react-hooks treats a named hook defined inside a function as a hook factory.
  return () => {
    const scheme = useScheme();
    let sheet = byScheme.get(scheme);
    if (sheet === undefined) {
      sheet = factory(paletteFor(scheme));
      byScheme.set(scheme, sheet);
    }
    return sheet;
  };
}
