// The Household screen's form before there is a household: start one, or join with a code. The names and the
// code's shape are checked here first, so a typo never costs one of the hour's 10 tries.
import { useCallback, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import { useI18n } from '../i18n';
import { announceForAccessibility } from '../ui/a11y';
import { DISPLAY_NAME_MAX, extractCode, HOUSEHOLD_NAME_MAX, isValidName } from './householdModel';
import { createHousehold, joinHousehold, type CreateOutcome, type JoinOutcome } from './householdRepository';

export type SetupMode = 'start' | 'join';
export type SetupError = Exclude<CreateOutcome | JoinOutcome, 'created' | 'joined'>;
export type SetupField = 'displayName' | 'householdName' | 'code';

export function useHouseholdSetup(onDone: () => Promise<void>): {
  mode: SetupMode;
  setMode: (next: SetupMode) => void;
  values: Record<SetupField, string>;
  setValue: (field: SetupField, value: string) => void;
  /** Fields that fail their check, shown once a submit was tried. */
  invalid: ReadonlySet<SetupField>;
  busy: boolean;
  error: SetupError | null;
  submit: () => Promise<void>;
} {
  const [mode, setModeState] = useState<SetupMode>('start');
  const [values, setValues] = useState<Record<SetupField, string>>({ displayName: '', householdName: '', code: '' });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SetupError | null>(null);
  const { t } = useI18n();

  const failing = new Set<SetupField>();
  if (!isValidName(values.displayName, DISPLAY_NAME_MAX)) failing.add('displayName');
  if (mode === 'start' && !isValidName(values.householdName, HOUSEHOLD_NAME_MAX)) failing.add('householdName');
  if (mode === 'join' && extractCode(values.code) === null) failing.add('code');
  const invalid: ReadonlySet<SetupField> = tried ? failing : new Set();
  const ready = failing.size === 0;

  const setMode = useCallback((next: SetupMode) => {
    setModeState(next);
    setTried(false);
    setError(null);
  }, []);
  const setValue = useCallback((field: SetupField, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setError(null);
  }, []);

  const submit = useCallback(async () => {
    setTried(true);
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const outcome =
      mode === 'start' ? await createHousehold(values.householdName, values.displayName) : await joinHousehold(values.code, values.displayName);
    if (outcome === 'created' || outcome === 'joined') {
      await onDone();
      // The form gives way to the members list: no live region says so, so it's announced on both platforms.
      AccessibilityInfo.announceForAccessibility(t(outcome === 'created' ? 'household.created' : 'household.joined'));
    } else {
      setError(outcome);
      announceForAccessibility(t(`household.error.${outcome}`));
    }
    setBusy(false);
  }, [ready, busy, mode, values, onDone, t]);

  return { mode, setMode, values, setValue, invalid, busy, error, submit };
}
