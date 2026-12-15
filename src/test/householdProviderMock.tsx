// A stand-in for `src/household/HouseholdProvider.tsx` in suites that render the root layout or a whole route tree:
// the real provider reads the flag and the household through the Supabase client. Use with:
//
//   jest.mock('../household/HouseholdProvider', () => require('../test/householdProviderMock'));
//
// `mockHousehold.current` is what `useHousehold()` answers: the feature off by default.
import { useEffect } from 'react';

import type { HouseholdContextValue } from '../household/HouseholdProvider';

const resolved = (): Promise<void> => Promise.resolve();

export const HOUSEHOLD_OFF: HouseholdContextValue = {
  enabled: false,
  household: null,
  status: 'ready',
  refresh: resolved,
  family: { garments: [], thumbUrls: new Map(), status: 'idle' },
  refreshFamily: resolved,
};

export const mockHousehold: { current: HouseholdContextValue } = { current: HOUSEHOLD_OFF };

/** How many times a provider mounted: a new account must get a new one, never the last account's state. */
export const householdMounts = { count: 0 };

export function HouseholdProvider({ children }: { children?: React.ReactNode }): React.ReactNode {
  useEffect(() => {
    householdMounts.count += 1;
  }, []);
  return children;
}

export function useHousehold(): HouseholdContextValue {
  return mockHousehold.current;
}
