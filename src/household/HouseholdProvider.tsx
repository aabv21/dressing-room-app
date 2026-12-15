// The user's household, whether the owner's flag offers it, and the other members' shared pieces for the Family
// view (docs/app.md#household-srchousehold). Mounted inside the per-user ClosetProvider, so a new account starts over.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { FAMILY_PHOTO_EXPIRY_S, garmentPhotoPath, signedPhotoUrls } from '../closet/garmentRepository';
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

/**
 * Which household and members a family list was read for. A list read for another key is never shown: leaving,
 * a removal or a member leaving drops it (and its photo links) at once, and the next read starts from idle.
 */
function familyKey(household: Household | null, me: string | null): string | null {
  return household === null ? null : `${household.id}:${peersOf(household, me).map((member) => member.userId).join(',')}`;
}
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
  const [familyRead, setFamily] = useState<Family & { key: string | null }>({ ...EMPTY_FAMILY, key: null });
  /** Undefined until the household was read once: no family list is read (or called empty) before that. */
  const latest = useRef<Household | null | undefined>(undefined);
  /** Whether anything asked for the family list yet, so a resume reads it again only then. */
  const familyWanted = useRef(false);
  const mounted = useRef(true);

  const read = useCallback(() => Promise.allSettled([readConfig(), fetchHousehold()]), [readConfig]);
  const apply = useCallback(([config, next]: Awaited<ReturnType<typeof read>>) => {
    if (!mounted.current) return;
    // An unreadable config keeps the last answer: one failed read doesn't hide the feature mid-use.
    if (config.status === 'fulfilled') setEnabled(config.value.household);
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
    familyWanted.current = true;
    const current = latest.current;
    if (current === undefined) return;
    const key = familyKey(current, userId);
    const peers = peersOf(current, userId).map((member) => member.userId);
    const fresh = (status: FamilyStatus) => ({ garments: [], thumbUrls: new Map<string, string>(), status, key });
    if (peers.length === 0) {
      setFamily(fresh('ready'));
      return;
    }
    setFamily((shown) => (shown.key !== key ? fresh('loading') : shown.status === 'ready' ? shown : { ...shown, status: 'loading' }));
    try {
      const garments = await listFamilyGarments(peers);
      const path = (g: FamilyGarment): string => garmentPhotoPath(g.user_id, g.id, 'thumb');
      // Short-lived links: a member who leaves stops reaching these photos within minutes, even from a saved link.
      // Unsigned thumbnails leave the pieces listed; the grid shows their names until the next refresh.
      const signed = await signedPhotoUrls(garments.map(path), undefined, FAMILY_PHOTO_EXPIRY_S).catch(() => new Map<string, string>());
      const thumbUrls = new Map(garments.flatMap((g) => {
        const url = signed.get(path(g));
        return url === undefined ? [] : [[g.id, url] as const];
      }));
      if (mounted.current) setFamily({ garments, thumbUrls, status: 'ready', key });
    } catch {
      if (mounted.current) setFamily((shown) => (shown.key === key ? { ...shown, status: 'offline' } : fresh('offline')));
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
    void (async () => {
      await refresh();
      if (familyWanted.current) await refreshFamily();
    })();
  });

  const shownKey = familyKey(household, userId);
  const family: Family = familyRead.key === shownKey ? familyRead : EMPTY_FAMILY;
  const value = useMemo(
    () => ({ enabled, household, status, refresh, family, refreshFamily }),
    [enabled, household, status, refresh, family, refreshFamily],
  );
  return <HouseholdContext.Provider value={value}>{children}</HouseholdContext.Provider>;
}

export function useHousehold(): HouseholdContextValue {
  return useContext(HouseholdContext) ?? OFF;
}
