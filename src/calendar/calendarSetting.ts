// Profile's "Use my calendar", per account on this device in kv `calendarOccasion.<userId>` (the
// `<name>.<id>` shape, so account deletion clears it).
import { useSyncExternalStore } from 'react';

import { kvGet, kvRemove, kvSet } from '../lib/kv';

export function calendarSettingKey(userId: string): string {
  return `calendarOccasion.${userId}`;
}

// Profile writes it and Today reads it; listeners keep both on the stored value.
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function writeCalendarSetting(userId: string, on: boolean): void {
  if (on) kvSet(calendarSettingKey(userId), 'on');
  else kvRemove(calendarSettingKey(userId));
  for (const listener of listeners) listener();
}

/** Whether the account turned the calendar on, re-read whenever it's written; off while signed out. */
export function useCalendarSetting(userId: string | null): boolean {
  return useSyncExternalStore(subscribe, () => userId !== null && kvGet(calendarSettingKey(userId)) === 'on');
}
