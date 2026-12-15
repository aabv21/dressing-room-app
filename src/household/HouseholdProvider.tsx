// The user's household, whether the owner's flag offers it, and the other members' shared pieces for the Family
// view (docs/app.md#household-srchousehold). Mounted inside the per-user ClosetProvider, so a new account starts over.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { garmentPhotoPath, signedPhotoUrls } from '../closet/garmentRepository';
import { fetchPublicAppConfig, type PublicAppConfig } from '../lib/publicAppConfig';
import { useOnResume } from '../lib/useOnResume';
import { peersOf, type Household } from './householdModel';
import { fetchHousehold, listFamilyGarments, type FamilyGarment } from './householdRepository';

export type HouseholdStatus = 'loading' | 'ready' | 'offline';
export type FamilyStatus = 'idle' | 'loading' | 'ready' | 'offline';
export type Family = { garments: FamilyGarment[]; thumbUrls: ReadonlyMap<string, string>; status: FamilyStatus };

export interface HouseholdContextValue {
  /** The owner's `household` flag: off (or unreadable) hides the feature's entry points. */
  enabled: boolean;
  household: Household | null;
  /** `offline`: the last read failed, so `household` may be stale or missing. */
  status: HouseholdStatus;
  refresh: () => Promise<void>;
  family: Family;
  refreshFamily: () => Promise<void>;
}

const EMPTY_FAMILY: Family = { garments: [], thumbUrls: new Map(), status: 'idle' };
const resolved = (): Promise<void> => Promise.resolve();

/** What a screen sees outside the provider (and in tests that don't mount it): the feature off. */
const OFF: HouseholdContextValue = {
  enabled: false,
  household: null,
  status: 'ready',
  refresh: resolved,
  family: EMPTY_FAMILY,
  refreshFamily: resolved,
};

const HouseholdContext = createContext<HouseholdContextValue | undefined>(undefined);

export function HouseholdProvider({
  children,
  readConfig = fetchPublicAppConfig,
}: {
  children: ReactNode;
  readConfig?: () => Promise<PublicAppConfig>;
}): React.JSX.Element {
  const { userId } = useAuth();
  const [enabled, setEnabled] = useState(false);
  const [household, setHousehold] = useState<Household | null>(null);
  const [status, setStatus] = useState<HouseholdStatus>('loading');
  const [family, setFamily] = useState<Family>(EMPTY_FAMILY);
  const latest = useRef<Household | null>(null);
  const mounted = useRef(true);

  const read = useCallback(() => Promise.allSettled([readConfig(), fetchHousehold()]), [readConfig]);
  const apply = useCallback(([config, next]: Awaited<ReturnType<typeof read>>) => {
    if (!mounted.current) return;
    setEnabled(config.status === 'fulfilled' && config.value.household);
    if (next.status === 'fulfilled') {
      latest.current = next.value;
      setHousehold(next.value);
      setStatus('ready');
    } else {
      setStatus('offline');
    }
  }, []);
  const refresh = useCallback(async () => {
    apply(await read());
  }, [read, apply]);

  const refreshFamily = useCallback(async () => {
    const peers = peersOf(latest.current, userId).map((member) => member.userId);
    if (peers.length === 0) {
      setFamily({ garments: [], thumbUrls: new Map(), status: 'ready' });
      return;
    }
    setFamily((current) => (current.status === 'ready' ? current : { ...current, status: 'loading' }));
    try {
      const garments = await listFamilyGarments(peers);
      const path = (g: FamilyGarment): string => garmentPhotoPath(g.user_id, g.id, 'thumb');
      // Unsigned thumbnails leave the pieces listed; the grid shows their names until the next refresh.
      const signed = await signedPhotoUrls(garments.map(path)).catch(() => new Map<string, string>());
      const thumbUrls = new Map(garments.flatMap((g) => {
        const url = signed.get(path(g));
        return url === undefined ? [] : [[g.id, url] as const];
      }));
      if (mounted.current) setFamily({ garments, thumbUrls, status: 'ready' });
    } catch {
      if (mounted.current) setFamily((current) => ({ ...current, status: 'offline' }));
    }
  }, [userId]);

  useEffect(() => {
    mounted.current = true;
    void read().then(apply);
    return () => {
      mounted.current = false;
    };
  }, [read, apply]);
  useOnResume(() => {
    void refresh();
  });

  const value = useMemo(
    () => ({ enabled, household, status, refresh, family, refreshFamily }),
    [enabled, household, status, refresh, family, refreshFamily],
  );
  return <HouseholdContext.Provider value={value}>{children}</HouseholdContext.Provider>;
}

export function useHousehold(): HouseholdContextValue {
  return useContext(HouseholdContext) ?? OFF;
}
