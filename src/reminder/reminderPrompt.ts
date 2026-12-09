// Today's one-time "Want a daily reminder?", per account in kv `reminderPrompt.<userId>`: `due` after
// a wear while the reminder is off, `asked` once answered (docs/app.md#the-daily-reminder-srcreminder).
import { useSyncExternalStore } from 'react';

import { kvGet, kvSet } from '../lib/kv';
import { reminderKey, useReminderSettings } from './reminderStore';

export function reminderPromptKey(userId: string): string {
  return `reminderPrompt.${userId}`;
}

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function write(userId: string, value: 'due' | 'asked'): void {
  kvSet(reminderPromptKey(userId), value);
  for (const listener of listeners) listener();
}

/**
 * After a logged wear: only the first one, and never once the reminder has stored settings (Profile's
 * switch or time was used, so the choice was already seen).
 */
export function markReminderPromptDue(userId: string): void {
  if (kvGet(reminderPromptKey(userId)) !== null || kvGet(reminderKey(userId)) !== null) return;
  write(userId, 'due');
}

export function markReminderPromptAsked(userId: string): void {
  write(userId, 'asked');
}

/** Whether Today should ask now: due, and the reminder still off (Profile may have turned it on). */
export function useReminderPromptDue(userId: string): boolean {
  const stored = useSyncExternalStore(subscribe, () => kvGet(reminderPromptKey(userId)));
  const settings = useReminderSettings(userId);
  return stored === 'due' && !settings.enabled;
}
