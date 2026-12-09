// The closet's one-time "first outfit is ready" note, per account in kv `firstOutfitNote.<userId>`:
// `pending` once an incomplete closet was seen, `done` once the note was used or dismissed.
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
 * Visible once `complete` after this account was seen with a loaded, incomplete closet; a closet
 * already complete the first time never had that moment, so it never shows (docs/app.md#the-closet-srccloset).
 */
export function useFirstOutfitNote(
  userId: string | null,
  complete: boolean,
  loaded: boolean,
): { visible: boolean; dismiss: () => void } {
  const value = useSyncExternalStore(subscribe, () => (userId === null ? null : kvGet(firstOutfitNoteKey(userId))));

  useEffect(() => {
    if (userId !== null && loaded && !complete && value === null) write(userId, 'pending');
  }, [userId, loaded, complete, value]);

  const dismiss = useCallback(() => {
    if (userId !== null) write(userId, 'done');
  }, [userId]);

  return { visible: complete && value === 'pending', dismiss };
}
