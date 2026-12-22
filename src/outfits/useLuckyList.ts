// Today's list: `lucky-list`'s ranked outfits walked with "Another", the day's occasion, and the last
// good list per occasion (`storedLucky.ts`) so Today reads offline.
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { useCalendarSetting } from '../calendar/calendarSetting';
import { useCalendarOccasion } from '../calendar/useCalendarOccasion';
import { OCCASIONS, type Occasion, type Slot } from '../closet/catalog';
import { isSuggestable } from '../closet/closetSelectors';
import { useCloset } from '../closet/ClosetProvider';
import type { Garment } from '../closet/garmentRepository';
import { kvGet, kvRemove, kvSet } from '../lib/kv';
import { localDate } from '../lib/localDate';
import { fetchLuckyList, type AiError } from './aiClient';
import { readStoredLucky, storeLucky } from './storedLucky';
import type { LuckyOutfit, LuckyResponse, WeatherSummary } from './types';
import { useStoredQuery } from './useStoredQuery';
import { addDismissed, removeDismissed, useDismissed } from './storedDismissed';
import { outfitIdentity } from './outfitIdentity';
import { useWornToday } from './wornToday';

export type LuckyState = 'loading' | 'ready' | 'too_small' | 'error';

export type LuckyList = {
  state: LuckyState;
  /** The day's outfits whose every piece is still in the closet and available. */
  outfits: LuckyOutfit[];
  /** The shown outfit's position in `outfits` (0 when the list is empty). */
  index: number;
  /** Wraps after the last. */
  next: () => void;
  /** Shows the first outfit after the current one that `hidden` doesn't match ("Not for me"). */
  skip: (hidden: (outfit: LuckyOutfit) => boolean) => void;
  /** Hides a dismissed combination at once (kept on the device) and shows the next; refetches below 3 left. */
  dismiss: (garmentIds: readonly string[]) => void;
  /** Takes a dismissal back (Today's Undo). */
  undismiss: (garmentIds: readonly string[]) => void;
  weather: WeatherSummary | null;
  /** The slots a `too_small` closet lacks; empty otherwise. */
  missing: Slot[];
  error: AiError | null;
  /** The list shown is an earlier one (from today) because the latest fetch couldn't connect. */
  offline: boolean;
  /** The error of the latest fetch when an earlier list is shown instead; null when it succeeded. */
  refetchError: AiError | null;
  reload: () => void;
  /** The local day the list is for (`localDate()`, re-read on returning to the foreground). */
  day: string;
};

// Past midnight by a second, so the clock has turned when the timer fires.
const MIDNIGHT_MARGIN_MS = 1000;

/** The device's local day, re-read whenever the app returns to the foreground and at local midnight. */
export function useLocalDay(): string {
  const [day, setDay] = useState(() => localDate());
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setDay(localDate());
    });
    return () => {
      subscription.remove();
    };
  }, []);
  // An app left open overnight moves to the new day; each new day arms the next midnight.
  useEffect(() => {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timer = setTimeout(
      () => {
        setDay(localDate());
      },
      midnight.getTime() - now.getTime() + MIDNIGHT_MARGIN_MS,
    );
    return () => {
      clearTimeout(timer);
    };
  }, [day]);
  return day;
}

function occasionKey(userId: string, day: string): string {
  return `today.occasion.${userId}.${day}`;
}

// Stored when the user clears the chips while the calendar is on, so its occasion doesn't come back that day.
const NO_OCCASION = 'none';

type OwnChoice = { chosen: boolean; occasion: Occasion | null };
const NOT_CHOSEN: OwnChoice = { chosen: false, occasion: null };

function readOccasion(userId: string | null, day: string): OwnChoice {
  if (userId === null) return NOT_CHOSEN;
  const stored = kvGet(occasionKey(userId, day));
  if (stored === NO_OCCASION) return { chosen: true, occasion: null };
  const occasion = OCCASIONS.find((value) => value === stored) ?? null;
  return occasion === null ? NOT_CHOSEN : { chosen: true, occasion };
}

/** Where today's occasion came from: `fromCalendar` when the calendar filled it, `settled` once Today may fetch. */
export type TodayOccasionSource = { fromCalendar: boolean; settled: boolean };

// NOTE: past days' keys are never removed (one short row per day); upgrade path: drop them on write if kv needs trimming.
/**
 * Today's occasion: the user's own choice in kv `today.occasion.<userId>.<date>` (survives a restart, empty
 * the next day), else the calendar's when Profile's "Use my calendar" is on (docs/app.md#outfits-srcoutfits).
 */
