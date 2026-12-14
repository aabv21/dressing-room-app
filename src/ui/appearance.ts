// Profile's Appearance choice: stored on the device, held by `AppearanceProvider` for the screens and applied
// through React Native's `Appearance` for native dialogs and pickers (docs/app.md#shared-ui-srcui).
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useReducer, useState, type ReactNode } from 'react';
import { Appearance, AppState, useColorScheme } from 'react-native';

import { kvGet, kvSet } from '../lib/kv';
import { SchemeOverride, schemeOf } from './useTheme';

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

// After a change, and on mount, the choice is applied again and the phone's scheme read again at these delays: on
// Android `setColorScheme` sets the night mode asynchronously and caches what the native side reported before it
// landed, so after `unspecified` the cache can hold the old override until something reads it again.
const RESYNC_DELAYS_MS = [0, 300, 1000, 2500, 5000] as const;

/**
 * Holds the choice and pins every screen below to the scheme it resolves to (React Native's `Appearance` tells no
 * `useColorScheme` listener about its own override on Android). It applies the choice again on mount and on each
 * return to the foreground, since Android resets the night mode when it recreates the activity.
 */
export function AppearanceProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [preference, setPreference] = useState(readAppearancePreference);
  // Bumped after re-applying, so this provider reads `useColorScheme` again (its cache may have just changed).
  const [, reread] = useReducer((count: number) => count + 1, 0);
  const phone = schemeOf(useColorScheme());
  const choose = useCallback((next: AppearancePreference) => {
    saveAppearancePreference(next);
    setPreference(next);
  }, []);

  useEffect(() => {
    const resync = (): void => {
      applyAppearancePreference(preference);
      reread();
    };
    const timers = RESYNC_DELAYS_MS.map((delay) => setTimeout(resync, delay));
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') resync();
    });
    return () => {
      for (const timer of timers) clearTimeout(timer);
      subscription.remove();
    };
  }, [preference]);

  const scheme = preference === 'system' ? phone : preference;
  const value = useMemo(() => ({ preference, choose }), [preference, choose]);
  return createElement(AppearanceContext.Provider, { value }, createElement(SchemeOverride, { scheme, children }));
}

/** The choice and its setter; outside an `AppearanceProvider` (an isolated test) a change saves without re-rendering. */
export function useAppearancePreference(): [AppearancePreference, (next: AppearancePreference) => void] {
  const context = useContext(AppearanceContext);
  return context === null ? [readAppearancePreference(), saveAppearancePreference] : [context.preference, context.choose];
}
