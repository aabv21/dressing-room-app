// The closet's one-time "first outfit is ready" note, per account in kv `firstOutfitNote.<userId>`:
// `pending` once an incomplete closet was read, `done` once used, dismissed or never needed.
import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { kvGet, kvSet } from '../lib/kv';

export function firstOutfitNoteKey(userId: string): string {
  return `firstOutfitNote.${userId}`;
}

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function write(userId: string, value: 'pending' | 'done'): void {
  kvSet(firstOutfitNoteKey(userId), value);
  for (const listener of listeners) listener();
}

/** Review's "See today's outfit" already pointed the user to Today, so the closet's note won't. */
export function markFirstOutfitNoteDone(userId: string): void {
  write(userId, 'done');
}

/**
 * Visible once `complete` after this account's first read closet was incomplete; one complete at its
 * first read (an existing user's) is opted out for good (docs/app.md#the-closet-srccloset).
 */
export function useFirstOutfitNote(
  userId: string | null,
  complete: boolean,
  loaded: boolean,
): { visible: boolean; dismiss: () => void } {
  const value = useSyncExternalStore(subscribe, () => (userId === null ? null : kvGet(firstOutfitNoteKey(userId))));

  useEffect(() => {
    if (userId !== null && loaded && value === null) write(userId, complete ? 'done' : 'pending');
  }, [userId, loaded, complete, value]);

  const dismiss = useCallback(() => {
    if (userId !== null) write(userId, 'done');
  }, [userId]);

  return { visible: complete && value === 'pending', dismiss };
}