export function useTodayOccasion(): [Occasion | null, (next: Occasion | null) => void, TodayOccasionSource] {
  const { userId } = useAuth();
  const day = useLocalDay();
  const calendarOn = useCalendarSetting(userId);
  const [choice, setChoice] = useState<(OwnChoice & { key: string }) | null>(null);
  const key = `${userId ?? ''}|${day}`;
  const stored = useMemo(() => readOccasion(userId, day), [userId, day]);
  const own = choice?.key === key ? choice : stored;
  const calendar = useCalendarOccasion(userId, day, !own.chosen);

  const choose = useCallback(
    (next: Occasion | null) => {
      // With the calendar off, clearing is no choice at all, as before it existed.
      const chosen = next !== null || calendarOn;
      if (userId !== null) {
        if (next !== null) kvSet(occasionKey(userId, day), next);
        else if (calendarOn) kvSet(occasionKey(userId, day), NO_OCCASION);
        else kvRemove(occasionKey(userId, day));
      }
      setChoice({ key, chosen, occasion: next });
    },
    [userId, day, key, calendarOn],
  );

  if (own.chosen) return [own.occasion, choose, { fromCalendar: false, settled: true }];
  return [calendar.occasion, choose, { fromCalendar: calendar.occasion !== null, settled: calendar.settled }];
}

/** How long closet changes settle before they refetch the list: an upload burst is one call. */
export const CLOSET_REFETCH_DELAY_MS = 3_000;

/** Below this many outfits left after "Not for me", Today asks for a new list (`lucky-list` re-ranks too). */
const MIN_LEFT = 3;

/**
 * Mirrors `lucky-list`'s cache fingerprint (`lucky-list/handler.ts`): candidate garments and their rating
 * columns, not wear counts or `last_worn_at` (wearing an outfit mustn't reshuffle today's list). `suggest`
 * is here too, so a piece turned off refetches: the server drops its outfits from the cached list.
 */
function closetFingerprint(garments: readonly Garment[]): string {
  return JSON.stringify(
    garments
      .filter((g) => g.category !== null && g.status === 'available')
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((g) => [g.id, g.category, g.colors, g.pattern, g.formality, g.fit, g.seasons, g.warmth, g.status, isSuggestable(g)]),
  );
}

const outfitKey = (outfit: LuckyOutfit): string => outfit.garmentIds.join(',');
const NO_OUTFITS: readonly LuckyOutfit[] = [];

/**
 * Fetches once the closet has loaded and the occasion is settled (the calendar answered), and again on
 * occasion or day change, refocus (e.g. after the city modal), `reload`, and 3 s after a relevant closet
 * change. A refetch keeps the shown outfit while it's still listed; outfits with a no-longer-available
 * piece hide at once.
 */
