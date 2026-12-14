// Profile's Appearance choice: stored on the device and applied through React Native's `Appearance`, so
// `useColorScheme`, the status bar, native dialogs and the keyboard all follow it (docs/app.md#shared-ui-srcui).
import { useCallback, useState } from 'react';
import { Appearance } from 'react-native';

import { kvGet, kvSet } from '../lib/kv';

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

/** The choice for a control: read once, then saved and applied on each change. */
export function useAppearancePreference(): [AppearancePreference, (next: AppearancePreference) => void] {
  const [preference, setPreference] = useState(readAppearancePreference);
  const choose = useCallback((next: AppearancePreference) => {
    saveAppearancePreference(next);
    setPreference(next);
  }, []);
  return [preference, choose];
}
