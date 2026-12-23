// A day range's wears for Stats and Diary, served from the stored copy when the fetch fails.
import { useCallback, useEffect, useState } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { localDate } from '../lib/localDate';
import { withQueuedWears } from '../outfits/wearQueue';
import { mergeFetchFrom, mergeStoredWears, readStoredWears, storeWears, wearsInRange, type StoredWears } from './storedWears';
import { listWears, type WearWithItems } from './wearsRepository';

export type WearsOptions = {
  /** Fetches on enable, on a new range and after `reload`; Stats and Diary pass their focus. */
  enabled: boolean;
  /**
   * `replace`: the range is the whole record (Stats' year). `merge`: folded in up to today (Diary's
   * month, fetched from `mergeFetchFrom`), shown offline only when the record covers the range's start.
   * `none`: read like `merge`, never written, so a range that doesn't touch the record can't cost it its year (the recap).
   */
  record: 'replace' | 'merge' | 'none';
  /**
   * The first day the answer must have, when the range starts earlier to look back (the recap).
   * Offline, the record then has to cover this day, and may start anywhere before it.
   */
  neededFrom?: string;
};

export type Wears = {
  /** The range's wears plus the queued ones not sent yet; null until the first answer. */
  wears: WearWithItems[] | null;
  /** The first day the answer covers: the range's start, or later offline. */
  from: string;
  /** The stored record's last day when it's shown because the fetch failed; null when fresh. */
  offlineSince: string | null;
  /** The fetch failed and nothing stored covers the range. */
  failed: boolean;
  /** The local day of the latest answer, which the periods count from. */
  today: string;
  reload: () => void;
  /** Drops a deleted wear from the shown list until the next answer. */
  removeLocal: (wearId: string) => void;
};

type Loaded = { key: string; from: string; wears: WearWithItems[]; offlineSince: string | null };

/** The stored record's answer for a range, or null when it doesn't cover enough of it. */
function storedAnswer(
  stored: StoredWears,
  from: string,
  to: string,
  record: WearsOptions['record'],
  neededFrom: string | undefined,
): { from: string; wears: WearWithItems[] } | null {
  if (record === 'replace') return { from: stored.from, wears: stored.wears };
  if (neededFrom !== undefined && (stored.from > neededFrom || stored.to < neededFrom)) return null;
  const start = neededFrom !== undefined && stored.from > from ? stored.from : from;
  const wears = wearsInRange(stored, start, to);
  return wears === null ? null : { from: start, wears };
}

export function useWears(from: string, to: string, { enabled, record, neededFrom }: WearsOptions): Wears {
  const { userId } = useAuth();
  const [today, setToday] = useState(() => localDate());
  // Keyed by range, so a new range never shows the previous one's wears.
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = `${from}|${to}`;

  useEffect(() => {
    if (!enabled) return undefined;
    let current = true;
    const fetchFrom = record === 'merge' && userId !== null ? mergeFetchFrom(readStoredWears(userId), from, localDate()) : from;
    listWears(fetchFrom, to).then(
      (fetched) => {
        const day = localDate();
        if (userId !== null) {
          // Stored only up to today: the rest of a month hasn't happened yet.
          if (record === 'replace') storeWears(userId, from, to, fetched);
          else if (record === 'merge') mergeStoredWears(userId, fetchFrom, to < day ? to : day, fetched);
        }
        const wears = fetchFrom === from ? fetched : fetched.filter((wear) => wear.wornOn >= from);
        if (!current) return;
        setToday(day);
        // Wears queued offline count too, until they're sent (stored without them).
        setLoaded({ key, from, wears: userId === null ? wears : withQueuedWears(userId, wears, from, to), offlineSince: null });
        setFailedKey(null);
      },
      () => {
        if (!current) return;
        const stored = userId === null ? null : readStoredWears(userId);
        const answer = stored === null ? null : storedAnswer(stored, from, to, record, neededFrom);
        if (userId === null || stored === null || answer === null) {
          setFailedKey(key);
          return;
        }
        setToday(localDate());
        setLoaded({ key, from: answer.from, wears: withQueuedWears(userId, answer.wears, from, to), offlineSince: stored.to });
        setFailedKey(null);
      },
    );
    return () => {
      current = false;
    };
  }, [enabled, from, to, key, record, neededFrom, userId, attempt]);

  const reload = useCallback(() => {
    setAttempt((value) => value + 1);
  }, []);

  const removeLocal = useCallback((wearId: string) => {
    setLoaded((previous) => (previous === null ? previous : { ...previous, wears: previous.wears.filter((w) => w.id !== wearId) }));
  }, []);

  const current = loaded?.key === key ? loaded : null;
  return {
    wears: current?.wears ?? null,
    from: current?.from ?? from,
    offlineSince: current?.offlineSince ?? null,
    failed: failedKey === key,
    today,
    reload,
    removeLocal,
  };
}