export function useLuckyList(occasion: Occasion | null, occasionSettled = true): LuckyList {
  const { userId } = useAuth();
  const day = useLocalDay();
  const focused = useIsFocused();
  const { garments, status: closetStatus } = useCloset();
  const closetReady = closetStatus !== 'loading';
  // Dismissed combinations stay hidden from a stored or older list, also after a restart.
  const dismissed = useDismissed(userId);
  const fingerprint = useMemo(() => closetFingerprint(garments), [garments]);
  const query = `${userId ?? ''}|${day}|${occasion ?? ''}`;

  // The closet fingerprint of the last request started; a newer one schedules a refetch.
  const fetchedFingerprint = useRef<string | null>(null);
  const latestFingerprint = useRef(fingerprint);
  useEffect(() => {
    latestFingerprint.current = fingerprint;
  });

  // Not while the closet loads (the stored outfits are filtered against it), nor before the occasion is
  // settled, so a no-occasion list never flashes (or spends a quota use) before the calendar's.
  const ready = closetReady && occasionSettled;
  const readStored = useCallback(
    () => (userId === null || !ready ? null : readStoredLucky(userId, day, occasion)),
    [userId, day, occasion, ready],
  );
  const { data: response, status, error, reload, refetch, lastData } = useStoredQuery<LuckyResponse>({
    key: query,
    enabled: focused && ready,
    fetch: () => {
      fetchedFingerprint.current = fingerprint;
      return fetchLuckyList({ occasion, date: day });
    },
    readStored,
    store: (result) => {
      if (userId !== null) storeLucky(userId, day, occasion, result);
    },
  });

  useEffect(() => {
    if (!focused || !ready || fingerprint === fetchedFingerprint.current) return undefined;
    // Another trigger (focus, occasion) may fetch this same closet before the delay ends.
    const timer = setTimeout(() => {
      if (latestFingerprint.current !== fetchedFingerprint.current) refetch();
    }, CLOSET_REFETCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [focused, ready, fingerprint, refetch]);

  // While another occasion's list loads, the last known weather stays up (it doesn't depend on it).
  const lastResponse = response ?? lastData;

  // An outfit worn from this list stays on it for the query, though the wear sent its pieces to the
  // laundry and the server's next list (available pieces only) leaves it out (docs/app.md#outfits-srcoutfits).
  const { isWorn } = useWornToday(day);
  const listed = response?.kind === 'ok' ? response.outfits : NO_OUTFITS;
  const [worn, setWorn] = useState<{ query: string; outfits: readonly LuckyOutfit[] }>({ query, outfits: NO_OUTFITS });
  const keptWorn = worn.query === query ? worn.outfits : NO_OUTFITS;
  const newlyWorn = listed.filter((outfit) => isWorn(outfit.garmentIds) && !keptWorn.some((kept) => outfitKey(kept) === outfitKey(outfit)));
  if (newlyWorn.length > 0) {
    // Storing derived state during render (React's documented pattern): a wear just landed.
    setWorn({ query, outfits: [...keptWorn, ...newlyWorn] });
  }

  // A `too_small` answer still keeps today's worn outfits: the wear may be what emptied a slot.
  const outfits = useMemo(() => {
    if (response === null) return [];
    const byId = new Map(garments.map((g) => [g.id, g]));
    const kept = new Set(keptWorn.map(outfitKey));
    // First, so a list that left the worn outfit out still opens on it.
    const dropped = keptWorn.filter((outfit) => !listed.some((entry) => outfitKey(entry) === outfitKey(outfit)));
    return [...dropped, ...listed].filter(
      (outfit) =>
        !dismissed.has(outfitIdentity(outfit.garmentIds)) &&
        (kept.has(outfitKey(outfit)) || isWorn(outfit.garmentIds)
          ? outfit.garmentIds.every((id) => byId.has(id))
          : outfit.garmentIds.every((id) => {
              const piece = byId.get(id);
              return piece?.status === 'available' && isSuggestable(piece);
            })),
    );
  }, [response, listed, keptWorn, garments, dismissed, isWorn]);

  // The shown outfit, by its ids, so a refetch that still lists it keeps it on screen.
  const [shown, setShown] = useState<{ query: string; key: string } | null>(null);
  const found = shown?.query === query ? outfits.findIndex((outfit) => outfitKey(outfit) === shown.key) : -1;
  const index = Math.max(found, 0);

  const next = useCallback(() => {
    const following = outfits[(index + 1) % Math.max(outfits.length, 1)];
    if (following !== undefined) setShown({ query, key: outfitKey(following) });
  }, [outfits, index, query]);

  const skip = useCallback(
    (hidden: (outfit: LuckyOutfit) => boolean) => {
      for (let step = 1; step < outfits.length; step += 1) {
        const candidate = outfits[(index + step) % outfits.length];
        if (candidate !== undefined && !hidden(candidate)) {
          setShown({ query, key: outfitKey(candidate) });
          return;
        }
      }
    },
    [outfits, index, query],
  );

  const dismiss = useCallback(
    (garmentIds: readonly string[]) => {
      if (userId === null) return;
      const identity = outfitIdentity(garmentIds);
      skip((outfit) => outfitIdentity(outfit.garmentIds) === identity);
      addDismissed(userId, identity);
      if (outfits.filter((outfit) => outfitIdentity(outfit.garmentIds) !== identity).length < MIN_LEFT) refetch();
    },
    [skip, userId, outfits, refetch],
  );

  const undismiss = useCallback(
    (garmentIds: readonly string[]) => {
      if (userId !== null) removeDismissed(userId, outfitIdentity(garmentIds));
    },
    [userId],
  );

  let state: LuckyState;
  if (response !== null) state = response.kind === 'too_small' && outfits.length === 0 ? 'too_small' : 'ready';
  else state = status === 'loading' ? 'loading' : 'error';

  return {
    state,
    outfits,
    index,
    next,
    skip,
    dismiss,
    undismiss,
    weather: lastResponse?.weather ?? null,
    missing: response?.kind === 'too_small' ? response.missing : [],
    error: response === null ? error : null,
    offline: status === 'offline',
    refetchError: response === null ? null : error,
    reload,
    day,
  };
}
