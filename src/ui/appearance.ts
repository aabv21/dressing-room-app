// Profile's Appearance choice: stored on the device, held by `AppearanceProvider` for the screens and applied
// through React Native's `Appearance` for native dialogs and the keyboard (docs/app.md#shared-ui-srcui).
import { createContext, createElement, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Appearance } from 'react-native';

import { kvGet, kvSet } from '../lib/kv';
import { SchemeOverride } from './useTheme';

export type AppearancePreference = 'system' | 'light' | 'dark';

/** Device-wide, like `locale-preference`: it applies before anyone signs in and holds nothing about the account. */
export const APPEARANCE_PREFERENCE_KEY = 'appearance-preference';

const isPreference = (value: string): value is AppearancePreference => value === 'system' || value === 'light' || value === 'dark';

/** The stored choice; `'system'` when none, an unknown value or an unreadable store, so the root can't throw here. */
export function readAppearancePreference(): AppearancePreference {
  let stored: string | null;
  try {
    stored = kvGet(APPEARANCE_PREFERENCE_KEY);
  } catch {
    return 'system';
  }
  return stored !== null && isPreference(stored) ? stored : 'system';
}

export function applyAppearancePreference(preference: AppearancePreference): void {
  Appearance.setColorScheme(preference === 'system' ? 'unspecified' : preference);
}

export function saveAppearancePreference(preference: AppearancePreference): void {
  kvSet(APPEARANCE_PREFERENCE_KEY, preference);
  applyAppearancePreference(preference);
}

type AppearanceChoice = { preference: AppearancePreference; choose: (next: AppearancePreference) => void };

const AppearanceContext = createContext<AppearanceChoice | null>(null);

/**
 * Holds the choice and pins every screen below to it. React Native's `Appearance` doesn't tell
 * `useColorScheme`'s listeners about its own override on Android, so the override can't re-render them.
 */
export function AppearanceProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [preference, setPreference] = useState(readAppearancePreference);
  const choose = useCallback((next: AppearancePreference) => {
    saveAppearancePreference(next);
    setPreference(next);
  }, []);
  const value = useMemo(() => ({ preference, choose }), [preference, choose]);
  return createElement(
    AppearanceContext.Provider,
    { value },
    createElement(SchemeOverride, { scheme: preference === 'system' ? null : preference, children }),
  );
}

/** The choice and its setter; outside an `AppearanceProvider` (an isolated test) a change saves without re-rendering. */
export function useAppearancePreference(): [AppearancePreference, (next: AppearancePreference) => void] {
  const context = useContext(AppearanceContext);
  return context === null ? [readAppearancePreference(), saveAppearancePreference] : [context.preference, context.choose];
}
