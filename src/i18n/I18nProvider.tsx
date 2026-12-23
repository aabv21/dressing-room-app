import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { kvGet, kvSet } from '../lib/kv';
import type { Locale } from './index';

export type LocalePreference = 'system' | 'en' | 'es';

const LOCALE_PREFERENCE_KEY = 'locale-preference';

function isLocalePreference(value: string): value is LocalePreference {
  return value === 'system' || value === 'en' || value === 'es';
}

/** `'system'` when kv can't be read, so the root `ErrorBoundary`, which mounts this provider, can't throw here. */
export function readStoredPreference(): LocalePreference {
  let stored: string | null;
  try {
    stored = kvGet(LOCALE_PREFERENCE_KEY);
  } catch {
    return 'system';
  }
  if (stored !== null && isLocalePreference(stored)) {
    return stored;
  }
  return 'system';
}

interface LocalePreferenceContextValue {
  preference: LocalePreference;
  setPreference: (preference: LocalePreference) => void;
}

const LocalePreferenceContext = createContext<LocalePreferenceContextValue | undefined>(undefined);

export function I18nProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [preference, setPreferenceState] = useState<LocalePreference>(readStoredPreference);

  const setPreference = useCallback((next: LocalePreference) => {
    kvSet(LOCALE_PREFERENCE_KEY, next);
    setPreferenceState(next);
  }, []);

  const value = useMemo(() => ({ preference, setPreference }), [preference, setPreference]);

  return <LocalePreferenceContext.Provider value={value}>{children}</LocalePreferenceContext.Provider>;
}

/** The persisted preference; `'system'` outside an `I18nProvider` (e.g. an isolated component test). */
export function useLocalePreference(): LocalePreferenceContextValue {
  const context = useContext(LocalePreferenceContext);
  if (context !== undefined) {
    return context;
  }
  return { preference: 'system', setPreference: () => {} };
}

export function preferenceToLocale(preference: LocalePreference, deviceLocale: Locale): Locale {
  return preference === 'system' ? deviceLocale : preference;
}
