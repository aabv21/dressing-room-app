// The calendar's occasion for Today, read on the phone when the account turned it on
// (docs/app.md#the-calendar-srccalendar).
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import type { Occasion } from '../closet/catalog';
import { useCalendarSetting } from './calendarSetting';
import { calendarOccasion } from './readCalendar';

/** How long Today waits for the calendar before it asks for a list without an occasion. */
export const CALENDAR_READ_TIMEOUT_MS = 3_000;

export type CalendarSuggestion = {
  occasion: Occasion | null;
  /** The first read answered or timed out: Today may fetch. Always true while off. */
  settled: boolean;
};

/**
 * Reads on mount and on a new account, day or setting, and again back in the foreground (an event
 * added, access granted in Settings), keeping the earlier answer meanwhile. `wanted` false (the user
 * already chose) reads nothing.
 */
export function useCalendarOccasion(userId: string | null, day: string, wanted = true): CalendarSuggestion {
  const on = useCalendarSetting(userId) && wanted;
  const base = `${userId ?? ''}|${day}`;
  const [answer, setAnswer] = useState<{ base: string; occasion: Occasion | null } | null>(null);
  const [timedOut, setTimedOut] = useState<string | null>(null);
  const [foregrounds, setForegrounds] = useState(0);

  useEffect(() => {
    if (!on) return undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setForegrounds((count) => count + 1);
    });
    return () => {
      subscription.remove();
    };
  }, [on]);

  useEffect(() => {
    if (!on) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      setTimedOut(base);
    }, CALENDAR_READ_TIMEOUT_MS);
    // A read that outlives the wait still lands: the occasion changes and Today fetches again.
    void calendarOccasion(day).then((occasion) => {
      clearTimeout(timer);
      if (current) setAnswer({ base, occasion });
    });
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [on, base, day, foregrounds]);

  if (!on) return { occasion: null, settled: true };
  const answered = answer?.base === base;
  return { occasion: answered ? answer.occasion : null, settled: answered || timedOut === base };
}
